import { apiBase } from '../store.js'
import { getToken, invalidateSession } from './webauth.js'

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

export async function authHeaders() {
  return { Authorization: 'Bearer ' + getToken() }
}

// 401 от сервера = токен отозван/истёк — возвращаем на экран входа с внятным сообщением
export function handleUnauthorized() {
  invalidateSession('Сессия отозвана или истекла — войдите заново')
  return new Error('Сессия истекла — войдите заново')
}

function retryDelay(header, fallbackSeconds) {
  if (!header) return fallbackSeconds * 1000
  const seconds = Number(header)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(header)
  return Number.isNaN(date) ? fallbackSeconds * 1000 : Math.max(0, date - Date.now())
}

// Запрос к Web API с повтором при троттлинге (429)
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const base = new URL(apiBase())
  const url = new URL(path, base)
  if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname))
    throw new Error('Запрос разрешён только к Web API подключённой организации')
  const hasBody = body !== undefined
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url.href, {
      method,
      headers: {
        ...(await authHeaders()),
        Accept: 'application/json',
        'OData-MaxVersion': '4.0',
        'OData-Version': '4.0',
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: hasBody ? JSON.stringify(body) : undefined,
    })
    if (res.status === 429 && attempt < 5) {
      const wait = retryDelay(res.headers.get('Retry-After'), 5)
      await sleep(wait)
      continue
    }
    if (res.status === 401) throw handleUnauthorized()
    if (!res.ok) {
      let message = res.status + ' ' + res.statusText
      try {
        const err = await res.json()
        message = err.error?.message || message
        const details = err.error?.details?.map((x) => x.message).filter(Boolean) || []
        if (details.length) message += ': ' + details.join('; ')
      } catch {}
      const requestId = res.headers.get('x-ms-service-request-id') || res.headers.get('req_id')
      if (requestId) message += ` [Request ID: ${requestId}]`
      throw new Error(message)
    }
    if (res.status === 204 || res.status === 205) return null
    const text = await res.text()
    if (!text) return null
    if (!res.headers.get('Content-Type')?.includes('json')) return text
    try {
      return JSON.parse(text)
    } catch {
      throw new Error('Web API вернул некорректный JSON')
    }
  }
}

// Выбирает страницы результата (следует по @odata.nextLink);
// annotations=true добавляет форматированные значения (подписи пиклистов, имена лукапов).
// Возвращает { rows, nextLink } — nextLink не null, если остановились по maxRecords
// (Retrieve NextLink: продолжение выборки с этого места)
export async function fetchPages(path, { maxRecords = Infinity, annotations = false, startLink = null, onPage = null } = {}) {
  const rows = []
  let count = null
  let deltaLink = null
  let prefer = 'odata.maxpagesize=5000'
  if (annotations)
    prefer += ',odata.include-annotations="OData.Community.Display.V1.FormattedValue"'
  let next = startLink || path
  while (next && rows.length < maxRecords) {
    const page = await api(next, { headers: { Prefer: prefer } })
    if (!page || !Array.isArray(page.value)) throw new Error('Web API вернул ответ без массива value')
    if (count === null && page['@odata.count'] !== undefined) count = page['@odata.count']
    if (page['@odata.deltaLink']) deltaLink = page['@odata.deltaLink']
    rows.push(...page.value)
    onPage?.(rows.length)
    next = page['@odata.nextLink'] || null
  }
  return { rows: rows.slice(0, maxRecords), nextLink: next, count, deltaLink }
}

export async function fetchAll(path, opts = {}) {
  return (await fetchPages(path, opts)).rows
}

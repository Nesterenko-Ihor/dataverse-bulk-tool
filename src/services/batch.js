import { apiBase } from '../store.js'
import { api, authHeaders, handleUnauthorized } from './api.js'

// Собирает multipart-тело $batch из независимых запросов
// (без changeset — каждый запрос завершается сам по себе,
// Prefer: odata.continue-on-error даёт частичный успех)
function buildBody(requests, boundary) {
  const parts = requests.map((r) => {
    const lines = [
      `--${boundary}`,
      'Content-Type: application/http',
      'Content-Transfer-Encoding: binary',
      '',
      `${r.method} ${apiBase()}${r.path} HTTP/1.1`,
      'Content-Type: application/json',
    ]
    if (r.headers) for (const [k, v] of Object.entries(r.headers)) lines.push(`${k}: ${v}`)
    lines.push('', r.body !== undefined ? JSON.stringify(r.body) : '')
    return lines.join('\r\n')
  })
  return parts.join('\r\n') + `\r\n--${boundary}--\r\n`
}

// Разбирает multipart-ответ: массив { status, error } по порядку запросов
function parseResponse(text) {
  const results = []
  const blocks = [...text.matchAll(/HTTP\/1\.1\s+(\d{3})[^\r\n]*\r?\n([\s\S]*?)(?=\r?\n--batchresponse_|$)/gi)]
  for (const match of blocks) {
    const status = parseInt(match[1])
    const block = match[2]
    let error = null
    let data = null
    const jsonMatch = block.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      try {
        data = JSON.parse(jsonMatch[0])
      } catch {}
    }
    if (status >= 400) {
      error = data?.error?.message || (jsonMatch ? jsonMatch[0].slice(0, 500) : 'HTTP ' + status)
      data = null
    }
    // id созданной записи из заголовка (нужен журналу для отката create)
    const idMatch = block.match(/OData-EntityId:[^(\r\n]*\(([0-9a-f-]{36})\)/i)
    results.push({ status, ok: status < 400, error, data, entityId: idMatch?.[1] || null })
  }
  return results
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

function retryDelay(header) {
	if (!header) return 10000
	const seconds = Number(header)
	if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
	const date = Date.parse(header)
	return Number.isNaN(date) ? 10000 : Math.max(0, date - Date.now())
}

// Выполняет один $batch (до ~100 запросов), возвращает результат по каждому
export async function executeBatch(requests) {
  if (!requests.length) return []
  const boundary = 'batch_' + (crypto.randomUUID?.() || `${Date.now()}_${Math.random().toString(16).slice(2)}`)
  const body = buildBody(requests, boundary)
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(apiBase() + '$batch', {
      method: 'POST',
      headers: {
        ...(await authHeaders()),
        'Content-Type': `multipart/mixed;boundary=${boundary}`,
        Accept: 'application/json',
        'OData-MaxVersion': '4.0',
        'OData-Version': '4.0',
        Prefer: 'odata.continue-on-error',
      },
      body,
    })
    if (res.status === 429 && attempt < 5) {
      const wait = retryDelay(res.headers.get('Retry-After'))
      await sleep(wait)
      continue
    }
    if (res.status === 401) throw handleUnauthorized()
    if (!res.ok) {
      let message = res.status + ' ' + res.statusText
      try {
        message = (await res.json()).error?.message || message
      } catch {}
      throw new Error('Ошибка $batch: ' + message)
    }
    const results = parseResponse(await res.text())
    // при continue-on-error частей должно быть столько же, сколько запросов
    while (results.length < requests.length) results.push({ status: 0, ok: false, error: 'Нет ответа' })
    return results
  }
}

// Быстрая массовая запись через CreateMultiple/UpdateMultiple (один вызов на сотни строк).
// Эти операции атомарны для стандартных таблиц: если пакет падает, повторяем его
// через $batch — медленнее, зато получаем ошибку по каждой строке.
// items: [{ payload, id? }] (id обязателен для update)
export async function runBulkWrite({
  mode, // 'create' | 'update' | 'upsert'
  entitySet,
  logicalName,
  primaryId,
  items,
  chunkSize = 300,
  onProgress,
}) {
  const action = { create: 'CreateMultiple', update: 'UpdateMultiple', upsert: 'UpsertMultiple' }[mode]
  if (!action) throw new Error(`Неизвестный режим массовой записи: ${mode}`)
  if (!entitySet || !logicalName || !primaryId) throw new Error('Недостаточно метаданных для массовой записи')
  if (!Number.isInteger(chunkSize) || chunkSize < 1) throw new Error('Размер пакета должен быть положительным целым числом')
  const results = []
  for (let i = 0; i < items.length; i += chunkSize) {
    const chunk = items.slice(i, i + chunkSize)
    const targets = chunk.map((it) => ({
      '@odata.type': `Microsoft.Dynamics.CRM.${logicalName}`,
      ...(mode === 'update' ? { [primaryId]: it.id } : {}),
      ...(mode === 'upsert' ? { '@odata.id': `${entitySet}(${it.id})` } : {}),
      ...it.payload,
    }))
    try {
      const resp = await api(`${entitySet}/Microsoft.Dynamics.CRM.${action}`, {
        method: 'POST',
        body: { Targets: targets },
      })
      // CreateMultiple возвращает Ids — журналу они нужны для отката
      const ids = Array.isArray(resp?.Ids) ? resp.Ids : []
      results.push(
        ...chunk.map((_, j) => ({ status: 200, ok: true, error: null, entityId: ids[j] || null }))
      )
    } catch {
      // пакет не прошёл (таблица не поддерживает xMultiple или ошибка в данных) —
      // повторяем построчно через $batch ради точных ошибок
      const requests = chunk.map((it) =>
        mode === 'create'
          ? { method: 'POST', path: entitySet, body: it.payload }
          : {
              method: 'PATCH',
              path: `${entitySet}(${it.id})`,
              body: it.payload,
              headers: mode === 'update' ? { 'If-Match': '*' } : {},
            }
      )
      let r
      try {
        r = await executeBatch(requests)
      } catch (e) {
        r = requests.map(() => ({ status: 0, ok: false, error: e.message }))
      }
      results.push(...r)
    }
    onProgress?.(Math.min(i + chunkSize, items.length), items.length, results)
  }
  return results
}

// Гоняет запросы пачками по chunkSize, вызывая onProgress(done, total, results)
export async function executeInChunks(requests, { chunkSize = 100, onProgress } = {}) {
  if (!Number.isInteger(chunkSize) || chunkSize < 1) throw new Error('Размер пакета должен быть положительным целым числом')
  const all = []
  for (let i = 0; i < requests.length; i += chunkSize) {
    const chunk = requests.slice(i, i + chunkSize)
    let results
    try {
      results = await executeBatch(chunk)
    } catch (e) {
      results = chunk.map(() => ({ status: 0, ok: false, error: e.message }))
    }
    all.push(...results)
    onProgress?.(Math.min(i + chunkSize, requests.length), requests.length, all)
  }
  return all
}

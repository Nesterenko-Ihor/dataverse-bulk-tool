import { store } from '../store.js'
import { i18n } from '../i18n.js'

// Авторизация веб-приложения: implicit flow, токен возвращается во фрагменте URL.
// По умолчанию — публичный client_id Microsoft (схема DRB): Entra принимает
// redirect на http://localhost:<порт> без регистрации, что годится для локальной работы.
// Для публичного домена нужен СВОЙ App Registration (redirect обязан быть зарегистрирован):
// задайте его id через VITE_CLIENT_ID при сборке, либо через window.__DBT_CLIENT_ID__
// (переопределяемый /config.js, чтобы менять на сервере без пересборки).
const PUBLIC_CLIENT_ID = '5b5ad616-d807-4c4a-aa5c-8b7391ccb6fd'
const CLIENT_ID =
  (typeof window !== 'undefined' && window.__DBT_CLIENT_ID__) ||
	(typeof import.meta.env !== 'undefined' && import.meta.env.VITE_CLIENT_ID) ||
  PUBLIC_CLIENT_ID
const STATE_KEY = 'dbt_auth_state'

let token = localStorage.getItem('dbt_token') || null

export function parseJwt(t) {
  try {
    const part = t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const padded = part.padEnd(Math.ceil(part.length / 4) * 4, '=')
    return JSON.parse(atob(padded))
  } catch {
    return null
  }
}

export function invalidateSession(message = '') {
  token = null
  localStorage.removeItem('dbt_token')
  store.account = null
  store.connected = false
  store.entities = []
  if (message) store.authError = message
}

// Вызывается ДО инициализации приложения: подбирает токен из фрагмента URL
// после возврата со страницы входа Microsoft и очищает адресную строку.
// Возвращает 'token' | 'error' | null — важно для тихого продления в iframe
export function consumeAuthRedirect() {
  const hash = window.location.hash
  if (hash.startsWith('#access_token=') || hash.includes('&access_token=')) {
    const frag = new URLSearchParams(hash.slice(1))
    const expectedState = sessionStorage.getItem(STATE_KEY)
    sessionStorage.removeItem(STATE_KEY)
    if (!expectedState || frag.get('state') !== expectedState) {
      store.authError = 'Не удалось подтвердить целостность ответа авторизации'
      history.replaceState(null, '', window.location.pathname + window.location.search)
      return 'error'
    }
    token = frag.get('access_token')
    if (token) localStorage.setItem('dbt_token', token)
    history.replaceState(null, '', window.location.pathname + window.location.search)
    return 'token'
  }
  if (hash.startsWith('#error=')) {
    const frag = new URLSearchParams(hash.slice(1))
    sessionStorage.removeItem(STATE_KEY)
    store.authError = frag.get('error_description') || frag.get('error') || 'Ошибка входа'
    history.replaceState(null, '', window.location.pathname + window.location.search)
    return 'error'
  }
  return null
}

function authUrl(prompt) {
  const state = crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`
  sessionStorage.setItem(STATE_KEY, state)
  const params = new URLSearchParams({
    resource: store.orgUrl.replace(/\/+$/, ''),
    client_id: CLIENT_ID,
    redirect_uri: window.location.origin,
    prompt,
    response_type: 'token',
    state,
    // язык страницы входа Microsoft = язык приложения
    mkt: { ru: 'ru-RU', en: 'en-US', it: 'it-IT' }[i18n.locale] || 'en-US',
  })
  return 'https://login.microsoftonline.com/common/oauth2/authorize?' + params
}

// Уводит вкладку на страницу входа Microsoft (почта → пароль → код подтверждения)
export function startLogin() {
  window.location.href = authUrl('select_account')
}

// URL для тихого продления токена в скрытом iframe: AAD отвечает redirect'ом
// без отрисовки UI, поэтому X-Frame-Options не мешает
export function silentRenewUrl() {
  return authUrl('none')
}

// Подхватывает токен, записанный iframe тихого продления в localStorage
export function reloadTokenFromStorage() {
  const t = localStorage.getItem('dbt_token')
  if (!t || t === token) return false
  const claims = parseJwt(t)
  if (!claims || claims.exp * 1000 < Date.now() + 60_000) return false
  token = t
  return true
}

// При старте: восстанавливаем сессию, если токен ещё жив
export function initAuth() {
  if (!token) return false
  const claims = parseJwt(token)
  if (!claims || !claims.exp || claims.exp * 1000 < Date.now() + 60_000) {
    invalidateSession()
    return false
  }
  store.account = {
    name: claims.name || claims.upn || 'Пользователь',
    username: claims.upn || claims.unique_name || '',
  }
  store.connected = true
  return true
}

export function getToken() {
  if (!token) throw new Error('Нет токена — выполните вход')
  const claims = parseJwt(token)
  if (!claims || !claims.exp || claims.exp * 1000 < Date.now()) {
    invalidateSession('Срок действия токена истёк — войдите заново')
    throw new Error('Срок действия токена истёк — войдите заново')
  }
  return token
}

// момент истечения токена (мс) или null
export function tokenExpiresAt() {
  if (!token) return null
  const claims = parseJwt(token)
  return claims?.exp ? claims.exp * 1000 : null
}

export function logout() {
  invalidateSession()
  store.authError = ''
}

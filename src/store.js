import { reactive, watch } from 'vue'

let saved = {}
try {
  saved = JSON.parse(localStorage.getItem('dbt-settings') || '{}')
} catch {
  localStorage.removeItem('dbt-settings')
}

// Глобальное состояние подключения (без Pinia — приложению хватает одного стора)
export const store = reactive({
  orgUrl: saved.orgUrl || '',
  account: null,
  connected: false,
  authError: '',
  entities: [],
})

watch(
  () => store.orgUrl,
  (orgUrl) => {
    try {
      localStorage.setItem('dbt-settings', JSON.stringify({ orgUrl }))
    } catch {}
  }
)

export function apiBase() {
  return store.orgUrl.replace(/\/+$/, '') + '/api/data/v9.2/'
}

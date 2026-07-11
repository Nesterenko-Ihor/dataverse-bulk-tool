import { store } from '../store.js'

// Журнал выполненных операций: хранится в localStorage по организации.
// Записи содержат сводку и (если возможно) данные для отката.
const KEY = () => 'dbt-oplog::' + store.orgUrl.trim().replace(/\/+$/, '').toLowerCase()

export function readLog() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY()) || '[]')
    return Array.isArray(value) ? value : []
  } catch {
    return []
  }
}

function write(list) {
  let s = JSON.stringify(list)
  // страховка от переполнения localStorage: не больше 100 записей и ~4 МБ
  while ((s.length > 4_000_000 || list.length > 100) && list.length) {
    list.pop()
    s = JSON.stringify(list)
  }
  try {
    localStorage.setItem(KEY(), s)
  } catch {
    // не влезло — срезаем ещё
    if (list.length) {
      list.pop()
      write(list)
    }
  }
}

// entry: { type, entity, entityLabel, count, ok, fail, summary, undoable, undo }
export function logOperation(entry) {
  const full = {
    id: crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    at: new Date().toISOString(),
    user: store.account?.username || '',
    ...entry,
  }
  // слишком тяжёлый снимок для отката — журналируем без него
  if (JSON.stringify(full).length > 1_500_000) {
    delete full.undo
    full.undoable = false
    full.undoDropped = true
  }
  const list = readLog()
  list.unshift(full)
  write(list)
  return full.id
}

export function markRolledBack(id) {
  const list = readLog()
  const e = list.find((x) => x.id === id)
  if (e) {
    e.rolledBack = true
    write(list)
  }
}

export function clearLog() {
  localStorage.removeItem(KEY())
}

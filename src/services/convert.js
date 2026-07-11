import { entityByLogicalName } from './metadata.js'

const GUID_RE = /^\{?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\}?$/i

export function isGuid(v) {
  return typeof v === 'string' && GUID_RE.test(v.trim())
}

export function cleanGuid(v) {
  return String(v).trim().replace(/[{}]/g, '').toLowerCase()
}

function toNumber(raw) {
  if (typeof raw === 'number') return raw
  const n = Number(String(raw).replace(/\s/g, '').replace(',', '.'))
  if (!Number.isFinite(n)) throw new Error(`не число: «${raw}»`)
  return n
}

function lookupBindKey(attr, target) {
  return (attr.targets?.length || 0) > 1
    ? `${attr.logicalName}_${target}@odata.bind`
    : `${attr.logicalName}@odata.bind`
}

function toDate(raw) {
  const d = raw instanceof Date ? raw : new Date(raw)
  if (Number.isNaN(d.getTime())) throw new Error(`не дата: «${raw}»`)
  // если время нулевое — отправляем только дату (подходит и для DateOnly-полей)
  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) {
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  }
  return d.toISOString()
}

const TRUE_WORDS = ['true', '1', 'да', 'yes', 'истина']
const FALSE_WORDS = ['false', '0', 'нет', 'no', 'ложь']

// Преобразует значение ячейки Excel в значение поля Web API по типу атрибута.
// Возвращает { key, value } — key может отличаться от logicalName (лукапы → @odata.bind)
// lookupMap (опционально): Map "target|имя" -> { id } | { error } для лукапов по имени
export function convertValue(raw, attr, lookupMap) {
  const name = attr.logicalName
  if (raw === null || raw === undefined || raw === '') {
    if (['Lookup', 'Customer', 'Owner'].includes(attr.type)) {
      const targets = attr.targets || []
      if (!targets.length) throw new Error(`у поля ${name} нет целевой сущности`)
      return { entries: targets.map((target) => [lookupBindKey(attr, target), null]) }
    }
    return { key: name, value: null }
  }

  switch (attr.type) {
    case 'String':
    case 'Memo':
      return { key: name, value: String(raw) }
    case 'Integer':
      return { key: name, value: Math.trunc(toNumber(raw)) }
    case 'BigInt': {
      const value = toNumber(raw)
      if (!Number.isSafeInteger(value)) throw new Error(`целое число вне безопасного диапазона: «${raw}»`)
      return { key: name, value }
    }
    case 'Decimal':
    case 'Double':
    case 'Money':
      return { key: name, value: toNumber(raw) }
    case 'DateTime':
      return { key: name, value: toDate(raw) }
    case 'Boolean': {
      if (typeof raw === 'boolean') return { key: name, value: raw }
      const s = String(raw).trim().toLowerCase()
      if (TRUE_WORDS.includes(s)) return { key: name, value: true }
      if (FALSE_WORDS.includes(s)) return { key: name, value: false }
      const opt = attr.options?.find((o) => o.label.toLowerCase() === s)
      if (opt) return { key: name, value: opt.value }
      throw new Error(`не логическое значение: «${raw}»`)
    }
    case 'Picklist':
    case 'State':
    case 'Status': {
      if (typeof raw === 'number') return { key: name, value: raw }
      const s = String(raw).trim()
      if (/^-?\d+$/.test(s)) return { key: name, value: parseInt(s) }
      const opt = attr.options?.find((o) => o.label.toLowerCase() === s.toLowerCase())
      if (opt) return { key: name, value: opt.value }
      throw new Error(`значение «${raw}» не найдено среди вариантов списка`)
    }
    case 'MultiSelectPicklist': {
      const values = Array.isArray(raw) ? raw : String(raw).split(/[,;]/)
      const parsed = values
        .map((x) => String(x).trim())
        .filter(Boolean)
        .map((x) => {
          if (/^-?\d+$/.test(x)) return parseInt(x)
          const option = attr.options?.find((o) => o.label.toLowerCase() === x.toLowerCase())
          if (!option) throw new Error(`вариант «${x}» не найден среди значений поля`)
          return option.value
        })
      if (parsed.length > 150) throw new Error('можно выбрать не больше 150 вариантов')
      return { key: name, value: parsed.join(',') }
    }
    case 'Lookup':
    case 'Customer':
    case 'Owner': {
      let target = attr.targets?.[0]
      if (!target) throw new Error(`у поля ${name} нет целевой сущности`)
      // объект { id, target } приходит из лукап-пикера — цель выбрана пользователем
      if (raw && typeof raw === 'object' && raw.id) {
        if (raw.target && !attr.targets.includes(raw.target)) throw new Error(`сущность ${raw.target} недоступна для поля ${name}`)
        target = raw.target || target
        raw = raw.id
      }
      // альтернативный ключ: «attr=значение» или «attr1=v1,attr2=v2» —
      // биндим без поиска, Dataverse разрешит ключ сам
      if (typeof raw === 'string' && /^[a-z_][a-z0-9_]*\s*=/i.test(raw.trim())) {
        const entity = entityByLogicalName(target)
        if (!entity) throw new Error(`неизвестная сущность ${target}`)
        const keys = raw
          .split(',')
          .map((pair) => {
            const i = pair.indexOf('=')
            if (i < 1) throw new Error(`неверный альтернативный ключ: «${raw}»`)
            const k = pair.slice(0, i).trim()
            const v = pair.slice(i + 1).trim()
            if (!/^[a-z_][a-z0-9_]*$/i.test(k)) throw new Error(`неверное поле альтернативного ключа: «${k}»`)
            if (!v) throw new Error(`пустое значение альтернативного ключа: «${k}»`)
            const lit = /^-?\d+(\.\d+)?$/.test(v) ? v : `'${v.replace(/'/g, "''")}'`
            return `${k}=${lit}`
          })
          .join(',')
        return { key: lookupBindKey(attr, target), value: `/${entity.entitySet}(${keys})` }
      }
      if (!isGuid(raw)) {
        const hit = lookupMap?.get(`${target}|${String(raw).trim().toLowerCase()}`)
        if (!hit) throw new Error(`для лукапа нужен GUID или имя записи, получено «${raw}»`)
        if (hit.error) throw new Error(hit.error)
        raw = hit.id
      }
      const entity = entityByLogicalName(target)
      if (!entity) throw new Error(`неизвестная сущность ${target}`)
      // для полилукапов (Customer/Owner) уточняем цель в имени свойства
      return { key: lookupBindKey(attr, target), value: `/${entity.entitySet}(${cleanGuid(raw)})` }
    }
    case 'Uniqueidentifier':
      if (!isGuid(raw)) throw new Error(`не GUID: «${raw}»`)
      return { key: name, value: cleanGuid(raw) }
    default:
      return { key: name, value: raw }
  }
}

// Строит payload записи из строки Excel по маппингу.
// mappings: [{ columnIndex, attr }], row: массив значений
// Возвращает { payload, errors: [{column, message}] }
export function buildPayload(row, mappings, lookupMap) {
  const payload = {}
  const errors = []
  for (const m of mappings) {
    if (!m.attr) continue
    try {
      const converted = convertValue(row[m.columnIndex], m.attr, lookupMap)
      if (converted.entries) for (const [key, value] of converted.entries) payload[key] = value
      else payload[converted.key] = converted.value
    } catch (e) {
      errors.push({ column: m.attr.logicalName, message: e.message })
    }
  }
  return { payload, errors }
}

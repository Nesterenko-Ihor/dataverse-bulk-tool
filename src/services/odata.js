import { isGuid, cleanGuid } from './convert.js'

// Категория атрибута для подбора операторов и контрола значения
export function attrKind(attr) {
  switch (attr.type) {
    case 'Integer':
    case 'BigInt':
    case 'Decimal':
    case 'Double':
    case 'Money':
      return 'number'
    case 'DateTime':
      return 'date'
    case 'Boolean':
      return 'bool'
    case 'Picklist':
    case 'State':
    case 'Status':
      return 'picklist'
    case 'MultiSelectPicklist':
      return 'multiselect'
    case 'Lookup':
    case 'Customer':
    case 'Owner':
      return 'lookup'
    case 'Uniqueidentifier':
      return 'guid'
    default:
      return 'string'
  }
}

export const OPERATORS = {
  string: [
    { id: 'contains', label: 'содержит' },
    { id: 'notcontains', label: 'не содержит' },
    { id: 'eq', label: 'равно' },
    { id: 'ne', label: 'не равно' },
    { id: 'startswith', label: 'начинается с' },
    { id: 'endswith', label: 'заканчивается на' },
    { id: 'notnull', label: 'заполнено' },
    { id: 'null', label: 'не заполнено' },
  ],
  number: [
    { id: 'eq', label: 'равно' },
    { id: 'ne', label: 'не равно' },
    { id: 'gt', label: 'больше' },
    { id: 'ge', label: 'больше или равно' },
    { id: 'lt', label: 'меньше' },
    { id: 'le', label: 'меньше или равно' },
    { id: 'notnull', label: 'заполнено' },
    { id: 'null', label: 'не заполнено' },
  ],
  date: [
    { id: 'ge', label: 'не раньше' },
    { id: 'le', label: 'не позже' },
    { id: 'gt', label: 'позже' },
    { id: 'lt', label: 'раньше' },
    { id: 'notnull', label: 'заполнено' },
    { id: 'null', label: 'не заполнено' },
  ],
  bool: [{ id: 'eq', label: 'равно' }],
  picklist: [
    { id: 'eq', label: 'равно' },
    { id: 'ne', label: 'не равно' },
    { id: 'notnull', label: 'заполнено' },
    { id: 'null', label: 'не заполнено' },
  ],
  multiselect: [
    { id: 'containvalues', label: 'содержит варианты' },
    { id: 'notcontainvalues', label: 'не содержит варианты' },
    { id: 'eq', label: 'равно' },
    { id: 'ne', label: 'не равно' },
    { id: 'notnull', label: 'заполнено' },
    { id: 'null', label: 'не заполнено' },
  ],
  lookup: [
    { id: 'eq', label: 'равно' },
    { id: 'ne', label: 'не равно' },
    { id: 'notnull', label: 'заполнено' },
    { id: 'null', label: 'не заполнено' },
  ],
  guid: [
    { id: 'eq', label: 'равно' },
    { id: 'ne', label: 'не равно' },
    { id: 'notnull', label: 'заполнено' },
    { id: 'null', label: 'не заполнено' },
  ],
}

export function needsValue(op) {
  return op !== 'null' && op !== 'notnull'
}

// Имя поля в OData: лукапы фильтруются/выбираются через _x_value
export function fieldName(attr) {
  return attrKind(attr) === 'lookup' ? `_${attr.logicalName}_value` : attr.logicalName
}

function esc(s) {
  return String(s).replace(/'/g, "''")
}

// Одно условие фильтра → фрагмент OData.
// row.rel = { nav, kind } — условие по полю связанной сущности:
// N:1 → nav/field op value; коллекции (1:N, N:N) → nav/any(o: o/field op value)
export function buildClause(row, attr, lookupMap) {
  const rel = row.rel || null
  const inCollection = rel && rel.kind === 'collection'
  const f = (inCollection ? 'o/' : rel ? rel.nav + '/' : '') + fieldName(attr)
  const kind = attrKind(attr)
  const op = row.op
  if (!OPERATORS[kind]?.some((item) => item.id === op)) throw new Error(`оператор «${op}» не поддерживается полем «${attr.displayName}»`)

  let clause
  if (op === 'null') clause = `${f} eq null`
  else if (op === 'notnull') clause = `${f} ne null`
  else {
    const v = row.value
    if (v === '' || v === null || v === undefined)
      throw new Error(`укажите значение для «${attr.displayName}»`)

    switch (kind) {
      case 'string': {
        const lit = `'${esc(v)}'`
        if (op === 'contains') clause = `contains(${f},${lit})`
        else if (op === 'notcontains') clause = `not contains(${f},${lit})`
        else if (op === 'startswith') clause = `startswith(${f},${lit})`
        else if (op === 'endswith') clause = `endswith(${f},${lit})`
        else clause = `${f} ${op} ${lit}`
        break
      }
      case 'number': {
        let source = String(v).replace(/\s/g, '').replace(',', '.')
        if (!/^-?(?:\d+\.?\d*|\.\d+)$/.test(source)) throw new Error(`не число в фильтре «${attr.displayName}»`)
		source = source.replace(/^(-?)\./, '$10.').replace(/\.$/, '.0')
		clause = `${f} ${op} ${source}`
        break
      }
      case 'date': {
		const value = String(v)
		if (!/^\d{4}-\d{2}-\d{2}(?:T[\d:.+-]+Z?)?$/.test(value) || Number.isNaN(Date.parse(value))) throw new Error(`неверная дата в фильтре «${attr.displayName}»`)
        clause = `${f} ${op} ${v}`
        break
	  }
      case 'bool':
        clause = `${f} eq ${v === true || v === 'true'}`
        break
      case 'picklist':
        if (!/^-?\d+$/.test(String(v))) throw new Error(`неверный вариант в фильтре «${attr.displayName}»`)
        clause = `${f} ${op} ${parseInt(v)}`
        break
      case 'multiselect': {
        const values = String(v)
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
          .map((x) => {
            if (/^-?\d+$/.test(x)) return x
            const option = attr.options?.find((o) => o.label.toLowerCase() === x.toLowerCase())
            if (!option) throw new Error(`вариант «${x}» не найден (${attr.displayName})`)
            return String(option.value)
          })
        if (!values.length) throw new Error(`укажите варианты для «${attr.displayName}»`)
        if (op === 'containvalues' || op === 'notcontainvalues') {
          const fn = op === 'containvalues' ? 'ContainValues' : 'DoesNotContainValues'
          clause = `Microsoft.Dynamics.CRM.${fn}(PropertyName='${f}',PropertyValues=[${values.map((x) => `'${x}'`).join(',')}])`
        } else clause = `${f} ${op} '${values.join(',')}'`
        break
      }
      case 'guid':
      case 'lookup': {
        // объект { id } приходит из лукап-пикера
        let g = v && typeof v === 'object' && v.id ? v.id : String(v).trim()
        if (!isGuid(g)) {
          const target = attr.targets?.[0]
          const hit = lookupMap?.get(`${target}|${g.toLowerCase()}`)
          if (!hit) throw new Error(`не найден GUID для «${v}» (${attr.displayName})`)
          if (hit.error) throw new Error(hit.error)
          g = hit.id
        }
        clause = `${f} ${op} ${cleanGuid(g)}`
        break
      }
    }
  }
  return inCollection ? `${rel.nav}/any(o: ${clause})` : clause
}

// эффективный атрибут условия: поле связи или поле самой сущности
function rowAttr(row, attrByName) {
  return row.relAttr || attrByName[row.attrName]
}

// строка участвует в фильтре, когда поле выбрано полностью
function rowReady(row, attrByName) {
  return row.attrName && rowAttr(row, attrByName)
}

// Полный $filter из модели конструктора
export function buildFilter(query, attrByName, lookupMap) {
  const parts = []
  const groupsLogic = query.groupsLogic === 'or' ? 'or' : 'and'
  for (const g of query.groups) {
    const logic = g.logic === 'or' ? 'or' : 'and'
    const clauses = g.rows
      .filter((r) => rowReady(r, attrByName))
      .map((r) => buildClause(r, rowAttr(r, attrByName), lookupMap))
    if (!clauses.length) continue
    parts.push(clauses.length > 1 ? '(' + clauses.join(` ${logic} `) + ')' : clauses[0])
  }
  return parts.join(` ${groupsLogic} `)
}

// Текстовые значения лукапов в фильтре, требующие разрешения по имени
export function collectFilterLookupNeeds(query, attrByName) {
  const needs = {}
  for (const g of query.groups) {
    for (const r of g.rows) {
      if (!rowReady(r, attrByName) || !needsValue(r.op)) continue
      const attr = rowAttr(r, attrByName)
      if (attrKind(attr) !== 'lookup') continue
      if (r.value && typeof r.value === 'object') continue // пикер уже дал GUID
      const v = String(r.value ?? '').trim()
      if (!v || isGuid(v)) continue
      const target = attr.targets?.[0]
      if (target) (needs[target] = needs[target] || new Set()).add(v)
    }
  }
  return needs
}

import { api } from './api.js'
import { entityByLogicalName } from './metadata.js'

// Разрешает текстовые значения лукапов в GUID по основному полю целевой сущности.
// needs: { targetLogicalName: Set<string> }
// Возвращает Map "target|имя в нижнем регистре" -> { id } или { error }
export async function resolveLookupNames(needs) {
  const map = new Map()
  for (const [target, names] of Object.entries(needs)) {
    const entity = entityByLogicalName(target)
    const list = [...names]
    if (!entity?.primaryName) {
      for (const n of list)
        map.set(`${target}|${n.toLowerCase()}`, { error: `у сущности ${target} нет основного поля` })
      continue
    }
    for (let i = 0; i < list.length; i += 20) {
      const chunk = list.slice(i, i + 20)
      const filter = chunk
        .map((n) => `${entity.primaryName} eq '${n.replace(/'/g, "''")}'`)
        .join(' or ')
      let found = []
      try {
        const res = await api(
          `${entity.entitySet}?$select=${entity.primaryId},${entity.primaryName}&$filter=${encodeURIComponent(filter)}`
        )
        found = res.value
      } catch (e) {
        for (const n of chunk)
          map.set(`${target}|${n.toLowerCase()}`, { error: `поиск не удался: ${e.message}` })
        continue
      }
      // группируем найденное по имени, чтобы поймать дубликаты
      const byName = {}
      for (const r of found) {
        const k = String(r[entity.primaryName] ?? '').toLowerCase()
        ;(byName[k] = byName[k] || []).push(r[entity.primaryId])
      }
      for (const n of chunk) {
        const k = n.toLowerCase()
        const ids = byName[k] || []
        if (ids.length === 1) map.set(`${target}|${k}`, { id: ids[0] })
        else if (ids.length === 0)
          map.set(`${target}|${k}`, { error: `«${n}» не найдено в ${entity.displayName}` })
        else
          map.set(`${target}|${k}`, {
            error: `«${n}» неоднозначно: найдено ${ids.length} записей в ${entity.displayName}`,
          })
      }
    }
  }
  return map
}

// Собирает по строкам все текстовые (не GUID) значения лукапов для разрешения
export function collectLookupNeeds(rows, mappings, isGuidFn) {
  const needs = {}
  for (const m of mappings) {
    if (!m.attr || !['Lookup', 'Customer', 'Owner'].includes(m.attr.type)) continue
    const target = m.attr.targets?.[0]
    if (!target) continue
    for (const row of rows) {
      const raw = row[m.columnIndex]
      if (raw === null || raw === undefined || raw === '') continue
      if (isGuidFn(raw)) continue
      if (typeof raw === 'string' && /^[a-z_][a-z0-9_]*\s*=/i.test(raw.trim())) continue
      ;(needs[target] = needs[target] || new Set()).add(String(raw).trim())
    }
  }
  return needs
}

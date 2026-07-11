import { api } from './api.js'
import { store } from '../store.js'
import { t } from '../i18n.js'

function label(displayName, fallback) {
  return displayName?.UserLocalizedLabel?.Label || fallback
}

const cacheKey = (logicalName) => `${store.orgUrl.replace(/\/+$/, '').toLowerCase()}|${logicalName}`

export async function loadEntities() {
  if (store.entities.length) return store.entities
  const data = await api(
    'EntityDefinitions?$select=LogicalName,DisplayName,EntitySetName,PrimaryIdAttribute,PrimaryNameAttribute,IsOptimisticConcurrencyEnabled,TableType&$filter=IsPrivate eq false'
  )
  store.entities = data.value
    .filter((e) => e.EntitySetName)
    .map((e) => ({
      logicalName: e.LogicalName,
      entitySet: e.EntitySetName,
      displayName: label(e.DisplayName, e.LogicalName),
      primaryId: e.PrimaryIdAttribute,
      primaryName: e.PrimaryNameAttribute,
      optimisticConcurrency: e.IsOptimisticConcurrencyEnabled,
      tableType: e.TableType || 'Standard',
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
  return store.entities
}

const attrCache = {}

// Атрибуты сущности + опции пиклистов + цели лукапов
export async function loadAttributes(logicalName) {
  const key = cacheKey(logicalName)
  if (attrCache[key]) return attrCache[key]
  const base = `EntityDefinitions(LogicalName='${logicalName}')`
  const [attrs, picklists, multiPicklists, states, statuses, lookups, booleans] = await Promise.all([
    api(
      `${base}/Attributes?$select=LogicalName,AttributeType,AttributeTypeName,AttributeOf,DisplayName,IsValidForRead,IsValidForCreate,IsValidForUpdate,RequiredLevel`
    ),
    api(
      `${base}/Attributes/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`
    ).catch(() => ({ value: [] })),
    api(
      `${base}/Attributes/Microsoft.Dynamics.CRM.MultiSelectPicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`
    ).catch(() => ({ value: [] })),
    api(
      `${base}/Attributes/Microsoft.Dynamics.CRM.StateAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`
    ).catch(() => ({ value: [] })),
    api(
      `${base}/Attributes/Microsoft.Dynamics.CRM.StatusAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`
    ).catch(() => ({ value: [] })),
    api(
      `${base}/Attributes/Microsoft.Dynamics.CRM.LookupAttributeMetadata?$select=LogicalName,Targets`
    ).catch(() => ({ value: [] })),
    api(
      `${base}/Attributes/Microsoft.Dynamics.CRM.BooleanAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=TrueOption,FalseOption)`
    ).catch(() => ({ value: [] })),
  ])

  const options = {}
  for (const p of [...picklists.value, ...multiPicklists.value, ...states.value, ...statuses.value])
    options[p.LogicalName] = (p.OptionSet?.Options || []).map((o) => ({
      value: o.Value,
      label: o.Label?.UserLocalizedLabel?.Label || String(o.Value),
    }))
  for (const b of booleans.value) {
    options[b.LogicalName] = [
      { value: true, label: b.OptionSet?.TrueOption?.Label?.UserLocalizedLabel?.Label || t('yes') },
      { value: false, label: b.OptionSet?.FalseOption?.Label?.UserLocalizedLabel?.Label || t('no') },
    ]
  }
  const targets = {}
  for (const l of lookups.value) targets[l.LogicalName] = l.Targets || []

  const specialKind = (a) =>
    a.AttributeTypeName?.Value === 'FileType'
      ? 'File'
      : a.AttributeTypeName?.Value === 'ImageType'
        ? 'Image'
        : a.AttributeTypeName?.Value === 'MultiSelectPicklistType'
          ? 'MultiSelectPicklist'
          : null

  const result = attrs.value
    // поля-спутники (accountidname, *_yominame, *codename и т.п.) имеют AttributeOf
    // и не существуют как свойства Web API — их нельзя предлагать в $select;
    // прочие Virtual тоже не запрашиваются, кроме File/Image/MultiSelect
    .filter((a) => !a.AttributeOf && (a.AttributeType !== 'Virtual' || specialKind(a)))
    .filter((a) => a.IsValidForRead || a.IsValidForCreate || a.IsValidForUpdate || specialKind(a))
    .map((a) => ({
      logicalName: a.LogicalName,
      type: specialKind(a) || a.AttributeType,
      displayName: label(a.DisplayName, a.LogicalName),
      required: ['ApplicationRequired', 'SystemRequired'].includes(a.RequiredLevel?.Value),
      canRead: Boolean(a.IsValidForRead),
      canCreate: Boolean(a.IsValidForCreate),
      canUpdate: Boolean(a.IsValidForUpdate),
      options: options[a.LogicalName] || null,
      targets: targets[a.LogicalName] || null,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
  attrCache[key] = result
  return result
}

const m2mCache = {}

// Связи многие-ко-многим сущности (для Associate/Disassociate)
export async function loadManyToMany(logicalName) {
  const key = cacheKey(logicalName)
  if (m2mCache[key]) return m2mCache[key]
  const res = await api(
    `EntityDefinitions(LogicalName='${logicalName}')/ManyToManyRelationships?$select=SchemaName,Entity1LogicalName,Entity2LogicalName,Entity1NavigationPropertyName,Entity2NavigationPropertyName`
  )
  m2mCache[key] = res.value
  return res.value
}

const relCache = {}

// Все связи сущности для $expand: N:1 (лукапы), 1:N (дочерние), N:N
export async function loadRelationships(logicalName) {
  const key = cacheKey(logicalName)
  if (relCache[key]) return relCache[key]
  const base = `EntityDefinitions(LogicalName='${logicalName}')`
  const [m1, o1, mm] = await Promise.all([
    api(
      `${base}/ManyToOneRelationships?$select=SchemaName,ReferencedEntity,ReferencingAttribute,ReferencingEntityNavigationPropertyName`
    ).catch(() => ({ value: [] })),
    api(
      `${base}/OneToManyRelationships?$select=SchemaName,ReferencingEntity,ReferencingAttribute,ReferencedEntityNavigationPropertyName`
    ).catch(() => ({ value: [] })),
    loadManyToMany(logicalName).catch(() => []),
  ])
  const result = {
    manyToOne: m1.value
      .filter((r) => r.ReferencingEntityNavigationPropertyName)
      .map((r) => ({
        kind: 'single',
        nav: r.ReferencingEntityNavigationPropertyName,
        target: r.ReferencedEntity,
        schema: r.SchemaName,
      })),
    oneToMany: o1.value
      .filter((r) => r.ReferencedEntityNavigationPropertyName)
      .map((r) => ({
        kind: 'collection',
        nav: r.ReferencedEntityNavigationPropertyName,
        target: r.ReferencingEntity,
        schema: r.SchemaName,
      })),
    manyToMany: mm.map((r) => {
      const isE1 = r.Entity1LogicalName === logicalName
      return {
        kind: 'collection',
        nav: isE1 ? r.Entity1NavigationPropertyName : r.Entity2NavigationPropertyName,
        target: isE1 ? r.Entity2LogicalName : r.Entity1LogicalName,
        schema: r.SchemaName,
      }
    }),
  }
  relCache[key] = result
  return result
}

const viewCache = {}

// Представления сущности: системные (savedquery) и личные (userquery)
export async function loadViews(logicalName) {
  const key = cacheKey(logicalName)
  if (viewCache[key]) return viewCache[key]
  const [sys, personal] = await Promise.all([
    api(
      `savedqueries?$select=savedqueryid,name&$filter=returnedtypecode eq '${logicalName}' and querytype eq 0 and statecode eq 0&$orderby=name asc`
    ).catch(() => ({ value: [] })),
    api(
      `userqueries?$select=userqueryid,name&$filter=returnedtypecode eq '${logicalName}'&$orderby=name asc`
    ).catch(() => ({ value: [] })),
  ])
  const views = [
    ...sys.value.map((v) => ({ id: v.savedqueryid, name: v.name, kind: 'system' })),
    ...personal.value.map((v) => ({ id: v.userqueryid, name: v.name, kind: 'personal' })),
  ]
  viewCache[key] = views
  return views
}

const wfCache = {}

// Активированные классические workflow по сущности (для Execute Workflow)
export async function loadWorkflows(logicalName) {
  const key = cacheKey(logicalName)
  if (wfCache[key]) return wfCache[key]
  const res = await api(
    `workflows?$select=workflowid,name&$filter=primaryentity eq '${logicalName}' and category eq 0 and statecode eq 1 and type eq 1&$orderby=name asc`
  )
  wfCache[key] = res.value
  return res.value
}

export function entityByLogicalName(name) {
  return store.entities.find((e) => e.logicalName === name)
}

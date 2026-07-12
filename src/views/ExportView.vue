<script setup>
// Экспорт в Excel: конструктор полей и связей.
// N:1 — каждое выбранное поле связи отдельной колонкой;
// коллекции (1:N, N:N) — на выбор: в одну ячейку через «;»
// или отдельной строкой на каждую связанную запись (денормализация).
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { store } from '../store.js'
import { fetchPages } from '../services/api.js'
import {
  loadEntities,
  loadAttributes,
  loadRelationships,
  entityByLogicalName,
} from '../services/metadata.js'
import { buildFilter, collectFilterLookupNeeds, fieldName } from '../services/odata.js'
import { resolveLookupNames } from '../services/lookups.js'
import { exportRows } from '../services/excel.js'
import ComboBox from '../components/ComboBox.vue'
import QueryBuilder from '../components/QueryBuilder.vue'
import ResultsGrid from '../components/ResultsGrid.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { i18n, numberLocale, t } from '../i18n.js'

const text = computed(
  () =>
    ({
      ru: {
        subtitle: 'Соберите файл Excel из полей сущности и связанных данных.',
        profilesTitle: 'Профили экспорта',
        entity: 'Сущность',
        chooseEntity: '— выберите сущность —',
        collectionsOutput: 'Вывод коллекций (1:N, N:N)',
        joinMode: 'в одной ячейке через «;»',
        columnsMode: 'каждая связанная запись — в отдельных колонках',
        rowsMode: 'отдельной строкой: данные основной записи дублируются',
        rowsGroupedMode: 'отдельной строкой: данные основной записи один раз (группировка)',
        rowsModeHint:
          'Режимы «строками» работают с одной выбранной коллекцией — при нескольких остальные будут склеены в ячейку.',
        generate: 'Сформировать Excel', preview: 'Показать записи', found: 'Найдено:', exportTarget: 'В файл попадут записи из предпросмотра — с учётом живых фильтров и чекбоксов.',
        generating: 'Выгружаем…',
        loaded: 'загружено {count}',
        done: 'Готово: {rows} строк выгружено в файл ({records} записей выборки)',
        loadFieldsError: 'Не удалось загрузить поля: {message}',
        singleHint:
          'Поля связей N:1 выводятся отдельными колонками. Настройте состав в секции «Связанные данные».',
      },
      en: {
        subtitle: 'Build an Excel file from table fields and related data.',
        profilesTitle: 'Export profiles',
        entity: 'Table',
        chooseEntity: '— select a table —',
        collectionsOutput: 'Collections output (1:N, N:N)',
        joinMode: 'joined in one cell with “;”',
        columnsMode: 'each related record in its own columns',
        rowsMode: 'one row per related record: main record data duplicated',
        rowsGroupedMode: 'one row per related record: main record data once (grouped)',
        rowsModeHint:
          'Row modes work with a single selected collection — with several, the rest are joined into a cell.',
        generate: 'Generate Excel', preview: 'Show records', found: 'Found:', exportTarget: 'The file will contain the previewed records — respecting live filters and checkboxes.',
        generating: 'Exporting…',
        loaded: '{count} loaded',
        done: 'Done: {rows} rows exported ({records} records in the query)',
        loadFieldsError: 'Could not load fields: {message}',
        singleHint:
          'N:1 relation fields become separate columns. Configure them in the “Related data” section.',
      },
      it: {
        subtitle: 'Componi un file Excel con campi della tabella e dati correlati.',
        profilesTitle: 'Profili di esportazione',
        entity: 'Tabella',
        chooseEntity: '— seleziona una tabella —',
        collectionsOutput: 'Output delle collezioni (1:N, N:N)',
        joinMode: 'in una cella separati da “;”',
        columnsMode: 'ogni record correlato in colonne separate',
        rowsMode: 'una riga per record correlato: dati del record principale duplicati',
        rowsGroupedMode: 'una riga per record correlato: dati del record principale una sola volta (raggruppati)',
        rowsModeHint:
          'Le modalità a righe funzionano con una sola collezione selezionata — con più collezioni le altre vengono unite in una cella.',
        generate: 'Genera Excel', preview: 'Mostra record', found: 'Trovati:', exportTarget: 'Il file conterrà i record dell’anteprima — filtri live e caselle inclusi.',
        generating: 'Esportazione…',
        loaded: '{count} caricati',
        done: 'Fatto: {rows} righe esportate ({records} record della query)',
        loadFieldsError: 'Impossibile caricare i campi: {message}',
        singleHint:
          'I campi delle relazioni N:1 diventano colonne separate. Configurali nella sezione “Dati correlati”.',
      },
    })[i18n.locale]
)

const fmt = (template, params) => {
  let out = template
  for (const [k, v] of Object.entries(params)) out = out.replaceAll(`{${k}}`, v)
  return out
}

const entityName = ref('')
const attrs = ref([])
const loadingAttrs = ref(false) // грузятся метаданные выбранной сущности
const rels = ref(null)
const error = ref('')
const busy = ref(false)
const progressCount = ref(0)
const done = ref(null)
const collectionsMode = ref('join')
let entityLoadSeq = 0
const records = ref(null)
const filteredRecords = ref([])
const selectedIds = ref(new Set())
const previewCols = ref([])
const lastSig = ref('') // путь последней выборки: экспорт не перегружает те же данные
const loadingPreview = ref(false)

// ── профили экспорта: сохранение и восстановление настроек страницы ──
const profiles = ref([])
const profileId = ref('')
const profileName = ref('')
const profileMessage = ref('')
const profileDeleteOpen = ref(false)
const profileOptions = computed(() =>
  profiles.value.map((profile) => ({ value: profile.id, label: profile.name, sub: profile.entityName }))
)

function plain(value) {
  return JSON.parse(JSON.stringify(value))
}

function profileStorage() {
  try {
    const value = JSON.parse(localStorage.getItem('dbt-export-profiles') || '{}')
    return value && typeof value === 'object' ? value : {}
  } catch {
    return {}
  }
}

function profileScope() {
  return store.orgUrl.trim().toLowerCase().replace(/\/+$/, '')
}

function loadProfiles() {
  const saved = profileStorage()[profileScope()]
  profiles.value = Array.isArray(saved)
    ? saved.filter((profile) => profile?.id && profile?.name && profile?.entityName)
    : []
  if (profileId.value && !profiles.value.some((profile) => profile.id === profileId.value)) profileId.value = ''
}

function persistProfiles() {
  try {
    const storage = profileStorage()
    storage[profileScope()] = profiles.value
    localStorage.setItem('dbt-export-profiles', JSON.stringify(storage))
    return true
  } catch {
    profileMessage.value = { ru: 'Не удалось сохранить профиль в браузере', en: 'Could not save the profile in this browser', it: 'Impossibile salvare il profilo nel browser' }[i18n.locale]
    return false
  }
}

function profileSnapshot(name, id) {
  return {
    id,
    name,
    updatedAt: new Date().toISOString(),
    entityName: entityName.value,
    query: plain(query),
    collectionsMode: collectionsMode.value,
  }
}

function saveProfile() {
  profileMessage.value = ''
  const name = profileName.value.trim()
  if (!entityName.value) return (profileMessage.value = t('profileEntityRequired'))
  if (!name) return (profileMessage.value = t('profileNameRequired'))
  const selected = profiles.value.find((profile) => profile.id === profileId.value)
  const sameName = profiles.value.find((profile) => profile.name.toLowerCase() === name.toLowerCase())
  const existing = selected || sameName
  const id = existing?.id || (crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`)
  const snapshot = profileSnapshot(name, id)
  const index = profiles.value.findIndex((profile) => profile.id === id)
  if (index === -1) profiles.value.push(snapshot)
  else profiles.value[index] = snapshot
  profiles.value.sort((a, b) => a.name.localeCompare(b.name, i18n.locale))
  profileId.value = id
  profileName.value = name
  if (persistProfiles()) profileMessage.value = t('profileSaved', { name })
}

async function applyProfile() {
  const profile = profiles.value.find((item) => item.id === profileId.value)
  if (!profile) return
  profileMessage.value = ''
  if (!entityByLogicalName(profile.entityName)) return (profileMessage.value = t('profileEntityRequired'))
  entityName.value = profile.entityName
  await onEntityChange()
  if (!attrs.value.length) return (profileMessage.value = error.value)
  query.groupsLogic = profile.query?.groupsLogic || 'and'
  query.groups = plain(profile.query?.groups || [])
  query.columns = plain(profile.query?.columns || [])
  query.expands = plain(profile.query?.expands || [])
  query.orderBy = profile.query?.orderBy || ''
  query.orderDir = profile.query?.orderDir || 'asc'
  query.top = profile.query?.top || ''
  collectionsMode.value = profile.collectionsMode || 'join'
  // профиль применён — сразу показываем записи, иначе восстановленная выборка не видна
  await preview()
  if (error.value) return (profileMessage.value = error.value)
  profileName.value = profile.name
  profileMessage.value = t('profileApplied', { name: profile.name })
}

function deleteProfile() {
  if (!profileId.value) return
  profiles.value = profiles.value.filter((profile) => profile.id !== profileId.value)
  profileId.value = ''
  profileName.value = ''
  profileDeleteOpen.value = false
  if (persistProfiles()) profileMessage.value = t('profileDeleted')
}

function selectProfile(id) {
  profileId.value = id
  profileName.value = profiles.value.find((profile) => profile.id === id)?.name || ''
}

onMounted(loadProfiles)
watch(() => store.orgUrl, loadProfiles)

const query = reactive({
  groupsLogic: 'and',
  groups: [],
  columns: [],
  expands: [],
  orderBy: '',
  orderDir: 'asc',
  top: '',
})

const entity = computed(() => entityByLogicalName(entityName.value))
const attrByName = computed(() => Object.fromEntries(attrs.value.map((a) => [a.logicalName, a])))
const entityOptions = computed(() =>
  store.entities.map((e) => ({ value: e.logicalName, label: e.displayName, sub: e.logicalName }))
)

const collectionRels = computed(() =>
  query.expands.filter((x) => x.kind === 'collection' && x.fields.length)
)
const hasCollections = computed(() => collectionRels.value.length > 0)
const target = computed(() => {
  const base = filteredRecords.value
  if (!selectedIds.value.size) return base
  const idField = entity.value?.primaryId
  return base.filter((r) => selectedIds.value.has(r[idField]))
})

const rowsModeEffective = computed(
  () =>
    (collectionsMode.value === 'rows' || collectionsMode.value === 'rowsGrouped') &&
    collectionRels.value.length === 1
)

if (store.connected) loadEntities().catch((e) => (error.value = fmt(text.value.loadFieldsError, { message: e.message })))

async function onEntityChange() {
	const name = entityName.value
	const seq = ++entityLoadSeq
	attrs.value = []
  error.value = ''
  done.value = null
  rels.value = null
	if (!name) {
		attrs.value = []
		return
	}
  loadingAttrs.value = true
  try {
	const loaded = await loadAttributes(name)
	if (seq !== entityLoadSeq) return
	attrs.value = loaded
  } catch (e) {
	if (seq !== entityLoadSeq) return
    error.value = fmt(text.value.loadFieldsError, { message: e.message })
    attrs.value = []
    return
  } finally {
    if (seq === entityLoadSeq) loadingAttrs.value = false
  }
  records.value = null
  filteredRecords.value = []
  selectedIds.value = new Set()
  lastSig.value = ''
  query.groups = []
  query.groupsLogic = 'and'
  query.columns = entity.value?.primaryName ? [entity.value.primaryName] : []
  query.expands = []
  query.orderBy = ''
  query.orderDir = 'asc'
  query.top = ''
	loadRelationships(name)
	.then((r) => {
		if (seq === entityLoadSeq) rels.value = r
	})
    .catch(() => {})
}

function relFieldValue(rec, f) {
  return rec?.[f.select + '@OData.Community.Display.V1.FormattedValue'] ?? rec?.[f.select] ?? ''
}

// строит строки файла: N:1 — колонки на поле; коллекции — join или денормализация
function buildFileRows(rows) {
  const e = entity.value
  const colDefs = (query.columns.length ? query.columns : [e.primaryName].filter(Boolean)).map(
    (c) => {
      const a = attrByName.value[c] || { logicalName: c, type: 'String', displayName: c }
      return { key: fieldName(a), label: a.displayName }
    }
  )
  const singles = query.expands.filter((x) => x.kind === 'single' && x.fields.length)
  const collections = collectionRels.value
  const mode = collectionsMode.value
  const denorm = rowsModeEffective.value

  // режим «в отдельных колонках»: ширина блока — по записи с наибольшим числом связанных
  const maxN = {}
  if (mode === 'columns') {
    for (const c of collections) {
      let m = 1
      for (const r of rows) m = Math.max(m, (r[c.nav] || []).length)
      maxN[c.nav] = m
    }
  }

  const out = []
  for (const r of rows) {
    const base = {}
    for (const c of colDefs)
      base[c.label] = r[c.key + '@OData.Community.Display.V1.FormattedValue'] ?? r[c.key] ?? ''
    for (const s of singles) {
      const rec = r[s.nav]
      for (const f of s.fields) base[`${s.label} · ${f.label}`] = relFieldValue(rec, f)
    }
    if (denorm) {
      const c0 = collections[0]
      const arr = r[c0.nav] || []
      if (!arr.length) {
        const empty = { ...base }
        for (const f of c0.fields) empty[`${c0.label} · ${f.label}`] = ''
        out.push(empty)
      } else {
        arr.forEach((rec, idx) => {
          const row = {}
          // группировка: данные основной записи только в первой строке блока
          const withBase = idx === 0 || mode === 'rows'
          for (const k of Object.keys(base)) row[k] = withBase ? base[k] : ''
          for (const f of c0.fields) row[`${c0.label} · ${f.label}`] = relFieldValue(rec, f)
          out.push(row)
        })
      }
    } else if (mode === 'columns' && collections.length) {
      for (const c of collections) {
        const arr = r[c.nav] || []
        for (let i = 0; i < maxN[c.nav]; i++)
          for (const f of c.fields)
            base[`${c.label} ${i + 1} · ${f.label}`] = arr[i] ? relFieldValue(arr[i], f) : ''
      }
      out.push(base)
    } else {
      for (const c of collections) {
        const arr = r[c.nav] || []
        for (const f of c.fields)
          base[`${c.label} · ${f.label}`] = arr
            .map((rec) => relFieldValue(rec, f))
            .filter((v) => v !== '' && v !== null && v !== undefined)
            .join('; ')
      }
      out.push(base)
    }
  }
  return out
}

// собирает исполняемый путь выборки (с разрешением лукапов в фильтре)
async function buildPath() {
  const e = entity.value
  if (!e) throw new Error(text.value.chooseEntity.replace(/[—]/g, '').trim())
  const needs = collectFilterLookupNeeds(query, attrByName.value)
  const lookupMap = Object.keys(needs).length ? await resolveLookupNames(needs) : null
  const filter = buildFilter(query, attrByName.value, lookupMap)

  const cols = query.columns.length ? query.columns : [e.primaryName].filter(Boolean)
  const select = [
    ...new Set([
      e.primaryId,
      ...cols.map((c) => fieldName(attrByName.value[c] || { logicalName: c, type: 'String' })),
    ]),
  ]
  let path = `${e.entitySet}?$select=${select.join(',')}`
  const ex = query.expands
    .filter((x) => x.fields.length)
    .map((x) => {
      const te = entityByLogicalName(x.target)
      const sel = [...new Set([te?.primaryId, ...x.fields.map((f) => f.select)].filter(Boolean))]
      return `${x.nav}($select=${sel.join(',')})`
    })
    .join(',')
  if (ex) path += `&$expand=${encodeURIComponent(ex)}`
  if (filter) path += `&$filter=${encodeURIComponent(filter)}`
  if (query.orderBy && attrByName.value[query.orderBy])
    path += `&$orderby=${fieldName(attrByName.value[query.orderBy])} ${query.orderDir}`
  const top = parseInt(query.top)
  if (!Number.isNaN(top) && top > 0) path += `&$top=${top}`
  return { path, top: Number.isNaN(top) || top <= 0 ? Infinity : top }
}

// единственное место загрузки данных — и для предпросмотра, и для экспорта
async function runFetch() {
  const e = entity.value
  const { path, top } = await buildPath()
  progressCount.value = 0
  const page = await fetchPages(path, {
    maxRecords: top,
    annotations: true,
    onPage: (n) => (progressCount.value = n),
  })
  records.value = page.rows
  filteredRecords.value = page.rows
  selectedIds.value = new Set()
  lastSig.value = path
  const cols = query.columns.length ? query.columns : [e.primaryName].filter(Boolean)
  previewCols.value = [
    ...cols.map((c) => {
      const a = attrByName.value[c] || { logicalName: c, type: 'String', displayName: c }
      return { key: fieldName(a), label: a.displayName }
    }),
    ...query.expands
      .filter((x) => x.fields.length)
      .map((x) => ({ key: '__x_' + x.nav, label: x.label, expand: x })),
  ]
}

// значение ячейки предпросмотра: связи показываем компактно
function cellValue(row, col) {
  if (!col.expand)
    return row[col.key + '@OData.Community.Display.V1.FormattedValue'] ?? row[col.key] ?? ''
  const x = col.expand
  if (x.kind === 'single') {
    const rec = row[x.nav]
    if (!rec) return ''
    return x.fields
      .map((f) => relFieldValue(rec, f))
      .filter((v) => v !== '' && v !== null && v !== undefined)
      .join(' · ')
  }
  const arr = row[x.nav] || []
  if (!arr.length) return ''
  const names = arr
    .slice(0, 3)
    .map((rec) => relFieldValue(rec, x.fields[0]))
    .filter(Boolean)
    .join(', ')
  return `${arr.length}: ${names}${arr.length > 3 ? '…' : ''}`
}

async function preview() {
  error.value = ''
  done.value = null
  loadingPreview.value = true
  try {
    await runFetch()
  } catch (e2) {
    error.value = e2.message
    records.value = null
  } finally {
    loadingPreview.value = false
  }
}

async function generate() {
  error.value = ''
  done.value = null
  busy.value = true
  try {
    // если предпросмотр актуален — данные не перегружаем
    const { path } = await buildPath()
    if (!records.value || lastSig.value !== path) await runFetch()
    const rows = target.value
    const data = buildFileRows(rows)
    if (import.meta.env.DEV) window.__lastExportRows = data
    await exportRows(data, `${entity.value.logicalName}-export.xlsx`)
    done.value = { rows: data.length, records: rows.length }
  } catch (e2) {
    error.value = e2.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div>
	<header class="page-heading">
		<div><span class="page-eyebrow">{{ t('eyebrowExport') }}</span><h1>{{ t('exportMenu') }}</h1><p>{{ text.subtitle }}</p></div>
		<div class="page-heading-badge"><span></span> OData · Excel</div>
	</header>

    <section class="profile-strip">
      <div class="profile-strip-title"><span>PF</span><div><b>{{ text.profilesTitle }}</b><small>{{ t('profile') }} · {{ entityName || 'Dataverse' }}</small></div></div>
      <ComboBox :model-value="profileId" :options="profileOptions" :placeholder="t('noProfiles')" clearable @update:model-value="selectProfile" />
      <input v-model="profileName" type="text" :placeholder="t('profileName')" />
      <button class="secondary" :disabled="!profileId" @click="applyProfile">{{ t('applyProfile') }}</button>
      <button @click="saveProfile">{{ t('saveProfile') }}</button>
      <button v-if="profileId" class="secondary profile-delete" @click="profileDeleteOpen = true">{{ t('deleteProfile') }}</button>
      <span v-if="profileMessage" class="profile-message">{{ profileMessage }}</span>
    </section>

    <div class="panel">
      <label class="field">
        <span>{{ text.entity }}</span>
        <ComboBox
          v-model="entityName"
          :options="entityOptions"
          :placeholder="text.chooseEntity"
          storage-key="dbt-recent-entities"
          @update:model-value="onEntityChange"
        />
      </label>

      <p v-if="loadingAttrs" class="meta-loading"><span class="spinner-sm"></span>{{ t('loadingMetadata') }}</p>

      <template v-if="attrs.length">
        <QueryBuilder :attrs="attrs" :entity="entity" :query="query" :relationships="rels" />
        <p class="muted" style="margin: 4px 0 12px; font-size: 12px">{{ text.singleHint }}</p>

        <template v-if="hasCollections">
          <div class="qb-section">{{ text.collectionsOutput }}</div>
          <div class="export-mode">
            <label><input type="radio" value="join" v-model="collectionsMode" /> {{ text.joinMode }}</label>
            <label><input type="radio" value="columns" v-model="collectionsMode" /> {{ text.columnsMode }}</label>
            <label><input type="radio" value="rows" v-model="collectionsMode" /> {{ text.rowsMode }}</label>
            <label><input type="radio" value="rowsGrouped" v-model="collectionsMode" /> {{ text.rowsGroupedMode }}</label>
          </div>
          <p
            v-if="(collectionsMode === 'rows' || collectionsMode === 'rowsGrouped') && collectionRels.length > 1"
            class="muted"
            style="margin: 4px 0 10px; font-size: 12px"
          >
            {{ text.rowsModeHint }}
          </p>
        </template>

        <div class="toolbar" style="margin-top: 14px">
          <button :disabled="loadingPreview || busy" @click="preview">{{ text.preview }}</button>
          <button :disabled="loadingPreview || busy" @click="generate">
            {{ busy ? text.generating : text.generate
            }}{{ records && !busy ? ` (${target.length.toLocaleString(numberLocale)})` : '' }}
          </button>
          <span v-if="(busy || loadingPreview) && progressCount" class="muted">
            {{ fmt(text.loaded, { count: progressCount.toLocaleString(numberLocale) }) }}
          </span>
          <span v-if="done" class="ok">
            {{
              fmt(text.done, {
                rows: done.rows.toLocaleString(numberLocale),
                records: done.records.toLocaleString(numberLocale),
              })
            }}
          </span>
        </div>

        <template v-if="records">
          <p class="muted" style="margin: 10px 0 8px; font-size: 12px">{{ text.exportTarget }}</p>
          <ResultsGrid
            :rows="records"
            :columns="previewCols"
            :id-key="entity.primaryId"
            :cell-value="cellValue"
            @update:filtered="filteredRecords = $event"
            @update:selected-ids="selectedIds = $event"
            @export="generate"
          />
        </template>
      </template>

      <p v-if="error" class="error">{{ error }}</p>
    </div>

    <ConfirmDialog
      :open="profileDeleteOpen"
      :title="t('deleteProfile')"
      :message="t('confirmProfileDelete')"
      :confirm-label="t('deleteProfile')"
      :cancel-label="{ ru: 'Отмена', en: 'Cancel', it: 'Annulla' }[i18n.locale]"
      danger
      @confirm="deleteProfile"
      @cancel="profileDeleteOpen = false"
    />
  </div>
</template>

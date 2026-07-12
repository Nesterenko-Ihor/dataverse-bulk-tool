<script setup>
// Корзина Dataverse (Restore deleted table records):
// выборка удалённых записей через datasource='bin', просмотр/фильтрация в гриде
// и восстановление действием Microsoft.Dynamics.CRM.Restore по каждой записи.
// https://learn.microsoft.com/en-us/power-platform/admin/restore-deleted-table-records
import { ref, reactive, computed } from 'vue'
import { store } from '../store.js'
import { fetchPages } from '../services/api.js'
import { loadEntities, loadAttributes, entityByLogicalName } from '../services/metadata.js'
import { buildFilter, collectFilterLookupNeeds, fieldName } from '../services/odata.js'
import { resolveLookupNames } from '../services/lookups.js'
import { executeInChunks } from '../services/batch.js'
import { exportRows } from '../services/excel.js'
import { logOperation } from '../services/oplog.js'
import ComboBox from '../components/ComboBox.vue'
import QueryBuilder from '../components/QueryBuilder.vue'
import ResultsGrid from '../components/ResultsGrid.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { i18n, numberLocale, t } from '../i18n.js'

const text = computed(
  () =>
    ({
      ru: {
        subtitle: 'Просмотр, фильтрация и восстановление удалённых записей (корзина Dataverse).',
        binNote:
          'Работает, если в среде включена корзина (Power Platform admin center → Environments → Settings → Recycle bin). Записи доступны в течение настроенного срока хранения.',
        entity: 'Сущность',
        chooseEntity: '— выберите сущность —',
        find: 'Показать удалённые', loaded: 'загружено {count}',
        loading: 'Загрузка…',
        found: 'Найдено:',
        restore: 'Восстановить',
        restoring: 'Восстанавливаем…',
        success: 'Восстановлено:',
        errors: 'ошибок:',
        exportErrors: 'Выгрузить ошибки в Excel',
        name: 'Имя',
        error: 'Ошибка',
        targetNote: 'Восстановление применится к {count} записям ({source}; всего найдено {total})',
        checked: 'отмечены чекбоксами',
        filtered: 'отобраны живыми фильтрами',
		loadMore: 'Загрузить ещё', loadingMore: 'Загружаем…',
		confirmTitle: 'Восстановление записей', confirm: 'Восстановить {count} записей из корзины?', cancel: 'Отмена',
      },
      en: {
        subtitle: 'View, filter and restore deleted records (Dataverse recycle bin).',
        binNote:
          'Requires the recycle bin to be enabled for the environment (Power Platform admin center → Environments → Settings → Recycle bin). Records are available for the configured retention period.',
        entity: 'Table',
        chooseEntity: '— select a table —',
        find: 'Show deleted records', loaded: '{count} loaded',
        loading: 'Loading…',
        found: 'Found:',
        restore: 'Restore',
        restoring: 'Restoring…',
        success: 'Restored:',
        errors: 'errors:',
        exportErrors: 'Export errors to Excel',
        name: 'Name',
        error: 'Error',
        targetNote: 'Restore will apply to {count} records ({source}; {total} found in total)',
        checked: 'selected with checkboxes',
        filtered: 'selected by live filters',
		loadMore: 'Load more', loadingMore: 'Loading…',
		confirmTitle: 'Restore records', confirm: 'Restore {count} records from the recycle bin?', cancel: 'Cancel',
      },
      it: {
        subtitle: 'Visualizza, filtra e ripristina i record eliminati (cestino Dataverse).',
        binNote:
          'Richiede il cestino abilitato per l’ambiente (Power Platform admin center → Environments → Settings → Recycle bin). I record restano disponibili per il periodo di conservazione configurato.',
        entity: 'Tabella',
        chooseEntity: '— seleziona una tabella —',
        find: 'Mostra record eliminati', loaded: '{count} caricati',
        loading: 'Caricamento…',
        found: 'Trovati:',
        restore: 'Ripristina',
        restoring: 'Ripristino…',
        success: 'Ripristinati:',
        errors: 'errori:',
        exportErrors: 'Esporta errori in Excel',
        name: 'Nome',
        error: 'Errore',
        targetNote: 'Il ripristino verrà applicato a {count} record ({source}; {total} trovati in totale)',
        checked: 'selezionati con le caselle',
        filtered: 'selezionati dai filtri live',
		loadMore: 'Carica altri', loadingMore: 'Caricamento…',
		confirmTitle: 'Ripristina record', confirm: 'Ripristinare {count} record dal cestino?', cancel: 'Annulla',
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
const error = ref('')
const loading = ref(false)
const loadingCount = ref(0)
const records = ref(null)
const previewCols = ref([])
const filteredRecords = ref([])
const selectedIds = ref(new Set())
const running = ref(false)
const progress = ref({ done: 0, total: 0 })
const results = ref(null)
const confirmOpen = ref(false)
const nextLink = ref(null)
const loadingMore = ref(false)
let entityLoadSeq = 0

const query = reactive({
  groupsLogic: 'and',
  groups: [],
  columns: [],
  expands: [], // $expand в корзине не поддерживается — секция скрыта (relationships=null)
  orderBy: '',
  orderDir: 'asc',
  top: '',
})

const entity = computed(() => entityByLogicalName(entityName.value))
const attrByName = computed(() => Object.fromEntries(attrs.value.map((a) => [a.logicalName, a])))
const entityOptions = computed(() =>
  store.entities.map((e) => ({ value: e.logicalName, label: e.displayName, sub: e.logicalName }))
)

const target = computed(() => {
  if (!selectedIds.value.size) return filteredRecords.value
  const idField = entity.value?.primaryId
  return filteredRecords.value.filter((r) => selectedIds.value.has(r[idField]))
})

if (store.connected) loadEntities().catch((e) => (error.value = e.message))

async function onEntityChange() {
	const name = entityName.value
	const seq = ++entityLoadSeq
	attrs.value = []
  error.value = ''
  records.value = null
	nextLink.value = null
  results.value = null
  selectedIds.value = new Set()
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
    error.value = e.message
    attrs.value = []
    return
  } finally {
    if (seq === entityLoadSeq) loadingAttrs.value = false
  }
  query.groups = []
  query.groupsLogic = 'and'
  query.columns = entity.value?.primaryName ? [entity.value.primaryName] : []
  query.orderBy = ''
  query.orderDir = 'asc'
  query.top = ''
}

async function find() {
  error.value = ''
  results.value = null
  loading.value = true
  try {
    const e = entity.value
	if (!e) throw new Error(text.value.chooseEntity.replace(/[—]/g, '').trim())
    const needs = collectFilterLookupNeeds(query, attrByName.value)
    const lookupMap = Object.keys(needs).length ? await resolveLookupNames(needs) : null
    const filter = buildFilter(query, attrByName.value, lookupMap)

    const cols = query.columns.length ? query.columns : [e.primaryName].filter(Boolean)
    previewCols.value = cols.map((c) => {
      const a = attrByName.value[c] || { logicalName: c, type: 'String', displayName: c }
      return { key: fieldName(a), label: a.displayName }
    })
    const select = [...new Set([e.primaryId, ...previewCols.value.map((c) => c.key)])]

    // datasource='bin' — источник «корзина» (удалённые записи)
    let path = `${e.entitySet}?$select=${select.join(',')}&datasource='bin'`
    if (filter) path += `&$filter=${encodeURIComponent(filter)}`
    if (query.orderBy && attrByName.value[query.orderBy])
      path += `&$orderby=${fieldName(attrByName.value[query.orderBy])} ${query.orderDir}`

    const top = parseInt(query.top)
	if (!Number.isNaN(top) && top > 0) path += `&$top=${top}`
    loadingCount.value = 0
    const page = await fetchPages(path, {
	  maxRecords: Math.min(!Number.isNaN(top) && top > 0 ? top : 5000, 5000),
      annotations: true,
      onPage: (n) => (loadingCount.value = n),
    })
    records.value = page.rows
	nextLink.value = page.nextLink
  } catch (e2) {
    error.value = e2.message
    records.value = null
  } finally {
    loading.value = false
  }
}

async function loadMore() {
	if (!nextLink.value || loadingMore.value) return
	loadingMore.value = true
	error.value = ''
	const already = records.value?.length || 0
	try {
		const page = await fetchPages(null, {
			startLink: nextLink.value,
			maxRecords: 5000,
			annotations: true,
			onPage: (count) => (loadingCount.value = already + count),
		})
		records.value = [...(records.value || []), ...page.rows]
		nextLink.value = page.nextLink
	} catch (e) {
		error.value = e.message
	} finally {
		loadingMore.value = false
	}
}

function cellValue(row, col) {
  return row[col.key + '@OData.Community.Display.V1.FormattedValue'] ?? row[col.key] ?? ''
}

// восстановление: bound-действие Restore по каждой записи через $batch
async function restore() {
  error.value = ''
  const e = entity.value
  const rows = target.value
  if (!rows.length) return
  running.value = true
  progress.value = { done: 0, total: rows.length }
  try {
    const requests = rows.map((r) => ({
      method: 'POST',
      path: `${e.entitySet}(${r[e.primaryId]})/Microsoft.Dynamics.CRM.Restore`,
      body: {},
    }))
    const res = await executeInChunks(requests, {
      chunkSize: 100,
      onProgress: (done, total) => (progress.value = { done, total }),
    })
    results.value = rows.map((r, i) => ({
      id: r[e.primaryId],
      name: r[e.primaryName] || '',
      ok: res[i]?.ok || false,
      error: res[i]?.error || '',
    }))
    // восстановленные исчезают из корзины
    const okIds = new Set(rows.filter((r, i) => res[i]?.ok).map((r) => r[e.primaryId]))
    if (okIds.size) records.value = records.value.filter((r) => !okIds.has(r[e.primaryId]))
	selectedIds.value = new Set()
    try {
      logOperation({
        type: 'restore',
        entity: entityName.value,
        entityLabel: e.displayName,
        count: rows.length,
        ok: okIds.size,
        fail: rows.length - okIds.size,
        summary: '',
        undoable: false,
      })
    } catch {}
  } catch (e2) {
    error.value = e2.message
  } finally {
    running.value = false
  }
}

const okCount = computed(() => results.value?.filter((r) => r.ok).length || 0)
const failed = computed(() => results.value?.filter((r) => !r.ok) || [])

async function exportErrors() {
	try {
		await exportRows(failed.value.map((r) => ({ ID: r.id, [text.value.name]: r.name, [text.value.error]: r.error })), 'restore-errors.xlsx')
	} catch (e) {
		error.value = e.message
	}
}

async function exportRecords(rows) {
	try {
		await exportRows(rows.map((r) => Object.fromEntries(previewCols.value.map((c) => [c.label, cellValue(r, c)]))), 'recycle-bin.xlsx')
	} catch (e) {
		error.value = e.message
	}
}
</script>

<template>
  <div>
	<header class="page-heading">
		<div><span class="page-eyebrow">{{ t('eyebrowRecycle') }}</span><h1>{{ t('recycleBinMenu') }}</h1><p>{{ text.subtitle }}</p></div>
		<div class="page-heading-badge"><span></span> Restore API · v9.2</div>
	</header>

    <div class="panel">
	  <div class="feature-note"><span class="feature-note-mark">RB</span><p><b>{{ text.subtitle }}</b>{{ text.binNote }}</p></div>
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
        <QueryBuilder :attrs="attrs" :entity="entity" :query="query" :relationships="null" />
        <div class="toolbar" style="margin-top: 12px">
          <button :disabled="loading" @click="find">
            {{ loading ? text.loading : text.find }}
          </button>
          <span v-if="loading && loadingCount" class="badge">
            {{ fmt(text.loaded, { count: loadingCount.toLocaleString(numberLocale) }) }}
          </span>
          <span v-if="records && !loading" class="badge ok">{{ text.found }} {{ records.length.toLocaleString(numberLocale) }}</span>
        </div>
      </template>

      <p v-if="error" class="error">{{ error }}</p>
    </div>

    <div v-if="records && records.length" class="panel">
      <ResultsGrid
        :rows="records"
        :columns="previewCols"
        :id-key="entity.primaryId"
        :cell-value="cellValue"
        @update:filtered="filteredRecords = $event"
        @update:selected-ids="selectedIds = $event"
        @export="exportRecords"
      />

      <div v-if="running" style="margin-top: 12px">
        <div class="progress"><div :style="{ width: (progress.done / (progress.total || 1)) * 100 + '%' }" /></div>
        <p class="muted">{{ progress.done }} / {{ progress.total }}</p>
      </div>

      <div class="toolbar" style="margin-top: 12px">
        <button :disabled="running || !target.length" @click="confirmOpen = true">
          {{ running ? text.restoring : text.restore }} ({{ target.length.toLocaleString(numberLocale) }})
        </button>
		<button v-if="nextLink" class="secondary" :disabled="running || loadingMore" @click="loadMore">{{ loadingMore ? text.loadingMore : text.loadMore }}</button>
      </div>
      <p v-if="target.length !== records.length" class="muted" style="margin-top: 8px">
        {{
          fmt(text.targetNote, {
            count: target.length.toLocaleString(numberLocale),
            source: selectedIds.size ? text.checked : text.filtered,
            total: records.length.toLocaleString(numberLocale),
          })
        }}
      </p>
    </div>

    <div v-if="results" class="panel">
      <p>
        {{ text.success }} <b class="ok">{{ okCount }}</b>, {{ text.errors }}
        <b :class="failed.length ? 'error' : ''">{{ failed.length }}</b>
      </p>
      <div v-if="failed.length" class="scroll" style="margin-bottom: 12px">
        <table class="grid">
          <thead><tr><th>ID</th><th>{{ text.name }}</th><th>{{ text.error }}</th></tr></thead>
          <tbody>
            <tr v-for="(r, i) in failed" :key="i">
              <td>{{ r.id }}</td>
              <td>{{ r.name }}</td>
              <td style="max-width: 500px">{{ r.error }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="failed.length" class="secondary" @click="exportErrors">{{ text.exportErrors }}</button>
    </div>

	<ConfirmDialog
		:open="confirmOpen"
		:title="text.confirmTitle"
		:message="fmt(text.confirm, { count: target.length.toLocaleString(numberLocale) })"
		:confirm-label="text.restore"
		:cancel-label="text.cancel"
		:busy="running"
		@confirm="confirmOpen = false; restore()"
		@cancel="confirmOpen = false"
	/>
  </div>
</template>

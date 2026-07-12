<script setup>
import { ref, reactive, computed, onMounted, watch } from 'vue'
import { store, apiBase } from '../store.js'
import { api, fetchPages, authHeaders, handleUnauthorized } from '../services/api.js'
import {
  loadEntities,
  loadAttributes,
  entityByLogicalName,
  loadManyToMany,
  loadRelationships,
  loadViews,
  loadWorkflows,
} from '../services/metadata.js'
import { convertValue, isGuid, cleanGuid } from '../services/convert.js'
import { executeInChunks, runBulkWrite } from '../services/batch.js'
import { resolveLookupNames } from '../services/lookups.js'
import { buildFilter, collectFilterLookupNeeds, fieldName, attrKind } from '../services/odata.js'
import { exportRows } from '../services/excel.js'
import { logOperation } from '../services/oplog.js'
import QueryBuilder from '../components/QueryBuilder.vue'
import ComboBox from '../components/ComboBox.vue'
import ResultsGrid from '../components/ResultsGrid.vue'
import LookupPicker from '../components/LookupPicker.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { i18n, t } from '../i18n.js'

const entityName = ref('')
const attrs = ref([])
const loadingAttrs = ref(false) // грузятся метаданные выбранной сущности
const records = ref(null)
const nextLink = ref(null) // Retrieve NextLink: продолжение выборки
const loading = ref(false)
const loadingCount = ref(0)
const loadingMore = ref(false)
const error = ref('') // ошибки выборки — в панели запроса
const opError = ref('') // ошибки операции — рядом с кнопкой запуска
const previewCols = ref([])
const filteredRecords = ref([])
const selectedIds = ref(new Set())
const lastPath = ref('') // исполненный путь выборки — для дозагрузки связей при экспорте
let entityLoadSeq = 0

// режим страницы: табы вверху
const PAGE_TABS = computed(() => {
	i18n.locale
	return [
		{ id: 'builder', label: t('odataBuilder') },
		{ id: 'view', label: { ru: 'Представление', en: 'View', it: 'Vista' }[i18n.locale] },
		{ id: 'manual', label: t('odataEditor') },
		{ id: 'fetchxml', label: 'FetchXML' },
		{ id: 'single', label: { ru: 'Одна запись', en: 'Single record', it: 'Record singolo' }[i18n.locale] },
		{ id: 'console', label: 'API Console' },
	]
})
const bulkText = computed(() => ({
	ru: { subtitle: 'Выборка, трансформация и управление данными Microsoft Dataverse.', entity: 'Сущность', chooseEntity: '— выберите сущность —', view: 'Представление (системное или личное)', chooseView: '— выберите представление —', record: 'Запись', findRecord: '— найти запись или вставить GUID —', showRecord: 'Показать запись', hide: 'Скрыть', found: 'Найдено:', loaded: 'загружено {count}', serverTotal: 'Всего на сервере:', loadMore: 'Загрузить ещё', loadingMore: 'Догрузка…', operation: 'Операция', data: 'Данные', relationships: 'Связи N:N', processes: 'Процессы', files: 'Файлы', update: 'Обновление полей (Update)', create: 'Создание записей (Create)', delete: 'Удаление (Delete)', associate: 'Связать с записью (Associate)', disassociate: 'Отвязать от записи (Disassociate)', workflow: 'Запустить workflow (Execute Workflow)', action: 'Действие / Custom API по записям', fileData: 'Файлы и изображения', operationNeedsRecords: 'Эта операция применяется к найденным записям — сначала выполните поиск.', newValue: 'Новое значение (пусто = очистить)', value: 'Значение', addField: '+ Ещё поле', copies: 'Количество копий:', executing: 'Выполняется…', success: 'Успешно:', errors: 'ошибок:', exportErrors: 'Выгрузить ошибки в Excel', name: 'Имя', error: 'Ошибка' },
	en: { subtitle: 'Query, transform and manage Microsoft Dataverse data.', entity: 'Table', chooseEntity: '— select a table —', view: 'View (system or personal)', chooseView: '— select a view —', record: 'Record', findRecord: '— find a record or paste a GUID —', showRecord: 'Show record', hide: 'Hide', found: 'Found:', loaded: '{count} loaded', serverTotal: 'Server total:', loadMore: 'Load more', loadingMore: 'Loading more…', operation: 'Operation', data: 'Data', relationships: 'N:N relationships', processes: 'Processes', files: 'Files', update: 'Update fields', create: 'Create records', delete: 'Delete records', associate: 'Associate with a record', disassociate: 'Disassociate from a record', workflow: 'Run workflow', action: 'Action / Custom API per record', fileData: 'Files and images', operationNeedsRecords: 'This operation applies to found records — run the query first.', newValue: 'New value (empty = clear)', value: 'Value', addField: '+ Add field', copies: 'Number of copies:', executing: 'Running…', success: 'Successful:', errors: 'errors:', exportErrors: 'Export errors to Excel', name: 'Name', error: 'Error' },
	it: { subtitle: 'Interroga, trasforma e gestisci i dati Microsoft Dataverse.', entity: 'Tabella', chooseEntity: '— seleziona una tabella —', view: 'Vista (di sistema o personale)', chooseView: '— seleziona una vista —', record: 'Record', findRecord: '— cerca un record o incolla un GUID —', showRecord: 'Mostra record', hide: 'Nascondi', found: 'Trovati:', loaded: '{count} caricati', serverTotal: 'Totale server:', loadMore: 'Carica altri', loadingMore: 'Caricamento…', operation: 'Operazione', data: 'Dati', relationships: 'Relazioni N:N', processes: 'Processi', files: 'File', update: 'Aggiorna campi', create: 'Crea record', delete: 'Elimina record', associate: 'Associa a un record', disassociate: 'Rimuovi associazione', workflow: 'Avvia workflow', action: 'Azione / Custom API per record', fileData: 'File e immagini', operationNeedsRecords: 'Questa operazione si applica ai record trovati — esegui prima la query.', newValue: 'Nuovo valore (vuoto = cancella)', value: 'Valore', addField: '+ Aggiungi campo', copies: 'Numero di copie:', executing: 'Esecuzione…', success: 'Completate:', errors: 'errori:', exportErrors: 'Esporta errori in Excel', name: 'Nome', error: 'Errore' },
})[i18n.locale])
const bulkDetails = computed(() => ({
	ru: { fetchNote: 'Используйте агрегаты, outer join, distinct и другие возможности, которых нет в обычном OData.', field: 'Поле', value: 'Значение', singleFieldsLabel: 'Поля для отображения (пусто = все заполненные)', clickToCopy: 'Клик — скопировать значение', copied: 'Скопировано ✓', singleFilterPh: 'Фильтр по полям…', relationHint: 'Клик по значению в колонке связи раскрывает поля связанной записи', tableColumns: 'Колонки таблицы', exportRelations: 'Связи (будут дозагружены при экспорте)', preparingFile: 'Готовим файл…', export: 'Экспортировать', noRelated: 'Нет связанных записей', loadRelated: 'Загрузить все связанные записи', aggregateBlocked: 'В выборке нет первичного ID. Агрегатные результаты можно просматривать и экспортировать, но нельзя изменять.', clearField: '— очистить поле —', loadingRelations: 'Загрузка связей… (если долго — у сущности нет связей N:N)', manyToMany: 'Связь многие-ко-многим', chooseRelation: '— выберите связь —', loadingProcesses: 'Загрузка процессов…', process: 'Процесс (workflow)', chooseProcess: '— выберите процесс —', actionName: 'Имя действия / Custom API (bound, выполняется для каждой записи)', parameters: 'Параметры (JSON, необязательно)', noFileColumns: 'У сущности нет файловых или image-колонок.', fileColumn: 'Колонка (файл / изображение)', action: 'Действие', uploadAll: 'Загрузить файл во все найденные записи', clearAll: 'Очистить колонку во всех найденных записях', file: 'Файл', concurrency: 'Защита от параллельных изменений', concurrencyText: 'Проверять ETag каждой записи и не перезаписывать более свежие изменения.', consoleNote: 'Консоль Web API: вставьте произвольный запрос. Первая строка — «МЕТОД путь» (или просто путь — выполнится GET), ниже при необходимости строки заголовков «Имя: значение», пустая строка и JSON-тело.', consoleEmpty: 'Введите запрос', execute: 'Выполнить', httpHeaders: 'HTTP-заголовки (JSON, необязательно)' },
	en: { fetchNote: 'Use aggregates, outer joins, distinct and other capabilities not available in regular OData.', field: 'Field', value: 'Value', singleFieldsLabel: 'Fields to display (empty = all populated)', clickToCopy: 'Click to copy the value', copied: 'Copied ✓', singleFilterPh: 'Filter fields…', relationHint: 'Click a relationship value to open the related record fields', tableColumns: 'Table columns', exportRelations: 'Relationships (loaded during export)', preparingFile: 'Preparing file…', export: 'Export', noRelated: 'No related records', loadRelated: 'Load all related records', aggregateBlocked: 'The result has no primary ID. Aggregate results can be viewed and exported, but not modified.', clearField: '— clear field —', loadingRelations: 'Loading relationships…', manyToMany: 'Many-to-many relationship', chooseRelation: '— select a relationship —', loadingProcesses: 'Loading processes…', process: 'Process (workflow)', chooseProcess: '— select a process —', actionName: 'Action / Custom API name (bound, runs per record)', parameters: 'Parameters (optional JSON)', noFileColumns: 'This table has no file or image columns.', fileColumn: 'File / image column', action: 'Action', uploadAll: 'Upload the file to all found records', clearAll: 'Clear the column in all found records', file: 'File', concurrency: 'Concurrency protection', concurrencyText: 'Check each record ETag and never overwrite newer changes.', consoleNote: 'Web API console: paste any request. First line — “METHOD path” (or just a path — runs as GET), then optional “Name: value” header lines, a blank line and a JSON body.', consoleEmpty: 'Enter a request', execute: 'Execute', httpHeaders: 'HTTP headers (optional JSON)' },
	it: { fetchNote: 'Usa aggregazioni, outer join, distinct e altre funzionalità non disponibili nel normale OData.', field: 'Campo', value: 'Valore', singleFieldsLabel: 'Campi da visualizzare (vuoto = tutti valorizzati)', clickToCopy: 'Clic per copiare il valore', copied: 'Copiato ✓', singleFilterPh: 'Filtra i campi…', relationHint: 'Fai clic sul valore di una relazione per aprire i campi del record correlato', tableColumns: 'Colonne tabella', exportRelations: 'Relazioni (caricate durante l’esportazione)', preparingFile: 'Preparazione file…', export: 'Esporta', noRelated: 'Nessun record correlato', loadRelated: 'Carica tutti i record correlati', aggregateBlocked: 'Il risultato non contiene l’ID primario. I risultati aggregati possono essere visualizzati ed esportati, ma non modificati.', clearField: '— cancella campo —', loadingRelations: 'Caricamento relazioni…', manyToMany: 'Relazione molti-a-molti', chooseRelation: '— seleziona una relazione —', loadingProcesses: 'Caricamento processi…', process: 'Processo (workflow)', chooseProcess: '— seleziona un processo —', actionName: 'Nome azione / Custom API (bound, eseguita per ogni record)', parameters: 'Parametri (JSON facoltativo)', noFileColumns: 'La tabella non contiene colonne file o immagine.', fileColumn: 'Colonna file / immagine', action: 'Azione', uploadAll: 'Carica il file in tutti i record trovati', clearAll: 'Cancella la colonna in tutti i record trovati', file: 'File', concurrency: 'Protezione concorrenza', concurrencyText: 'Verifica l’ETag di ogni record e non sovrascrive modifiche più recenti.', consoleNote: 'Console Web API: incolla una richiesta qualsiasi. Prima riga — «METODO percorso» (o solo il percorso — eseguito come GET), poi eventuali righe di intestazioni «Nome: valore», una riga vuota e il corpo JSON.', consoleEmpty: 'Inserisci una richiesta', execute: 'Esegui', httpHeaders: 'Intestazioni HTTP (JSON facoltativo)' },
})[i18n.locale])
const bulkSafety = computed(() => ({
	ru: { link: 'Связать каждую найденную запись с', unlink: 'Отвязать каждую найденную запись от', delete: 'Будет безвозвратно удалено {count} записей. Введите УДАЛИТЬ для подтверждения:', target: 'Операция применится к {count} записям', checked: 'отмечены чекбоксами', filtered: 'отобраны живыми фильтрами', total: 'всего найдено {count}' },
	en: { link: 'Associate every found record with', unlink: 'Disassociate every found record from', delete: '{count} records will be permanently deleted. Enter DELETE to confirm:', target: 'The operation will apply to {count} records', checked: 'selected with checkboxes', filtered: 'selected by live filters', total: '{count} found in total' },
	it: { link: 'Associa ogni record trovato a', unlink: 'Rimuovi l’associazione di ogni record trovato da', delete: '{count} record verranno eliminati definitivamente. Inserisci ELIMINA per confermare:', target: 'L’operazione verrà applicata a {count} record', checked: 'selezionati con le caselle', filtered: 'selezionati dai filtri istantanei', total: '{count} trovati in totale' },
})[i18n.locale])
const deleteWord = computed(() => ({ ru: 'УДАЛИТЬ', en: 'DELETE', it: 'ELIMINA' })[i18n.locale])

function formatText(value, params) {
	for (const [key, replacement] of Object.entries(params)) value = value.replace(`{${key}}`, replacement)
	return value
}
const querySource = ref('builder')
const listMode = computed(() => !['single', 'console'].includes(querySource.value))
const views = ref([])
const viewId = ref('')
const serverCount = ref(null)
const fetchXml = ref('')

// конструктор OData-запроса (ручной режим)
const manual = reactive({
  method: 'GET',
  select: [], // логические имена колонок для $select
  filter: '',
  orderBy: '',
  orderDir: 'asc',
  top: '',
  expand: '',
  count: true,
  raw: '',
  rawMode: false,
  body: '',
  headers: '',
})
const copied = ref(false)
const manualResponse = ref('')

// визуальный конструктор $filter в редакторе Web API: собирает manual.filter
const manualFilterMode = ref('visual') // 'visual' | 'raw'
// полная форма query: QueryBuilder читает columns/expands даже в режиме filter-only
const manualFilterQuery = reactive({ groupsLogic: 'and', groups: [], columns: [], expands: [], orderBy: '', orderDir: 'asc', top: '' })

// визуальный конструктор $expand в редакторе Web API: собирает manual.expand
const manualExpandMode = ref('visual') // 'visual' | 'raw'
const manualExpandQuery = reactive({ groupsLogic: 'and', groups: [], columns: [], expands: [], orderBy: '', orderDir: 'asc', top: '' })
watch(
  () => manualExpandQuery.expands,
  () => {
    if (manualExpandMode.value !== 'visual') return
    manual.expand = manualExpandQuery.expands
      .filter((x) => x.fields.length)
      .map((x) => {
        const te = entityByLogicalName(x.target)
        const sel = [...new Set([te?.primaryId, ...x.fields.map((f) => f.select)].filter(Boolean))]
        return `${x.nav}($select=${sel.join(',')})`
      })
      .join(',')
  },
  { deep: true }
)
let mfTimer = null
watch(
  manualFilterQuery,
  () => {
    if (manualFilterMode.value !== 'visual') return
    clearTimeout(mfTimer)
    mfTimer = setTimeout(async () => {
      try {
        const needs = collectFilterLookupNeeds(manualFilterQuery, attrByName.value)
        const lookupMap = Object.keys(needs).length ? await resolveLookupNames(needs) : null
        manual.filter = buildFilter(manualFilterQuery, attrByName.value, lookupMap)
      } catch {}
    }, 300)
  },
  { deep: true }
)

// Сохраняемые профили изолированы по окружению Dataverse.
const profiles = ref([])
const profileId = ref('')
const profileName = ref('')
const profileMessage = ref('')
const profileDeleteOpen = ref(false)
const profileOptions = computed(() => profiles.value.map((profile) => ({ value: profile.id, label: profile.name, sub: profile.entityName })))

function profileStorage() {
	try {
		const value = JSON.parse(localStorage.getItem('dbt-operation-profiles') || '{}')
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
	profiles.value = Array.isArray(saved) ? saved.filter((profile) => profile?.id && profile?.name && profile?.entityName) : []
	if (profileId.value && !profiles.value.some((profile) => profile.id === profileId.value)) profileId.value = ''
}

function persistProfiles() {
	try {
		const storage = profileStorage()
		storage[profileScope()] = profiles.value
		localStorage.setItem('dbt-operation-profiles', JSON.stringify(storage))
		return true
	} catch {
		profileMessage.value = { ru: 'Не удалось сохранить профиль в браузере', en: 'Could not save the profile in this browser', it: 'Impossibile salvare il profilo nel browser' }[i18n.locale]
		return false
	}
}

function plain(value) {
	return JSON.parse(JSON.stringify(value))
}

function profileSnapshot(name, id) {
	return {
		id,
		name,
		updatedAt: new Date().toISOString(),
		entityName: entityName.value,
		querySource: querySource.value,
		query: plain(query),
		manual: plain(manual),
		manualFilterQuery: plain(manualFilterQuery),
		manualFilterMode: manualFilterMode.value,
		manualExpandQuery: plain(manualExpandQuery),
		manualExpandMode: manualExpandMode.value,
		viewId: viewId.value,
		fetchXml: fetchXml.value,
		operation: operation.value,
		singleValue: plain(singleValue.value || ''),
		singleFieldsSel: plain(singleFieldsSel.value),
		singleFilter: singleFilter.value,
		updates: plain(updates.value),
		creates: plain(creates.value),
		createCount: createCount.value,
		relName: relName.value,
		assocTarget: plain(assocTarget.value),
		workflowId: workflowId.value,
		actionName: actionName.value,
		actionParams: actionParams.value,
		fileColumn: fileColumn.value,
		fileOp: fileOp.value,
		optimistic: optimistic.value,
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
	Object.assign(manual, { method: 'GET', select: [], filter: '', orderBy: '', orderDir: 'asc', top: '', expand: '', count: true, raw: '', rawMode: false, body: '', headers: '' }, plain(profile.manual || {}))
	manualFilterQuery.groups = plain(profile.manualFilterQuery?.groups || [])
	manualFilterQuery.groupsLogic = profile.manualFilterQuery?.groupsLogic || 'and'
	manualFilterMode.value = profile.manualFilterMode || (profile.manual?.filter ? 'raw' : 'visual')
	manualExpandQuery.expands = plain(profile.manualExpandQuery?.expands || [])
	manualExpandMode.value = profile.manualExpandMode || (profile.manual?.expand ? 'raw' : 'visual')
	viewId.value = profile.viewId || ''
	fetchXml.value = profile.fetchXml || fetchXml.value
	updates.value = plain(profile.updates || [{ attrName: '', value: '' }])
	creates.value = plain(profile.creates || [{ attrName: '', value: '' }])
	createCount.value = profile.createCount || '1'
	relName.value = profile.relName || ''
	assocTarget.value = plain(profile.assocTarget || '')
	workflowId.value = profile.workflowId || ''
	actionName.value = profile.actionName || ''
	actionParams.value = profile.actionParams || ''
	fileColumn.value = profile.fileColumn || ''
	fileOp.value = profile.fileOp || 'upload'
	optimistic.value = profile.optimistic !== false
	operation.value = profile.operation || 'update'
	querySource.value = profile.querySource || 'builder'
	singleValue.value = plain(profile.singleValue || '')
	singleFieldsSel.value = plain(profile.singleFieldsSel || [])
	singleFilter.value = profile.singleFilter || ''
	try {
		if (querySource.value === 'view') views.value = await loadViews(entityName.value)
		if (['associate', 'disassociate'].includes(operation.value)) relationships.value = await loadManyToMany(entityName.value)
		if (operation.value === 'workflow') workflows.value = await loadWorkflows(entityName.value)
	} catch (e) {
		profileMessage.value = e.message
		return
	}
	// профиль применён — сразу выполняем выборку/открываем запись,
	// иначе восстановленная операция остаётся невидимой (панель требует данных)
	try {
		if (querySource.value === 'single') {
			if (singleValue.value) await fetchSingle()
		} else if (querySource.value !== 'manual' || (manual.method || 'GET') === 'GET') {
			await preview()
		}
	} catch (e) {
		profileMessage.value = e.message
		return
	}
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

const query = reactive({
  groupsLogic: 'and',
  groups: [{ logic: 'and', rows: [{ attrName: '', op: 'eq', value: '' }] }],
  columns: [],
  expands: [], // связи в итоговой таблице: { nav, kind, target, typeLabel, label, fields }
  orderBy: '',
  orderDir: 'asc',
  top: '',
})
const rels = ref(null) // все связи сущности для $expand

// поповер с полями связанной записи
const relPop = reactive({ open: false, col: null, row: null, style: {} })

// Retrieve Single: просмотр записи по ID (вкладка «Одна запись»)
const singleValue = ref('')
const singleRaw = ref(null) // запись целиком (raw) — по ней же выполняются операции
const singleFieldsSel = ref([]) // выбранные поля для отображения (пусто = все заполненные)
const singleFilter = ref('')

// операция
const operation = ref('update')
const updates = ref([{ attrName: '', value: '' }])
const creates = ref([{ attrName: '', value: '' }])
const createCount = ref('1')

// связи N:N
const relationships = ref([])
const relName = ref('')
const assocTarget = ref('')

// процессы и действия
const workflows = ref([])
const workflowId = ref('')
const actionName = ref('')
const actionParams = ref('')

// файлы и изображения
const fileColumn = ref('')
const fileOp = ref('upload')
const fileInput = ref(null)

const running = ref(false)
const progress = ref({ done: 0, total: 0 })
const results = ref(null)
const confirmDelete = ref('')
const optimistic = ref(true)

// API-консоль (Execute Function / unbound Action / Custom API)
const consoleText = ref('')
const consoleResult = ref('')
const consoleBusy = ref(false)

const entity = computed(() => entityByLogicalName(entityName.value))
const attrByName = computed(() => Object.fromEntries(attrs.value.map((a) => [a.logicalName, a])))

const entityOptions = computed(() =>
  store.entities.map((e) => ({ value: e.logicalName, label: e.displayName, sub: e.logicalName }))
)
const fieldOptions = computed(() =>
  attrs.value.filter((a) => a.canRead).map((a) => ({ value: a.logicalName, label: a.displayName, sub: a.logicalName }))
)
const writeFieldOptions = computed(() =>
  attrs.value
    .filter((a) => operation.value === 'create' ? a.canCreate : a.canUpdate)
    .map((a) => ({ value: a.logicalName, label: a.displayName, sub: `${a.logicalName} · ${a.type}` }))
)
const viewOptions = computed(() =>
  views.value.map((v) => ({
    value: v.id,
    label: v.name,
    sub: v.kind === 'system' ? 'системное' : 'личное',
  }))
)
const relOptions = computed(() =>
  relationships.value.map((r) => {
    const other = r.Entity1LogicalName === entityName.value ? r.Entity2LogicalName : r.Entity1LogicalName
    const e = entityByLogicalName(other)
    return { value: r.SchemaName, label: e?.displayName || other, sub: r.SchemaName }
  })
)
const workflowOptions = computed(() =>
  workflows.value.map((w) => ({ value: w.workflowid, label: w.name }))
)
const fileAttrOptions = computed(() =>
  attrs.value
    .filter((a) => a.type === 'File' || a.type === 'Image')
    .map((a) => ({ value: a.logicalName, label: a.displayName, sub: a.logicalName + ' · ' + a.type }))
)

const currentRel = computed(() => relationships.value.find((r) => r.SchemaName === relName.value))
const relOtherEntity = computed(() => {
  const r = currentRel.value
  if (!r) return null
  return r.Entity1LogicalName === entityName.value ? r.Entity2LogicalName : r.Entity1LogicalName
})
const assocAttr = computed(() => ({
  logicalName: 'assoc',
  type: 'Lookup',
  displayName: 'Запись',
  targets: relOtherEntity.value ? [relOtherEntity.value] : [],
}))
const singleAttr = computed(() => ({
  logicalName: 'single',
  type: 'Lookup',
  displayName: 'Запись',
  targets: entityName.value ? [entityName.value] : [],
}))

onMounted(() => {
  loadProfiles()
  if (store.connected) loadEntities().catch((e) => (error.value = 'Не удалось загрузить метаданные: ' + e.message))
})

watch(() => store.orgUrl, loadProfiles)
watch(() => manual.method, (method) => {
	manualResponse.value = ''
	if (method !== 'GET') manual.rawMode = true
})

async function onEntityChange() {
	const name = entityName.value
	const seq = ++entityLoadSeq
	attrs.value = []
  records.value = null
  nextLink.value = null
  results.value = null
  error.value = ''
  opError.value = ''
  singleRaw.value = null
  singleValue.value = ''
  singleFieldsSel.value = []
  singleFilter.value = ''
  filteredRecords.value = []
  selectedIds.value = new Set()
  serverCount.value = null
  views.value = []
  viewId.value = ''
  relationships.value = []
  relName.value = ''
  assocTarget.value = ''
  workflows.value = []
  workflowId.value = ''
  actionName.value = ''
  actionParams.value = ''
  fileColumn.value = ''
  fileOp.value = 'upload'
  manualResponse.value = ''
  Object.assign(manual, { method: 'GET', select: [], filter: '', orderBy: '', orderDir: 'asc', top: '', expand: '', count: true, raw: '', rawMode: false, body: '', headers: '' })
  fetchXml.value = `<fetch count="5000" returntotalrecordcount="true">
  <entity name="${name}">
    <attribute name="${entity.value?.primaryId}" />
    ${entity.value?.primaryName ? `<attribute name="${entity.value.primaryName}" />` : ''}
  </entity>
</fetch>`
	if (!name) {
		attrs.value = []
		loadingAttrs.value = false
		return
	}
  loadingAttrs.value = true
  try {
	const loaded = await loadAttributes(name)
	if (seq !== entityLoadSeq) return
	attrs.value = loaded
  } catch (e) {
	if (seq !== entityLoadSeq) return
    error.value = 'Не удалось загрузить поля: ' + e.message
    attrs.value = []
    return
  } finally {
	if (seq === entityLoadSeq) loadingAttrs.value = false
  }
  query.groups = [] // условий нет — конструктор предложит добавить первое
  query.groupsLogic = 'and'
  manualFilterQuery.groups = []
  manualFilterQuery.groupsLogic = 'and'
  manualExpandQuery.expands = []
  query.columns = entity.value?.primaryName ? [entity.value.primaryName] : []
  query.expands = []
  query.orderBy = ''
  query.orderDir = 'asc'
  query.top = ''
  rels.value = null
  relPop.open = false
	loadRelationships(name)
	.then((r) => {
		if (seq === entityLoadSeq) rels.value = r
	})
    .catch(() => {})
  updates.value = [{ attrName: '', value: '' }]
  creates.value = [{ attrName: '', value: '' }]
}

// ленивые справочники для отдельных операций
watch([operation, entityName], async () => {
  opError.value = ''
  if (!entityName.value) return
  const list = operation.value === 'create' ? creates.value : operation.value === 'update' ? updates.value : []
  if (list.length) {
	const allowed = new Set(attrs.value.filter((attr) => operation.value === 'create' ? attr.canCreate : attr.canUpdate).map((attr) => attr.logicalName))
	for (const row of list) if (row.attrName && !allowed.has(row.attrName)) Object.assign(row, { attrName: '', value: '' })
  }
  try {
    if (['associate', 'disassociate'].includes(operation.value) && !relationships.value.length)
      relationships.value = await loadManyToMany(entityName.value)
    if (operation.value === 'workflow' && !workflows.value.length)
      workflows.value = await loadWorkflows(entityName.value)
  } catch (e) {
    error.value = e.message
  }
})

watch(querySource, async (s) => {
  records.value = null
  nextLink.value = null
  filteredRecords.value = []
  selectedIds.value = new Set()
  serverCount.value = null
  results.value = null
  opError.value = ''
  relPop.open = false
  if (s === 'view' && entityName.value && !views.value.length) {
    try {
      views.value = await loadViews(entityName.value)
    } catch (e) {
      error.value = e.message
    }
  }
})

// живой готовый OData-путь для конструктора (можно сразу в fetch API)
const builderPath = computed(() => {
  if (!entity.value) return ''
  let filter = ''
  try {
    filter = buildFilter(query, attrByName.value, null)
  } catch {}
  const cols = query.columns.length
    ? query.columns
    : entity.value.primaryName
      ? [entity.value.primaryName]
      : []
  const select = [
    ...new Set([
      entity.value.primaryId,
      ...cols.map((c) => fieldName(attrByName.value[c] || { logicalName: c, type: 'String' })),
    ]),
  ]
  let p = `${entity.value.entitySet}?$select=${select.join(',')}`
  const ex = expandClause()
  if (ex) p += `&$expand=${ex}`
  if (filter) p += `&$filter=${filter}`
  if (query.orderBy && attrByName.value[query.orderBy])
    p += `&$orderby=${fieldName(attrByName.value[query.orderBy])} ${query.orderDir}`
  const t = parseInt(query.top)
  if (t > 0) p += `&$top=${t}`
  return p
})

// $expand из выбранных связей (в $select связи всегда добавляем её первичный ключ)
function expandClause() {
  return query.expands
    .filter((x) => x.fields.length)
    .map((x) => {
      const tprim = entityByLogicalName(x.target)?.primaryId
      const sel = [...new Set([tprim, ...x.fields.map((f) => f.select)].filter(Boolean))]
      return `${x.nav}($select=${sel.join(',')})`
    })
    .join(',')
}

// готовый путь для выбранного представления
const viewPath = computed(() => {
  if (!entity.value || !viewId.value) return ''
  const v = views.value.find((x) => x.id === viewId.value)
  if (!v) return ''
  return `${entity.value.entitySet}?${v.kind === 'system' ? 'savedQuery' : 'userQuery'}=${v.id}`
})

async function copyPath(path) {
  try {
    await navigator.clipboard.writeText(apiBase() + path)
    copied.value = true
    setTimeout(() => (copied.value = false), 1500)
  } catch {}
}

// ── конструктор OData-запроса (ручной режим) ──
const manualParts = computed(() => {
  const parts = []
  const selNames = manual.select.map((c) =>
    fieldName(attrByName.value[c] || { logicalName: c, type: 'String' })
  )
  const selectSet = new Set([entity.value?.primaryId, ...selNames].filter(Boolean))
  if (!selNames.length && entity.value?.primaryName) selectSet.add(entity.value.primaryName)
  parts.push('$select=' + [...selectSet].join(','))
  if (manual.filter.trim()) parts.push('$filter=' + manual.filter.trim())
  if (manual.orderBy && attrByName.value[manual.orderBy])
    parts.push('$orderby=' + fieldName(attrByName.value[manual.orderBy]) + ' ' + manual.orderDir)
  const t = parseInt(manual.top)
  if (t > 0) parts.push('$top=' + t)
  if (manual.expand.trim()) parts.push('$expand=' + manual.expand.trim())
  if (manual.count) parts.push('$count=true')
  return parts
})

// человекочитаемый вид запроса (без URL-кодирования)
const manualPreviewPath = computed(() => {
  if (!entity.value) return ''
  if (manual.rawMode || manual.method !== 'GET') return manual.raw.trim().replace(/^\//, '') || entity.value.entitySet
  return `${entity.value.entitySet}?${manualParts.value.join('&')}`
})

// исполняемый путь (значения $filter/$expand кодируются)
function buildManualExecPath() {
  if (manual.rawMode || manual.method !== 'GET') {
    let p = manual.raw.trim().replace(/^\//, '') || entity.value.entitySet
    if (p.startsWith('?')) p = entity.value.entitySet + p
    return encodeURI(p)
  }
  const parts = manualParts.value.map((p) => {
    const i = p.indexOf('=')
    const k = p.slice(0, i)
    const v = p.slice(i + 1)
    return ['$filter', '$expand'].includes(k) ? k + '=' + encodeURIComponent(v) : k + '=' + v
  })
  return `${entity.value.entitySet}?${parts.join('&')}`
}

function jsonObject(source, errorKey) {
	if (!source.trim()) return undefined
	try {
		const value = JSON.parse(source)
		if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error()
		return value
	} catch {
		throw new Error(t(errorKey))
	}
}

async function executeManualRequest() {
	manualResponse.value = ''
	const headers = jsonObject(manual.headers, 'invalidJsonHeaders') || {}
	const body = ['POST', 'PATCH', 'PUT'].includes(manual.method) ? jsonObject(manual.body, 'invalidJsonBody') || {} : undefined
	const response = await api(buildManualExecPath(), { method: manual.method, headers, body })
	manualResponse.value = response === null ? '204 No Content' : JSON.stringify(response, null, 2)
}

// перенос настроек из визуального конструктора
async function copyFromBuilder() {
  error.value = ''
  try {
    const needs = collectFilterLookupNeeds(query, attrByName.value)
    const lookupMap = Object.keys(needs).length ? await resolveLookupNames(needs) : null
    manual.filter = buildFilter(query, attrByName.value, lookupMap)
    manual.select = [...query.columns]
    manual.orderBy = query.orderBy
    manual.orderDir = query.orderDir
    manual.top = query.top
    manual.rawMode = false
  } catch (e) {
    error.value = e.message
  }
}

async function copyUrl() {
  return copyPath(manualPreviewPath.value)
}

function manualAddColumn(name) {
  if (name && !manual.select.includes(name)) manual.select.push(name)
}

// колонки из ответа представления (набор полей задаёт view)
function deriveColumns(rows) {
  const keys = []
  const seen = new Set()
  for (const r of rows.slice(0, 20)) {
    for (const k of Object.keys(r)) {
      if (k.includes('@') || k === entity.value.primaryId || seen.has(k)) continue
      seen.add(k)
      keys.push(k)
    }
  }
  return keys.map((k) => {
    const attrName = k.startsWith('_') && k.endsWith('_value') ? k.slice(1, -6) : k
    return { key: k, label: attrByName.value[attrName]?.displayName || attrName }
  })
}

// ── FetchXML: постраничная загрузка всех записей ──
// Web API для fetchXml не отдаёт @odata.nextLink: продолжение — атрибуты
// page/paging-cookie в <fetch>, cookie приходит в аннотации fetchxmlpagingcookie
function fetchXmlEscape(v) {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function fetchXmlWithPage(xml, page, cookie) {
  return xml.replace(/<fetch([^>]*)>/i, (m, attrs) => {
    const cleaned = attrs.replace(/\s+(?:page|paging-cookie)\s*=\s*"[^"]*"/gi, '')
    const cookieAttr = cookie ? ` paging-cookie="${fetchXmlEscape(cookie)}"` : ''
    return `<fetch${cleaned} page="${page}"${cookieAttr}>`
  })
}

async function runFetchXmlAll(xml, onPage) {
  let page = 1
  let cookie = null
  const rows = []
  let total = null
  for (;;) {
    const r = await api(
      `${entity.value.entitySet}?fetchXml=${encodeURIComponent(fetchXmlWithPage(xml, page, cookie))}`,
      { headers: { Prefer: 'odata.include-annotations="*"' } }
    )
    rows.push(...(r.value || []))
    onPage?.(rows.length)
    const tc = r['@Microsoft.Dynamics.CRM.totalrecordcount']
    if (typeof tc === 'number' && tc >= 0) total = tc
    const pc = r['@Microsoft.Dynamics.CRM.fetchxmlpagingcookie']
    if (r['@Microsoft.Dynamics.CRM.morerecords'] !== true || !pc) break
    // pagingcookie внутри аннотации URL-кодирован дважды
    const m = String(pc).match(/pagingcookie="([^"]*)"/i)
    cookie = m ? decodeURIComponent(decodeURIComponent(m[1])) : null
    if (!cookie) break
    page++
  }
  return { rows, total: total ?? rows.length }
}

async function preview() {
  error.value = ''
  results.value = null
  nextLink.value = null
  serverCount.value = null
  filteredRecords.value = []
  selectedIds.value = new Set()
  loading.value = true
  try {
    let path
    if (querySource.value === 'view') {
      if (!viewId.value) throw new Error('Выберите представление')
      const v = views.value.find((x) => x.id === viewId.value)
      path = `${entity.value.entitySet}?${v.kind === 'system' ? 'savedQuery' : 'userQuery'}=${v.id}`
    } else if (querySource.value === 'manual') {
      if (manual.method !== 'GET') {
        await executeManualRequest()
        return
      }
      path = buildManualExecPath()
    } else if (querySource.value === 'fetchxml') {
      if (!/<fetch[\s>]/i.test(fetchXml.value)) throw new Error('Добавьте корректный FetchXML-запрос')
      // fetchXml не возвращает @odata.nextLink — постраничная загрузка ВСЕХ записей
      // через page/paging-cookie; count в <fetch> задаёт размер страницы
      loadingCount.value = 0
      const { rows, total } = await runFetchXmlAll(fetchXml.value, (n) => (loadingCount.value = n))
      lastPath.value = `${entity.value.entitySet}?fetchXml=${encodeURIComponent(fetchXml.value)}`
      records.value = rows
      filteredRecords.value = rows
      nextLink.value = null
      serverCount.value = total
      previewCols.value = deriveColumns(rows)
      if (rows.length && rows[0][entity.value.primaryId] === undefined)
        error.value = `В выборке нет ${entity.value.primaryId} — добавьте атрибут, иначе операции над записями будут недоступны`
      return
    } else {
      const needs = collectFilterLookupNeeds(query, attrByName.value)
      const lookupMap = Object.keys(needs).length ? await resolveLookupNames(needs) : null
      const filter = buildFilter(query, attrByName.value, lookupMap)
      manual.filter = filter

      const cols = query.columns.length
        ? query.columns
        : entity.value.primaryName
          ? [entity.value.primaryName]
          : []
      previewCols.value = cols.map((c) => ({
        key: fieldName(attrByName.value[c] || { logicalName: c, type: 'String' }),
        label: attrByName.value[c]?.displayName || c,
      }))
      const select = [...new Set([entity.value.primaryId, ...previewCols.value.map((c) => c.key)])]
      // колонки-связи добавляются в таблицу после формирования $select
      previewCols.value = [
        ...previewCols.value,
        ...query.expands
          .filter((x) => x.fields.length)
          .map((x) => ({ key: '__x_' + x.nav, label: `${x.label} (${x.typeLabel})`, expand: x })),
      ]
      path = `${entity.value.entitySet}?$select=${select.join(',')}`
      const ex = expandClause()
      if (ex) path += `&$expand=${encodeURIComponent(ex)}`
      if (filter) path += `&$filter=${encodeURIComponent(filter)}`
      if (query.orderBy) {
        const orderField = fieldName(attrByName.value[query.orderBy])
        path += `&$orderby=${orderField} ${query.orderDir}`
      }
    }
	const top = parseInt(querySource.value === 'manual' ? manual.top : querySource.value === 'builder' ? query.top : '')
	if (querySource.value === 'builder' && !Number.isNaN(top) && top > 0) path += `&$top=${top}`
	lastPath.value = path
    loadingCount.value = 0
    const page = await fetchPages(path, {
	  maxRecords: Math.min(!Number.isNaN(top) && top > 0 ? top : 5000, 5000),
      annotations: true,
      onPage: (n) => (loadingCount.value = n),
    })
    records.value = page.rows
    filteredRecords.value = page.rows
    nextLink.value = page.nextLink
    serverCount.value = page.count
    if (querySource.value !== 'builder') previewCols.value = deriveColumns(page.rows)
    // без первичного ключа в $select операции над записями невозможны
    if (page.rows.length && page.rows[0][entity.value.primaryId] === undefined)
      error.value = `В $select нет ${entity.value.primaryId} — добавьте его, иначе операции над записями будут недоступны`
  } catch (e) {
    error.value = e.message
    records.value = null
  } finally {
    loading.value = false
  }
}

// Retrieve NextLink: догрузить следующую порцию
async function loadMore() {
  if (!nextLink.value) return
  loadingMore.value = true
  const already = records.value?.length || 0
  loadingCount.value = already
  try {
    const page = await fetchPages(null, {
      startLink: nextLink.value,
	  maxRecords: 5000,
      annotations: true,
      onPage: (n) => (loadingCount.value = already + n),
    })
    records.value = [...records.value, ...page.rows]
    nextLink.value = page.nextLink
    if (page.count !== null) serverCount.value = page.count
  } catch (e) {
    error.value = e.message
  } finally {
    loadingMore.value = false
  }
}

// Retrieve Single: одна запись целиком
async function fetchSingle() {
  error.value = ''
  const id = typeof singleValue.value === 'object' ? singleValue.value.id : String(singleValue.value).trim()
  if (!isGuid(id)) {
    error.value = 'Выберите запись или вставьте GUID'
    return
  }
  try {
    singleRaw.value = await api(`${entity.value.entitySet}(${cleanGuid(id)})`, {
      headers: { Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"' },
    })
  } catch (e) {
    error.value = e.message
  }
}

// поля карточки: выбранные чипами (включая пустые) или все заполненные; живой фильтр
const singleFields = computed(() => {
  const r = singleRaw.value
  if (!r) return []
  const fmt = (key, v) => r[key + '@OData.Community.Display.V1.FormattedValue'] ?? v
  let fields
  if (singleFieldsSel.value.length) {
    fields = singleFieldsSel.value.map((n) => {
      const a = attrByName.value[n] || { logicalName: n, type: 'String', displayName: n }
      const key = fieldName(a)
      const v = r[key]
      return {
        key,
        label: a.displayName,
        value: v === null || v === undefined || v === '' ? '—' : fmt(key, v),
      }
    })
  } else {
    fields = []
    for (const [k, v] of Object.entries(r)) {
      if (k.includes('@') || v === null || v === '') continue
      const attrName = k.startsWith('_') && k.endsWith('_value') ? k.slice(1, -6) : k
      fields.push({
        key: k,
        label: attrByName.value[attrName]?.displayName || attrName,
        value: fmt(k, v),
      })
    }
    fields.sort((a, b) => a.label.localeCompare(b.label, 'ru'))
  }
  const q = singleFilter.value.trim().toLowerCase()
  if (q)
    fields = fields.filter(
      (f) => f.label.toLowerCase().includes(q) || f.key.toLowerCase().includes(q)
    )
  return fields
})

const copiedFieldKey = ref('')
let copiedTimer = null
async function copyFieldValue(f) {
  if (!f.value || f.value === '—') return
  try {
    await navigator.clipboard.writeText(String(f.value))
    copiedFieldKey.value = f.key
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copiedFieldKey.value = ''), 1200)
  } catch {}
}

function singleAddField(name) {
  if (name && !singleFieldsSel.value.includes(name)) singleFieldsSel.value.push(name)
}

function relFieldValue(rec, f) {
  return rec?.[f.select + '@OData.Community.Display.V1.FormattedValue'] ?? rec?.[f.select] ?? ''
}

function cellValue(row, col) {
  if (col.expand) {
    const v = row[col.expand.nav]
    if (col.expand.kind === 'single') {
      if (!v) return ''
      return col.expand.fields
        .map((f) => relFieldValue(v, f))
        .filter((x) => x !== '' && x !== null && x !== undefined)
        .join(' · ')
    }
    const arr = v || []
    if (!arr.length) return ''
    const names = arr
      .slice(0, 3)
      .map((rec) => relFieldValue(rec, col.expand.fields[0]))
      .filter(Boolean)
      .join(', ')
    return `${arr.length}: ${names}${arr.length > 3 ? '…' : ''}`
  }
  return row[col.key + '@OData.Community.Display.V1.FormattedValue'] ?? row[col.key] ?? ''
}

const expandColKeys = computed(() => previewCols.value.filter((c) => c.expand).map((c) => c.key))

// поповер: раскрыть поля связанной записи прямо из строки таблицы
function openRelPop({ row, col, rect }) {
  if (!col.expand) return
  relPop.col = col
  relPop.row = row
  const width = 440
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 16))
  const below = window.innerHeight - rect.bottom
  relPop.style = {
    position: 'fixed',
    width: width + 'px',
    left: left + 'px',
    maxHeight: Math.min(400, Math.max(below, rect.top) - 16) + 'px',
    ...(below > 240 || below > rect.top
      ? { top: rect.bottom + 4 + 'px' }
      : { bottom: window.innerHeight - rect.top + 4 + 'px' }),
  }
  relPop.open = true
}

const relPopRecords = computed(() => {
  if (!relPop.open || !relPop.col?.expand) return []
  const v = relPop.row[relPop.col.expand.nav]
  return relPop.col.expand.kind === 'single' ? (v ? [v] : []) : v || []
})

// целевой набор операции: одиночная запись, либо отмеченные чекбоксами,
// либо всё после живых фильтров
const target = computed(() => {
  if (querySource.value === 'single') return singleRaw.value ? [singleRaw.value] : []
  if (!selectedIds.value.size) return filteredRecords.value
  const idField = entity.value?.primaryId
  return filteredRecords.value.filter((r) => selectedIds.value.has(r[idField]))
})
const recordsActionable = computed(() =>
  !records.value?.length || records.value.every((r) => isGuid(String(r[entity.value?.primaryId] || '')))
)

// у строки могла остаться недогруженная часть коллекции (@odata.nextLink)
const relPopNextLink = computed(() =>
  relPop.open && relPop.col?.expand?.kind === 'collection'
    ? relPop.row?.[relPop.col.expand.nav + '@odata.nextLink'] || null
    : null
)
const relPopLoading = ref(false)

async function loadAllRelated() {
  if (!relPopNextLink.value) return
  relPopLoading.value = true
  try {
    const page = await fetchPages(null, { startLink: relPopNextLink.value, annotations: true })
    const nav = relPop.col.expand.nav
    relPop.row[nav] = [...(relPop.row[nav] || []), ...page.rows]
    delete relPop.row[nav + '@odata.nextLink']
  } catch (e) {
    opError.value = e.message
  } finally {
    relPopLoading.value = false
  }
}

function addRow(list) {
  list.push({ attrName: '', value: '' })
}

function rowKind(u) {
  const attr = attrByName.value[u.attrName]
  return attr ? attrKind(attr) : 'string'
}
function rowOptions(u) {
  return attrByName.value[u.attrName]?.options || []
}

// payload из строк «поле → значение» (для update и create)
async function buildFieldsPayload(list) {
  const active = list.filter((u) => u.attrName)
  const needs = {}
  for (const u of active) {
    const attr = attrByName.value[u.attrName]
    const t = attr.targets?.[0]
    if (
      ['Lookup', 'Customer', 'Owner'].includes(attr.type) &&
      t &&
      u.value &&
      typeof u.value === 'string' &&
      !isGuid(u.value) &&
      !/^[a-z_][a-z0-9_]*\s*=/i.test(u.value.trim())
    )
      (needs[t] = needs[t] || new Set()).add(u.value.trim())
  }
  const lookupMap = Object.keys(needs).length ? await resolveLookupNames(needs) : null
  const payload = {}
  const plan = [] // план полей — журналу нужен для снимка и отката
  for (const u of active) {
    const attr = attrByName.value[u.attrName]
    const converted = convertValue(u.value === '' ? null : u.value, attr, lookupMap)
    if (converted.entries) for (const [key, value] of converted.entries) payload[key] = value
    else payload[converted.key] = converted.value
    // человекочитаемое новое значение — журналу для отчёта «что и на что изменено»
    let newDisplay
    if (u.value && typeof u.value === 'object') newDisplay = u.value.name || u.value.id || ''
    else if (attr.options && u.value !== '' && u.value !== null && u.value !== undefined)
      newDisplay = attr.options.find((o) => String(o.value) === String(u.value))?.label ?? String(u.value)
    else newDisplay = u.value === '' || u.value === null || u.value === undefined ? '' : String(u.value)
    plan.push({
      name: attr.logicalName,
      kind: attrKind(attr),
      navKey: converted.entries ? converted.entries[0][0] : converted.key,
      targets: attr.targets || null,
      label: attr.displayName,
      newDisplay,
    })
  }
  return { payload, plan }
}

// снимок старых значений для отката update (до 10 000 записей)
async function captureOldValues(rows, plan, set, idField) {
  if (!rows.length || rows.length > 10000) return null
  try {
    const selects = [...new Set(plan.map((f) => (f.kind === 'lookup' ? `_${f.name}_value` : f.name)))]
    const getReqs = rows.map((r) => ({
      method: 'GET',
      path: `${set}(${r[idField]})?$select=${selects.join(',')}`,
      headers: { Prefer: 'odata.include-annotations="*"' },
    }))
    const res = await executeInChunks(getReqs, { chunkSize: 100 })
	if (res.some((item) => !item?.ok || !item.data)) return null
    return {
      kind: 'update',
      set,
      idField,
      fields: plan,
      records: rows.map((r, i) => ({ id: r[idField], values: res[i]?.data || {} })),
    }
  } catch {
    return null
  }
}

// запись операции в журнал
function logOp(type, rows, res, extra = {}) {
  try {
    const ok = res ? res.filter((x) => x?.ok).length : rows.length
    logOperation({
      type,
      entity: entityName.value,
      entityLabel: entity.value?.displayName || entityName.value,
      count: rows.length,
      ok,
      fail: rows.length - ok,
      ...extra,
    })
  } catch {}
}

const OP_LABELS = computed(() => ({
	ru: { update: 'Обновить', delete: 'Удалить', create: 'Создать', associate: 'Связать', disassociate: 'Отвязать', workflow: 'Запустить процесс', action: 'Выполнить действие', files: 'Выполнить' },
	en: { update: 'Update', delete: 'Delete', create: 'Create', associate: 'Associate', disassociate: 'Disassociate', workflow: 'Run process', action: 'Execute action', files: 'Execute' },
	it: { update: 'Aggiorna', delete: 'Elimina', create: 'Crea', associate: 'Associa', disassociate: 'Rimuovi associazione', workflow: 'Avvia processo', action: 'Esegui azione', files: 'Esegui' },
})[i18n.locale])
const needsRecords = computed(() => operation.value !== 'create')

async function run() {
  opError.value = ''
  const set = entity.value.entitySet
  const idField = entity.value.primaryId
  const rows = target.value
  const op = operation.value

  if (needsRecords.value && !rows.length) {
    opError.value = 'Сначала найдите записи (и проверьте живые фильтры)'
    return
  }
  if (needsRecords.value && !recordsActionable.value) {
    opError.value = 'В результатах нет корректного первичного ID — массовые операции для агрегатной выборки недоступны'
    return
  }
  if (optimistic.value && ['update', 'delete'].includes(op) && rows.some((r) => !r['@odata.etag'])) {
    opError.value = 'ETag отсутствует в результатах. Повторите обычную выборку или отключите защиту от параллельных изменений.'
    return
  }

  let requests = null
  let creating = 0

  try {
    if (op === 'delete') {
      if (confirmDelete.value.trim().toUpperCase() !== deleteWord.value) throw new Error(formatText(bulkSafety.value.delete, { count: rows.length }))
      requests = rows.map((r) => ({
        method: 'DELETE',
        path: `${set}(${r[idField]})`,
        headers: optimistic.value && r['@odata.etag'] ? { 'If-Match': r['@odata.etag'] } : undefined,
      }))
    } else if (op === 'update') {
      const { payload, plan } = await buildFieldsPayload(updates.value)
      if (!Object.keys(payload).length) throw new Error('Добавьте хотя бы одно поле для обновления')
      running.value = true
      progress.value = { done: 0, total: rows.length }
      const undo = await captureOldValues(rows, plan, set, idField)
      const res = optimistic.value
        ? await executeInChunks(
            rows.map((r) => ({
              method: 'PATCH',
              path: `${set}(${r[idField]})`,
              body: payload,
              headers: r['@odata.etag'] ? { 'If-Match': r['@odata.etag'] } : { 'If-Match': '*' },
            })),
            { chunkSize: 100, onProgress: (done, total) => (progress.value = { done, total }) }
          )
        : await runBulkWrite({
            mode: 'update',
            entitySet: set,
            logicalName: entity.value.logicalName,
            primaryId: idField,
			items: rows.map((r) => ({ id: r[idField], payload })),
			onProgress: (done, total) => (progress.value = { done, total }),
		  })
	  const successfulUndo = undo ? { ...undo, records: undo.records.filter((_, index) => res[index]?.ok) } : null
      logOp('update', rows, res, {
        summary: plan.map((f) => f.label).join(', '),
        // компактный список «поле → новое значение»: доступен даже если снимок отката не сохранился
        changes: plan.map((f) => ({ label: f.label, next: f.newDisplay ?? '' })),
		undoable: Boolean(successfulUndo?.records.length),
		undo: successfulUndo?.records.length ? successfulUndo : null,
      })
      finish(rows, res)
      return
    } else if (op === 'create') {
      const { payload, plan } = await buildFieldsPayload(creates.value)
      if (!Object.keys(payload).length) throw new Error('Добавьте хотя бы одно поле')
      creating = Math.max(1, parseInt(createCount.value) || 1)
      if (creating > 50000) throw new Error('Не больше 50 000 записей за раз')
      running.value = true
      progress.value = { done: 0, total: creating }
      const res = await runBulkWrite({
        mode: 'create',
        entitySet: set,
        logicalName: entity.value.logicalName,
        primaryId: idField,
        items: Array.from({ length: creating }, () => ({ payload })),
        onProgress: (done, total) => (progress.value = { done, total }),
      })
      results.value = res.map((x, i) => ({
        id: x.entityId || '—',
        name: 'Создание #' + (i + 1),
        ok: x.ok,
        error: x.error || '',
      }))
      const createdIds = res.filter((x) => x.ok && x.entityId).map((x) => x.entityId)
      logOp('create', res, res, {
        summary: plan.map((f) => f.label).join(', '),
        undoable: createdIds.length > 0,
        undo: createdIds.length ? { kind: 'delete', set, ids: createdIds } : null,
      })
      running.value = false
      return
    } else if (op === 'associate' || op === 'disassociate') {
      const rel = currentRel.value
      if (!rel) throw new Error('Выберите связь N:N')
      const tid = typeof assocTarget.value === 'object' ? assocTarget.value.id : ''
      if (!tid) throw new Error('Выберите запись для связи')
      const nav =
        rel.Entity1LogicalName === entityName.value
          ? rel.Entity1NavigationPropertyName
          : rel.Entity2NavigationPropertyName
      const otherSet = entityByLogicalName(relOtherEntity.value).entitySet
      requests = rows.map((r) =>
        op === 'associate'
          ? {
              method: 'POST',
              path: `${set}(${r[idField]})/${nav}/$ref`,
              body: { '@odata.id': apiBase() + `${otherSet}(${tid})` },
            }
          : { method: 'DELETE', path: `${set}(${r[idField]})/${nav}(${tid})/$ref` }
      )
    } else if (op === 'workflow') {
      if (!workflowId.value) throw new Error('Выберите процесс')
      requests = rows.map((r) => ({
        method: 'POST',
        path: `workflows(${workflowId.value})/Microsoft.Dynamics.CRM.ExecuteWorkflow`,
        body: { EntityId: r[idField] },
      }))
    } else if (op === 'action') {
      const name = actionName.value.trim()
      if (!name) throw new Error('Укажите имя действия / Custom API')
      if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(name)) throw new Error('Имя действия содержит недопустимые символы')
      let params = {}
      if (actionParams.value.trim()) {
        try {
          params = JSON.parse(actionParams.value)
        } catch {
          throw new Error('Параметры должны быть валидным JSON')
        }
      }
      const qualified = name.includes('.') ? name : 'Microsoft.Dynamics.CRM.' + name
      requests = rows.map((r) => ({
        method: 'POST',
        path: `${set}(${r[idField]})/${qualified}`,
        body: params,
      }))
    } else if (op === 'files') {
      if (!fileColumn.value) throw new Error('Выберите файловую колонку')
      if (fileOp.value === 'clear') {
        requests = rows.map((r) => ({
          method: 'DELETE',
          path: `${set}(${r[idField]})/${fileColumn.value}`,
        }))
      } else {
        const file = fileInput.value?.files?.[0]
        if (!file) throw new Error('Выберите файл для загрузки')
        running.value = true
        const res = await uploadFileToRows(rows, fileColumn.value, file)
        logOp('files', rows, res, { summary: fileColumn.value + ' · upload: ' + file.name, undoable: false })
        finish(rows, res)
        return
      }
    }
  } catch (e) {
    opError.value = e.message
    running.value = false
    return
  }

  running.value = true
  progress.value = { done: 0, total: requests.length }
  try {
    const res = await executeInChunks(requests, {
      chunkSize: 100,
      onProgress: (done, total) => (progress.value = { done, total }),
    })
    logGenericOp(op, rows, res)
    finish(rows, res)
  } catch (e) {
    opError.value = e.message
  } finally {
    running.value = false
    confirmDelete.value = ''
  }
}

// журналирование операций общего пути (delete / associate / workflow / action / files)
function logGenericOp(op, rows, res) {
  const set = entity.value.entitySet
  const idField = entity.value.primaryId
  const okIds = rows.filter((r, i) => res[i]?.ok).map((r) => r[idField])
  if (op === 'delete') {
    logOp('delete', rows, res, {
      summary: '',
      undoable: okIds.length > 0,
      undo: okIds.length ? { kind: 'restore', set, ids: okIds } : null,
    })
  } else if (op === 'associate' || op === 'disassociate') {
    const rel = currentRel.value
    const nav =
      rel.Entity1LogicalName === entityName.value
        ? rel.Entity1NavigationPropertyName
        : rel.Entity2NavigationPropertyName
    const tid = typeof assocTarget.value === 'object' ? assocTarget.value.id : ''
    const otherSet = entityByLogicalName(relOtherEntity.value)?.entitySet
    const summary = `${rel.SchemaName} → ${assocTarget.value?.name || tid}`
    logOp(op, rows, res, {
      summary,
      undoable: okIds.length > 0,
      undo: okIds.length
        ? { kind: op === 'associate' ? 'disassociate' : 'associate', set, nav, targetId: tid, otherSet, ids: okIds }
        : null,
    })
  } else if (op === 'workflow') {
    const wf = workflows.value.find((w) => w.workflowid === workflowId.value)
    logOp('workflow', rows, res, { summary: wf?.name || workflowId.value, undoable: false })
  } else if (op === 'action') {
    logOp('action', rows, res, { summary: actionName.value.trim(), undoable: false })
  } else if (op === 'files') {
    logOp('files', rows, res, { summary: fileColumn.value + ' · ' + fileOp.value, undoable: false })
  }
}

function finish(rows, res) {
  results.value = rows.map((r, i) => ({
    id: r[entity.value.primaryId],
    name: r[entity.value.primaryName] || '',
    ok: res[i]?.ok || false,
    error: res[i]?.error || '',
  }))
  // удалённые записи убираем из выборки — грид отражает реальность
  if (operation.value === 'delete' && records.value) {
    const idField = entity.value.primaryId
    const okIds = new Set(rows.filter((r, i) => res[i]?.ok).map((r) => r[idField]))
    if (okIds.size) records.value = records.value.filter((r) => !okIds.has(r[idField]))
  }
  // одиночная запись: после удаления закрываем карточку, после прочего — обновляем её
  if (querySource.value === 'single' && singleRaw.value) {
    if (operation.value === 'delete' && res[0]?.ok) singleRaw.value = null
    else if (res[0]?.ok) fetchSingle().catch(() => {})
  }
  running.value = false
}

// ── экспорт в Excel: диалог с выбором колонок и связей ──
const exportOpen = ref(false)
const exportBusy = ref(false)
const exportError = ref('')
const exportCols = ref([]) // текущие колонки предпросмотра с чекбоксами
const exportRelChoices = ref([]) // связи, которых нет в выборке — дозагрузим

function openExport() {
  exportError.value = ''
  exportCols.value = previewCols.value.map((c) => ({ ...c, checked: true }))
  const existing = new Set(query.expands.map((x) => x.nav))
  const flat = querySource.value === 'builder' && rels.value
    ? [
        ...rels.value.manyToOne.map((x) => ({ ...x, typeLabel: 'N:1' })),
        ...rels.value.oneToMany.map((x) => ({ ...x, typeLabel: '1:N' })),
        ...rels.value.manyToMany.map((x) => ({ ...x, typeLabel: 'N:N' })),
      ].filter((x) => entityByLogicalName(x.target) && !existing.has(x.nav))
    : []
  exportRelChoices.value = flat.map((x) => ({
    nav: x.nav,
    kind: x.kind,
    target: x.target,
    typeLabel: x.typeLabel,
    label: entityByLogicalName(x.target)?.displayName || x.target,
    schema: x.schema,
    checked: false,
  }))
  exportOpen.value = true
}

// значение ячейки для файла: коллекции — полностью, а не «первые 3»
function exportCellValue(row, col) {
  if (col.expand && col.expand.kind === 'collection') {
    const arr = row[col.expand.nav] || []
    return arr
      .map((rec) =>
        col.expand.fields
          .map((f) => relFieldValue(rec, f))
          .filter(Boolean)
          .join(' · ')
      )
      .join('; ')
  }
  return cellValue(row, col)
}

async function doExport() {
  exportBusy.value = true
  exportError.value = ''
  try {
    const rows = target.value
    const idField = entity.value.primaryId
    const extra = exportRelChoices.value.filter((r) => r.checked)

    // выбранные связи, которых нет в данных, дозагружаем той же выборкой
    let navMap = null
    if (extra.length) {
      const qIdx = lastPath.value.indexOf('?')
      const setPart = qIdx > 0 ? lastPath.value.slice(0, qIdx) : entity.value.entitySet
      const params =
        qIdx > 0
          ? lastPath.value
              .slice(qIdx + 1)
              .split('&')
              .filter((p) => p && !p.startsWith('$select=') && !p.startsWith('$expand='))
          : []
      const ex = extra
        .map((r) => {
          const e = entityByLogicalName(r.target)
          const sel = [...new Set([e.primaryId, e.primaryName].filter(Boolean))].join(',')
          return `${r.nav}($select=${sel})`
        })
        .join(',')
      const path =
        `${setPart}?$select=${idField}&$expand=${encodeURIComponent(ex)}` +
        (params.length ? '&' + params.join('&') : '')
      loadingCount.value = 0
	  const page = await fetchPages(path, { maxRecords: records.value?.length || 5000, annotations: true, onPage: (n) => (loadingCount.value = n) })
      navMap = new Map(page.rows.map((r) => [r[idField], r]))
    }

    const cols = exportCols.value.filter((c) => c.checked)
    const data = rows.map((r) => {
      const obj = {}
      for (const c of cols) obj[c.label] = exportCellValue(r, c)
      for (const rel of extra) {
        const e = entityByLogicalName(rel.target)
        const src = navMap?.get(r[idField])?.[rel.nav]
        obj[`${rel.label} (${rel.typeLabel})`] =
          rel.kind === 'single'
            ? src
              ? (src[e.primaryName] ?? src[e.primaryId] ?? '')
              : ''
            : (src || []).map((x) => x[e.primaryName] ?? x[e.primaryId]).join('; ')
      }
      return obj
    })
    await exportRows(data, `${entity.value.logicalName}-выборка.xlsx`)
    exportOpen.value = false
  } catch (e) {
    exportError.value = e.message
  } finally {
    exportBusy.value = false
  }
}

// загрузка файла в файловую/image-колонку набора записей (бинарные PATCH вне $batch)
async function uploadFileToRows(rows, col, file) {
  const buf = await file.arrayBuffer()
  const headerFileName = /^[\x20-\x7E]+$/.test(file.name) ? file.name : encodeURIComponent(file.name)
  const set = entity.value.entitySet
  const idField = entity.value.primaryId
  const res = []
  let done = 0
  let idx = 0
  progress.value = { done: 0, total: rows.length }
  const delay = (header) => {
	const seconds = Number(header)
	if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
	const date = Date.parse(header || '')
	return Number.isNaN(date) ? 10000 : Math.max(0, date - Date.now())
  }
  const upload = async (row) => {
	for (let attempt = 0; ; attempt++) {
		const response = await fetch(apiBase() + `${set}(${row[idField]})/${col}`, {
			method: 'PATCH',
			headers: { ...(await authHeaders()), 'Content-Type': 'application/octet-stream', 'x-ms-file-name': headerFileName },
			body: buf,
		})
		if (response.status === 429 && attempt < 5) {
			await new Promise((resolve) => setTimeout(resolve, delay(response.headers.get('Retry-After'))))
			continue
		}
		if (response.status === 401) throw handleUnauthorized()
		if (response.ok) return { ok: true }
		let message = `HTTP ${response.status} ${response.statusText}`.trim()
		try {
			const payload = await response.json()
			message = payload.error?.message || message
		} catch {}
		return { ok: false, error: message }
	}
  }
  async function worker() {
    while (idx < rows.length) {
      const i = idx++
      try {
        res[i] = await upload(rows[i])
      } catch (e) {
        res[i] = { ok: false, error: e.message }
      }
      progress.value = { done: ++done, total: rows.length }
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker))
  return res
}

// Консоль Web API: свободный ввод запроса как текста.
// Формат: первая строка «МЕТОД путь» (или просто путь — тогда GET),
// дальше опциональные строки заголовков «Имя: значение», пустая строка, JSON-тело.
function parseConsoleInput(text) {
  const lines = text.split(/\r?\n/)
  let i = 0
  while (i < lines.length && !lines[i].trim()) i++
  const first = (lines[i] || '').trim()
  const m = first.match(/^(GET|POST|PATCH|PUT|DELETE)\s+(.+?)(?:\s+HTTP\/[\d.]+)?$/i)
  const method = m ? m[1].toUpperCase() : 'GET'
  let path = m ? m[2].trim() : first
  i++
  const headers = {}
  for (; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      break
    }
    const h = line.match(/^([\w-]+):\s*(.*)$/)
    if (!h) break
    headers[h[1]] = h[2]
  }
  const body = lines.slice(i).join('\n').trim()
  // принимаем и полный URL, и путь с /api/data/v9.x/ — приводим к относительному
  path = path
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/?api\/data\/v[\d.]+\//i, '')
    .replace(/^\//, '')
  return { method, path, headers, body }
}

async function runConsole() {
  consoleBusy.value = true
  consoleResult.value = ''
  try {
    const { method, path, headers, body } = parseConsoleInput(consoleText.value)
    if (!path) throw new Error(bulkDetails.value.consoleEmpty)
    let parsedBody
    if (body) {
      try {
        parsedBody = JSON.parse(body)
      } catch {
        throw new Error(t('invalidJsonBody'))
      }
    }
    const r = await api(path, { method, body: parsedBody, headers })
    consoleResult.value = r === null ? '204 No Content' : typeof r === 'string' ? r : JSON.stringify(r, null, 2)
  } catch (e) {
    consoleResult.value = 'Ошибка: ' + e.message
  } finally {
    consoleBusy.value = false
  }
}

const okCount = computed(() => results.value?.filter((r) => r.ok).length || 0)
const failed = computed(() => results.value?.filter((r) => !r.ok) || [])

async function exportErrors() {
  try {
    await exportRows(
    failed.value.map((r) => ({ ID: r.id, 'Имя': r.name, 'Ошибка': r.error })),
    'ошибки-операции.xlsx'
    )
  } catch (e) {
    opError.value = e.message
  }
}
</script>

<template>
  <header class="page-heading">
    <div>
      <span class="page-eyebrow">{{ t('eyebrowBulk') }}</span>
      <h1>{{ t('bulkOperations') }}</h1>
      <p>{{ bulkText.subtitle }}</p>
    </div>
    <div class="page-heading-badge"><span></span> XRM Web API · v9.2</div>
  </header>

  <section class="profile-strip">
	<div class="profile-strip-title"><span>PF</span><div><b>{{ t('profiles') }}</b><small>{{ t('profile') }} · {{ entityName || 'Dataverse' }}</small></div></div>
	<ComboBox :model-value="profileId" :options="profileOptions" :placeholder="t('noProfiles')" clearable @update:model-value="selectProfile" />
	<input v-model="profileName" type="text" :placeholder="t('profileName')" />
	<button class="secondary" :disabled="!profileId" @click="applyProfile">{{ t('applyProfile') }}</button>
	<button @click="saveProfile">{{ t('saveProfile') }}</button>
	<button v-if="profileId" class="secondary profile-delete" @click="profileDeleteOpen = true">{{ t('deleteProfile') }}</button>
	<span v-if="profileMessage" class="profile-message">{{ profileMessage }}</span>
  </section>

  <!-- табы режимов — вверху страницы -->
  <div class="page-tabs">
    <button
      v-for="t in PAGE_TABS"
      :key="t.id"
      :class="{ active: querySource === t.id }"
      @click="querySource = t.id"
    >
      {{ t.label }}
    </button>
  </div>

  <div class="bulk-workspace">
    <!-- ── Выборка (Retrieve Multiple / Predefined Query / Retrieve Single) ── -->
    <div v-if="querySource !== 'console'" class="panel query-panel" :class="{ 'panel-compact': !attrs.length }">
      <label class="field">
        <span>{{ bulkText.entity }}</span>
        <ComboBox
          v-model="entityName"
          :options="entityOptions"
          :placeholder="bulkText.chooseEntity"
          storage-key="dbt-recent-entities"
          @update:model-value="onEntityChange"
        />
      </label>

      <p v-if="loadingAttrs" class="meta-loading"><span class="spinner-sm"></span>{{ t('loadingMetadata') }}</p>

      <template v-if="attrs.length">
        <QueryBuilder v-if="querySource === 'builder'" :attrs="attrs" :entity="entity" :query="query" :relationships="rels" />

        <!-- Конструктор OData-запроса -->
        <template v-else-if="querySource === 'manual'">
          <div class="odata-modebar">
			<label><span>{{ t('requestType') }}</span><select v-model="manual.method"><option>GET</option><option>POST</option><option>PATCH</option><option>PUT</option><option>DELETE</option></select></label>
			<div class="odata-mode-switch">
				<button :class="{ active: !manual.rawMode }" :disabled="manual.method !== 'GET'" @click="manual.rawMode = false">{{ t('visualMode') }}</button>
				<button :class="{ active: manual.rawMode }" @click="manual.rawMode = true">{{ t('rawMode') }}</button>
			</div>
			<button class="link" :disabled="manual.method !== 'GET'" @click="copyFromBuilder">← {{ t('fromBuilder') }}</button>
          </div>

          <template v-if="!manual.rawMode">
            <div class="qb-section">{{ t('selectColumns') }}</div>
            <div class="qb-columns">
              <span v-for="(c, i) in manual.select" :key="c" class="qb-chip">
                {{ attrByName[c]?.displayName || c }}
                <button class="qb-chip-x" @click="manual.select.splice(i, 1)">×</button>
              </span>
              <span class="qb-add-col-cbx">
                <ComboBox
                  :model-value="''"
                  :options="fieldOptions.filter((o) => !manual.select.includes(o.value))"
                  :placeholder="t('column')"
                  @update:model-value="manualAddColumn"
                />
              </span>
            </div>
            <div class="qb-section" style="display: flex; align-items: center; gap: 12px">
              {{ t('filterConditions') }}
              <div class="odata-mode-switch">
                <button :class="{ active: manualFilterMode === 'visual' }" @click="manualFilterMode = 'visual'">{{ t('visualMode') }}</button>
                <button :class="{ active: manualFilterMode === 'raw' }" @click="manualFilterMode = 'raw'">{{ t('rawMode') }}</button>
              </div>
            </div>
            <template v-if="manualFilterMode === 'visual'">
              <QueryBuilder :attrs="attrs" :entity="entity" :query="manualFilterQuery" filter-only />
              <p v-if="manual.filter" class="muted" style="margin: 4px 0 10px; font-size: 12px; word-break: break-all">
                $filter = {{ manual.filter }}
              </p>
            </template>
            <label v-else class="field">
              <textarea v-model="manual.filter" rows="2" placeholder="statecode eq 0 and contains(name,'Contoso')"></textarea>
            </label>
            <div class="qb-order">
              <label>
                {{ t('sorting') }}
                <span class="qb-order-cbx">
                  <ComboBox v-model="manual.orderBy" :options="fieldOptions" :placeholder="t('none')" clearable />
                </span>
              </label>
              <select v-model="manual.orderDir" :disabled="!manual.orderBy" style="width: auto">
                <option value="asc">{{ t('ascending') }}</option>
                <option value="desc">{{ t('descending') }}</option>
              </select>
              <label>
                {{ t('limit') }}
                <input type="text" v-model="manual.top" :placeholder="t('all')" style="width: 90px" />
              </label>
              <label class="inline-check">
                <input type="checkbox" v-model="manual.count" />
                {{ t('includeCount') }}
              </label>
            </div>
            <div class="qb-section" style="display: flex; align-items: center; gap: 12px">
              {{ t('relatedData') }}
              <div class="odata-mode-switch">
                <button :class="{ active: manualExpandMode === 'visual' }" @click="manualExpandMode = 'visual'">{{ t('visualMode') }}</button>
                <button :class="{ active: manualExpandMode === 'raw' }" @click="manualExpandMode = 'raw'">{{ t('rawMode') }}</button>
              </div>
            </div>
            <template v-if="manualExpandMode === 'visual'">
              <QueryBuilder :attrs="attrs" :entity="entity" :query="manualExpandQuery" :relationships="rels" expand-only />
              <p v-if="manual.expand" class="muted" style="margin: 4px 0 10px; font-size: 12px; word-break: break-all">
                $expand = {{ manual.expand }}
              </p>
            </template>
            <label v-else class="field">
              <input type="text" v-model="manual.expand" placeholder="primarycontactid($select=fullname)" />
            </label>
          </template>
          <label v-else class="field">
            <span>{{ t('requestPath') }} (/api/data/v9.2/…)</span>
            <textarea v-model="manual.raw" rows="3" :placeholder="entity.entitySet + `?$select=name&$filter=statecode eq 0&$top=100`"></textarea>
          </label>
		  <label v-if="['POST', 'PATCH', 'PUT'].includes(manual.method)" class="field">
			<span>{{ t('requestBody') }}</span>
			<textarea v-model="manual.body" rows="4" placeholder='{ "name": "Example" }'></textarea>
		  </label>
		  <label class="field">
			<span>{{ t('requestHeaders') }}</span>
			<textarea v-model="manual.headers" rows="2" placeholder='{ "Prefer": "return=representation" }'></textarea>
		  </label>

          <div class="qb-odata" style="display: flex; gap: 10px; align-items: flex-start">
            <span style="flex: 1; word-break: break-all">{{ manualPreviewPath }}</span>
            <button class="link" style="flex: none" @click="copyUrl">
              {{ copied ? t('copied') + ' ✓' : t('copyUrl') }}
            </button>
          </div>
		  <pre v-if="manualResponse" class="qb-odata manual-response">{{ manualResponse }}</pre>
        </template>

        <label v-else-if="querySource === 'view'" class="field">
          <span>{{ bulkText.view }}</span>
          <ComboBox v-model="viewId" :options="viewOptions" :placeholder="bulkText.chooseView" />
        </label>

        <template v-else-if="querySource === 'fetchxml'">
          <div class="feature-note">
            <span class="feature-note-mark">FX</span>
            <p><b>FetchXML query</b>{{ bulkDetails.fetchNote }}</p>
          </div>
          <label class="field">
            <span>FetchXML</span>
            <textarea v-model="fetchXml" class="code-editor" rows="12" spellcheck="false"></textarea>
          </label>
        </template>

        <!-- Одна запись (Retrieve Single): только поиск записи -->
        <template v-else-if="querySource === 'single'">
          <label class="field">
            <span>{{ bulkText.record }}</span>
            <LookupPicker :attr="singleAttr" v-model="singleValue" :placeholder="bulkText.findRecord" />
          </label>
          <div class="toolbar">
            <button :disabled="!singleValue" @click="fetchSingle">{{ bulkText.showRecord }}</button>
            <button v-if="singleRaw" class="link" @click="singleRaw = null">{{ bulkText.hide }}</button>
          </div>

          <template v-if="singleRaw">
            <!-- выбор полей для отображения + живой фильтр -->
            <div class="qb-section">{{ bulkDetails.singleFieldsLabel }}</div>
            <div class="qb-columns">
              <span v-for="(n, i) in singleFieldsSel" :key="n" class="qb-chip">
                {{ attrByName[n]?.displayName || n }}
                <button class="qb-chip-x" @click="singleFieldsSel.splice(i, 1)">×</button>
              </span>
              <span class="qb-add-col-cbx">
                <ComboBox
                  :model-value="''"
                  :options="fieldOptions.filter((o) => !singleFieldsSel.includes(o.value))"
                  :placeholder="t('column')"
                  @update:model-value="singleAddField"
                />
              </span>
              <input
                type="search"
                v-model="singleFilter"
                :placeholder="bulkDetails.singleFilterPh"
                style="flex: 0 1 300px; margin-left: auto"
              />
            </div>

            <!-- карточка записи: сетка полей как на форме Dynamics -->
            <div class="record-grid" style="margin-top: 6px">
              <div
                v-for="f in singleFields"
                :key="f.key"
                class="record-field"
                :title="copiedFieldKey === f.key ? '' : bulkDetails.clickToCopy"
                @click="copyFieldValue(f)"
              >
                <small>{{ f.label }}</small>
                <b :class="{ 'record-empty': f.value === '—' || f.value === '' }">
                  {{ copiedFieldKey === f.key ? bulkDetails.copied : f.value || '—' }}
                </b>
              </div>
            </div>
          </template>
        </template>

        <!-- Поиск и догрузка — только для списочных режимов -->
        <template v-if="querySource !== 'single'">
          <div class="toolbar" style="margin-top: 12px">
            <button :disabled="loading" @click="preview">
              {{ loading ? t('loading') : querySource === 'manual' && manual.method !== 'GET' ? t('executeRequest') : t('previewRecords') }}
            </button>
            <span v-if="(loading || loadingMore) && loadingCount" class="badge neutral">
              {{ formatText(bulkText.loaded, { count: loadingCount.toLocaleString(i18n.locale) }) }}
            </span>
            <span v-if="records && !loading && !(querySource === 'manual' && manual.method !== 'GET')" class="badge ok">{{ bulkText.found }} {{ records.length.toLocaleString(i18n.locale) }}</span>
            <span v-if="serverCount !== null && !(querySource === 'manual' && manual.method !== 'GET')" class="badge neutral">{{ bulkText.serverTotal }} {{ serverCount.toLocaleString(i18n.locale) }}</span>
            <button v-if="nextLink && !(querySource === 'manual' && manual.method !== 'GET')" class="secondary" :disabled="loadingMore" @click="loadMore">
              {{ loadingMore ? bulkText.loadingMore : bulkText.loadMore }}
            </button>
          </div>
          <!-- готовый запрос — можно сразу использовать в fetch API -->
          <div
            v-if="querySource === 'builder' || (querySource === 'view' && viewPath)"
            class="qb-odata"
            style="display: flex; gap: 10px; align-items: flex-start"
          >
            <span style="flex: 1; word-break: break-all">{{ querySource === 'builder' ? builderPath : viewPath }}</span>
            <button class="link" style="flex: none" @click="copyPath(querySource === 'builder' ? builderPath : viewPath)">
              {{ copied ? t('copied') + ' ✓' : t('copyUrl') }}
            </button>
          </div>
        </template>
      </template>

      <p v-if="error" class="error">{{ error }}</p>
    </div>

    <!-- ── Результаты ── -->
    <div v-if="records && records.length && listMode && !(querySource === 'manual' && manual.method !== 'GET')" class="panel">
      <ResultsGrid
        :rows="records"
        :columns="previewCols"
        :id-key="entity.primaryId"
        :cell-value="cellValue"
        :clickable-keys="expandColKeys"
        @update:filtered="filteredRecords = $event"
        @update:selected-ids="selectedIds = $event"
        @cell-click="openRelPop"
        @export="openExport"
      />
      <p v-if="expandColKeys.length" class="muted" style="margin: 8px 0 0; font-size: 12px">
        {{ bulkDetails.relationHint }}
      </p>
    </div>

    <!-- Диалог экспорта: колонки + связи -->
    <Teleport to="body">
      <template v-if="exportOpen">
        <div class="relpop-backdrop" style="background: rgba(8, 18, 42, 0.35)" @mousedown="exportOpen = false"></div>
        <div class="export-dialog">
          <div class="relpop-head">
            <b>{{ t('exportExcel') }}</b>
            <span class="muted" style="font-size: 12px">{{ target.length.toLocaleString(i18n.locale) }} {{ t('records') }}</span>
            <button class="qb-x" @click="exportOpen = false">×</button>
          </div>
          <div class="export-body">
            <div class="qb-section">{{ bulkDetails.tableColumns }}</div>
            <div class="export-grid">
              <label v-for="c in exportCols" :key="c.key" class="export-check">
                <input type="checkbox" v-model="c.checked" />
                <span>{{ c.label }}</span>
              </label>
            </div>
            <template v-if="exportRelChoices.length">
              <div class="qb-section">{{ bulkDetails.exportRelations }}</div>
              <div class="export-grid">
                <label v-for="r in exportRelChoices" :key="r.nav" class="export-check" :title="r.schema">
                  <input type="checkbox" v-model="r.checked" />
                  <span>{{ r.label }}</span>
                  <span class="cbx-badge">{{ r.typeLabel }}</span>
                </label>
              </div>
            </template>
          </div>
          <div class="export-foot">
            <button :disabled="exportBusy || !exportCols.some((c) => c.checked)" @click="doExport">
              {{ exportBusy ? bulkDetails.preparingFile + (loadingCount ? ' · ' + loadingCount.toLocaleString(i18n.locale) : '') : bulkDetails.export }}
            </button>
            <span v-if="exportError" class="error">{{ exportError }}</span>
          </div>
        </div>
      </template>
    </Teleport>

    <!-- Поповер: поля связанной записи -->
    <Teleport to="body">
      <template v-if="relPop.open">
        <div class="relpop-backdrop" @mousedown="relPop.open = false"></div>
        <div class="relpop" :style="relPop.style">
          <div class="relpop-head">
            <b>{{ relPop.col.expand.label }}</b>
            <span class="cbx-badge">{{ relPop.col.expand.typeLabel }}</span>
            <span class="muted" style="font-size: 12px">{{ relPopRecords.length }} {{ t('records') }}</span>
            <button class="qb-x" @click="relPop.open = false">×</button>
          </div>
          <div class="relpop-body">
            <div v-for="(rec, i) in relPopRecords" :key="i" class="relpop-rec">
              <div v-for="f in relPop.col.expand.fields" :key="f.name" class="relpop-field">
                <span class="relpop-label">{{ f.label }}</span>
                <span class="relpop-value">{{ relFieldValue(rec, f) || '—' }}</span>
              </div>
            </div>
            <p v-if="!relPopRecords.length" class="muted" style="padding: 10px 14px">{{ bulkDetails.noRelated }}</p>
            <div v-if="relPopNextLink" style="padding: 8px 14px">
              <button class="link" :disabled="relPopLoading" @click="loadAllRelated">
                {{ relPopLoading ? t('loading') : bulkDetails.loadRelated }}
              </button>
            </div>
          </div>
        </div>
      </template>
    </Teleport>

    <!-- ── Операция: когда выборка выполнена или открыта одиночная запись ── -->
    <div
      v-if="
        attrs.length &&
        ((listMode && records && records.length) || (querySource === 'single' && singleRaw)) &&
        !(querySource === 'manual' && manual.method !== 'GET')
      "
      class="panel"
    >
      <label class="field">
        <span>{{ bulkText.operation }}</span>
        <select v-model="operation">
          <optgroup :label="bulkText.data">
            <option value="update">{{ bulkText.update }}</option>
            <option value="create">{{ bulkText.create }}</option>
            <option value="delete">{{ bulkText.delete }}</option>
          </optgroup>
          <optgroup :label="bulkText.relationships">
            <option value="associate">{{ bulkText.associate }}</option>
            <option value="disassociate">{{ bulkText.disassociate }}</option>
          </optgroup>
          <optgroup :label="bulkText.processes">
            <option value="workflow">{{ bulkText.workflow }}</option>
            <option value="action">{{ bulkText.action }}</option>
          </optgroup>
          <optgroup :label="bulkText.files">
            <option value="files">{{ bulkText.fileData }}</option>
          </optgroup>
        </select>
      </label>

      <p v-if="needsRecords && !records" class="muted">
        {{ bulkText.operationNeedsRecords }}
      </p>
      <p v-else-if="needsRecords && records && !recordsActionable" class="error">
        {{ bulkDetails.aggregateBlocked }}
      </p>

      <!-- Update / Create: строки поле → значение -->
      <template v-if="operation === 'update' || operation === 'create'">
        <table class="grid" style="margin-bottom: 12px">
          <thead><tr><th>{{ bulkDetails.field }}</th><th>{{ operation === 'update' ? bulkText.newValue : bulkText.value }}</th></tr></thead>
          <tbody>
            <tr v-for="(u, i) in operation === 'update' ? updates : creates" :key="i">
              <td>
                <ComboBox
                  v-model="u.attrName"
                  :options="writeFieldOptions"
                  :placeholder="t('field')"
                  clearable
                  @update:model-value="u.value = ''"
                />
              </td>
              <td>
                <LookupPicker
                  v-if="rowKind(u) === 'lookup'"
                  :attr="attrByName[u.attrName]"
                  v-model="u.value"
                />
                <select v-else-if="rowKind(u) === 'picklist' || rowKind(u) === 'bool'" v-model="u.value">
                  <option value="">{{ operation === 'update' ? bulkDetails.clearField : '—' }}</option>
                  <option
                    v-for="o in rowOptions(u).length ? rowOptions(u) : [{ value: true, label: t('yes') }, { value: false, label: t('no') }]"
                    :key="String(o.value)"
                    :value="o.value"
                  >
                    {{ o.label }}
                  </option>
                </select>
                <input v-else-if="rowKind(u) === 'date'" type="date" v-model="u.value" />
                <input v-else type="text" v-model="u.value" />
              </td>
            </tr>
          </tbody>
        </table>
        <div class="toolbar">
          <button class="secondary" @click="addRow(operation === 'update' ? updates : creates)">{{ bulkText.addField }}</button>
          <label v-if="operation === 'create'" style="display: flex; align-items: center; gap: 8px">
            {{ bulkText.copies }}
            <input type="text" v-model="createCount" style="width: 90px" />
          </label>
        </div>
      </template>

      <!-- Associate / Disassociate -->
      <template v-if="operation === 'associate' || operation === 'disassociate'">
        <p v-if="!relationships.length" class="muted">{{ bulkDetails.loadingRelations }}</p>
        <label class="field">
          <span>{{ bulkDetails.manyToMany }}</span>
          <ComboBox
            v-model="relName"
            :options="relOptions"
            :placeholder="bulkDetails.chooseRelation"
            stacked
            :pop-width="520"
            @update:model-value="assocTarget = ''"
          />
        </label>
        <label v-if="relName" class="field">
          <span>{{ operation === 'associate' ? bulkSafety.link : bulkSafety.unlink }}</span>
          <LookupPicker :attr="assocAttr" v-model="assocTarget" />
        </label>
      </template>

      <!-- Execute Workflow -->
      <template v-if="operation === 'workflow'">
        <p v-if="!workflows.length" class="muted">{{ bulkDetails.loadingProcesses }}</p>
        <label class="field">
          <span>{{ bulkDetails.process }}</span>
          <ComboBox v-model="workflowId" :options="workflowOptions" :placeholder="bulkDetails.chooseProcess" />
        </label>
      </template>

      <!-- Execute Action / Custom API -->
      <template v-if="operation === 'action'">
        <label class="field">
          <span>{{ bulkDetails.actionName }}</span>
          <input type="text" v-model="actionName" placeholder="e.g. new_MyAction" />
        </label>
        <label class="field">
          <span>{{ bulkDetails.parameters }}</span>
          <textarea v-model="actionParams" rows="3" placeholder='{ "Param1": "value" }'></textarea>
        </label>
      </template>

      <!-- Manage File / Image Data -->
      <template v-if="operation === 'files'">
        <p v-if="!fileAttrOptions.length" class="muted">{{ bulkDetails.noFileColumns }}</p>
        <template v-else>
          <label class="field">
            <span>{{ bulkDetails.fileColumn }}</span>
            <ComboBox v-model="fileColumn" :options="fileAttrOptions" :placeholder="t('column')" />
          </label>
          <label class="field">
            <span>{{ bulkDetails.action }}</span>
            <select v-model="fileOp">
              <option value="upload">{{ bulkDetails.uploadAll }}</option>
              <option value="clear">{{ bulkDetails.clearAll }}</option>
            </select>
          </label>
          <label v-if="fileOp === 'upload'" class="field">
            <span>{{ bulkDetails.file }}</span>
            <input ref="fileInput" type="file" />
          </label>
        </template>
      </template>

      <!-- Delete подтверждение -->
      <template v-if="operation === 'delete'">
        <label class="field">
          <span class="error">{{ formatText(bulkSafety.delete, { count: target.length.toLocaleString(i18n.locale) }) }}</span>
          <input type="text" v-model="confirmDelete" />
        </label>
      </template>

      <label v-if="operation === 'update' || operation === 'delete'" class="safety-option">
        <input type="checkbox" v-model="optimistic" />
        <span><b>{{ bulkDetails.concurrency }}</b>{{ bulkDetails.concurrencyText }}</span>
      </label>

      <div v-if="running">
        <div class="progress"><div :style="{ width: (progress.done / (progress.total || 1)) * 100 + '%' }" /></div>
        <p class="muted">{{ progress.done }} / {{ progress.total }}</p>
      </div>

      <p v-if="opError" class="error">{{ opError }}</p>

      <button
        :class="{ danger: operation === 'delete' }"
        :disabled="running || (needsRecords && (!target.length || !recordsActionable))"
        @click="run"
      >
        {{ running ? bulkText.executing : OP_LABELS[operation] }}
        <template v-if="needsRecords">({{ target.length.toLocaleString('ru') }})</template>
        <template v-else>({{ createCount }})</template>
      </button>
      <p v-if="records && target.length !== records.length && needsRecords" class="muted" style="margin-top: 8px">
        {{ formatText(bulkSafety.target, { count: target.length.toLocaleString(i18n.locale) }) }}
        ({{ selectedIds.size ? bulkSafety.checked : bulkSafety.filtered }};
        {{ formatText(bulkSafety.total, { count: records.length.toLocaleString(i18n.locale) }) }})
      </p>
    </div>

    <!-- ── Результаты операции ── -->
    <div v-if="results && (listMode || querySource === 'single') && !(querySource === 'manual' && manual.method !== 'GET')" class="panel">
      <p>
        {{ bulkText.success }} <b class="ok">{{ okCount }}</b>, {{ bulkText.errors }}
        <b :class="failed.length ? 'error' : ''">{{ failed.length }}</b>
      </p>
      <div v-if="failed.length" class="scroll" style="margin-bottom: 12px">
        <table class="grid">
          <thead><tr><th>ID</th><th>{{ bulkText.name }}</th><th>{{ bulkText.error }}</th></tr></thead>
          <tbody>
            <tr v-for="(r, i) in failed" :key="i">
              <td>{{ r.id }}</td>
              <td>{{ r.name }}</td>
              <td style="max-width: 500px">{{ r.error }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <button v-if="failed.length" class="secondary" @click="exportErrors">{{ bulkText.exportErrors }}</button>
    </div>

    <!-- ── Консоль Web API: произвольный запрос текстом ── -->
    <div v-if="querySource === 'console'" class="panel">
      <p class="muted" style="margin: 0 0 12px">
        {{ bulkDetails.consoleNote }}
      </p>
      <textarea
        v-model="consoleText"
        rows="9"
        spellcheck="false"
        style="width: 100%; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 13px"
        :placeholder="'WhoAmI\n\nGET accounts?$select=name&$top=10\n\nPOST new_MyCustomApi\nPrefer: return=representation\n\n{ &quot;Param&quot;: &quot;value&quot; }'"
      ></textarea>
      <div class="toolbar" style="margin-top: 10px">
        <button :disabled="consoleBusy || !consoleText.trim()" @click="runConsole">
          {{ consoleBusy ? bulkText.executing : bulkDetails.execute }}
        </button>
      </div>
      <pre v-if="consoleResult" class="qb-odata" style="max-height: 420px; overflow: auto; white-space: pre-wrap">{{ consoleResult }}</pre>
    </div>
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
</template>

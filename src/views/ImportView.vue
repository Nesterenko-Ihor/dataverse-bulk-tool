<script setup>
import { ref, computed, watch } from 'vue'
import { store } from '../store.js'
import { readWorkbook, sheetData, exportRows } from '../services/excel.js'
import { loadEntities, loadAttributes, entityByLogicalName } from '../services/metadata.js'
import { buildPayload, isGuid, cleanGuid } from '../services/convert.js'
import { runBulkWrite, executeInChunks } from '../services/batch.js'
import { collectLookupNeeds, resolveLookupNames } from '../services/lookups.js'
import { logOperation } from '../services/oplog.js'
import ComboBox from '../components/ComboBox.vue'
import ResultsGrid from '../components/ResultsGrid.vue'
import { i18n, numberLocale, t } from '../i18n.js'

const step = ref(1)
const text = computed(() => ({
	ru: { title: 'Импорт из Excel', subtitle: 'Проверяйте, сопоставляйте и загружайте данные в Dataverse с контролем каждой строки.', source: 'Источник', fileSheet: 'Файл и лист', mapping: 'Маппинг', tableFields: 'Таблица и поля', validation: 'Проверка', rowValidation: 'Валидация строк', result: 'Результат', executionReport: 'Отчёт выполнения', chooseSource: 'Выберите источник данных', chooseSourceText: 'Перетащите файл в область или выберите его на компьютере.', dropFile: 'Перетащите Excel-файл сюда', fileInfo: 'XLSX, XLS или CSV · до 100 МБ', rowsColumns: '{rows} строк · {columns} колонок', replaceFile: 'Заменить файл', chooseFile: 'Выбрать файл', sheet: 'Лист', continue: 'Продолжить', entity: 'Сущность', chooseEntity: '— выберите сущность —', mode: 'Режим', create: 'Создание (POST)', update: 'Обновление (PATCH, только существующие)', upsert: 'Upsert (PATCH, создать если нет)', idColumn: 'Колонка с ID записи (GUID)', choose: '— выберите —', loadingAttributes: 'Загрузка атрибутов…', mapped: 'Сопоставлено колонок: {mapped} из {total}', excelColumn: 'Колонка Excel', dataverseField: 'Поле Dataverse', skip: '— пропустить —', back: 'Назад', validating: 'Проверка и поиск лукапов…', validate: 'Проверить данные', ready: 'Готово к отправке:', rows: 'строк', withErrors: 'с ошибками:', skipped: '(строки с ошибками будут пропущены)', excelRow: 'Строка Excel', field: 'Поле', error: 'Ошибка', running: 'Выполняется…', run: 'Запустить ({count} строк)', success: 'Успешно:', errors: 'ошибок:', exportErrors: 'Выгрузить ошибки в Excel', newImport: 'Новый импорт', statusCol: 'Статус', recordIdCol: 'ID записи', newRecord: '(новая)', changesFor: 'Отчёт по строкам: что и на что изменено.', importTargetHint: 'В импорт попадут строки из таблицы — с учётом живых фильтров и чекбоксов. Ничего не отмечено — идут все отфильтрованные.' },
	en: { title: 'Import from Excel', subtitle: 'Validate, map and load data into Dataverse with row-level control.', source: 'Source', fileSheet: 'File and sheet', mapping: 'Mapping', tableFields: 'Table and fields', validation: 'Validation', rowValidation: 'Row validation', result: 'Result', executionReport: 'Execution report', chooseSource: 'Choose a data source', chooseSourceText: 'Drop a file here or select one from your computer.', dropFile: 'Drop an Excel file here', fileInfo: 'XLSX, XLS or CSV · up to 100 MB', rowsColumns: '{rows} rows · {columns} columns', replaceFile: 'Replace file', chooseFile: 'Choose file', sheet: 'Sheet', continue: 'Continue', entity: 'Table', chooseEntity: '— select a table —', mode: 'Mode', create: 'Create (POST)', update: 'Update (PATCH, existing only)', upsert: 'Upsert (PATCH, create if missing)', idColumn: 'Record ID column (GUID)', choose: '— select —', loadingAttributes: 'Loading attributes…', mapped: 'Mapped columns: {mapped} of {total}', excelColumn: 'Excel column', dataverseField: 'Dataverse field', skip: '— skip —', back: 'Back', validating: 'Validating and resolving lookups…', validate: 'Validate data', ready: 'Ready to send:', rows: 'rows', withErrors: 'with errors:', skipped: '(rows with errors will be skipped)', excelRow: 'Excel row', field: 'Field', error: 'Error', running: 'Running…', run: 'Run ({count} rows)', success: 'Successful:', errors: 'errors:', exportErrors: 'Export errors to Excel', newImport: 'New import', statusCol: 'Status', recordIdCol: 'Record ID', newRecord: '(new)', changesFor: 'Row report: what changed and to what.', importTargetHint: 'The import will take the rows from the table — respecting live filters and checkboxes. Nothing checked — all filtered rows go.' },
	it: { title: 'Importa da Excel', subtitle: 'Verifica, mappa e carica i dati in Dataverse con controllo per ogni riga.', source: 'Origine', fileSheet: 'File e foglio', mapping: 'Mappatura', tableFields: 'Tabella e campi', validation: 'Verifica', rowValidation: 'Validazione righe', result: 'Risultato', executionReport: 'Report esecuzione', chooseSource: 'Scegli l’origine dati', chooseSourceText: 'Trascina il file qui o selezionalo dal computer.', dropFile: 'Trascina qui un file Excel', fileInfo: 'XLSX, XLS o CSV · fino a 100 MB', rowsColumns: '{rows} righe · {columns} colonne', replaceFile: 'Sostituisci file', chooseFile: 'Scegli file', sheet: 'Foglio', continue: 'Continua', entity: 'Tabella', chooseEntity: '— seleziona una tabella —', mode: 'Modalità', create: 'Creazione (POST)', update: 'Aggiornamento (PATCH, solo esistenti)', upsert: 'Upsert (PATCH, crea se assente)', idColumn: 'Colonna ID record (GUID)', choose: '— seleziona —', loadingAttributes: 'Caricamento attributi…', mapped: 'Colonne mappate: {mapped} di {total}', excelColumn: 'Colonna Excel', dataverseField: 'Campo Dataverse', skip: '— ignora —', back: 'Indietro', validating: 'Verifica e ricerca lookup…', validate: 'Verifica dati', ready: 'Pronte per l’invio:', rows: 'righe', withErrors: 'con errori:', skipped: '(le righe con errori saranno ignorate)', excelRow: 'Riga Excel', field: 'Campo', error: 'Errore', running: 'Esecuzione…', run: 'Esegui ({count} righe)', success: 'Completate:', errors: 'errori:', exportErrors: 'Esporta errori in Excel', newImport: 'Nuova importazione', statusCol: 'Stato', recordIdCol: 'ID record', newRecord: '(nuova)', changesFor: 'Report per riga: cosa è cambiato e in cosa.', importTargetHint: 'L’importazione prenderà le righe della tabella — filtri live e caselle inclusi. Nessuna selezione — passano tutte le righe filtrate.' },
})[i18n.locale])
const errorText = computed(() => ({
	ru: { formats: 'Поддерживаются только файлы XLSX, XLS и CSV', size: 'Размер файла не должен превышать 100 МБ', emptyBook: 'В книге нет листов', readFile: 'Не удалось прочитать файл: {message}', readSheet: 'Не удалось прочитать лист: {message}', metadata: 'Не удалось загрузить метаданные: {message}', fields: 'Не удалось загрузить поля: {message}', idRequired: 'Для обновления/upsert выберите колонку с ID записи', duplicateField: 'Одно поле сопоставлено несколько раз: {fields}', invalidGuid: 'Не GUID: «{value}»', duplicateGuid: 'GUID повторяется в файле: {value}', excelRow: 'Строка Excel', error: 'Ошибка', fileName: 'ошибки-импорта.xlsx' },
	en: { formats: 'Only XLSX, XLS and CSV files are supported', size: 'The file must not exceed 100 MB', emptyBook: 'The workbook has no sheets', readFile: 'Could not read the file: {message}', readSheet: 'Could not read the sheet: {message}', metadata: 'Could not load metadata: {message}', fields: 'Could not load fields: {message}', idRequired: 'Select the record ID column for update/upsert', duplicateField: 'A field is mapped more than once: {fields}', invalidGuid: 'Not a GUID: “{value}”', duplicateGuid: 'GUID is duplicated in the file: {value}', excelRow: 'Excel row', error: 'Error', fileName: 'import-errors.xlsx' },
	it: { formats: 'Sono supportati solo file XLSX, XLS e CSV', size: 'Il file non deve superare 100 MB', emptyBook: 'La cartella di lavoro non contiene fogli', readFile: 'Impossibile leggere il file: {message}', readSheet: 'Impossibile leggere il foglio: {message}', metadata: 'Impossibile caricare i metadati: {message}', fields: 'Impossibile caricare i campi: {message}', idRequired: 'Seleziona la colonna ID record per aggiornamento/upsert', duplicateField: 'Un campo è mappato più volte: {fields}', invalidGuid: 'GUID non valido: “{value}”', duplicateGuid: 'GUID duplicato nel file: {value}', excelRow: 'Riga Excel', error: 'Errore', fileName: 'errori-importazione.xlsx' },
})[i18n.locale])

function interpolate(value, params) {
	for (const [key, replacement] of Object.entries(params)) value = value.replace(`{${key}}`, replacement)
	return value
}

// Шаг 1 — файл
const wb = ref(null)
const fileName = ref('')
const dragActive = ref(false)
const sheetNames = ref([])
const sheetName = ref('')
const headers = ref([])
const rows = ref([])

// грид предпросмотра: все строки файла с фильтрами/сортировкой/чекбоксами;
// дальше по конвейеру идут только отфильтрованные (и отмеченные) строки
const importFiltered = ref([])
const importSelected = ref(new Set())
const gridRows = computed(() => rows.value.map((r, i) => ({ __id: 'r' + i, __i: i, __r: r })))
const gridCols = computed(() => headers.value.map((h, i) => ({ key: i, label: h })))
const gridCellValue = (row, col) => {
  const v = row.__r[col.key]
  return v === null || v === undefined ? '' : v
}
const targetRows = computed(() => {
  const base = importFiltered.value
  if (!importSelected.value.size) return base
  return base.filter((r) => importSelected.value.has(r.__id))
})

watch(rows, () => {
  importFiltered.value = []
  importSelected.value = new Set()
})

// возврат на шаг 1 пересоздаёт грид с пустыми чекбоксами — сбрасываем и выбор,
// иначе кнопка «Продолжить» считает невидимые отметки
watch(step, (v) => {
  if (v === 1) importSelected.value = new Set()
})

// кнопка «Экспорт в Excel» в гриде предпросмотра — выгружает отфильтрованные строки файла
async function exportPreview(list) {
  const data = list.map((s) => {
    const o = {}
    headers.value.forEach((h, i) => (o[h] = s.__r[i]))
    return o
  })
  try {
    await exportRows(data, (fileName.value.replace(/\.[^.]+$/, '') || 'import') + '-preview.xlsx')
  } catch (e) {
    globalError.value = e.message
  }
}

// Шаг 2 — сущность и маппинг
const entityName = ref('')
const attrs = ref([])
const mappings = ref([]) // [{ columnIndex, header, attrName }]
const mode = ref('create') // create | update | upsert
const idColumn = ref(-1)
const loadingAttrs = ref(false)

// Шаг 3–4 — валидация и запуск
const prepared = ref([]) // [{ rowIndex, payload, id, errors }]
const running = ref(false)
const progress = ref({ done: 0, total: 0 })
const results = ref([])
const globalError = ref('')
let fileSeq = 0
let entityLoadSeq = 0

async function acceptFile(f) {
  if (!f) return
  const extension = f.name.split('.').pop()?.toLowerCase()
  if (!['xlsx', 'xls', 'csv'].includes(extension)) {
	globalError.value = errorText.value.formats
    return
  }
  if (f.size > 100 * 1024 * 1024) {
	globalError.value = errorText.value.size
    return
  }
  const my = ++fileSeq
  globalError.value = ''
  fileName.value = f.name
  wb.value = null
  sheetNames.value = []
  sheetName.value = ''
  headers.value = []
  rows.value = []
  try {
    const workbook = await readWorkbook(f)
    if (my !== fileSeq) return
    wb.value = workbook
    sheetNames.value = wb.value.SheetNames
	if (!sheetNames.value.length) throw new Error(errorText.value.emptyBook)
    sheetName.value = sheetNames.value[0]
    loadSheet()
  } catch (e) {
    if (my !== fileSeq) return
	globalError.value = interpolate(errorText.value.readFile, { message: e.message })
    fileName.value = ''
    rows.value = []
  }
}

function onFile(e) {
  acceptFile(e.target.files[0])
  e.target.value = ''
}

function onDrop(e) {
  dragActive.value = false
  acceptFile(e.dataTransfer.files[0])
}

function loadSheet() {
  globalError.value = ''
  try {
    const d = sheetData(wb.value, sheetName.value)
    headers.value = d.headers
    rows.value = d.rows
  } catch (e) {
    headers.value = []
    rows.value = []
	globalError.value = interpolate(errorText.value.readSheet, { message: e.message })
  }
}

async function toMapping() {
  globalError.value = ''
  try {
    await loadEntities()
    step.value = 2
  } catch (e) {
	globalError.value = interpolate(errorText.value.metadata, { message: e.message })
  }
}

async function onEntityChange() {
	const name = entityName.value
	const seq = ++entityLoadSeq
	attrs.value = []
	mappings.value = []
  loadingAttrs.value = true
  globalError.value = ''
	if (!name) {
		attrs.value = []
		loadingAttrs.value = false
		return
	}
  try {
	const loaded = await loadAttributes(name)
	if (seq !== entityLoadSeq) return
	attrs.value = loaded
    const allowed = new Set(fieldOptions.value.map((x) => x.value))
    // автомаппинг: совпадение заголовка с логическим или отображаемым именем
    mappings.value = headers.value.map((h, i) => {
      const hl = h.trim().toLowerCase()
      const found = attrs.value.find(
        (a) => allowed.has(a.logicalName) && (a.logicalName === hl || a.displayName.toLowerCase() === hl)
      )
      return { columnIndex: i, header: h, attrName: found?.logicalName || '' }
    })
    idColumn.value = headers.value.findIndex((h) =>
      ['id', entity.value?.primaryId].includes(h.trim().toLowerCase())
    )
  } catch (e) {
	if (seq !== entityLoadSeq) return
	globalError.value = interpolate(errorText.value.fields, { message: e.message })
    attrs.value = []
  } finally {
	if (seq === entityLoadSeq) loadingAttrs.value = false
  }
}

const entity = computed(() => entityByLogicalName(entityName.value))
const mappedCount = computed(() => mappings.value.filter((m) => m.attrName).length)

const entityOptions = computed(() =>
  store.entities.map((e) => ({ value: e.logicalName, label: e.displayName, sub: e.logicalName }))
)
const fieldOptions = computed(() =>
  attrs.value
    .filter((a) => mode.value === 'create' ? a.canCreate : mode.value === 'update' ? a.canUpdate : a.canCreate && a.canUpdate)
    .map((a) => ({
      value: a.logicalName,
      label: a.displayName,
      sub: `${a.logicalName} · ${a.type}`,
    }))
)
const idColumnOptions = computed(() =>
  headers.value.map((h, i) => ({ value: i, label: h }))
)

const validating = ref(false)

watch(mode, () => {
  const allowed = new Set(fieldOptions.value.map((x) => x.value))
  for (const mapping of mappings.value) if (mapping.attrName && !allowed.has(mapping.attrName)) mapping.attrName = ''
})

async function validate() {
  globalError.value = ''
  if (mode.value !== 'create' && idColumn.value < 0) {
	globalError.value = errorText.value.idRequired
    return
  }
  validating.value = true
  try {
    const attrByName = Object.fromEntries(attrs.value.map((a) => [a.logicalName, a]))
    const activeMappings = mappings.value
      .filter((m) => m.attrName)
      .map((m) => ({ columnIndex: m.columnIndex, attr: attrByName[m.attrName] }))
    const mappedNames = activeMappings.map((m) => m.attr.logicalName)
    const duplicateFields = [...new Set(mappedNames.filter((name, i) => mappedNames.indexOf(name) !== i))]
    if (duplicateFields.length)
	  throw new Error(interpolate(errorText.value.duplicateField, { fields: duplicateFields.join(', ') }))

    // в импорт идут только строки, прошедшие фильтры/чекбоксы предпросмотра
    const src = targetRows.value
    // текстовые значения лукапов разрешаем в GUID по имени записи
    const needs = collectLookupNeeds(src.map((s) => s.__r), activeMappings, isGuid)
    const lookupMap = Object.keys(needs).length ? await resolveLookupNames(needs) : null

    const seenIds = new Set()
    prepared.value = src.map(({ __r: row, __i: rowIndex }) => {
      const { payload, errors } = buildPayload(row, activeMappings, lookupMap)
      let id = null
      if (mode.value !== 'create') {
        const rawId = row[idColumn.value]
		if (!isGuid(rawId)) errors.push({ column: 'ID', message: interpolate(errorText.value.invalidGuid, { value: rawId }) })
        else {
          id = cleanGuid(rawId)
		  if (seenIds.has(id)) errors.push({ column: 'ID', message: interpolate(errorText.value.duplicateGuid, { value: id }) })
          else seenIds.add(id)
        }
        delete payload[entity.value.primaryId]
      }
      // состав изменений для отчёта: поле → новое значение из файла
      const fields = activeMappings
        .filter((m) => {
          const v = row[m.columnIndex]
          return v !== null && v !== undefined && v !== ''
        })
        .map((m) => ({
          name: m.attr.logicalName,
          label: m.attr.displayName,
          lookup: !!m.attr.targets,
          value: row[m.columnIndex],
        }))
      return { rowIndex, payload, id, errors, fields }
    })
    step.value = 3
  } catch (e) {
    globalError.value = e.message
  } finally {
    validating.value = false
  }
}

const validRows = computed(() => prepared.value.filter((p) => !p.errors.length))
const invalidRows = computed(() => prepared.value.filter((p) => p.errors.length))

// снимок текущих значений изменяемых полей перед update/upsert — для отчёта «было → стало»
async function captureOldMap(items, fields) {
  const oldMap = {}
  if (mode.value === 'create' || !items.length || items.length > 10000 || !fields.length) return oldMap
  const selects = [...new Set(fields.map((f) => (f.lookup ? `_${f.name}_value` : f.name)))]
  try {
    const reqs = items.map((p) => ({
      method: 'GET',
      path: `${entity.value.entitySet}(${p.id})?$select=${selects.join(',')}`,
      headers: { Prefer: 'odata.include-annotations="*"' },
    }))
    const res = await executeInChunks(reqs, { chunkSize: 100 })
    res.forEach((r, i) => {
      oldMap[items[i].id] = r?.ok && r.data ? r.data : null // null = записи не было (upsert создаст)
    })
  } catch {}
  return oldMap
}

const lastRunFields = ref([]) // объединение изменённых полей последнего запуска — колонки отчёта

async function run() {
  running.value = true
  results.value = []
  progress.value = { done: 0, total: validRows.value.length }
  try {
    const fieldsUnion = [...new Map(validRows.value.flatMap((p) => p.fields).map((f) => [f.name, f])).values()]
    lastRunFields.value = fieldsUnion
    const oldMap = await captureOldMap(validRows.value, fieldsUnion)
    const res = await runBulkWrite({
      mode: mode.value,
      entitySet: entity.value.entitySet,
      logicalName: entity.value.logicalName,
      primaryId: entity.value.primaryId,
      items: validRows.value.map((p) => ({ payload: p.payload, id: p.id })),
      onProgress: (done, total) => (progress.value = { done, total }),
    })
    results.value = validRows.value.map((p, i) => ({
      row: p.rowIndex + 2, // строка в Excel (после заголовка)
      ok: res[i]?.ok || false,
      error: res[i]?.error || '',
      id: p.id || res[i]?.entityId || '',
      // что и на что изменено: старое значение с сервера → новое из файла
      changes: Object.fromEntries(
        p.fields.map((f) => {
          const rec = mode.value === 'create' ? undefined : oldMap[p.id]
          const key = f.lookup ? `_${f.name}_value` : f.name
          const old =
            rec === undefined
              ? undefined // create: старого значения не существует
              : rec === null
                ? null // записи не было (upsert создал новую)
                : (rec[key + '@OData.Community.Display.V1.FormattedValue'] ?? rec[key] ?? '')
          return [f.name, { old, next: f.value }]
        })
      ),
    }))
    // журнал: импорт-создание можно откатить удалением созданных записей
    try {
      const createdIds = mode.value === 'create' ? res.filter((x) => x.ok && x.entityId).map((x) => x.entityId) : []
      logOperation({
        type: 'import-' + mode.value,
        entity: entityName.value,
        entityLabel: entity.value.displayName,
        count: validRows.value.length,
        ok: results.value.filter((r) => r.ok).length,
        fail: results.value.filter((r) => !r.ok).length,
        summary: fileName.value,
        undoable: createdIds.length > 0,
        undo: createdIds.length ? { kind: 'delete', set: entity.value.entitySet, ids: createdIds } : null,
      })
    } catch {}
    step.value = 4
  } catch (e) {
    globalError.value = e.message
  } finally {
    running.value = false
  }
}

const okCount = computed(() => results.value.filter((r) => r.ok).length)
const failed = computed(() => results.value.filter((r) => !r.ok))

// ── отчёт «что и на что изменено» ──
const resultRows = computed(() => results.value.map((r, i) => ({ __gid: 'g' + i, ...r })))
const resultCols = computed(() => [
  { key: '__row', label: text.value.excelRow },
  { key: '__status', label: text.value.statusCol },
  ...(failed.value.length ? [{ key: '__error', label: text.value.error }] : []),
  { key: '__id', label: text.value.recordIdCol },
  ...lastRunFields.value.map((f) => ({ key: f.name, label: f.label })),
])

function changeText(c) {
  if (!c) return ''
  const next = String(c.next)
  if (c.old === undefined) return next // create: только новое значение
  const old = c.old === null ? text.value.newRecord : String(c.old ?? '') || '—'
  return old === next ? next : `${old} → ${next}`
}

function resultCellValue(row, col) {
  if (col.key === '__row') return row.row
  if (col.key === '__status') return row.ok ? '✓' : '✗'
  if (col.key === '__error') return row.error
  if (col.key === '__id') return row.id
  return changeText(row.changes?.[col.key])
}

// кнопка «Экспорт в Excel» отчётного грида — выгружает отчёт с изменениями
async function exportReport(list) {
  const data = list.map((r) => {
    const o = { [text.value.excelRow]: r.row, [text.value.statusCol]: r.ok ? 'OK' : r.error, [text.value.recordIdCol]: r.id }
    for (const f of lastRunFields.value) o[f.label] = changeText(r.changes?.[f.name])
    return o
  })
  try {
    await exportRows(data, (fileName.value.replace(/\.[^.]+$/, '') || 'import') + '-report.xlsx')
  } catch (e) {
    globalError.value = e.message
  }
}

async function exportErrors() {
  const errRows = failed.value.map((r) => {
    const src = rows.value[r.row - 2] || []
	const obj = { [errorText.value.excelRow]: r.row, [errorText.value.error]: r.error }
    headers.value.forEach((h, i) => (obj[h] = src[i]))
    return obj
  })
  try {
	await exportRows(errRows, errorText.value.fileName)
  } catch (e) {
	globalError.value = e.message
  }
}

function reset() {
  fileSeq++
	entityLoadSeq++
  step.value = 1
  wb.value = null
  fileName.value = ''
  dragActive.value = false
  sheetNames.value = []
  sheetName.value = ''
  headers.value = []
  rows.value = []
  entityName.value = ''
  attrs.value = []
	loadingAttrs.value = false
  mappings.value = []
  mode.value = 'create'
  idColumn.value = -1
  prepared.value = []
  results.value = []
  progress.value = { done: 0, total: 0 }
  globalError.value = ''
}
</script>

<template>
  <header class="page-heading">
    <div>
      <span class="page-eyebrow">{{ t('eyebrowImport') }}</span>
      <h1>{{ text.title }}</h1>
      <p>{{ text.subtitle }}</p>
    </div>
    <div class="page-heading-badge"><span></span> Create · Update · Upsert</div>
  </header>

  <div class="import-workspace">
    <div class="steps">
      <span class="step" :class="{ active: step === 1, done: step > 1 }"><i>01</i><span><b>{{ text.source }}</b><small>{{ text.fileSheet }}</small></span></span>
      <span class="step" :class="{ active: step === 2, done: step > 2 }"><i>02</i><span><b>{{ text.mapping }}</b><small>{{ text.tableFields }}</small></span></span>
      <span class="step" :class="{ active: step === 3, done: step > 3 }"><i>03</i><span><b>{{ text.validation }}</b><small>{{ text.rowValidation }}</small></span></span>
      <span class="step" :class="{ active: step === 4 }"><i>04</i><span><b>{{ text.result }}</b><small>{{ text.executionReport }}</small></span></span>
    </div>

    <!-- Шаг 1: файл и лист -->
    <div v-if="step === 1" class="panel">
      <div class="panel-intro">
        <span class="page-eyebrow">{{ t('eyebrowSourceFile') }}</span>
        <h2>{{ text.chooseSource }}</h2>
        <p>{{ text.chooseSourceText }}</p>
      </div>
      <label
        class="file-drop"
        :class="{ active: dragActive, selected: fileName }"
        @dragenter.prevent="dragActive = true"
        @dragover.prevent="dragActive = true"
        @dragleave.prevent="dragActive = false"
        @drop.prevent="onDrop"
      >
        <input class="file-native" type="file" accept=".xlsx,.xls,.csv" @change="onFile" />
        <span class="file-drop-icon" aria-hidden="true"><i></i></span>
        <span class="file-drop-copy">
          <b>{{ fileName || text.dropFile }}</b>
          <small>{{ fileName ? interpolate(text.rowsColumns, { rows: rows.length.toLocaleString(numberLocale), columns: headers.length }) : text.fileInfo }}</small>
        </span>
        <span class="file-drop-action">{{ fileName ? text.replaceFile : text.chooseFile }}</span>
      </label>
      <p v-if="globalError" class="error">{{ globalError }}</p>
      <label class="field" v-if="sheetNames.length">
        <span>{{ text.sheet }}</span>
        <select v-model="sheetName" @change="loadSheet">
          <option v-for="s in sheetNames" :key="s">{{ s }}</option>
        </select>
      </label>
      <template v-if="rows.length">
        <p class="muted" style="margin: 0 0 8px; font-size: 12px">{{ text.importTargetHint }}</p>
        <div style="margin-bottom: 12px">
          <ResultsGrid
            :rows="gridRows"
            :columns="gridCols"
            id-key="__id"
            :cell-value="gridCellValue"
            @update:filtered="importFiltered = $event"
            @update:selected-ids="importSelected = $event"
            @export="exportPreview"
          />
        </div>
      </template>
      <div class="panel-actions">
        <button :disabled="!targetRows.length" @click="toMapping">
          {{ text.continue }} ({{ targetRows.length.toLocaleString(numberLocale) }}) <span>→</span>
        </button>
      </div>
    </div>

    <!-- Шаг 2: сущность, режим, маппинг колонок -->
    <div v-if="step === 2" class="panel">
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

      <label class="field">
        <span>{{ text.mode }}</span>
        <select v-model="mode">
          <option value="create">{{ text.create }}</option>
          <option value="update">{{ text.update }}</option>
          <option value="upsert">{{ text.upsert }}</option>
        </select>
      </label>

      <label class="field" v-if="mode !== 'create'">
        <span>{{ text.idColumn }}</span>
        <ComboBox v-model="idColumn" :options="idColumnOptions" :placeholder="text.choose" />
      </label>

      <p v-if="loadingAttrs" class="muted">{{ text.loadingAttributes }}</p>

      <template v-if="attrs.length">
        <p class="muted">{{ interpolate(text.mapped, { mapped: mappedCount, total: headers.length }) }}</p>
        <div class="scroll" style="margin-bottom: 12px">
          <table class="grid">
            <thead><tr><th>{{ text.excelColumn }}</th><th>{{ text.dataverseField }}</th></tr></thead>
            <tbody>
              <tr v-for="m in mappings" :key="m.columnIndex">
                <td>{{ m.header }}</td>
                <td>
                  <ComboBox
                    v-model="m.attrName"
                    :options="fieldOptions"
                    :placeholder="text.skip"
                    clearable
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>

      <p v-if="globalError" class="error">{{ globalError }}</p>
      <div class="toolbar">
        <button class="secondary" :disabled="validating" @click="step = 1">{{ text.back }}</button>
        <button :disabled="!mappedCount || validating" @click="validate">
          {{ validating ? text.validating : text.validate }}
        </button>
      </div>
    </div>

    <!-- Шаг 3: результат валидации -->
    <div v-if="step === 3" class="panel">
      <p>
        {{ text.ready }} <b class="ok">{{ validRows.length }}</b> {{ text.rows }},
        {{ text.withErrors }} <b :class="invalidRows.length ? 'error' : ''">{{ invalidRows.length }}</b>
        {{ text.skipped }}
      </p>
      <div v-if="invalidRows.length" class="scroll" style="margin-bottom: 12px">
        <table class="grid">
          <thead><tr><th>{{ text.excelRow }}</th><th>{{ text.field }}</th><th>{{ text.error }}</th></tr></thead>
          <tbody>
            <template v-for="p in invalidRows" :key="p.rowIndex">
              <tr v-for="(e, i) in p.errors" :key="i">
                <td>{{ p.rowIndex + 2 }}</td>
                <td>{{ e.column }}</td>
                <td>{{ e.message }}</td>
              </tr>
            </template>
          </tbody>
        </table>
      </div>
      <div v-if="running">
        <div class="progress"><div :style="{ width: (progress.done / (progress.total || 1)) * 100 + '%' }" /></div>
        <p class="muted">{{ progress.done }} / {{ progress.total }}</p>
      </div>
      <p v-if="globalError" class="error">{{ globalError }}</p>
      <div class="toolbar">
        <button class="secondary" :disabled="running" @click="step = 2">{{ text.back }}</button>
        <button :disabled="!validRows.length || running" @click="run">
          {{ running ? text.running : interpolate(text.run, { count: validRows.length }) }}
        </button>
      </div>
    </div>

    <!-- Шаг 4: результаты -->
    <div v-if="step === 4" class="panel">
      <p>
        {{ text.success }} <b class="ok">{{ okCount }}</b>, {{ text.errors }} <b :class="failed.length ? 'error' : ''">{{ failed.length }}</b>
      </p>
      <template v-if="results.length">
        <p class="muted" style="margin: 0 0 8px; font-size: 12px">{{ text.changesFor }}</p>
        <div style="margin-bottom: 12px">
          <ResultsGrid
            :rows="resultRows"
            :columns="resultCols"
            id-key="__gid"
            :cell-value="resultCellValue"
            @export="exportReport"
          />
        </div>
      </template>
      <div class="toolbar">
        <button v-if="failed.length" class="secondary" @click="exportErrors">{{ text.exportErrors }}</button>
        <button @click="reset">{{ text.newImport }}</button>
      </div>
    </div>
  </div>
</template>

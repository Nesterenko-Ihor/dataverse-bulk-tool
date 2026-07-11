<script setup>
// Журнал выполненных операций: поиск «что и где делали массово» + откат.
// Откат: update — возврат снимка старых значений; delete — Restore из корзины;
// create/import-create — удаление созданных; associate/disassociate — обратная связка.
import { ref, computed } from 'vue'
import { apiBase } from '../store.js'
import { entityByLogicalName, loadEntities } from '../services/metadata.js'
import { executeInChunks } from '../services/batch.js'
import { readLog, markRolledBack, logOperation, clearLog } from '../services/oplog.js'
import { store } from '../store.js'
import { i18n, numberLocale, t } from '../i18n.js'
import ConfirmDialog from '../components/ConfirmDialog.vue'

const text = computed(
  () =>
    ({
      ru: {
        subtitle: 'Что и где выполнялось массово: поиск по журналу и откат операций.',
        search: 'Поиск… (сущность, тип, детали)',
        typeAll: '— все типы —',
        empty: 'Журнал пуст — операции появятся здесь после выполнения.',
        rollback: 'Откатить',
        rollingBack: 'Откатываем…',
        rolledBack: 'откатено',
        notUndoable: 'без отката',
        undoDropped: 'снимок не сохранён (слишком большой)',
        confirm: 'Откатить операцию? Будет затронуто записей: {count}.',
        records: 'записей',
        okLabel: 'успешно',
        failLabel: 'ошибок',
        clear: 'Очистить журнал',
        confirmClear: 'Очистить весь журнал операций?',
        rollbackOf: 'Откат операции: {summary}', changesDetails: 'Было → стало, по записям', shownOf: 'Показаны первые {n} из {total}.',
		cancel: 'Отмена', confirmTitle: 'Подтверждение отката', clearTitle: 'Очистка журнала', partial: 'Откат выполнен частично: ошибок — {count}. Запись сохранена для повторной проверки.',
        types: {
          update: 'Обновление',
          create: 'Создание',
          delete: 'Удаление',
          associate: 'Связывание',
          disassociate: 'Отвязка',
          workflow: 'Workflow',
          action: 'Действие',
          files: 'Файлы',
          restore: 'Восстановление',
          rollback: 'Откат',
          'import-create': 'Импорт (создание)',
          'import-update': 'Импорт (обновление)',
          'import-upsert': 'Импорт (upsert)',
        },
      },
      en: {
        subtitle: 'What was executed in bulk and where: search the log and roll operations back.',
        search: 'Search… (table, type, details)',
        typeAll: '— all types —',
        empty: 'The log is empty — executed operations will appear here.',
        rollback: 'Roll back',
        rollingBack: 'Rolling back…',
        rolledBack: 'rolled back',
        notUndoable: 'not undoable',
        undoDropped: 'snapshot not stored (too large)',
        confirm: 'Roll back this operation? Records affected: {count}.',
        records: 'records',
        okLabel: 'succeeded',
        failLabel: 'errors',
        clear: 'Clear log',
        confirmClear: 'Clear the whole operations log?',
        rollbackOf: 'Rollback of: {summary}', changesDetails: 'Old → new, per record', shownOf: 'Showing the first {n} of {total}.',
		cancel: 'Cancel', confirmTitle: 'Confirm rollback', clearTitle: 'Clear operations log', partial: 'Rollback completed partially: {count} errors. The entry remains available for review.',
        types: {
          update: 'Update',
          create: 'Create',
          delete: 'Delete',
          associate: 'Associate',
          disassociate: 'Disassociate',
          workflow: 'Workflow',
          action: 'Action',
          files: 'Files',
          restore: 'Restore',
          rollback: 'Rollback',
          'import-create': 'Import (create)',
          'import-update': 'Import (update)',
          'import-upsert': 'Import (upsert)',
        },
      },
      it: {
        subtitle: 'Cosa è stato eseguito in massa e dove: cerca nel registro e annulla le operazioni.',
        search: 'Cerca… (tabella, tipo, dettagli)',
        typeAll: '— tutti i tipi —',
        empty: 'Il registro è vuoto — le operazioni eseguite appariranno qui.',
        rollback: 'Annulla',
        rollingBack: 'Annullamento…',
        rolledBack: 'annullata',
        notUndoable: 'non annullabile',
        undoDropped: 'istantanea non salvata (troppo grande)',
        confirm: 'Annullare questa operazione? Record interessati: {count}.',
        records: 'record',
        okLabel: 'riuscite',
        failLabel: 'errori',
        clear: 'Svuota registro',
        confirmClear: 'Svuotare tutto il registro operazioni?',
        rollbackOf: 'Annullamento di: {summary}', changesDetails: 'Prima → dopo, per record', shownOf: 'Mostrati i primi {n} di {total}.',
		cancel: 'Annulla', confirmTitle: 'Conferma annullamento', clearTitle: 'Svuota registro', partial: 'Annullamento parziale: {count} errori. La voce resta disponibile per la verifica.',
        types: {
          update: 'Aggiornamento',
          create: 'Creazione',
          delete: 'Eliminazione',
          associate: 'Associazione',
          disassociate: 'Dissociazione',
          workflow: 'Workflow',
          action: 'Azione',
          files: 'File',
          restore: 'Ripristino',
          rollback: 'Annullamento',
          'import-create': 'Import (creazione)',
          'import-update': 'Import (aggiornamento)',
          'import-upsert': 'Import (upsert)',
        },
      },
    })[i18n.locale]
)

const fmt = (template, params) => {
  let out = template
  for (const [k, v] of Object.entries(params)) out = out.replaceAll(`{${k}}`, v)
  return out
}

const entries = ref(readLog())
const search = ref('')
const typeFilter = ref('')
const busyId = ref(null)
const rollbackProgress = ref({ done: 0, total: 0 })
const errorText = ref('')
const confirmKind = ref('')
const pendingEntry = ref(null)

if (store.connected) loadEntities().catch((e) => (errorText.value = e.message))

const confirmMessage = computed(() => {
	if (confirmKind.value === 'clear') return text.value.confirmClear
	const entry = pendingEntry.value
	const count = entry?.undo?.ids?.length ?? entry?.undo?.records?.length ?? entry?.count ?? 0
	return fmt(text.value.confirm, { count: count.toLocaleString(numberLocale.value) })
})

const typeOptions = computed(() => [...new Set(entries.value.map((e) => e.type))])

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return entries.value.filter((e) => {
    if (typeFilter.value && e.type !== typeFilter.value) return false
    if (!q) return true
    const hay = [e.entity, e.entityLabel, e.type, text.value.types[e.type], e.summary, e.user]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return q.split(/\s+/).every((tkn) => hay.includes(tkn))
  })
})

function when(e) {
  try {
    return new Date(e.at).toLocaleString(numberLocale.value)
  } catch {
    return e.at
  }
}

// старое значение поля из снимка отката (форматированное, если есть аннотация)
function oldVal(rec, f) {
  const key = f.kind === 'lookup' ? `_${f.name}_value` : f.name
  return (
    rec.values?.[key + '@OData.Community.Display.V1.FormattedValue'] ?? rec.values?.[key] ?? ''
  )
}

function changesLine(e) {
  return (e.changes || []).map((c) => `${c.label} → ${c.next || '∅'}`).join(' · ')
}

// сборка запросов отката по типу снимка
function buildRollbackRequests(undo) {
  if (undo.kind === 'restore')
    return undo.ids.map((id) => ({
      method: 'POST',
      path: `${undo.set}(${id})/Microsoft.Dynamics.CRM.Restore`,
      body: {},
    }))
  if (undo.kind === 'delete')
    return undo.ids.map((id) => ({ method: 'DELETE', path: `${undo.set}(${id})` }))
  if (undo.kind === 'associate')
    return undo.ids.map((id) => ({
      method: 'POST',
      path: `${undo.set}(${id})/${undo.nav}/$ref`,
      body: { '@odata.id': apiBase() + `${undo.otherSet}(${undo.targetId})` },
    }))
  if (undo.kind === 'disassociate')
    return undo.ids.map((id) => ({
      method: 'DELETE',
      path: `${undo.set}(${id})/${undo.nav}(${undo.targetId})/$ref`,
    }))
  if (undo.kind === 'update') {
    const requests = []
    for (const rec of undo.records) {
      const patch = {}
      for (const f of undo.fields) {
        if (f.kind === 'lookup') {
          const oldId = rec.values['_' + f.name + '_value']
          if (oldId) {
            const tLogical =
              rec.values['_' + f.name + '_value@Microsoft.Dynamics.CRM.lookuplogicalname'] ||
              f.targets?.[0]
            const tSet = entityByLogicalName(tLogical)?.entitySet
			const bindKey = f.targets?.length > 1 && tLogical ? `${f.name}_${tLogical}@odata.bind` : f.navKey
            if (tSet) patch[bindKey] = `/${tSet}(${oldId})`
		  } else if (f.targets?.length > 1) {
			for (const target of f.targets) patch[`${f.name}_${target}@odata.bind`] = null
		  } else patch[f.navKey] = null
        } else {
          patch[f.name] = rec.values[f.name] ?? null
        }
      }
      if (Object.keys(patch).length)
        requests.push({ method: 'PATCH', path: `${undo.set}(${rec.id})`, body: patch, headers: { 'If-Match': '*' } })
    }
    return requests
  }
  return []
}

async function rollback(entry) {
  errorText.value = ''
  busyId.value = entry.id
  rollbackProgress.value = { done: 0, total: 0 }
  try {
    const requests = buildRollbackRequests(entry.undo)
    rollbackProgress.value = { done: 0, total: requests.length }
    const res = await executeInChunks(requests, {
      chunkSize: 100,
      onProgress: (done, total) => (rollbackProgress.value = { done, total }),
    })
    const ok = res.filter((x) => x?.ok).length
    logOperation({
      type: 'rollback',
      entity: entry.entity,
      entityLabel: entry.entityLabel,
      count: requests.length,
      ok,
      fail: requests.length - ok,
      summary: fmt(text.value.rollbackOf, {
        summary: `${text.value.types[entry.type] || entry.type} · ${entry.entityLabel} · ${when(entry)}`,
      }),
      undoable: false,
    })
	const failed = requests.length - ok
	if (!failed) markRolledBack(entry.id)
	else errorText.value = fmt(text.value.partial, { count: failed.toLocaleString(numberLocale.value) })
    entries.value = readLog()
  } catch (e) {
    errorText.value = e.message
  } finally {
    busyId.value = null
  }
}

function doClear() {
  clearLog()
  entries.value = []
}

function requestRollback(entry) {
	pendingEntry.value = entry
	confirmKind.value = 'rollback'
}

function requestClear() {
	pendingEntry.value = null
	confirmKind.value = 'clear'
}

function cancelConfirm() {
	confirmKind.value = ''
	pendingEntry.value = null
}

function confirmAction() {
	const kind = confirmKind.value
	const entry = pendingEntry.value
	cancelConfirm()
	if (kind === 'clear') doClear()
	else if (entry) rollback(entry)
}
</script>

<template>
  <div>
	<header class="page-heading">
		<div><span class="page-eyebrow">{{ t('eyebrowOpLog') }}</span><h1>{{ t('opLogMenu') }}</h1><p>{{ text.subtitle }}</p></div>
		<div class="page-heading-badge"><span></span> {{ t('badgeOpLog') }}</div>
	</header>

    <div class="panel">
      <div class="toolbar">
        <input type="search" v-model="search" :placeholder="text.search" style="flex: 1 1 320px" />
        <select v-model="typeFilter" style="width: auto; min-width: 180px">
          <option value="">{{ text.typeAll }}</option>
          <option v-for="tp in typeOptions" :key="tp" :value="tp">{{ text.types[tp] || tp }}</option>
        </select>
        <button v-if="entries.length" class="link" @click="requestClear">{{ text.clear }}</button>
      </div>

      <p v-if="errorText" class="error">{{ errorText }}</p>
      <p v-if="!filtered.length" class="muted" style="margin: 12px 0 4px">{{ text.empty }}</p>

      <div v-for="e in filtered" :key="e.id" class="oplog-entry" :class="{ 'oplog-rolled': e.rolledBack }">
        <div class="oplog-main">
          <span class="oplog-type" :data-type="e.type">{{ text.types[e.type] || e.type }}</span>
          <b>{{ e.entityLabel }}</b>
          <span class="muted oplog-sub">{{ e.entity }}</span>
          <span v-if="e.summary" class="oplog-summary" :title="e.summary">{{ e.summary }}</span>
        </div>
        <div class="oplog-meta">
          <span class="muted">{{ when(e) }}</span>
          <span>
            {{ (e.count ?? 0).toLocaleString(numberLocale) }} {{ text.records }} ·
            <span class="ok">{{ e.ok }}</span> {{ text.okLabel }}<template v-if="e.fail">,
              <span class="error">{{ e.fail }}</span> {{ text.failLabel }}</template>
          </span>
          <span v-if="e.rolledBack" class="cbx-badge">{{ text.rolledBack }}</span>
          <span v-else-if="!e.undoable" class="muted" style="font-size: 12px">
            {{ e.undoDropped ? text.undoDropped : text.notUndoable }}
          </span>
          <button v-else class="secondary oplog-undo" :disabled="busyId !== null" @click="requestRollback(e)">
            {{ busyId === e.id ? text.rollingBack : text.rollback }}
          </button>
        </div>
        <!-- что и на что изменено: краткая строка + раскрываемая таблица по записям -->
        <div v-if="e.changes?.length" class="oplog-changes-line" :title="changesLine(e)">
          {{ changesLine(e) }}
        </div>
        <details v-if="e.undo?.kind === 'update' && e.undo.fields?.length && e.undo.records?.length" class="oplog-changes">
          <summary>{{ text.changesDetails }} ({{ e.undo.records.length.toLocaleString(numberLocale) }})</summary>
          <div class="scroll" style="max-height: 260px; margin-top: 8px">
            <table class="grid">
              <thead>
                <tr>
                  <th>ID</th>
                  <th v-for="f in e.undo.fields" :key="f.name">{{ f.label || f.name }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="rec in e.undo.records.slice(0, 200)" :key="rec.id">
                  <td class="muted" style="font-size: 11px">{{ rec.id }}</td>
                  <td v-for="f in e.undo.fields" :key="f.name">
                    {{ oldVal(rec, f) || '∅' }} → {{ f.newDisplay === undefined ? '—' : f.newDisplay || '∅' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-if="e.undo.records.length > 200" class="muted" style="margin: 6px 0 0; font-size: 12px">
            {{ fmt(text.shownOf, { n: 200, total: e.undo.records.length.toLocaleString(numberLocale) }) }}
          </p>
        </details>
        <div v-if="busyId === e.id && rollbackProgress.total" class="progress" style="margin-top: 8px">
          <div :style="{ width: (rollbackProgress.done / rollbackProgress.total) * 100 + '%' }" />
        </div>
      </div>
    </div>

	<ConfirmDialog
		:open="Boolean(confirmKind)"
		:title="confirmKind === 'clear' ? text.clearTitle : text.confirmTitle"
		:message="confirmMessage"
		:confirm-label="confirmKind === 'clear' ? text.clear : text.rollback"
		:cancel-label="text.cancel"
		:danger="confirmKind === 'clear'"
		@confirm="confirmAction"
		@cancel="cancelConfirm"
	/>
  </div>
</template>

<script setup>
// Визуальный конструктор запроса в духе Dataverse REST Builder:
// группы условий (И/ИЛИ), операторы по типу поля, типизированные значения,
// выбор колонок предпросмотра, сортировка и лимит
import { computed, reactive, ref, watch } from 'vue'
import { OPERATORS, attrKind, needsValue, fieldName } from '../services/odata.js'
import { loadAttributes, entityByLogicalName } from '../services/metadata.js'
import ComboBox from './ComboBox.vue'
import LookupPicker from './LookupPicker.vue'
import { t } from '../i18n.js'

const props = defineProps({
  attrs: { type: Array, required: true },
  entity: { type: Object, default: null },
  query: { type: Object, required: true }, // reactive-модель из родителя
  relationships: { type: Object, default: null }, // { manyToOne, oneToMany, manyToMany }
  filterOnly: { type: Boolean, default: false }, // только условия отбора (для встраивания)
  expandOnly: { type: Boolean, default: false }, // только связи $expand (для встраивания)
})

const attrByName = computed(() => Object.fromEntries(props.attrs.map((a) => [a.logicalName, a])))

const fieldOptions = computed(() =>
  props.attrs.filter((a) => a.canRead).map((a) => ({ value: a.logicalName, label: a.displayName, sub: a.logicalName }))
)
const columnOptions = computed(() =>
  fieldOptions.value.filter((o) => !props.query.columns.includes(o.value))
)

// эффективный атрибут условия: поле связи или поле сущности
function effAttr(row) {
  return row.relAttr || attrByName.value[row.attrName]
}

function opsFor(row) {
  const attr = effAttr(row)
  if (!attr) return []
  let ops = OPERATORS[attrKind(attr)]
  // для коллекций (any) «заполнено/не заполнено» неоднозначны — убираем
  if (row.rel?.kind === 'collection') ops = ops.filter((o) => needsValue(o.id))
  return ops
}

function kindOf(row) {
  const attr = effAttr(row)
  return attr ? attrKind(attr) : 'string'
}

function optionsOf(row) {
  return effAttr(row)?.options || []
}

async function onFieldChange(row) {
  row.value = ''
  row.relAttr = null
  row.relFieldName = ''
  if (String(row.attrName).startsWith('rel:')) {
    const nav = row.attrName.slice(4)
    const rel = relFlat.value.find((x) => x.nav === nav)
    row.rel = rel ? { nav: rel.nav, kind: rel.kind, target: rel.target, typeLabel: rel.typeLabel } : null
    if (rel && !targetAttrs[rel.target]) {
      try {
        targetAttrs[rel.target] = await loadAttributes(rel.target)
      } catch {
        targetAttrs[rel.target] = []
      }
    }
    return
  }
  row.rel = null
  const ops = opsFor(row)
  row.op = ops[0]?.id || 'eq'
}

function relFieldOptions(row) {
  return (targetAttrs[row.rel?.target] || []).filter((a) => a.canRead).map((a) => ({
    value: a.logicalName,
    label: a.displayName,
    sub: a.logicalName,
  }))
}

function onRelFieldChange(row, name) {
  row.relFieldName = name
  row.relAttr = (targetAttrs[row.rel?.target] || []).find((a) => a.logicalName === name) || null
  row.value = ''
  const ops = opsFor(row)
  row.op = ops[0]?.id || 'eq'
}

// поля сущности + связи (условие по полю связанной записи), с группировкой
const conditionFieldOptions = computed(() => [
  ...fieldOptions.value.map((o) => ({ ...o, group: `${t('entityFieldsGroup')} · ${props.entity?.displayName || props.entity?.logicalName || ''}` })),
  ...relFlat.value.map((x) => ({
    value: 'rel:' + x.nav,
    label: `${entityByLogicalName(x.target)?.displayName || x.target} (${x.typeLabel}) →`,
    sub: x.nav,
    group: relGroupLabel(x.typeLabel),
    kind: 'relation',
  })),
])

function addRow(group) {
  group.rows.push({ attrName: '', op: 'eq', value: '' })
}

// пустых групп не держим: удалили последнее условие — исчезла и группа
function removeRow(group, i) {
  group.rows.splice(i, 1)
  if (!group.rows.length) props.query.groups.splice(props.query.groups.indexOf(group), 1)
}

function addGroup() {
  props.query.groups.push({ logic: 'and', rows: [{ attrName: '', op: 'eq', value: '' }] })
}

function removeGroup(gi) {
  props.query.groups.splice(gi, 1)
}

// колонки предпросмотра
function addColumn(name) {
  if (name && !props.query.columns.includes(name)) props.query.columns.push(name)
}

function removeColumn(i) {
  props.query.columns.splice(i, 1)
}

const colName = (n) => attrByName.value[n]?.displayName || n

const colsGrid = computed(
  () => `repeat(${props.query.columns.length}, minmax(150px, 1fr)) minmax(200px, 240px)`
)

// перетаскивание колонок в предпросмотре — управляет порядком в итоговой таблице
const dragIdx = ref(null)
function onColDrop(i) {
  if (dragIdx.value === null || dragIdx.value === i) return
  const [moved] = props.query.columns.splice(dragIdx.value, 1)
  props.query.columns.splice(i, 0, moved)
  dragIdx.value = null
}

// ── связанные данные ($expand) ──
const targetAttrs = reactive({}) // logicalName цели → её атрибуты

watch(
	() => [...new Set(props.query.expands.map((expand) => expand.target).filter(Boolean))],
	async (targets) => {
		for (const target of targets) {
			if (targetAttrs[target]) continue
			try {
				targetAttrs[target] = await loadAttributes(target)
			} catch {
				targetAttrs[target] = []
			}
		}
	},
	{ immediate: true }
)

const relGroupLabel = (typeLabel) =>
  ({ 'N:1': t('relGroupN1'), '1:N': t('relGroup1N'), 'N:N': t('relGroupNN') })[typeLabel]

const relFlat = computed(() => {
  const r = props.relationships
  if (!r) return []
  const mark = (list, typeLabel) => list.map((x) => ({ ...x, typeLabel }))
  return [
    ...mark(r.manyToOne, 'N:1'),
    ...mark(r.oneToMany, '1:N'),
    ...mark(r.manyToMany, 'N:N'),
  ].filter((x) => entityByLogicalName(x.target))
})

const relSelectOptions = computed(() =>
  relFlat.value
    .filter((x) => !props.query.expands.some((e) => e.nav === x.nav))
    .map((x) => ({
      value: x.nav,
      label: `${entityByLogicalName(x.target)?.displayName || x.target} · ${x.typeLabel}`,
      sub: x.schema,
      group: relGroupLabel(x.typeLabel),
    }))
)

async function addExpand(nav) {
  const rel = relFlat.value.find((x) => x.nav === nav)
  if (!rel) return
  const e = entityByLogicalName(rel.target)
  const expand = reactive({
    nav: rel.nav,
    kind: rel.kind,
    target: rel.target,
    typeLabel: rel.typeLabel,
    label: e?.displayName || rel.target,
    fields: [],
  })
  props.query.expands.push(expand)
  if (!targetAttrs[rel.target]) {
    try {
      targetAttrs[rel.target] = await loadAttributes(rel.target)
    } catch {
      targetAttrs[rel.target] = []
    }
  }
  // поле по умолчанию — основное имя связанной сущности
  const prim = targetAttrs[rel.target].find((a) => a.logicalName === e?.primaryName && a.canRead)
  if (prim) expand.fields.push({ name: prim.logicalName, select: fieldName(prim), label: prim.displayName })
}

function expandFieldOptions(x) {
  return (targetAttrs[x.target] || [])
    .filter((a) => a.canRead)
    .filter((a) => !x.fields.some((f) => f.name === a.logicalName))
    .map((a) => ({ value: a.logicalName, label: a.displayName, sub: a.logicalName }))
}

function addExpandField(x, name) {
  const a = (targetAttrs[x.target] || []).find((t) => t.logicalName === name)
  if (a) x.fields.push({ name: a.logicalName, select: fieldName(a), label: a.displayName })
}
defineExpose({})
</script>

<template>
  <div class="qb">
    <div v-if="!filterOnly && !expandOnly" class="qb-section">{{ t('queryConditions') }}</div>

    <!-- Пока условий нет — только приглашение добавить первое -->
    <p v-if="!query.groups.length && !expandOnly" class="qb-empty">
      {{ t('allEntityRecords') }}
      <button class="link" @click="addGroup">{{ t('addCondition') }}</button>
    </p>

    <template v-else-if="!expandOnly">
      <div v-for="(g, gi) in query.groups" :key="gi" class="qb-group">
        <div v-if="g.rows.length > 1 || query.groups.length > 1" class="qb-group-head">
          <select v-if="g.rows.length > 1" v-model="g.logic" class="qb-logic">
            <option value="and">{{ t('allConditions') }}</option>
            <option value="or">{{ t('anyCondition') }}</option>
          </select>
          <button
            v-if="query.groups.length > 1"
            class="qb-x"
            :title="t('deleteCondition')"
            @click="removeGroup(gi)"
          >
            ×
          </button>
        </div>

        <div v-for="(row, ri) in g.rows" :key="ri" class="qb-row" :class="{ 'qb-row-rel': !!row.rel }">
          <ComboBox
            v-model="row.attrName"
            :options="conditionFieldOptions"
            :placeholder="t('field')"
            :pop-width="440"
            @update:model-value="onFieldChange(row)"
          />

          <!-- поле связанной сущности (для условий по связи) -->
          <ComboBox
            v-if="row.rel"
            :model-value="row.relFieldName || ''"
            :options="relFieldOptions(row)"
            :placeholder="t('relationField')"
            @update:model-value="(v) => onRelFieldChange(row, v)"
          />

          <!-- оператор и значение появляются после выбора поля -->
          <select v-if="effAttr(row)" v-model="row.op" class="qb-op">
            <option v-for="o in opsFor(row)" :key="o.id" :value="o.id">{{ t('op_' + o.id) }}</option>
          </select>
          <span v-else class="qb-novalue"></span>

          <template v-if="effAttr(row) && needsValue(row.op)">
            <select v-if="kindOf(row) === 'picklist'" v-model="row.value" class="qb-value">
              <option value="" disabled>{{ t('value') }}</option>
              <option v-for="o in optionsOf(row)" :key="o.value" :value="o.value">
                {{ o.label }}
              </option>
            </select>
            <select v-else-if="kindOf(row) === 'bool'" v-model="row.value" class="qb-value">
              <option value="" disabled>{{ t('value') }}</option>
              <option
                v-for="o in optionsOf(row).length ? optionsOf(row) : [{ value: true, label: t('yes') }, { value: false, label: t('no') }]"
                :key="String(o.value)"
                :value="o.value"
              >
                {{ o.label }}
              </option>
            </select>
            <input v-else-if="kindOf(row) === 'date'" type="date" v-model="row.value" class="qb-value" />
            <LookupPicker
              v-else-if="kindOf(row) === 'lookup'"
              :attr="effAttr(row)"
              v-model="row.value"
              class="qb-value"
            />
            <input v-else type="text" v-model="row.value" class="qb-value" :placeholder="t('value')" />
          </template>
          <span v-else class="qb-value qb-novalue"></span>

          <button class="qb-x" :title="t('deleteCondition')" @click="removeRow(g, ri)">×</button>
        </div>

        <button class="link" @click="addRow(g)">{{ t('addCondition') }}</button>
      </div>

      <div class="qb-groups-foot">
        <button class="link" @click="addGroup">{{ t('addGroup') }}</button>
        <label v-if="query.groups.length > 1" class="qb-groups-logic">
          {{ t('groupsCombined') }}
          <select v-model="query.groupsLogic">
            <option value="and">{{ t('allAnd') }}</option>
            <option value="or">{{ t('anyOr') }}</option>
          </select>
        </label>
      </div>
    </template>

    <template v-if="!filterOnly && !expandOnly">
    <div class="qb-section">{{ t('resultColumns') }}</div>
    <!-- предпросмотр шапки будущей таблицы результатов -->
    <div class="qb-cols-preview">
      <div class="qb-cols-row qb-cols-head" :style="{ gridTemplateColumns: colsGrid }">
        <div
          v-for="(c, i) in query.columns"
          :key="c"
          class="qb-col qb-col-drag"
          draggable="true"
          :title="t('sorting')"
          @dragstart="dragIdx = i"
          @dragover.prevent
          @drop="onColDrop(i)"
        >
          <span class="qb-col-label">{{ colName(c) }}</span>
          <button class="qb-chip-x" :title="t('clear')" @click="removeColumn(i)">×</button>
        </div>
        <div class="qb-col qb-col-add">
          <ComboBox :model-value="''" :options="columnOptions" :placeholder="t('column')" @update:model-value="addColumn" />
        </div>
      </div>
      <div class="qb-cols-row" :style="{ gridTemplateColumns: colsGrid }">
        <div v-for="c in query.columns" :key="c" class="qb-skel-cell"><i :style="{ width: 45 + ((17 + c.length * 7) % 40) + '%' }"></i></div>
        <div class="qb-skel-cell"></div>
      </div>
    </div>

    </template>

    <!-- Связанные данные ($expand): N:1 / 1:N / N:N в колонки итоговой таблицы -->
    <template v-if="!filterOnly && relationships && relFlat.length">
      <div v-if="!expandOnly" class="qb-section">{{ t('relatedTableData') }}</div>
      <div v-for="(x, xi) in query.expands" :key="x.nav" class="qb-expand">
        <div class="qb-expand-head">
          <b>{{ x.label }}</b>
          <span class="cbx-badge">{{ x.typeLabel }}</span>
          <span class="qb-expand-nav">{{ x.nav }}</span>
          <button class="qb-x" :title="t('clear')" @click="query.expands.splice(xi, 1)">×</button>
        </div>
        <div class="qb-columns" style="margin-bottom: 0">
          <span v-for="(f, fi) in x.fields" :key="f.name" class="qb-chip">
            {{ f.label }}
            <button class="qb-chip-x" @click="x.fields.splice(fi, 1)">×</button>
          </span>
          <span class="qb-add-col-cbx">
            <ComboBox
              :model-value="''"
              :options="expandFieldOptions(x)"
              :placeholder="t('relationField')"
              @update:model-value="(v) => addExpandField(x, v)"
            />
          </span>
        </div>
      </div>
      <div class="qb-columns" style="margin-bottom: 12px">
        <span class="qb-add-col-cbx" style="min-width: 340px">
          <ComboBox
            :model-value="''"
            :options="relSelectOptions"
            :placeholder="t('relation')"
            stacked
            :pop-width="520"
            @update:model-value="addExpand"
          />
        </span>
      </div>
    </template>

    <template v-if="!filterOnly && !expandOnly">
    <div class="qb-order">
      <label>
        {{ t('sorting') }}
        <span class="qb-order-cbx">
          <ComboBox v-model="query.orderBy" :options="fieldOptions" :placeholder="t('none')" clearable />
        </span>
      </label>
      <select v-model="query.orderDir" :disabled="!query.orderBy">
        <option value="asc">{{ t('ascending') }}</option>
        <option value="desc">{{ t('descending') }}</option>
      </select>
      <label>
        {{ t('limit') }}
        <input type="text" v-model="query.top" :placeholder="t('all')" style="width: 90px" />
      </label>
    </div>
    </template>
  </div>
</template>

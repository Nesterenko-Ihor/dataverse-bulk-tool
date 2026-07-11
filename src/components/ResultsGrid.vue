<script setup>
// Грид результатов для больших выборок (сотни тысяч строк):
// виртуальный скролл, живой поиск по всем колонкам, фильтры по каждой колонке,
// сортировка кликом по заголовку. Наружу отдаёт отфильтрованный набор —
// массовые операции применяются именно к нему.
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { i18n, numberLocale, t } from '../i18n.js'

const props = defineProps({
  rows: { type: Array, required: true },
  columns: { type: Array, required: true }, // [{ key, label }]
  idKey: { type: String, required: true },
  cellValue: { type: Function, required: true }, // (row, col) => отображаемый текст
  clickableKeys: { type: Array, default: () => [] }, // колонки-связи: клик раскрывает поля
})
const emit = defineEmits(['update:filtered', 'cell-click', 'export', 'update:selected-ids'])

// ── ручной выбор строк: операции применяются к отмеченным ──
const selected = ref(new Set())

function emitSelection() {
  emit('update:selected-ids', new Set(selected.value))
}

function toggleRow(id) {
  const s = new Set(selected.value)
  s.has(id) ? s.delete(id) : s.add(id)
  selected.value = s
  emitSelection()
}

const ROW_H = 36
const globalQuery = ref('')
const colFilters = reactive({})
const sortKey = ref('')
const sortDir = ref(1)

// дебаунс живого поиска, чтобы не фильтровать 100k строк на каждый символ
const debouncedQuery = ref('')
let qTimer = null
watch(globalQuery, (v) => {
  clearTimeout(qTimer)
  qTimer = setTimeout(() => (debouncedQuery.value = v), 200)
})

const debouncedColFilters = ref({})
let cTimer = null
watch(
  colFilters,
  (v) => {
    clearTimeout(cTimer)
    cTimer = setTimeout(() => (debouncedColFilters.value = { ...v }), 200)
  },
  { deep: true }
)

const filtered = computed(() => {
  let out = props.rows
  const gq = debouncedQuery.value.trim().toLowerCase()
  const active = Object.entries(debouncedColFilters.value).filter(([, v]) => v && v.trim())
  if (gq || active.length) {
    const colByKey = Object.fromEntries(props.columns.map((c) => [c.key, c]))
    out = out.filter((r) => {
      if (gq && !props.columns.some((c) => String(props.cellValue(r, c)).toLowerCase().includes(gq)))
        return false
      for (const [k, v] of active) {
        const col = colByKey[k]
        if (!col) continue
        if (!String(props.cellValue(r, col)).toLowerCase().includes(v.trim().toLowerCase()))
          return false
      }
      return true
    })
  }
  if (sortKey.value) {
    const col = props.columns.find((c) => c.key === sortKey.value)
    if (col) {
      const dir = sortDir.value
      out = [...out].sort((a, b) => {
        const va = String(props.cellValue(a, col))
        const vb = String(props.cellValue(b, col))
		const na = va.replace(/[\s ]/g, '').replace(',', '.')
		const nb = vb.replace(/[\s ]/g, '').replace(',', '.')
		if (/^-?\d+$/.test(na) && /^-?\d+$/.test(nb)) {
			const ai = BigInt(na)
			const bi = BigInt(nb)
			return (ai < bi ? -1 : ai > bi ? 1 : 0) * dir
		}
		if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(na) && /^-?(?:\d+\.?\d*|\.\d+)$/.test(nb)) return (Number(na) - Number(nb)) * dir
        return va.localeCompare(vb, i18n.locale) * dir
      })
    }
  }
  return out
})

watch(filtered, (v) => emit('update:filtered', v), { immediate: true })
watch([debouncedQuery, debouncedColFilters, sortKey, sortDir], () => {
  scrollTop.value = 0
  if (viewport.value) viewport.value.scrollTop = 0
})

const hasFilters = computed(
  () =>
    globalQuery.value.trim() ||
    Object.values(colFilters).some((v) => v && v.trim()) ||
    sortKey.value
)

function clearFilters() {
  globalQuery.value = ''
  debouncedQuery.value = ''
  for (const k of Object.keys(colFilters)) colFilters[k] = ''
  debouncedColFilters.value = {}
  sortKey.value = ''
}

function toggleSort(key) {
  if (sortKey.value === key) {
    if (sortDir.value === 1) sortDir.value = -1
    else {
      sortKey.value = ''
      sortDir.value = 1
    }
  } else {
    sortKey.value = key
    sortDir.value = 1
  }
}

// ── виртуальный скролл ──
const viewport = ref(null)
const scrollTop = ref(0)
const viewH = ref(520)

function onScroll() {
  scrollTop.value = viewport.value.scrollTop
  viewH.value = viewport.value.clientHeight
}

const start = computed(() => Math.max(0, Math.floor(scrollTop.value / ROW_H) - 8))
const visibleCount = computed(() => Math.ceil(viewH.value / ROW_H) + 16)
const slice = computed(() => filtered.value.slice(start.value, start.value + visibleCount.value))

const gridCols = computed(() => `36px repeat(${props.columns.length}, minmax(170px, 1fr))`)
// явная ширина полотна: мало колонок — во весь вьюпорт, много — по ~200px со скроллом;
// без неё max-content раздувал колонки под самый длинный текст и ломал обрезку ячеек
const gridWidth = computed(() => `max(100%, ${36 + props.columns.length * 200}px)`)

const selectableRows = computed(() => filtered.value.filter((r) => r[props.idKey]))
const allFilteredSelected = computed(
  () => selectableRows.value.length > 0 && selectableRows.value.every((r) => selected.value.has(r[props.idKey]))
)

function toggleAll() {
	const next = new Set(selected.value)
	for (const row of selectableRows.value) {
		if (allFilteredSelected.value) next.delete(row[props.idKey])
		else next.add(row[props.idKey])
	}
	selected.value = next
  emitSelection()
}

function clearSelection() {
  selected.value = new Set()
  emitSelection()
}

watch(
  () => props.rows,
  () => {
    clearFilters()
    clearSelection()
    if (viewport.value) viewport.value.scrollTop = 0
  }
)

onBeforeUnmount(() => {
  clearTimeout(qTimer)
  clearTimeout(cTimer)
})
</script>

<template>
  <div class="rg">
    <div class="rg-bar">
      <div class="rg-search">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><circle cx="6" cy="6" r="4.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M9.5 9.5L13 13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
        <input v-model="globalQuery" type="search" :placeholder="t('liveSearch')" :aria-label="t('liveSearch')" />
      </div>
      <span class="rg-count">
        <b>{{ filtered.length.toLocaleString(numberLocale) }}</b>
        <template v-if="filtered.length !== rows.length"> {{ t('of') }} {{ rows.length.toLocaleString(numberLocale) }}</template>
        {{ t('records') }}
      </span>
      <button v-if="hasFilters" class="link" @click="clearFilters">{{ t('resetFilters') }}</button>
      <span v-if="selected.size" class="rg-selected">
        {{ t('selected') }} <b>{{ selected.size.toLocaleString(numberLocale) }}</b>
        <button class="link" @click="clearSelection">{{ t('deselect') }}</button>
      </span>
      <button class="link" style="margin-left: auto" @click="emit('export', filtered)">
        {{ t('exportExcel') }}
      </button>
    </div>

    <div ref="viewport" class="rg-viewport" @scroll.passive="onScroll">
      <div class="rg-head" :style="{ gridTemplateColumns: gridCols, width: gridWidth }">
        <div class="rg-check">
          <input
            type="checkbox"
            :checked="allFilteredSelected"
            :disabled="!selectableRows.length"
            :title="t('selectFiltered')"
			:aria-label="t('selectFiltered')"
            @change="toggleAll"
          />
        </div>
        <button
          v-for="c in columns"
          :key="c.key"
          class="rg-th"
          :class="{ sorted: sortKey === c.key }"
          @click="toggleSort(c.key)"
		  :aria-pressed="sortKey === c.key"
          :title="t('sorting') + ': ' + c.label"
        >
          <span class="rg-th-label">{{ c.label }}</span>
          <span v-if="sortKey === c.key" class="rg-sort">{{ sortDir === 1 ? '▲' : '▼' }}</span>
        </button>
        <div class="rg-check"></div>
        <div v-for="c in columns" :key="'f' + c.key" class="rg-filter">
          <input v-model="colFilters[c.key]" type="search" :placeholder="t('filter', { name: c.label })" :aria-label="t('filter', { name: c.label })" />
        </div>
      </div>

      <div class="rg-body" :style="{ height: filtered.length * 36 + 'px', width: gridWidth }">
        <div class="rg-rows" :style="{ transform: `translateY(${start * 36}px)` }">
          <div
            v-for="(r, i) in slice"
            :key="r[idKey] || 'row-' + (start + i)"
            class="rg-row"
            :class="{ 'rg-row-selected': selected.has(r[idKey]) }"
            :style="{ gridTemplateColumns: gridCols }"
          >
            <div class="rg-check">
              <input
                type="checkbox"
                :checked="selected.has(r[idKey])"
                :disabled="!r[idKey]"
				:aria-label="t('selected') + ' ' + (start + i + 1)"
                @change="toggleRow(r[idKey])"
              />
            </div>
            <div
              v-for="c in columns"
              :key="c.key"
              class="rg-cell"
              :class="{ 'rg-cell-link': clickableKeys.includes(c.key) && cellValue(r, c) }"
              :title="String(cellValue(r, c))"
			  :role="clickableKeys.includes(c.key) && cellValue(r, c) ? 'button' : undefined"
			  :tabindex="clickableKeys.includes(c.key) && cellValue(r, c) ? 0 : undefined"
              @click="
                clickableKeys.includes(c.key) &&
                cellValue(r, c) &&
                emit('cell-click', { row: r, col: c, rect: $event.currentTarget.getBoundingClientRect() })
              "
			  @keydown.enter.prevent="
				clickableKeys.includes(c.key) && cellValue(r, c) &&
				emit('cell-click', { row: r, col: c, rect: $event.currentTarget.getBoundingClientRect() })
			  "
            >
              {{ cellValue(r, c) }}
            </div>
          </div>
        </div>
        <div v-if="!filtered.length" class="rg-nores">{{ t('noFilterResults') }}</div>
      </div>
    </div>
  </div>
</template>

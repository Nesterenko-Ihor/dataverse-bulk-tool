<script setup>
// Лукап-контрол как в Dynamics: при открытии загружает ВСЕ записи целевой сущности
// (до 5000 за страницу; список виртуализирован), фильтр — мгновенный, по загруженным.
// Если записей больше страницы — поиск продолжается на сервере (contains по всем).
// Значение — объект { id, name, target }; можно вставить и готовый GUID.
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { api } from '../services/api.js'
import { entityByLogicalName } from '../services/metadata.js'
import { isGuid, cleanGuid } from '../services/convert.js'
import { i18n, numberLocale, t } from '../i18n.js'

const props = defineProps({
  attr: { type: Object, required: true }, // атрибут с targets
  modelValue: { type: [String, Object, null], default: '' },
  placeholder: { type: String, default: '— найти запись —' },
})
const emit = defineEmits(['update:modelValue'])

const ITEM_H = 32
const open = ref(false)
const query = ref('')
const all = ref([]) // все загруженные записи
const results = ref([])
const loadedAll = ref(false)
const searching = ref(false)
const error = ref('')
const root = ref(null)
const input = ref(null)
const listEl = ref(null)
const scrollTop = ref(0)
const popStyle = ref({})

const selectedLabel = computed(() => {
  const v = props.modelValue
  if (!v) return ''
  if (typeof v === 'object') return v.name || v.id
  return v
})

const targets = computed(() => (props.attr.targets || []).filter((t) => entityByLogicalName(t)))
const multiTarget = computed(() => targets.value.length > 1)
const targetKey = computed(() => targets.value.join('|'))

// первичная загрузка: страница до 5000 записей на каждую целевую сущность
async function initialLoad() {
  const my = ++seq
  searching.value = true
  error.value = ''
  try {
    const acc = []
    let complete = true
    for (const t of targets.value) {
      const e = entityByLogicalName(t)
      if (!e?.primaryName) continue
      const res = await api(
        `${e.entitySet}?$select=${e.primaryId},${e.primaryName}&$orderby=${e.primaryName} asc`,
        { headers: { Prefer: 'odata.maxpagesize=5000' } }
      )
      if (my !== seq) return
      acc.push(
        ...res.value.map((r) => ({
          id: r[e.primaryId],
          name: r[e.primaryName] || r[e.primaryId],
          target: t,
          targetLabel: e.displayName,
        }))
      )
      if (res['@odata.nextLink']) complete = false
    }
    acc.sort((a, b) => String(a.name).localeCompare(String(b.name), i18n.locale))
    if (my === seq) {
      all.value = acc
      loadedAll.value = complete
      results.value = acc
    }
  } catch (e2) {
    if (my === seq) error.value = e2.message
  } finally {
    if (my === seq) searching.value = false
  }
}

let timer = null
let seq = 0
function onQuery() {
  const q = query.value.trim().toLowerCase()
  if (loadedAll.value) {
    // всё уже на клиенте — фильтруем мгновенно
    results.value = q ? all.value.filter((r) => String(r.name).toLowerCase().includes(q)) : all.value
    if (listEl.value) listEl.value.scrollTop = 0
    scrollTop.value = 0
    return
  }
  clearTimeout(timer)
  timer = setTimeout(serverSearch, 300)
}

async function serverSearch() {
  const q = query.value.trim()
  if (!q) {
    results.value = all.value
    return
  }
  const my = ++seq
  searching.value = true
  try {
    const acc = []
    for (const t of targets.value) {
      const e = entityByLogicalName(t)
      if (!e?.primaryName) continue
      const res = await api(
        `${e.entitySet}?$select=${e.primaryId},${e.primaryName}&$filter=${encodeURIComponent(
          `contains(${e.primaryName},'${q.replace(/'/g, "''")}')`
        )}&$orderby=${e.primaryName} asc&$top=50`
      )
      if (my !== seq) return
      acc.push(
        ...res.value.map((r) => ({
          id: r[e.primaryId],
          name: r[e.primaryName] || r[e.primaryId],
          target: t,
          targetLabel: e.displayName,
        }))
      )
    }
    if (my === seq) results.value = acc
  } catch (e2) {
    if (my === seq) {
      error.value = e2.message
      results.value = []
    }
  } finally {
    if (my === seq) searching.value = false
  }
}

// виртуализация списка
const start = computed(() => Math.max(0, Math.floor(scrollTop.value / ITEM_H) - 6))
const slice = computed(() => results.value.slice(start.value, start.value + 26))

function position() {
  const r = root.value?.getBoundingClientRect()
  if (!r) return
  const below = window.innerHeight - r.bottom
  const openUp = below < 340 && r.top > below
  const maxHeight = Math.max(160, Math.min(380, (openUp ? r.top : below) - 16))
  const width = Math.min(window.innerWidth - 16, Math.max(r.width, 300))
  popStyle.value = {
    position: 'fixed',
    left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)) + 'px',
    width: width + 'px',
    maxHeight: maxHeight + 'px',
    ...(openUp ? { bottom: window.innerHeight - r.top + 4 + 'px' } : { top: r.bottom + 4 + 'px' }),
  }
}

function openList() {
  query.value = ''
  scrollTop.value = 0
  position()
  open.value = true
  if (all.value.length) results.value = all.value
  else initialLoad()
  requestAnimationFrame(() => input.value?.focus())
}
function close() {
  open.value = false
}

function choose(r) {
  emit('update:modelValue', { id: cleanGuid(r.id), name: r.name, target: r.target })
  close()
}

function useGuid() {
  if (!targets.value.length) return
  emit('update:modelValue', {
    id: cleanGuid(query.value),
    name: cleanGuid(query.value),
    target: targets.value[0],
  })
  close()
}

function clear() {
  emit('update:modelValue', '')
  close()
}

function onKey(e) {
  if (e.key === 'Escape') close()
  else if (e.key === 'Enter') {
    if (isGuid(query.value)) useGuid()
    else if (results.value.length === 1) choose(results.value[0])
    e.preventDefault()
  }
}

function onDocDown(e) {
  if (!root.value) return
  if (root.value.contains(e.target)) return
  if (e.target.closest?.('.cbx-pop')) return
  close()
}
function onScroll(e) {
  if (!open.value) return
  if (e.target.closest?.('.cbx-pop')) return
  position()
}
watch(targetKey, () => {
  seq++
  clearTimeout(timer)
  open.value = false
  query.value = ''
  all.value = []
  results.value = []
  loadedAll.value = false
  searching.value = false
  error.value = ''
  scrollTop.value = 0
})
onMounted(() => {
  document.addEventListener('mousedown', onDocDown)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', close)
})
onBeforeUnmount(() => {
  seq++
  clearTimeout(timer)
  document.removeEventListener('mousedown', onDocDown)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', close)
})
</script>

<template>
  <div ref="root" class="cbx">
    <button
      type="button"
      class="cbx-toggle"
      :class="{ 'cbx-empty-value': !selectedLabel }"
      @click="open ? close() : openList()"
    >
      <span class="cbx-label">{{ selectedLabel || placeholder }}</span>
      <span v-if="modelValue && typeof modelValue === 'object' && multiTarget" class="cbx-badge">
        {{ entityByLogicalName(modelValue.target)?.displayName || modelValue.target }}
      </span>
      <span v-if="selectedLabel" class="cbx-clear" :title="t('clear')" @click.stop="clear">×</span>
      <svg class="cbx-caret" width="10" height="6" viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.4" /></svg>
    </button>

    <Teleport to="body">
      <div v-if="open" class="cbx-pop" :style="popStyle">
        <div class="cbx-search">
          <input
            ref="input"
            v-model="query"
            type="text"
            :placeholder="t('filter', { name: 'GUID' })"
            @input="onQuery"
            @keydown="onKey"
          />
        </div>
        <div v-if="isGuid(query)" class="cbx-item" @mousedown.prevent="useGuid">
          <span class="cbx-item-label">{{ t('useGuid', { guid: query.trim() }) }}</span>
        </div>
        <div
          ref="listEl"
          class="cbx-list"
          @scroll.passive="scrollTop = $event.target.scrollTop"
        >
          <div v-if="searching" class="cbx-hint">{{ t('loading') }}</div>
          <template v-else>
            <div :style="{ height: results.length * 32 + 'px', position: 'relative' }">
              <div :style="{ transform: `translateY(${start * 32}px)` }">
                <div
                  v-for="r in slice"
                  :key="r.target + r.id"
                  class="cbx-item cbx-item-fixed"
                  @mousedown.prevent="choose(r)"
                >
                  <span class="cbx-item-label">{{ r.name }}</span>
                  <span v-if="multiTarget" class="cbx-badge">{{ r.targetLabel }}</span>
                </div>
              </div>
            </div>
            <div v-if="!results.length && !isGuid(query)" class="cbx-nores">
              {{ error ? t('error') + ': ' + error : query ? t('nothingFound') : t('noRecords') }}
            </div>
          </template>
        </div>
        <div class="cbx-foot">
          <template v-if="loadedAll">{{ t('totalShown', { total: all.length.toLocaleString(numberLocale), shown: results.length.toLocaleString(numberLocale) }) }}</template>
          <template v-else>{{ t('moreThan5000') }}</template>
        </div>
      </div>
    </Teleport>
  </div>
</template>

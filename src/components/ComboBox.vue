<script setup>
// Комбобокс с поиском для больших списков (сотни сущностей/полей):
// фильтр по подстрокам, клавиатура (↑/↓/Enter/Esc), «недавние», лимит отрисовки.
// Выпадающий список позиционируется fixed — не режется контейнерами со скроллом.
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { t } from '../i18n.js'

const props = defineProps({
  options: { type: Array, required: true }, // [{ value, label, sub? }]
  modelValue: { type: [String, Number, Boolean, null], default: '' },
  placeholder: { type: String, default: '— выберите —' },
  storageKey: { type: String, default: '' }, // localStorage-ключ для «недавних»
  clearable: { type: Boolean, default: false },
  stacked: { type: Boolean, default: false }, // подпись под названием (для длинных схем-имён)
  popWidth: { type: Number, default: 0 }, // минимальная ширина выпадающего списка
})
const emit = defineEmits(['update:modelValue'])

const open = ref(false)
const query = ref('')
const active = ref(0)
const root = ref(null)
const input = ref(null)
const listEl = ref(null)
const popStyle = ref({})
const uid = `cbx-${Math.random().toString(36).slice(2, 9)}`

const selected = computed(() => props.options.find((o) => o.value === props.modelValue))

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return props.options
  const tokens = q.split(/\s+/)
  return props.options.filter((o) => {
    const hay = (o.label + ' ' + (o.sub || '') + ' ' + (o.group || '')).toLowerCase()
    return tokens.every((t) => hay.includes(t))
  })
})
const shown = computed(() => filtered.value) // выводим все — список скроллится

// заголовок группы перед первым элементом каждой группы (работает и при фильтрации)
function groupHeader(i) {
  const g = shown.value[i]?.group
  if (!g) return null
  return i === 0 || shown.value[i - 1]?.group !== g ? g : null
}

const recent = computed(() => {
  if (!props.storageKey || query.value.trim()) return []
  try {
    const vals = JSON.parse(localStorage.getItem(props.storageKey) || '[]')
    return vals.map((v) => props.options.find((o) => o.value === v)).filter(Boolean)
  } catch {
    return []
  }
})

function position() {
  const r = root.value?.getBoundingClientRect()
  if (!r) return
  const below = window.innerHeight - r.bottom
  const openUp = below < 320 && r.top > below
  const maxHeight = Math.max(160, Math.min(360, (openUp ? r.top : below) - 16))
  const width = Math.min(window.innerWidth - 16, Math.max(r.width, props.popWidth || 420))
  popStyle.value = {
    position: 'fixed',
    left: Math.max(8, Math.min(r.left, window.innerWidth - width - 16)) + 'px',
    width: width + 'px',
    maxHeight: maxHeight + 'px',
    ...(openUp ? { bottom: window.innerHeight - r.top + 4 + 'px' } : { top: r.bottom + 4 + 'px' }),
  }
}

function openList() {
  query.value = ''
  active.value = 0
  position()
  open.value = true
  requestAnimationFrame(() => input.value?.focus())
}
function close() {
  open.value = false
}
function toggle() {
  open.value ? close() : openList()
}

function choose(o) {
  emit('update:modelValue', o.value)
  if (props.storageKey) {
    try {
      const vals = JSON.parse(localStorage.getItem(props.storageKey) || '[]').filter(
        (v) => v !== o.value
      )
      vals.unshift(o.value)
      localStorage.setItem(props.storageKey, JSON.stringify(vals.slice(0, 5)))
    } catch {}
  }
  close()
}

function clear() {
  emit('update:modelValue', '')
  close()
}

function onKey(e) {
  if (e.key === 'ArrowDown') {
    active.value = Math.min(active.value + 1, shown.value.length - 1)
    scrollToActive()
    e.preventDefault()
  } else if (e.key === 'ArrowUp') {
    active.value = Math.max(active.value - 1, 0)
    scrollToActive()
    e.preventDefault()
  } else if (e.key === 'Enter') {
    const o = shown.value[active.value]
    if (o) choose(o)
    e.preventDefault()
  } else if (e.key === 'Escape') {
    close()
  }
}

function scrollToActive() {
  requestAnimationFrame(() =>
    listEl.value?.querySelector('.cbx-item.active')?.scrollIntoView({ block: 'nearest' })
  )
}

watch(query, () => (active.value = 0))

function onDocDown(e) {
  if (!root.value) return
  if (root.value.contains(e.target)) return
  if (e.target.closest?.('.cbx-pop')) return
  close()
}
function onScroll(e) {
  if (!open.value) return
  if (e.target.closest?.('.cbx-pop')) return
  position() // держим список приклеенным к полю
}
onMounted(() => {
  document.addEventListener('mousedown', onDocDown)
  window.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', close)
})
onBeforeUnmount(() => {
  open.value = false
  document.removeEventListener('mousedown', onDocDown)
  window.removeEventListener('scroll', onScroll, true)
  window.removeEventListener('resize', close)
})
</script>

<template>
  <div ref="root" class="cbx">
    <button type="button" class="cbx-toggle" :class="{ 'cbx-empty-value': !selected }" aria-haspopup="listbox" :aria-expanded="open" :aria-controls="uid + '-list'" :aria-label="selected ? selected.label : placeholder" @keydown.delete.prevent="clearable && selected && clear()" @keydown.backspace.prevent="clearable && selected && clear()" @click="toggle">
      <span class="cbx-label">{{ selected ? selected.label : placeholder }}</span>
      <span v-if="selected?.sub" class="cbx-sublabel">{{ selected.sub }}</span>
	  <span v-if="clearable && selected" class="cbx-clear" :title="t('clear')" aria-hidden="true" @click.stop="clear">×</span>
      <svg class="cbx-caret" width="10" height="6" viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.4" /></svg>
    </button>

    <Teleport to="body">
      <div v-if="open" class="cbx-pop" :style="popStyle">
        <div class="cbx-search">
          <input
            ref="input"
            v-model="query"
            type="text"
            :placeholder="t('searchLogical')"
			role="combobox"
			aria-autocomplete="list"
			:aria-expanded="open"
			:aria-controls="uid + '-list'"
			:aria-activedescendant="shown[active] ? uid + '-option-' + active : undefined"
            @keydown="onKey"
          />
        </div>
        <div :id="uid + '-list'" ref="listEl" class="cbx-list" role="listbox">
          <template v-if="recent.length">
            <div class="cbx-group">{{ t('recent') }}</div>
            <div
              v-for="o in recent"
              :key="'recent-' + o.value"
              class="cbx-item"
              :class="{ stacked: stacked || o.sub }"
			  role="option"
			  :aria-selected="o.value === modelValue"
              @mousedown.prevent="choose(o)"
            >
              <span class="cbx-item-label">{{ o.label }}</span>
              <span v-if="o.sub" class="cbx-item-sub">{{ o.sub }}</span>
            </div>
            <div class="cbx-group">{{ t('all') }}</div>
          </template>

          <template v-for="(o, i) in shown" :key="o.value">
            <div v-if="groupHeader(i)" class="cbx-group cbx-option-group">{{ groupHeader(i) }}</div>
            <div
              class="cbx-item"
              :class="{ active: i === active, selected: o.value === modelValue, stacked: stacked || o.sub, 'cbx-item-related': o.kind === 'relation' }"
			  :id="uid + '-option-' + i"
			  role="option"
			  :aria-selected="o.value === modelValue"
              @mouseenter="active = i"
              @mousedown.prevent="choose(o)"
            >
              <span v-if="o.kind === 'relation'" class="cbx-relation-mark">↗</span>
              <span class="cbx-item-label">{{ o.label }}</span>
              <span v-if="o.sub" class="cbx-item-sub">{{ o.sub }}</span>
            </div>
          </template>

          <div v-if="!shown.length" class="cbx-nores">{{ t('nothingFound') }}</div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

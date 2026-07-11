<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { store } from './store.js'
import {
  initAuth,
  invalidateSession,
  logout,
  tokenExpiresAt,
  silentRenewUrl,
  reloadTokenFromStorage,
} from './services/webauth.js'
import { loadEntities } from './services/metadata.js'
import { i18n, localeOptions, setLocale, t } from './i18n.js'
import LoginView from './views/LoginView.vue'
import logoUrl from './assets/bp-logo-header.svg'

const initializing = ref(true)
const route = useRoute()
const now = ref(Date.now())
let clock = null

// ── тихое продление токена: скрытый iframe с prompt=none ──
let renewFrame = null
let lastRenewTry = 0

function cleanupRenewFrame() {
  renewFrame?.remove()
  renewFrame = null
}

function trySilentRenew() {
  if (renewFrame || Date.now() - lastRenewTry < 5 * 60000) return
  lastRenewTry = Date.now()
  renewFrame = document.createElement('iframe')
  renewFrame.style.display = 'none'
  renewFrame.src = silentRenewUrl()
  document.body.appendChild(renewFrame)
  setTimeout(cleanupRenewFrame, 25000) // не дождались — попробуем в следующем окне
}

function onRenewMessage(e) {
  if (e.origin !== window.location.origin) return
  if (e.data === 'dbt-token-renewed') {
    if (reloadTokenFromStorage()) now.value = Date.now() // бейдж пересчитается
  }
  if (e.data === 'dbt-token-renewed' || e.data === 'dbt-token-failed') cleanupRenewFrame()
}

onMounted(async () => {
  try {
    if (initAuth()) await loadEntities().catch(() => {})
  } finally {
    initializing.value = false
  }
  window.addEventListener('message', onRenewMessage)
  clock = setInterval(() => {
    now.value = Date.now()
    const left = sessionLeftMs.value
    if (!store.connected || left === null) return
    // за 10 минут до конца пробуем продлить без участия пользователя
    if (left > 0 && left < 10 * 60000) trySilentRenew()
    // токен истёк — сразу на экран входа, не дожидаясь падения запроса
    if (left <= 0) {
      invalidateSession(t('sessionExpired'))
    }
  }, 15000)
})
onBeforeUnmount(() => {
  clearInterval(clock)
  window.removeEventListener('message', onRenewMessage)
  cleanupRenewFrame()
})

const sessionLeftMs = computed(() => {
  const exp = tokenExpiresAt()
  return exp ? exp - now.value : null
})
const sessionLeftLabel = computed(() => {
  const ms = sessionLeftMs.value
  if (ms === null) return ''
  const min = Math.max(0, Math.floor(ms / 60000))
  return min >= 1 ? t('sessionMinutes', { count: min }) : t('sessionExpiring')
})

const initials = () => {
  const n = store.account?.name || store.account?.username || '?'
  return n
    .split(/[\s.@]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('')
}

const orgHost = () => {
  try {
    return new URL(store.orgUrl).host
  } catch {
    return store.orgUrl
  }
}

const routeTitle = computed(() => route.meta.titleKey ? t(route.meta.titleKey) : 'Dataverse Operations')
</script>

<template>
  <!-- Загрузка / восстановление сессии -->
  <div v-if="initializing" class="splash">
    <div class="spinner"></div>
    <p>{{ t('connecting') }}</p>
  </div>

  <!-- До входа — только экран авторизации -->
  <LoginView v-else-if="!store.connected" />

  <!-- После входа — рабочая оболочка -->
  <div v-else class="shell">
    <aside class="app-sidebar">
      <div class="sidebar-brand">
        <img :src="logoUrl" alt="Bondioli & Pavesi" />
        <span>Dataverse Operations</span>
      </div>
      <nav class="sitemap">
        <div class="group">{{ t('workspace') }}</div>
        <router-link to="/" exact-active-class="router-link-active">
          <span class="nav-icon">
            <svg viewBox="0 0 24 24"><rect x="4" y="4" width="11" height="11" rx="2" /><path d="M9 19h9a2 2 0 0 0 2-2V8" /></svg>
          </span><span><b>{{ t('overview') }}</b><small>{{ t('navOverviewSub') }}</small></span>
        </router-link>
        <router-link to="/import">
          <span class="nav-icon">
            <svg viewBox="0 0 24 24"><path d="M12 15V4" /><path d="M7.5 8.5 12 4l4.5 4.5" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
          </span><span><b>{{ t('importData') }}</b><small>{{ t('navImportSub') }}</small></span>
        </router-link>
        <router-link to="/export">
          <span class="nav-icon">
            <svg viewBox="0 0 24 24"><path d="M12 4v11" /><path d="M7.5 10.5 12 15l4.5-4.5" /><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></svg>
          </span><span><b>{{ t('exportMenu') }}</b><small>{{ t('navExportSub') }}</small></span>
        </router-link>
        <router-link to="/bulk">
          <span class="nav-icon">
            <svg viewBox="0 0 24 24"><path d="M4 6h16" /><path d="M4 12h16" /><path d="M4 18h10" /><path d="m17.5 15.5 2 2 3-3" /></svg>
          </span><span><b>{{ t('bulkOperations') }}</b><small>{{ t('navBulkSub') }}</small></span>
        </router-link>
        <router-link to="/recyclebin">
          <span class="nav-icon">
            <svg viewBox="0 0 24 24"><path d="M4.5 8a8 8 0 1 1-.6 6" /><path d="M4.5 3v5h5" /></svg>
          </span><span><b>{{ t('recycleBinMenu') }}</b><small>{{ t('navRecycleSub') }}</small></span>
        </router-link>
        <router-link to="/oplog">
          <span class="nav-icon">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
          </span><span><b>{{ t('opLogMenu') }}</b><small>{{ t('navLogSub') }}</small></span>
        </router-link>
      </nav>
      <div class="sidebar-environment">
        <span class="env-status"></span>
        <div><small>{{ t('connectedEnvironment') }}</small><b>{{ orgHost() }}</b></div>
      </div>
    </aside>
    <div class="app-main">
      <header class="topbar">
        <div class="topbar-context"><span>{{ t('workspace') }}</span><b>{{ routeTitle }}</b></div>
        <span class="spacer"></span>
        <span v-if="sessionLeftLabel" class="session-left" :class="{ warn: sessionLeftMs !== null && sessionLeftMs < 10 * 60000 }">{{ sessionLeftLabel }}</span>
        <select class="language-select" :value="i18n.locale" :aria-label="t('language')" @change="setLocale($event.target.value)">
          <option v-for="locale in localeOptions" :key="locale.value" :value="locale.value">{{ locale.label }}</option>
        </select>
        <div class="user-block">
          <span class="avatar" :title="store.account?.username">{{ initials() }}</span>
          <span class="user-name"><b>{{ store.account?.name || store.account?.username }}</b><small>{{ store.account?.username }}</small></span>
        </div>
        <button class="topbar-btn" :title="t('endSession')" @click="logout">{{ t('logout') }}</button>
      </header>
      <main class="content"><router-view /></main>
      <footer class="app-footer"><span>© {{ new Date().getFullYear() }} Bondioli & Pavesi</span><strong>{{ t('copyright') }}</strong></footer>
    </div>
  </div>
</template>

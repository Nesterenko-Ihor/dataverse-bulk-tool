import { createApp } from 'vue'
import App from './App.vue'
import { consumeAuthRedirect } from './services/webauth.js'
import { store } from './store.js'
import { t } from './i18n.js'
import './styles.css'

// Токен из фрагмента URL нужно подобрать ДО старта роутера,
// иначе hash-роутер примет #access_token=… за маршрут
const redirectResult = consumeAuthRedirect()

if (window.self !== window.top) {
  // мы внутри скрытого iframe тихого продления: токен уже записан в localStorage,
  // сообщаем родителю результат и НЕ монтируем приложение
  window.parent.postMessage(
    redirectResult === 'token' ? 'dbt-token-renewed' : 'dbt-token-failed',
    window.location.origin
  )
} else {
  import('./router.js').then(({ default: router }) => {
    if (import.meta.env.DEV) window.__store = store
    const app = createApp(App)
    app.config.globalProperties.$t = t
    app.use(router).mount('#app')
  })
}

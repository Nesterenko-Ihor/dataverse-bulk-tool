import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    // фон логина (~300 КБ) инлайнится в бандл
    assetsInlineLimit: 1024 * 1024,
  },
  server: {
    port: 5199,
  },
})

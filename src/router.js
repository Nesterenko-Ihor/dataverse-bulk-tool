import { createRouter, createWebHashHistory } from 'vue-router'

const OverviewView = () => import('./views/OverviewView.vue')
const ImportView = () => import('./views/ImportView.vue')
const BulkOpsView = () => import('./views/BulkOpsView.vue')
const ExportView = () => import('./views/ExportView.vue')
const RecycleBinView = () => import('./views/RecycleBinView.vue')
const OpLogView = () => import('./views/OpLogView.vue')

export default createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: OverviewView, meta: { titleKey: 'overview' } },
    { path: '/import', component: ImportView, meta: { titleKey: 'importData' } },
    { path: '/bulk', component: BulkOpsView, meta: { titleKey: 'bulkOperations' } },
    { path: '/export', component: ExportView, meta: { titleKey: 'exportMenu' } },
    { path: '/recyclebin', component: RecycleBinView, meta: { titleKey: 'recycleBinMenu' } },
    { path: '/oplog', component: OpLogView, meta: { titleKey: 'opLogMenu' } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

<script setup>
import { computed, onMounted, ref } from 'vue'
import { store } from '../store.js'
import { api } from '../services/api.js'
import { loadEntities } from '../services/metadata.js'
import { i18n, numberLocale, t } from '../i18n.js'

const environmentVersion = ref('—')
const userId = ref('')
const loading = ref(true)
const loadError = ref('')
const text = computed(() => ({
	ru: { subtitle: 'Единое рабочее пространство для безопасных массовых операций в Dataverse.', tables: 'Доступные таблицы', version: 'Версия платформы', identity: 'Учётная запись', scenarios: 'Рабочие сценарии', importDescription: 'Создание, обновление и UpsertMultiple из Excel с проверкой типов и лукапов.', bulkDescription: 'OData, FetchXML, представления, CRUD, связи, workflow, Custom API и файлы.', production: 'Готово к промышленной эксплуатации', throughput: 'Высокопроизводительная запись', throughputText: 'Create, Update и UpsertMultiple с fallback на $batch', concurrency: 'Безопасный параллелизм', concurrencyText: 'ETag-защита от перезаписи свежих изменений', queries: 'Расширенные запросы', queriesText: 'OData, FetchXML, savedQuery, $expand и server count', resilient: 'Устойчивое выполнение', resilientText: 'Throttling retry, прогресс и построчные отчёты' },
	en: { subtitle: 'A single workspace for safe bulk operations in Dataverse.', tables: 'Available tables', version: 'Platform version', identity: 'Session identity', scenarios: 'Workflows', importDescription: 'Create, update and UpsertMultiple from Excel with type and lookup validation.', bulkDescription: 'OData, FetchXML, views, CRUD, relationships, workflows, Custom APIs and files.', production: 'Production ready', throughput: 'High-throughput writes', throughputText: 'Create, Update and UpsertMultiple with $batch fallback', concurrency: 'Safe concurrency', concurrencyText: 'ETag protection against overwriting newer changes', queries: 'Advanced queries', queriesText: 'OData, FetchXML, savedQuery, $expand and server count', resilient: 'Resilient execution', resilientText: 'Throttling retries, progress and row-level reports' },
	it: { subtitle: 'Un unico spazio di lavoro per operazioni massive sicure in Dataverse.', tables: 'Tabelle disponibili', version: 'Versione piattaforma', identity: 'Identità sessione', scenarios: 'Scenari operativi', importDescription: 'Creazione, aggiornamento e UpsertMultiple da Excel con verifica di tipi e lookup.', bulkDescription: 'OData, FetchXML, viste, CRUD, relazioni, workflow, Custom API e file.', production: 'Pronto per la produzione', throughput: 'Scritture ad alte prestazioni', throughputText: 'Create, Update e UpsertMultiple con fallback $batch', concurrency: 'Concorrenza sicura', concurrencyText: 'Protezione ETag contro la sovrascrittura di modifiche recenti', queries: 'Query avanzate', queriesText: 'OData, FetchXML, savedQuery, $expand e conteggio server', resilient: 'Esecuzione resiliente', resilientText: 'Retry del throttling, avanzamento e report per riga' },
})[i18n.locale])

const orgHost = computed(() => {
	try {
		return new URL(store.orgUrl).host
	} catch {
		return store.orgUrl
	}
})

onMounted(async () => {
	try {
		const [version, identity] = await Promise.all([
			api('RetrieveVersion()').catch(() => null),
			api('WhoAmI').catch(() => null),
			loadEntities(),
		])
		environmentVersion.value = version?.Version || 'v9.2'
		userId.value = identity?.UserId || ''
	} catch (e) {
		loadError.value = t('loadEnvironmentError', { message: e.message })
	} finally {
		loading.value = false
	}
})
</script>

<template>
	<header class="page-heading overview-heading">
		<div>
			<span class="page-eyebrow">{{ t('eyebrowOverview') }}</span>
			<h1>{{ t('welcomeName', { name: store.account?.name?.split(' ')[0] || t('colleague') }) }}</h1>
			<p>{{ text.subtitle }}</p>
		</div>
		<div class="page-heading-badge"><span></span> {{ t('environmentConnected') }}</div>
	</header>
	<p v-if="loadError" class="notice-error">{{ loadError }}</p>

	<section class="overview-metrics">
		<article class="metric-card metric-primary">
			<span class="metric-label">{{ t('environmentLabel') }}</span>
			<strong>{{ orgHost }}</strong>
			<small>Microsoft Dataverse</small>
		</article>
		<article class="metric-card">
			<span class="metric-label">{{ text.tables }}</span>
			<strong>{{ loading ? '…' : store.entities.length.toLocaleString(numberLocale) }}</strong>
			<small>{{ t('metadataLoaded') }}</small>
		</article>
		<article class="metric-card">
			<span class="metric-label">{{ text.version }}</span>
			<strong>{{ loading ? '…' : environmentVersion }}</strong>
			<small>XRM Web API v9.2</small>
		</article>
		<article class="metric-card">
			<span class="metric-label">{{ text.identity }}</span>
			<strong>{{ store.account?.name || store.account?.username }}</strong>
			<small :title="userId">{{ t('authenticatedMicrosoft') }}</small>
		</article>
	</section>

	<section class="overview-grid">
		<div class="overview-section">
			<div class="section-heading">
				<div><span>{{ t('startHere') }}</span><h2>{{ text.scenarios }}</h2></div>
			</div>
			<div class="action-cards">
				<router-link to="/import" class="action-card">
					<span class="action-index">01</span>
					<div class="action-icon">XL</div>
					<h3>{{ t('importData') }}</h3>
					<p>{{ text.importDescription }}</p>
					<span class="action-link">{{ t('openWizard') }} <b>→</b></span>
				</router-link>
				<router-link to="/bulk" class="action-card">
					<span class="action-index">02</span>
					<div class="action-icon">API</div>
					<h3>{{ t('bulkOperations') }}</h3>
					<p>{{ text.bulkDescription }}</p>
					<span class="action-link">{{ t('openWorkspace') }} <b>→</b></span>
				</router-link>
			</div>
		</div>

		<aside class="capability-panel">
			<span class="page-eyebrow">{{ t('platformFeatures') }}</span>
			<h2>{{ text.production }}</h2>
			<ul>
				<li><span>01</span><div><b>{{ text.throughput }}</b><small>{{ text.throughputText }}</small></div></li>
				<li><span>02</span><div><b>{{ text.concurrency }}</b><small>{{ text.concurrencyText }}</small></div></li>
				<li><span>03</span><div><b>{{ text.queries }}</b><small>{{ text.queriesText }}</small></div></li>
				<li><span>04</span><div><b>{{ text.resilient }}</b><small>{{ text.resilientText }}</small></div></li>
			</ul>
		</aside>
	</section>
</template>

<script setup>
import { ref } from 'vue'
import { store } from '../store.js'
import { startLogin } from '../services/webauth.js'
import logoUrl from '../assets/bp-logo-header.svg'
import logoDarkUrl from '../assets/bp-logo-header-dark.svg'
import emblemUrl from '../assets/login-emblem.jpg'
import waveUrl from '../assets/login-wave.jpg'
import { i18n, localeOptions, setLocale, t } from '../i18n.js'

const busy = ref(false)
const error = ref(store.authError || '')

function signIn() {
	error.value = ''
	store.authError = ''
	if (!store.orgUrl.trim()) {
		error.value = t('organizationRequired')
		return
	}
	let orgUrl = store.orgUrl.trim()
	if (!/^https:\/\//i.test(orgUrl)) orgUrl = 'https://' + orgUrl.replace(/^\/+/, '')
	try {
		const parsed = new URL(orgUrl)
		if (!parsed.hostname || parsed.protocol !== 'https:') throw new Error()
		store.orgUrl = parsed.origin
	} catch {
		error.value = t('organizationInvalid')
		return
	}
	busy.value = true
	store.entities = []
	try {
		startLogin()
	} catch (e) {
		busy.value = false
		error.value = t('microsoftOpenError', { message: e.message })
	}
}
</script>

<template>
	<main class="login-page">
		<section class="login-hero" aria-label="Bondioli & Pavesi Dataverse Bulk Tool">
			<div class="hero-grid" aria-hidden="true"></div>
			<div class="hero-orbit hero-orbit-large" aria-hidden="true"></div>
			<div class="hero-orbit hero-orbit-small" aria-hidden="true"></div>
			<img class="hero-emblem" :src="emblemUrl" alt="" />
			<img class="hero-wave" :src="waveUrl" alt="" />

			<header class="hero-header">
				<img class="login-logo" :src="logoUrl" alt="Bondioli & Pavesi — Driven by innovation" />
				<span class="environment-badge"><i></i> {{ t('loginEnterprise') }}</span>
			</header>

			<div class="hero-copy">
				<p class="hero-kicker"><span>01</span> {{ t('loginPlatform') }}</p>
				<h1>{{ t('heroTitleTop') }}<br /><strong>{{ t('heroTitleStrong') }}</strong></h1>
				<p class="hero-lead">{{ t('loginLead') }}</p>
				<div class="hero-features" :aria-label="t('platformFeatures')">
					<div><span>01</span><b>{{ t('featImport') }}</b><small>Excel → Dataverse</small></div>
					<div><span>02</span><b>{{ t('featTransform') }}</b><small>{{ t('featTransformSub') }}</small></div>
					<div><span>03</span><b>{{ t('featControl') }}</b><small>{{ t('featControlSub') }}</small></div>
				</div>
			</div>

			<footer class="hero-footer">
				<span>{{ t('loginSince') }}</span>
				<span class="hero-footer-line"></span>
				<span>{{ t('loginInnovation') }}</span>
			</footer>
		</section>

		<section class="login-panel">
			<select class="login-language" :value="i18n.locale" :aria-label="t('language')" @change="setLocale($event.target.value)">
				<option v-for="locale in localeOptions" :key="locale.value" :value="locale.value">{{ locale.label }}</option>
			</select>
			<div class="login-form-wrap">
				<div class="login-form-head">
					<img class="product-mark" :src="logoDarkUrl" alt="Bondioli & Pavesi" />
					<p class="form-eyebrow">{{ t('productTagline') }}</p>
					<h2>{{ t('welcome') }}</h2>
					<p>{{ t('connectWorkspace') }}</p>
				</div>

				<form class="login-form" @submit.prevent="signIn">
					<label class="org-field">
						<span>{{ t('organizationAddress') }}</span>
						<div class="org-input" :class="{ invalid: error }">
							<span class="lock-icon" aria-hidden="true"></span>
							<input v-model="store.orgUrl" type="text" inputmode="url" autocomplete="url" placeholder="yourorg.crm4.dynamics.com" :aria-invalid="Boolean(error)" aria-describedby="org-help org-error" />
						</div>
					</label>
					<p id="org-help" class="field-help">{{ t('organizationHelp') }}</p>
					<p v-if="error" id="org-error" class="login-error" role="alert"><span>!</span>{{ error }}</p>

					<button class="login-submit" type="submit" :disabled="busy">
						<span class="microsoft-icon" aria-hidden="true"><i></i><i></i><i></i><i></i></span>
						<span>{{ busy ? t('redirecting') : t('continueMicrosoft') }}</span>
						<span class="button-arrow" aria-hidden="true">→</span>
					</button>
				</form>

				<div class="security-note">
					<span class="security-icon" aria-hidden="true"></span>
					<p><b>{{ t('secureAuthorization') }}</b>{{ t('secureAuthorizationText') }}</p>
				</div>
			</div>

			<footer class="panel-footer">
				<span>© {{ new Date().getFullYear() }} Bondioli & Pavesi · {{ t('copyright') }}</span>
				<span class="system-status"><i></i> {{ t('loginSystemsOk') }}</span>
			</footer>
		</section>
	</main>
</template>

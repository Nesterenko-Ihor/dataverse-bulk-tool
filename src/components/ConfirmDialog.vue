<script setup>
import { ref, watch, nextTick, onBeforeUnmount } from 'vue'

const props = defineProps({
	open: { type: Boolean, default: false },
	title: { type: String, required: true },
	message: { type: String, required: true },
	confirmLabel: { type: String, required: true },
	cancelLabel: { type: String, required: true },
	danger: { type: Boolean, default: false },
	busy: { type: Boolean, default: false },
})
const emit = defineEmits(['confirm', 'cancel'])
const cancelButton = ref(null)

function close() {
	if (!props.busy) emit('cancel')
}

function onKeydown(event) {
	if (event.key === 'Escape') close()
}

watch(
	() => props.open,
	(open) => {
		document.body.classList.toggle('modal-open', open)
		if (open) nextTick(() => cancelButton.value?.focus())
	},
	{ immediate: true }
)

onBeforeUnmount(() => document.body.classList.remove('modal-open'))
</script>

<template>
	<Teleport to="body">
		<div v-if="open" class="confirm-backdrop" role="presentation" @mousedown.self="close" @keydown="onKeydown">
			<section class="confirm-dialog" role="alertdialog" aria-modal="true" :aria-labelledby="'confirm-title'" :aria-describedby="'confirm-message'">
				<div class="confirm-mark" :class="{ danger }" aria-hidden="true">{{ danger ? '!' : '?' }}</div>
				<div class="confirm-copy">
					<h2 id="confirm-title">{{ title }}</h2>
					<p id="confirm-message">{{ message }}</p>
				</div>
				<div class="confirm-actions">
					<button ref="cancelButton" type="button" class="secondary" :disabled="busy" @click="close">{{ cancelLabel }}</button>
					<button type="button" :class="{ danger }" :disabled="busy" @click="emit('confirm')">{{ confirmLabel }}</button>
				</div>
			</section>
		</div>
	</Teleport>
</template>

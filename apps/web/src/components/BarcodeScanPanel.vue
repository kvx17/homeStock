<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useBarcodeScanner } from '../composables/useBarcodeScanner';

const props = withDefaults(
  defineProps<{
    active: boolean;
    /** Compact frame for sheets */
    compact?: boolean;
  }>(),
  { compact: false },
);

const emit = defineEmits<{
  code: [string];
  'update:active': [boolean];
}>();

const { t } = useI18n();
const status = ref('');
const blocked = ref(false);

const { video, cameraOn, startCamera, stopCamera, toggleTorch } = useBarcodeScanner((code) => {
  emit('code', code);
});

async function begin() {
  blocked.value = false;
  status.value = '';
  const result = await startCamera();
  if (!result.ok) {
    blocked.value = true;
    if (result.reason === 'https') status.value = t('app.scanNeedsHttps');
    else if (result.reason === 'denied')
      status.value = t('app.cameraDenied') + (result.error ? ' — ' + result.error : '');
    else status.value = result.error || t('app.cameraDenied');
    return;
  }
  status.value = t('app.scanHint');
}

function stop() {
  stopCamera();
  status.value = '';
  blocked.value = false;
}

watch(
  () => props.active,
  (on) => {
    if (on) void begin();
    else stop();
  },
  { immediate: true },
);

onBeforeUnmount(stop);
</script>

<template>
  <div v-if="active || blocked" class="barcode-scan-panel stack" :class="{ compact }">
    <div v-if="blocked" class="card stack">
      <strong>{{ t('app.cameraBlocked') }}</strong>
      <p class="muted" style="margin: 0">{{ status }}</p>
      <div class="row">
        <button class="primary" type="button" @click="begin">{{ t('app.allowCamera') }}</button>
        <button type="button" @click="emit('update:active', false); stop()">
          {{ t('app.cancel') }}
        </button>
      </div>
    </div>
    <template v-else>
      <div v-show="cameraOn" class="scan-frame-wrap">
        <video ref="video" class="scan-video" playsinline muted autoplay />
        <div class="scan-aim" aria-hidden="true" />
      </div>
      <p v-if="status" class="muted" style="margin: 0">{{ status }}</p>
      <div class="row">
        <button type="button" @click="toggleTorch">{{ t('app.torch') }}</button>
        <button type="button" @click="emit('update:active', false)">
          {{ t('app.stopCamera') }}
        </button>
      </div>
    </template>
  </div>
</template>

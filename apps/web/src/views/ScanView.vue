<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { api } from '../api';

const { t } = useI18n();
const router = useRouter();
const video = ref<HTMLVideoElement | null>(null);
const status = ref('');
const sheet = ref<any>(null);
const qty = ref(1);
const newName = ref('');
const expiresOn = ref('');
const lastCode = ref('');
const lastAt = ref(0);
const scanning = ref(true);
let stream: MediaStream | null = null;
let stopZxing: (() => void) | null = null;
let raf = 0;
let detector: any = null;

async function onCode(raw: string) {
  const now = Date.now();
  if (raw === lastCode.value && now - lastAt.value < 800) return;
  lastCode.value = raw;
  lastAt.value = now;
  if (navigator.vibrate) navigator.vibrate(30);

  // QR public links
  const match = raw.match(/\/s\/([A-Z0-9]+)/i);
  if (match) {
    scanning.value = false;
    stop();
    await router.replace(`/s/${match[1]}`);
    return;
  }

  status.value = raw;
  const lookup = await api<any>(`/products/lookup?barcode=${encodeURIComponent(raw)}`);
  sheet.value = {
    barcode: lookup.barcode || raw,
    product: lookup.product,
    catalog: lookup.catalog,
  };
  newName.value = lookup.product?.name || lookup.catalog?.name || '';
  qty.value = 1;
}

async function addStock() {
  if (!sheet.value) return;
  const body: any = {
    quantity: qty.value,
    barcode: sheet.value.barcode,
    expiresOn: expiresOn.value || undefined,
  };
  if (sheet.value.product) body.productId = sheet.value.product.id;
  else body.name = newName.value || sheet.value.barcode;
  await api('/stock/add', { method: 'POST', json: body });
  sheet.value = null;
  status.value = t('app.addStock') + ' ✓';
}

async function start() {
  status.value = t('app.scanHint');
  stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } },
    audio: false,
  });
  if (video.value) {
    video.value.srcObject = stream;
    await video.value.play();
  }

  if ('BarcodeDetector' in window) {
    // @ts-expect-error native
    detector = new BarcodeDetector({
      formats: ['ean_13', 'ean_8', 'upc_a', 'qr_code', 'code_128'],
    });
    const loop = async () => {
      if (!scanning.value || !video.value || !detector) return;
      try {
        const codes = await detector.detect(video.value);
        if (codes[0]?.rawValue) await onCode(codes[0].rawValue);
      } catch {
        /* ignore */
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  } else if (video.value) {
    const reader = new BrowserMultiFormatReader();
    const controls = await reader.decodeFromVideoDevice(undefined, video.value, (result) => {
      if (result && scanning.value) onCode(result.getText());
    });
    stopZxing = () => controls.stop();
  }
}

function stop() {
  scanning.value = false;
  cancelAnimationFrame(raf);
  stopZxing?.();
  stopZxing = null;
  stream?.getTracks().forEach((tr) => tr.stop());
  stream = null;
}

async function toggleTorch() {
  const track = stream?.getVideoTracks()[0];
  const caps = track?.getCapabilities?.() as any;
  if (!track || !caps?.torch) return;
  const settings = track.getSettings() as any;
  await track.applyConstraints({ advanced: [{ torch: !settings.torch }] } as any);
}

async function nfcScan() {
  if (!('NDEFReader' in window)) return alert(t('app.noNfc'));
  // @ts-expect-error Web NFC
  const ndef = new NDEFReader();
  await ndef.scan();
  ndef.onreading = (event: any) => {
    for (const record of event.message.records) {
      if (record.recordType === 'url' || record.recordType === 'text') {
        const text = new TextDecoder().decode(record.data);
        onCode(text);
      }
    }
  };
}

onMounted(() => {
  start().catch((e) => {
    status.value = String(e);
  });
});
onBeforeUnmount(stop);
</script>

<template>
  <div class="stack">
    <div class="row">
      <button @click="router.back()">{{ t('app.back') }}</button>
      <h2 style="flex:1;margin:0">{{ t('app.scan') }}</h2>
      <button @click="toggleTorch">{{ t('app.torch') }}</button>
      <button v-if="'NDEFReader' in window" @click="nfcScan">{{ t('app.nfcScan') }}</button>
    </div>
    <video ref="video" class="scan-video" playsinline muted />
    <p class="muted">{{ status }}</p>

    <div v-if="sheet" class="sheet">
      <div class="panel stack">
        <h3>{{ sheet.product?.name || sheet.catalog?.name || t('app.unknownProduct') }}</h3>
        <p class="muted">{{ sheet.barcode }}</p>
        <label v-if="!sheet.product">
          {{ t('app.name') }}
          <input v-model="newName" :placeholder="t('app.enterName')" required />
        </label>
        <label>
          {{ t('app.quantity') }}
          <input v-model.number="qty" type="number" min="0.01" step="any" />
        </label>
        <label>
          {{ t('app.expiry') }}
          <input v-model="expiresOn" type="date" />
        </label>
        <div class="row">
          <button class="primary" @click="addStock">{{ t('app.add') }}</button>
          <button
            v-if="sheet.product"
            @click="router.push(`/food/products/${sheet.product.id}`)"
          >
            {{ t('app.details') }}
          </button>
          <button @click="sheet = null">{{ t('app.cancel') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

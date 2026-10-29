<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import ProductFacts from '../components/ProductFacts.vue';
import { useBarcodeScanner } from '../composables/useBarcodeScanner';

const { t } = useI18n();
const router = useRouter();
const manualInput = ref<HTMLInputElement | null>(null);
const status = ref('');
const sheet = ref<any>(null);
const qty = ref(1);
const newName = ref('');
const expiresOn = ref('');
const lookingUp = ref(false);
const manualBarcode = ref('');

let stopCameraFn = () => {};

async function onCode(raw: string) {
  const code = raw.trim();
  if (!code) return;

  // QR public links
  const match = code.match(/\/s\/([A-Z0-9]+)/i);
  if (match) {
    stopCameraFn();
    await router.replace(`/s/${match[1]}`);
    return;
  }

  status.value = code;
  lookingUp.value = true;
  try {
    const lookup = await api<any>(`/products/lookup?barcode=${encodeURIComponent(code)}`);
    sheet.value = {
      barcode: lookup.barcode || code,
      product: lookup.product,
      catalog: lookup.catalog,
    };
    newName.value = lookup.product?.name || lookup.catalog?.name || '';
    qty.value = 1;
  } catch (e) {
    status.value = String(e);
    sheet.value = { barcode: code, product: null, catalog: null };
    newName.value = '';
    qty.value = 1;
  } finally {
    lookingUp.value = false;
  }
}

const {
  video,
  cameraOn,
  hasNfc,
  startCamera,
  stopCamera,
  toggleTorch,
  nfcScan,
  armWedge,
} = useBarcodeScanner(onCode);
stopCameraFn = stopCamera;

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
  await focusManual();
}

function submitManual() {
  const v = manualBarcode.value.trim();
  if (!v) return;
  manualBarcode.value = '';
  void onCode(v);
}

async function beginCamera() {
  const result = await startCamera();
  if (!result.ok) {
    if (result.reason === 'https') status.value = t('app.scanNeedsHttps');
    else if (result.reason === 'denied')
      status.value = t('app.cameraDenied') + (result.error ? ' — ' + result.error : '');
    else status.value = result.error || t('app.cameraDenied');
    return;
  }
  status.value = t('app.scanHint');
}

async function focusManual() {
  await nextTick();
  manualInput.value?.focus();
}

onMounted(() => {
  armWedge(true);
  beginCamera().finally(() => {
    focusManual();
  });
});
</script>

<template>
  <div class="stack scan-page">
    <div class="row">
      <button type="button" @click="router.back()">{{ t('app.back') }}</button>
      <h2 class="page-title">{{ t('app.scan') }}</h2>
      <button v-if="cameraOn" type="button" @click="toggleTorch">{{ t('app.torch') }}</button>
      <button v-if="hasNfc" type="button" @click="nfcScan">{{ t('app.nfcScan') }}</button>
    </div>

    <video v-show="cameraOn" ref="video" class="scan-video" playsinline muted autoplay />

    <p class="muted">{{ status }}</p>
    <p v-if="lookingUp" class="muted">{{ t('app.loading') }}</p>

    <label>
      {{ t('app.barcode') }}
      <div class="row">
        <input
          ref="manualInput"
          class="flex-1"
          v-model="manualBarcode"
          inputmode="numeric"
          autocomplete="off"
          autocorrect="off"
          spellcheck="false"
          :placeholder="t('app.scanWedgeHint')"
          @keydown.enter.prevent="submitManual"
        />
        <button class="primary" type="button" @click="submitManual">{{ t('app.add') }}</button>
      </div>
    </label>

    <div class="row">
      <button v-if="!cameraOn" type="button" class="primary" @click="beginCamera">
        {{ t('app.startCamera') }}
      </button>
      <button v-else type="button" @click="stopCamera">{{ t('app.stopCamera') }}</button>
    </div>

    <div v-if="sheet" class="sheet" @click.self="sheet = null">
      <div class="panel stack">
        <h3>{{ sheet.product?.name || sheet.catalog?.name || t('app.unknownProduct') }}</h3>
        <ProductFacts
          :product="sheet.product ? { ...sheet.product, barcode: sheet.product.barcode || sheet.barcode } : { barcode: sheet.barcode }"
          :catalog="sheet.catalog"
          variant="compact"
        />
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
        <div class="sheet-actions">
          <button class="primary" type="button" @click="addStock">{{ t('app.add') }}</button>
          <button
            v-if="sheet.product"
            type="button"
            @click="router.push(`/food/products/${sheet.product.id}`)"
          >
            {{ t('app.details') }}
          </button>
          <button type="button" @click="sheet = null">{{ t('app.cancel') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

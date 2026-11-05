<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError, api } from '../api';
import ExpiryChips from '../components/ExpiryChips.vue';
import PlacePicker from '../components/PlacePicker.vue';
import ProductFacts from '../components/ProductFacts.vue';
import { useBarcodeScanner } from '../composables/useBarcodeScanner';
import { useAutofocusOn } from '../composables/useAutofocusOn';
import { useRecentContainers } from '../composables/useRecentContainers';

const { t } = useI18n();
const router = useRouter();
const { recentIds, remember } = useRecentContainers();
const manualInput = ref<HTMLInputElement | null>(null);
const status = ref('');
const sheet = ref<any>(null);
const needsName = computed(() => Boolean(sheet.value && !sheet.value.product));
const sheetNameInput = useAutofocusOn(needsName);
const qty = ref(1);
const newName = ref('');
const expiresOn = ref('');
const containerId = ref('');
const containers = ref<any[]>([]);
const rooms = ref<any[]>([]);
const lookingUp = ref(false);
const manualBarcode = ref('');
const adding = ref(false);
const addError = ref('');
const confirmMsg = ref('');
const cameraBlocked = ref(false);

let stopCameraFn = () => {};
let placesLoaded = false;

async function ensurePlaces() {
  if (placesLoaded) return;
  const [c, r] = await Promise.all([api<any[]>('/containers'), api<any[]>('/rooms')]);
  containers.value = c;
  rooms.value = r;
  placesLoaded = true;
}

async function onCode(raw: string) {
  const code = raw.trim();
  if (!code) return;
  // Keep the open confirm sheet until the user finishes or cancels.
  if (sheet.value) return;

  const match = code.match(/\/s\/([A-Z0-9]+)/i);
  if (match) {
    stopCameraFn();
    await router.replace(`/s/${match[1]}`);
    return;
  }

  status.value = code;
  lookingUp.value = true;
  addError.value = '';
  try {
    const lookup = await api<any>(`/products/lookup?barcode=${encodeURIComponent(code)}`);
    sheet.value = {
      barcode: lookup.barcode || code,
      product: lookup.product,
      catalog: lookup.catalog,
    };
    newName.value = lookup.product?.name || lookup.catalog?.name || '';
    qty.value = 1;
    expiresOn.value = '';
    // Show the place that will actually be stored (product default, or unplaced).
    containerId.value = lookup.product?.defaultContainerId || '';
    void ensurePlaces();
  } catch (e) {
    status.value = e instanceof ApiError ? e.message : String(e);
    sheet.value = { barcode: code, product: null, catalog: null };
    newName.value = '';
    qty.value = 1;
    expiresOn.value = '';
    containerId.value = '';
    void ensurePlaces();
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
  if (!sheet.value || adding.value) return;
  adding.value = true;
  addError.value = '';
  try {
    const body: any = {
      quantity: qty.value,
      barcode: sheet.value.barcode,
      expiresOn: expiresOn.value || undefined,
      unit: sheet.value.product?.unit,
    };
    if (sheet.value.product) body.productId = sheet.value.product.id;
    else body.name = newName.value || sheet.value.barcode;
    // Always send place: null = unplaced, id = that container (matches the picker).
    body.containerId = containerId.value || null;
    await api('/stock/add', { method: 'POST', json: body });
    remember(containerId.value || null);
    const name =
      sheet.value.product?.name ||
      sheet.value.catalog?.name ||
      newName.value ||
      sheet.value.barcode;
    confirmMsg.value = t('app.addedStock', { qty: qty.value, name });
    sheet.value = null;
    status.value = '';
    expiresOn.value = '';
    containerId.value = '';
    window.setTimeout(() => {
      confirmMsg.value = '';
    }, 3500);
    await nextTick();
    manualInput.value?.focus();
  } catch (e) {
    addError.value = e instanceof ApiError ? e.message : String(e);
  } finally {
    adding.value = false;
  }
}

function submitManual() {
  const v = manualBarcode.value.trim();
  if (!v || lookingUp.value) return;
  // Keep the typed value visible until lookup finishes; clear after sheet opens.
  void onCode(v).finally(() => {
    if (sheet.value) manualBarcode.value = '';
  });
}

async function beginCamera() {
  cameraBlocked.value = false;
  const result = await startCamera();
  if (!result.ok) {
    cameraBlocked.value = true;
    if (result.reason === 'https') status.value = t('app.scanNeedsHttps');
    else if (result.reason === 'denied')
      status.value = t('app.cameraDenied') + (result.error ? ' — ' + result.error : '');
    else status.value = result.error || t('app.cameraDenied');
    await nextTick();
    manualInput.value?.focus();
    return;
  }
  status.value = t('app.scanHint');
}

onMounted(() => {
  armWedge(true);
  void beginCamera();
  void ensurePlaces();
  void nextTick(() => manualInput.value?.focus());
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

    <div v-show="cameraOn" class="scan-frame-wrap">
      <video ref="video" class="scan-video" playsinline muted autoplay />
      <div class="scan-aim" aria-hidden="true" />
    </div>

    <p v-if="confirmMsg" class="toast" style="position: relative; bottom: auto">
      <span class="flex-1">{{ confirmMsg }}</span>
    </p>
    <p v-else-if="status && !cameraBlocked" class="muted">{{ status }}</p>
    <p v-if="lookingUp" class="muted">{{ t('app.loading') }}</p>

    <div v-if="cameraBlocked" class="card stack">
      <strong>{{ t('app.cameraBlocked') }}</strong>
      <p class="muted" style="margin: 0">{{ status }}</p>
      <div class="row">
        <button class="primary" type="button" @click="beginCamera">
          {{ t('app.allowCamera') }}
        </button>
      </div>
    </div>

    <div class="stack">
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
            :disabled="lookingUp"
            @keydown.enter.prevent="submitManual"
          />
          <button
            class="primary"
            type="button"
            :disabled="lookingUp || !manualBarcode.trim()"
            @click="submitManual"
          >
            {{ lookingUp ? t('app.searching') : t('app.lookup') }}
          </button>
        </div>
      </label>
    </div>

    <div class="row">
      <button v-if="!cameraOn" type="button" class="primary" @click="beginCamera">
        {{ t('app.startCamera') }}
      </button>
      <button v-else type="button" @click="stopCamera">{{ t('app.stopCamera') }}</button>
    </div>

    <div
      v-if="sheet"
      class="sheet"
      @click.self="sheet = null; addError = ''"
    >
      <div class="panel stack">
        <h3>{{ sheet.product?.name || sheet.catalog?.name || t('app.unknownProduct') }}</h3>
        <p v-if="addError" class="error-text">{{ addError }}</p>
        <ProductFacts
          :product="
            sheet.product
              ? { ...sheet.product, barcode: sheet.product.barcode || sheet.barcode }
              : { barcode: sheet.barcode }
          "
          :catalog="sheet.catalog"
          variant="compact"
        />
        <label v-if="!sheet.product">
          {{ t('app.name') }}
          <input
            ref="sheetNameInput"
            v-model="newName"
            :placeholder="t('app.enterName')"
            required
          />
        </label>
        <label>
          {{ t('app.quantity') }}
          <div class="qty-stepper">
            <button
              type="button"
              :aria-label="t('app.qtyStepDown')"
              @click="qty = Math.max(0.01, Math.round((qty - 1) * 100) / 100)"
            >
              −
            </button>
            <input v-model.number="qty" type="number" min="0.01" step="any" />
            <button
              type="button"
              :aria-label="t('app.qtyStepUp')"
              @click="qty = Math.round((qty + 1) * 100) / 100"
            >
              +
            </button>
          </div>
        </label>
        <label>
          {{ t('app.expiry') }}
          <input v-model="expiresOn" type="date" />
          <ExpiryChips v-model="expiresOn" />
        </label>
        <label>
          {{ t('app.addTo') }}
          <PlacePicker
            v-model="containerId"
            :containers="containers"
            :rooms="rooms"
            :recent-ids="recentIds"
          />
        </label>
        <div class="sheet-actions">
          <button class="primary" type="button" :disabled="adding" @click="addStock">
            {{ adding ? t('app.loading') : t('app.add') }}
          </button>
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

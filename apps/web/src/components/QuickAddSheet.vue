<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError, api } from '../api';
import { useAutofocusOn } from '../composables/useAutofocusOn';
import { useRecentContainers } from '../composables/useRecentContainers';
import BarcodeScanPanel from './BarcodeScanPanel.vue';
import ExpiryChips from './ExpiryChips.vue';
import PlacePicker from './PlacePicker.vue';

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: []; added: [message: string] }>();

const { t } = useI18n();
const { recentIds, remember } = useRecentContainers();

const name = ref('');
const barcode = ref('');
const qty = ref(1);
const expiresOn = ref('');
const containerId = ref('');
const containers = ref<any[]>([]);
const rooms = ref<any[]>([]);
const saving = ref(false);
const lookingUp = ref(false);
const error = ref('');
const cameraOn = ref(false);
const nameInput = useAutofocusOn(() => props.open && !cameraOn.value);

async function loadPlaces() {
  const [c, r] = await Promise.all([api<any[]>('/containers'), api<any[]>('/rooms')]);
  containers.value = c;
  rooms.value = r;
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      cameraOn.value = false;
      return;
    }
    name.value = '';
    barcode.value = '';
    qty.value = 1;
    expiresOn.value = '';
    containerId.value = '';
    error.value = '';
    cameraOn.value = false;
    void loadPlaces();
  },
);

onMounted(() => {
  if (props.open) void loadPlaces();
});

function close() {
  cameraOn.value = false;
  emit('close');
}

async function applyBarcode(raw: string) {
  const code = raw.trim();
  if (!code) return;
  const match = code.match(/\/s\/([A-Z0-9]+)/i);
  barcode.value = match ? match[1] : code;
  cameraOn.value = false;
  lookingUp.value = true;
  error.value = '';
  try {
    const lookup = await api<any>(
      `/products/lookup?barcode=${encodeURIComponent(barcode.value)}`,
    );
    if (!name.value.trim()) {
      name.value = lookup.product?.name || lookup.catalog?.name || '';
    }
    // Prefill the place that will be stored when this product already exists.
    if (lookup.product?.defaultContainerId) {
      containerId.value = lookup.product.defaultContainerId;
    }
  } catch {
    /* keep typed/scanned barcode; name stays editable */
  } finally {
    lookingUp.value = false;
  }
}

async function onBarcodeBlur() {
  const code = barcode.value.trim();
  if (!code || lookingUp.value) return;
  await applyBarcode(code);
}

async function submit() {
  const trimmed = name.value.trim();
  const code = barcode.value.trim();
  if ((!trimmed && !code) || saving.value) return;
  saving.value = true;
  error.value = '';
  try {
    const body: Record<string, unknown> = {
      quantity: qty.value,
    };
    if (trimmed) body.name = trimmed;
    if (code) body.barcode = code;
    if (expiresOn.value) body.expiresOn = expiresOn.value;
    // Always send place: null = unplaced, id = that container (matches the picker).
    body.containerId = containerId.value || null;
    await api('/stock/add', { method: 'POST', json: body });
    remember(containerId.value || null);
    const label = trimmed || code;
    emit('added', t('app.addedStock', { qty: qty.value, name: label }));
    close();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : String(e);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div v-if="open" class="sheet" @click.self="close">
    <form class="panel stack" @submit.prevent="submit">
      <h3>{{ t('app.quickAdd') }}</h3>
      <p v-if="error" class="error-text">{{ error }}</p>
      <label>
        {{ t('app.barcode') }}
        <div class="row">
          <input
            class="flex-1"
            v-model="barcode"
            inputmode="numeric"
            autocomplete="off"
            autocorrect="off"
            spellcheck="false"
            :placeholder="t('app.scanWedgeHint')"
            :disabled="lookingUp"
            @blur="onBarcodeBlur"
            @keydown.enter.prevent="onBarcodeBlur"
          />
          <button
            type="button"
            class="icon-action"
            :class="{ 'is-on': cameraOn }"
            :aria-label="cameraOn ? t('app.stopCamera') : t('app.startCamera')"
            :aria-pressed="cameraOn"
            :disabled="lookingUp"
            @click="cameraOn = !cameraOn"
          >
            <svg class="icon-action-svg" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M9 4.5 10.2 6H14a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3h1.8L9 4.5zm1.5 5.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5zm0 1.5a2.25 2.25 0 1 1 0 4.5 2.25 2.25 0 0 1 0-4.5zM18 8.25h2.25v1.5H18v-1.5z"
              />
            </svg>
          </button>
        </div>
      </label>
      <BarcodeScanPanel v-model:active="cameraOn" compact @code="applyBarcode" />
      <label>
        {{ t('app.name') }}
        <input
          ref="nameInput"
          v-model="name"
          :required="!barcode.trim()"
          :placeholder="t('app.enterName')"
          autocomplete="off"
          :disabled="lookingUp"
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
        <button
          class="primary"
          type="submit"
          :disabled="saving || lookingUp || (!name.trim() && !barcode.trim())"
        >
          {{ saving || lookingUp ? t('app.loading') : t('app.add') }}
        </button>
        <button type="button" @click="close">{{ t('app.cancel') }}</button>
      </div>
    </form>
  </div>
</template>

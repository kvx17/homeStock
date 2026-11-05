<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { api } from '../api';
import { useAutofocusOn } from '../composables/useAutofocusOn';

type LotAlert = {
  id: string;
  productId: string;
  productName?: string | null;
  expiresOn?: string | null;
  quantity: number;
  unit?: string;
  containerId?: string | null;
  roomName?: string | null;
  containerName?: string | null;
};

type LowStock = {
  id: string;
  name: string;
  unit?: string;
  minQuantity?: number;
  onHand?: number;
  shortfall?: number;
};

const { t } = useI18n();
const days = ref(7);
const inbox = ref<{
  expired: LotAlert[];
  expiring: LotAlert[];
  lowStock: LowStock[];
  today: string;
} | null>(null);
const loadError = ref('');
const busy = ref(false);
const busyLot = ref<string | null>(null);
const toast = ref<{ message: string; undo?: () => Promise<void> } | null>(null);
let toastTimer: number | undefined;

const showConsume = ref(false);
const consumeLot = ref<LotAlert | null>(null);
const consumeQty = ref(1);
const consumeQtyInput = useAutofocusOn(showConsume);

async function load() {
  loadError.value = '';
  try {
    inbox.value = await api(`/inbox?days=${days.value}`);
  } catch (e) {
    loadError.value = String(e);
    inbox.value = null;
  }
}

onMounted(load);

function setDays(n: number) {
  days.value = n;
  void load();
}

function showToast(message: string, undo?: () => Promise<void>) {
  window.clearTimeout(toastTimer);
  toast.value = { message, undo };
  toastTimer = window.setTimeout(() => {
    toast.value = null;
  }, 4000);
}

function placeLabel(lot: LotAlert) {
  return [lot.roomName, lot.containerName].filter(Boolean).join(' · ');
}

async function addShortages() {
  if (busy.value) return;
  busy.value = true;
  try {
    const res = await api<{ created: number }>('/shopping/add-shortages', { method: 'POST' });
    showToast(t('app.shortagesAddedCount', { count: res.created ?? 0 }));
  } catch (e) {
    showToast(String(e));
  } finally {
    busy.value = false;
  }
}

async function addShortage(p: LowStock) {
  if (busy.value) return;
  busy.value = true;
  try {
    const qty = Math.max(0.01, p.shortfall ?? 1);
    await api('/shopping', {
      method: 'POST',
      json: {
        productId: p.id,
        quantity: qty,
        unit: p.unit || 'piece',
      },
    });
    showToast(t('app.addedToBuy'));
  } catch (e) {
    showToast(String(e));
  } finally {
    busy.value = false;
  }
}

async function undoConsume(lot: LotAlert, quantity: number) {
  await api('/stock/add', {
    method: 'POST',
    json: {
      productId: lot.productId,
      quantity,
      unit: lot.unit || 'piece',
      expiresOn: lot.expiresOn || undefined,
      containerId: lot.containerId ?? null,
    },
  });
  await load();
}

async function doConsume(lot: LotAlert, quantity: number, reason: 'consume' | 'waste') {
  if (busyLot.value || quantity <= 0) return;
  busyLot.value = lot.id;
  try {
    await api(`/stock/lots/${lot.id}/consume`, {
      method: 'POST',
      json: { quantity, reason },
    });
    if (reason === 'consume') {
      showToast(t('app.consumedQty', { qty: quantity, name: lot.productName || '' }), () =>
        undoConsume(lot, quantity),
      );
    } else {
      showToast(t('app.wastedQty', { qty: quantity, name: lot.productName || '' }));
    }
    await load();
  } catch (e) {
    showToast(String(e));
  } finally {
    busyLot.value = null;
  }
}

function used(lot: LotAlert) {
  const unit = lot.unit || 'piece';
  if (unit === 'piece') {
    void doConsume(lot, 1, 'consume');
    return;
  }
  consumeLot.value = lot;
  consumeQty.value = Math.min(1, lot.quantity);
  showConsume.value = true;
}

async function confirmConsume() {
  const lot = consumeLot.value;
  if (!lot) return;
  const qty = Math.min(consumeQty.value, lot.quantity);
  showConsume.value = false;
  consumeLot.value = null;
  await doConsume(lot, qty, 'consume');
}

function consumeAll() {
  const lot = consumeLot.value;
  if (!lot) return;
  consumeQty.value = lot.quantity;
  void confirmConsume();
}

async function throwAway(lot: LotAlert) {
  if (!window.confirm(t('app.confirmWaste'))) return;
  await doConsume(lot, lot.quantity, 'waste');
}
</script>

<template>
  <div class="stack">
    <h2 class="page-title">{{ t('app.alerts') }}</h2>
    <div class="market-chips" role="group" :aria-label="t('app.expiring')">
      <button type="button" :class="{ 'is-active': days === 3 }" @click="setDays(3)">
        {{ t('app.daysN', { n: 3 }) }}
      </button>
      <button type="button" :class="{ 'is-active': days === 7 }" @click="setDays(7)">
        {{ t('app.daysN', { n: 7 }) }}
      </button>
      <button type="button" :class="{ 'is-active': days === 14 }" @click="setDays(14)">
        {{ t('app.daysN', { n: 14 }) }}
      </button>
    </div>
    <div v-if="!inbox && !loadError" class="muted">{{ t('app.loading') }}</div>
    <div v-else-if="loadError" class="stack">
      <p class="error-text">{{ loadError }}</p>
      <button type="button" class="primary" @click="load">{{ t('app.loading') }}</button>
    </div>
    <template v-else-if="inbox">
      <section class="card stack">
        <div class="row">
          <strong>{{ t('app.expired') }}</strong>
          <span class="badge">{{ inbox.expired?.length ?? 0 }}</span>
        </div>
        <div v-if="!(inbox.expired?.length)" class="muted">{{ t('app.empty') }}</div>
        <div
          v-for="lot in inbox.expired || []"
          :key="lot.id"
          class="row card product-card"
          style="padding: 0.75rem"
        >
          <div class="flex-1">
            <RouterLink class="product-name" :to="`/food/products/${lot.productId}`">
              {{ lot.productName || t('app.unknownProduct') }}
            </RouterLink>
            <div class="product-meta">
              <span v-if="lot.expiresOn" class="badge">{{ lot.expiresOn }}</span>
              <span>× {{ lot.quantity }}</span>
              <RouterLink
                v-if="lot.containerId"
                :to="`/house/containers/${lot.containerId}`"
              >
                {{ placeLabel(lot) }}
              </RouterLink>
              <span v-else-if="placeLabel(lot)">{{ placeLabel(lot) }}</span>
            </div>
          </div>
          <button type="button" :disabled="busyLot === lot.id" @click="used(lot)">
            {{ t('app.used') }}
          </button>
          <button
            class="danger"
            type="button"
            :disabled="busyLot === lot.id"
            @click="throwAway(lot)"
          >
            {{ t('app.throwAway') }}
          </button>
        </div>
      </section>
      <section class="card stack">
        <div class="row">
          <strong>{{ t('app.expiring') }}</strong>
          <span class="badge">{{ inbox.expiring.length }}</span>
        </div>
        <div v-if="!inbox.expiring.length" class="muted">{{ t('app.empty') }}</div>
        <div
          v-for="lot in inbox.expiring"
          :key="lot.id"
          class="row card product-card"
          style="padding: 0.75rem"
        >
          <div class="flex-1">
            <RouterLink class="product-name" :to="`/food/products/${lot.productId}`">
              {{ lot.productName || t('app.unknownProduct') }}
            </RouterLink>
            <div class="product-meta">
              <span v-if="lot.expiresOn" class="badge">{{ lot.expiresOn }}</span>
              <span>× {{ lot.quantity }}</span>
              <RouterLink
                v-if="lot.containerId"
                :to="`/house/containers/${lot.containerId}`"
              >
                {{ placeLabel(lot) }}
              </RouterLink>
              <span v-else-if="placeLabel(lot)">{{ placeLabel(lot) }}</span>
            </div>
          </div>
          <button type="button" :disabled="busyLot === lot.id" @click="used(lot)">
            {{ t('app.used') }}
          </button>
          <button
            class="danger"
            type="button"
            :disabled="busyLot === lot.id"
            @click="throwAway(lot)"
          >
            {{ t('app.throwAway') }}
          </button>
        </div>
      </section>
      <section class="card stack">
        <div class="row">
          <strong class="flex-1">{{ t('app.lowStock') }}</strong>
          <span class="badge">{{ inbox.lowStock.length }}</span>
        </div>
        <button class="primary" type="button" :disabled="busy" @click="addShortages">
          {{ busy ? t('app.loading') : t('app.addShortages') }}
        </button>
        <div v-if="!inbox.lowStock.length" class="muted">{{ t('app.empty') }}</div>
        <div v-for="p in inbox.lowStock" :key="p.id" class="row">
          <RouterLink class="flex-1" :to="`/food/products/${p.id}`">
            {{ p.name }}
            <span class="muted" style="margin-left: 0.35rem">
              {{ p.onHand ?? 0 }} / {{ p.minQuantity ?? 0 }}
            </span>
          </RouterLink>
          <button type="button" :disabled="busy" @click="addShortage(p)">
            {{ t('app.add') }}
          </button>
        </div>
      </section>
      <div class="shortcut-grid">
        <RouterLink class="card" to="/shopping">{{ t('app.shopping') }}</RouterLink>
        <RouterLink class="card" to="/map">{{ t('app.map') }}</RouterLink>
        <RouterLink class="card" to="/search">{{ t('app.search') }}</RouterLink>
      </div>
      <div v-if="toast" class="toast">
        <span class="flex-1">{{ toast.message }}</span>
        <button
          v-if="toast.undo"
          type="button"
          @click="
            toast.undo?.();
            toast = null;
          "
        >
          {{ t('app.undo') }}
        </button>
      </div>
    </template>

    <div v-if="showConsume && consumeLot" class="sheet" @click.self="showConsume = false">
      <form class="panel stack" @submit.prevent="confirmConsume">
        <h3>{{ t('app.consume') }}: {{ consumeLot.productName || t('app.unknownProduct') }}</h3>
        <label>
          {{ t('app.quantity') }}
          <input
            ref="consumeQtyInput"
            v-model.number="consumeQty"
            type="number"
            min="0.01"
            :max="consumeLot.quantity"
            step="any"
            required
          />
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.consume') }}</button>
          <button type="button" @click="consumeAll">{{ t('app.consumeAll') }}</button>
          <button type="button" @click="showConsume = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

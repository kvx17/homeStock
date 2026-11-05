<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { ApiError, api } from '../api';
import ExpiryChips from '../components/ExpiryChips.vue';
import PlacePicker from '../components/PlacePicker.vue';
import { useAutofocusOn } from '../composables/useAutofocusOn';
import { useRecentContainers } from '../composables/useRecentContainers';

type ShoppingItem = {
  id: string;
  productId?: string | null;
  label?: string;
  quantity: number;
  unit: string;
  marketId?: string | null;
  checkedAt?: string | null;
  productName?: string | null;
  rooms?: string[];
};

const { t } = useI18n();
const { recentIds, remember } = useRecentContainers();
const items = ref<ShoppingItem[]>([]);
const markets = ref<any[]>([]);
const containers = ref<any[]>([]);
const rooms = ref<any[]>([]);
const label = ref('');
const addQty = ref(1);
const marketId = ref('');
const showAdd = ref(false);
const marketFilter = ref('');
const busyId = ref<string | null>(null);
const showChecked = ref(false);
const toast = ref<{ message: string; undo?: () => Promise<void> } | null>(null);
let toastTimer: number | undefined;
const showBought = ref(false);
const addInput = useAutofocusOn(showAdd);
const boughtQtyInput = useAutofocusOn(showBought);
const boughtItem = ref<ShoppingItem | null>(null);
const boughtQty = ref(1);
const boughtExpiry = ref('');
const boughtContainerId = ref('');
const boughtPrice = ref<number | ''>('');
const boughtError = ref('');

const filtered = computed(() => {
  let list = items.value;
  if (marketFilter.value) {
    if (marketFilter.value === '_none') list = list.filter((i) => !i.marketId);
    else list = list.filter((i) => i.marketId === marketFilter.value);
  }
  if (!showChecked.value) list = list.filter((i) => !i.checkedAt);
  return list;
});

const checkedCount = computed(() => items.value.filter((i) => i.checkedAt).length);

const grouped = computed(() => {
  const map = new Map<string, ShoppingItem[]>();
  for (const item of filtered.value) {
    const key = item.marketId || '_none';
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }
  return [...map.entries()];
});

function marketName(id: string) {
  if (id === '_none') return '—';
  return markets.value.find((m) => m.id === id)?.name ?? id;
}

function itemTitle(item: ShoppingItem) {
  return item.productName || item.label || t('app.unknownProduct');
}

function showToast(message: string, undo?: () => Promise<void>) {
  window.clearTimeout(toastTimer);
  toast.value = { message, undo };
  toastTimer = window.setTimeout(() => {
    toast.value = null;
  }, 4000);
}

async function load() {
  items.value = await api('/shopping');
  markets.value = await api('/markets');
  containers.value = await api('/containers');
  rooms.value = await api('/rooms');
}

onMounted(load);

async function add() {
  await api('/shopping', {
    method: 'POST',
    json: {
      label: label.value,
      quantity: addQty.value || 1,
      marketId: marketId.value || undefined,
    },
  });
  label.value = '';
  addQty.value = 1;
  showAdd.value = false;
  await load();
}

async function patchItem(
  item: ShoppingItem,
  body: { quantity?: number; marketId?: string | null; label?: string },
) {
  if (busyId.value) return;
  busyId.value = item.id;
  try {
    await api(`/shopping/${item.id}`, { method: 'PATCH', json: body });
    await load();
  } finally {
    busyId.value = null;
  }
}

async function stepQty(item: ShoppingItem, delta: number) {
  const next = Math.round((item.quantity + delta) * 100) / 100;
  if (next < 0.01) return;
  await patchItem(item, { quantity: next });
}

async function toggle(item: ShoppingItem) {
  if (busyId.value) return;
  busyId.value = item.id;
  try {
    await api(`/shopping/${item.id}/${item.checkedAt ? 'uncheck' : 'check'}`, {
      method: 'POST',
    });
    await load();
  } finally {
    busyId.value = null;
  }
}

async function openBought(item: ShoppingItem) {
  boughtItem.value = item;
  boughtQty.value = item.quantity || 1;
  boughtExpiry.value = '';
  boughtContainerId.value = '';
  boughtPrice.value = '';
  boughtError.value = '';
  if (item.productId) {
    try {
      const detail = await api<any>(`/products/${item.productId}`);
      if (detail?.product?.defaultContainerId) {
        boughtContainerId.value = detail.product.defaultContainerId;
      }
    } catch {
      /* ignore */
    }
  }
  showBought.value = true;
}

async function confirmBought() {
  if (!boughtItem.value || busyId.value) return;
  busyId.value = boughtItem.value.id;
  boughtError.value = '';
  try {
    const body: Record<string, unknown> = {
      quantity: boughtQty.value,
      expiresOn: boughtExpiry.value || undefined,
      containerId: boughtContainerId.value || null,
    };
    if (boughtItem.value.marketId) body.marketId = boughtItem.value.marketId;
    if (boughtPrice.value !== '' && Number(boughtPrice.value) >= 0) {
      body.priceCents = Math.round(Number(boughtPrice.value) * 100);
    }
    await api(`/shopping/${boughtItem.value.id}/bought`, {
      method: 'POST',
      json: body,
    });
    remember(boughtContainerId.value || null);
    showBought.value = false;
    boughtItem.value = null;
    showToast(t('app.bought'));
    await load();
  } catch (e) {
    boughtError.value = e instanceof ApiError ? e.message : String(e);
  } finally {
    busyId.value = null;
  }
}

function snapshotForUndo(item: ShoppingItem) {
  return {
    productId: item.productId || undefined,
    label: item.label || (!item.productId ? itemTitle(item) : undefined),
    quantity: item.quantity,
    unit: item.unit,
    marketId: item.marketId || undefined,
  };
}

async function remove(item: ShoppingItem) {
  if (busyId.value) return;
  const snap = snapshotForUndo(item);
  busyId.value = item.id;
  try {
    await api(`/shopping/${item.id}`, { method: 'DELETE' });
    showToast(t('app.delete'), async () => {
      await api('/shopping', { method: 'POST', json: snap });
      await load();
    });
    await load();
  } finally {
    busyId.value = null;
  }
}

async function clearChecked() {
  const checked = items.value.filter((i) => i.checkedAt);
  if (!checked.length) return;
  const snaps = checked.map(snapshotForUndo);
  for (const item of checked) {
    await api(`/shopping/${item.id}`, { method: 'DELETE' });
  }
  showToast(t('app.clearChecked'), async () => {
    for (const snap of snaps) {
      await api('/shopping', { method: 'POST', json: snap });
    }
    await load();
  });
  await load();
}
</script>

<template>
  <div class="stack">
    <h2 class="page-title page-heading-hidden">{{ t('app.shopping') }}</h2>

    <div class="row">
      <button class="primary flex-1" type="button" @click="showAdd = true">
        {{ t('app.addItem') }}
      </button>
      <button
        v-if="checkedCount"
        type="button"
        @click="showChecked = !showChecked"
      >
        {{ showChecked ? t('app.hideChecked') : t('app.showChecked') }}
        ({{ checkedCount }})
      </button>
      <button v-if="checkedCount" type="button" class="danger" @click="clearChecked">
        {{ t('app.clearChecked') }}
      </button>
    </div>

    <div class="market-chips" role="tablist">
      <button
        type="button"
        :class="{ 'is-active': !marketFilter }"
        @click="marketFilter = ''"
      >
        {{ t('app.allMarkets') }}
      </button>
      <button
        v-for="m in markets.filter((x) => x.active)"
        :key="m.id"
        type="button"
        :class="{ 'is-active': marketFilter === m.id }"
        @click="marketFilter = m.id"
      >
        {{ m.name }}
      </button>
    </div>

    <div class="stack shopping-layout">
      <section v-for="[mid, list] in grouped" :key="mid" class="card stack">
        <strong>{{ t('app.byMarket') }}: {{ marketName(mid) }}</strong>
        <div v-for="item in list" :key="item.id" class="stack shopping-row" style="gap: 0.35rem">
          <div class="row">
            <button
              type="button"
              class="shopping-check"
              :class="{ 'is-checked': !!item.checkedAt }"
              :aria-label="t('app.checked')"
              :aria-pressed="!!item.checkedAt"
              :disabled="busyId === item.id"
              @click="toggle(item)"
            >
              <span v-if="item.checkedAt" aria-hidden="true">✓</span>
            </button>
            <div class="flex-1" :class="{ 'is-checked': !!item.checkedAt }">
              <RouterLink
                v-if="item.productId"
                class="item-label product-name"
                :to="`/food/products/${item.productId}`"
              >
                {{ itemTitle(item) }}
              </RouterLink>
              <span v-else class="item-label product-name">{{ itemTitle(item) }}</span>
              <span v-if="item.rooms?.length" class="muted" style="font-size: 0.85rem">
                {{ item.rooms.join(' · ') }}
              </span>
            </div>
            <button type="button" :disabled="busyId === item.id" @click="openBought(item)">
              {{ t('app.bought') }}
            </button>
            <button
              class="danger"
              type="button"
              :disabled="busyId === item.id"
              @click="remove(item)"
            >
              {{ t('app.delete') }}
            </button>
          </div>
          <div class="row" style="padding-left: 2.5rem">
            <div class="qty-stepper">
              <button
                type="button"
                :aria-label="t('app.qtyStepDown')"
                :disabled="busyId === item.id"
                @click="stepQty(item, -1)"
              >
                −
              </button>
              <span>{{ item.quantity }}</span>
              <button
                type="button"
                :aria-label="t('app.qtyStepUp')"
                :disabled="busyId === item.id"
                @click="stepQty(item, 1)"
              >
                +
              </button>
            </div>
            <select
              :value="item.marketId || ''"
              :disabled="busyId === item.id"
              :aria-label="t('app.market')"
              @change="
                patchItem(item, {
                  marketId: ($event.target as HTMLSelectElement).value || null,
                })
              "
            >
              <option value="">—</option>
              <option v-for="m in markets.filter((x) => x.active)" :key="m.id" :value="m.id">
                {{ m.name }}
              </option>
            </select>
          </div>
        </div>
      </section>
      <div v-if="!filtered.length" class="muted">{{ t('app.empty') }}</div>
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

    <div v-if="showAdd" class="sheet" @click.self="showAdd = false">
      <form class="panel stack" @submit.prevent="add">
        <h3>{{ t('app.addItem') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="addInput" v-model="label" :placeholder="t('app.name')" required />
        </label>
        <label>
          {{ t('app.quantity') }}
          <input v-model.number="addQty" type="number" min="0.01" step="any" required />
        </label>
        <label>
          {{ t('app.market') }}
          <select v-model="marketId">
            <option value="">{{ t('app.market') }}</option>
            <option v-for="m in markets" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.add') }}</button>
          <button type="button" @click="showAdd = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>

    <div v-if="showBought && boughtItem" class="sheet" @click.self="showBought = false">
      <form class="panel stack" @submit.prevent="confirmBought">
        <h3>{{ t('app.bought') }}: {{ itemTitle(boughtItem) }}</h3>
        <p v-if="boughtError" class="error-text">{{ boughtError }}</p>
        <label>
          {{ t('app.quantity') }}
          <input
            ref="boughtQtyInput"
            v-model.number="boughtQty"
            type="number"
            min="0.01"
            step="any"
            required
          />
        </label>
        <label>
          {{ t('app.expiry') }}
          <input v-model="boughtExpiry" type="date" />
          <ExpiryChips v-model="boughtExpiry" />
        </label>
        <label>
          {{ t('app.location') }}
          <PlacePicker
            v-model="boughtContainerId"
            :containers="containers"
            :rooms="rooms"
            :recent-ids="recentIds"
          />
        </label>
        <label>
          {{ t('app.priceEuros') }}
          <input v-model.number="boughtPrice" type="number" min="0" step="0.01" />
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit" :disabled="!!busyId">{{ t('app.bought') }}</button>
          <button type="button" @click="showBought = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

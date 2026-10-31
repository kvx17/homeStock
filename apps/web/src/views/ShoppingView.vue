<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError, api } from '../api';
import { useAutofocusOn } from '../composables/useAutofocusOn';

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
const items = ref<ShoppingItem[]>([]);
const markets = ref<any[]>([]);
const containers = ref<any[]>([]);
const rooms = ref<any[]>([]);
const label = ref('');
const marketId = ref('');
const showAdd = ref(false);
const marketFilter = ref('');
const busyId = ref<string | null>(null);
const toast = ref('');
const showBought = ref(false);
const addInput = useAutofocusOn(showAdd);
const boughtQtyInput = useAutofocusOn(showBought);
const boughtItem = ref<ShoppingItem | null>(null);
const boughtQty = ref(1);
const boughtExpiry = ref('');
const boughtContainerId = ref('');
const boughtError = ref('');

const filtered = computed(() => {
  if (!marketFilter.value) return items.value;
  if (marketFilter.value === '_none') return items.value.filter((i) => !i.marketId);
  return items.value.filter((i) => i.marketId === marketFilter.value);
});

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

function containerLabel(c: any): string {
  const room = rooms.value.find((r) => r.id === c.roomId);
  const byId = new Map(containers.value.map((x) => [x.id, x]));
  const parts: string[] = [];
  if (room) parts.push(room.name);
  for (const aid of c.ancestorIds || []) {
    const a = byId.get(aid);
    if (a) parts.push(a.name);
  }
  parts.push(c.name);
  return parts.join(' / ');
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
    json: { label: label.value, marketId: marketId.value || undefined },
  });
  label.value = '';
  showAdd.value = false;
  await load();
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
    await api(`/shopping/${boughtItem.value.id}/bought`, {
      method: 'POST',
      json: {
        quantity: boughtQty.value,
        expiresOn: boughtExpiry.value || undefined,
        containerId: boughtContainerId.value || undefined,
      },
    });
    showBought.value = false;
    boughtItem.value = null;
    toast.value = t('app.bought');
    window.setTimeout(() => {
      toast.value = '';
    }, 2500);
    await load();
  } catch (e) {
    boughtError.value = e instanceof ApiError ? e.message : String(e);
  } finally {
    busyId.value = null;
  }
}

async function remove(item: ShoppingItem) {
  if (busyId.value) return;
  if (!window.confirm(t('app.confirmDelete'))) return;
  busyId.value = item.id;
  try {
    await api(`/shopping/${item.id}`, { method: 'DELETE' });
    await load();
  } finally {
    busyId.value = null;
  }
}
</script>

<template>
  <div class="stack">
    <h2 class="page-title page-heading-hidden">{{ t('app.shopping') }}</h2>

    <div class="row">
      <button class="primary flex-1" type="button" @click="showAdd = true">
        {{ t('app.addItem') }}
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
        <div v-for="item in list" :key="item.id" class="row shopping-row">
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
            <span class="item-label product-name">{{ itemTitle(item) }} × {{ item.quantity }}</span>
            <span v-if="item.rooms?.length" class="muted" style="font-size: 0.85rem">
              {{ item.rooms.join(' · ') }}
            </span>
          </div>
          <button
            type="button"
            :disabled="busyId === item.id"
            @click="openBought(item)"
          >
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
      </section>
      <div v-if="!filtered.length" class="muted">{{ t('app.empty') }}</div>
    </div>

    <div v-if="toast" class="toast">
      <span class="flex-1">{{ toast }}</span>
    </div>

    <div v-if="showAdd" class="sheet" @click.self="showAdd = false">
      <form class="panel stack" @submit.prevent="add">
        <h3>{{ t('app.addItem') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="addInput" v-model="label" :placeholder="t('app.name')" required />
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
        </label>
        <label>
          {{ t('app.location') }}
          <select v-model="boughtContainerId">
            <option value="">—</option>
            <option v-for="c in containers" :key="c.id" :value="c.id">
              {{ containerLabel(c) }}
            </option>
          </select>
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit" :disabled="!!busyId">{{ t('app.bought') }}</button>
          <button type="button" @click="showBought = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

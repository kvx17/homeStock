<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import FoodSwipeRow, { type FoodProductRow } from '../components/FoodSwipeRow.vue';

type ShoppingRow = {
  id: string;
  productId?: string | null;
  label?: string;
  quantity: number;
  unit: string;
  checkedAt?: string | null;
  productName?: string | null;
  rooms?: string[];
};

const { t } = useI18n();
const route = useRoute();
const products = ref<FoodProductRow[]>([]);
const shopping = ref<ShoppingRow[]>([]);
const markets = ref<any[]>([]);
const showMarket = ref(false);
const marketName = ref('');
const productName = ref('');
const showProduct = ref(false);
const listMode = ref<'stock' | 'toBuy'>('stock');
const busyId = ref<string | null>(null);
const toast = ref<{ message: string; undo?: () => Promise<void> } | null>(null);
let toastTimer: number | undefined;

const hasChild = computed(() => route.name === 'product');
const reducedMotion = computed(
  () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
);

const toBuyItems = computed(() => shopping.value.filter((s) => !s.checkedAt));

async function load() {
  const [p, s, m] = await Promise.all([
    api<FoodProductRow[]>('/products'),
    api<ShoppingRow[]>('/shopping'),
    api<any[]>('/markets'),
  ]);
  products.value = p;
  shopping.value = s;
  markets.value = m;
}

onMounted(load);

function showToast(message: string, undo?: () => Promise<void>) {
  window.clearTimeout(toastTimer);
  toast.value = { message, undo };
  toastTimer = window.setTimeout(() => {
    toast.value = null;
  }, 4000);
}

async function addToBuy(product: FoodProductRow) {
  if (busyId.value || product.shoppingItemId) return;
  busyId.value = product.id;
  try {
    const created = await api<ShoppingRow>('/shopping', {
      method: 'POST',
      json: { productId: product.id, quantity: 1, unit: product.unit || 'piece' },
    });
    product.shoppingItemId = created.id;
    shopping.value = [
      ...shopping.value,
      { ...created, productName: product.name, rooms: product.rooms },
    ];
    showToast(t('app.addedToBuy'), async () => {
      await api(`/shopping/${created.id}`, { method: 'DELETE' });
      product.shoppingItemId = null;
      shopping.value = shopping.value.filter((x) => x.id !== created.id);
    });
  } finally {
    busyId.value = null;
  }
}

async function removeFromBuy(product: FoodProductRow) {
  if (busyId.value || !product.shoppingItemId) return;
  const id = product.shoppingItemId;
  const snapshot = shopping.value.find((x) => x.id === id);
  busyId.value = product.id;
  try {
    await api(`/shopping/${id}`, { method: 'DELETE' });
    product.shoppingItemId = null;
    shopping.value = shopping.value.filter((x) => x.id !== id);
    showToast(t('app.removedFromBuy'), async () => {
      const created = await api<ShoppingRow>('/shopping', {
        method: 'POST',
        json: {
          productId: product.id,
          quantity: snapshot?.quantity ?? 1,
          unit: snapshot?.unit || product.unit || 'piece',
        },
      });
      product.shoppingItemId = created.id;
      shopping.value = [
        ...shopping.value,
        { ...created, productName: product.name, rooms: product.rooms },
      ];
    });
  } finally {
    busyId.value = null;
  }
}

async function toggleToBuy(product: FoodProductRow) {
  if (product.shoppingItemId) await removeFromBuy(product);
  else await addToBuy(product);
}

async function createMarket() {
  await api('/markets', { method: 'POST', json: { name: marketName.value, kind: 'grocery' } });
  marketName.value = '';
  showMarket.value = false;
  await load();
}

async function createProduct() {
  await api('/products', { method: 'POST', json: { name: productName.value } });
  productName.value = '';
  showProduct.value = false;
  await load();
}
</script>

<template>
  <div class="split-pane" :class="{ 'has-child': hasChild }">
    <div class="pane-list stack">
      <div class="row">
        <h2 class="page-title page-heading-hidden">{{ t('app.food') }}</h2>
        <button class="primary" type="button" @click="showProduct = true">
          {{ t('app.createProduct') }}
        </button>
        <button type="button" @click="showMarket = true">{{ t('app.createMarket') }}</button>
      </div>

      <div class="segmented" role="tablist" :aria-label="t('app.food')">
        <button
          type="button"
          role="tab"
          :class="{ 'is-active': listMode === 'stock' }"
          :aria-selected="listMode === 'stock'"
          @click="listMode = 'stock'"
        >
          {{ t('app.stock') }}
        </button>
        <button
          type="button"
          role="tab"
          :class="{ 'is-active': listMode === 'toBuy' }"
          :aria-selected="listMode === 'toBuy'"
          @click="listMode = 'toBuy'"
        >
          {{ t('app.toBuy') }}
          <span v-if="toBuyItems.length" class="badge">{{ toBuyItems.length }}</span>
        </button>
      </div>

      <section v-if="listMode === 'stock'" class="card stack">
        <strong>{{ t('app.market') }}</strong>
        <div class="row">
          <span v-for="m in markets.filter((x) => x.active)" :key="m.id" class="badge">{{
            m.name
          }}</span>
          <span v-if="!markets.filter((x) => x.active).length" class="muted">{{
            t('app.empty')
          }}</span>
        </div>
      </section>

      <section v-if="listMode === 'stock'" class="stack">
        <FoodSwipeRow
          v-for="p in products"
          :key="p.id"
          :product="p"
          :busy="busyId === p.id"
          :reduced-motion="reducedMotion"
          @toggle="toggleToBuy(p)"
        />
        <div v-if="!products.length" class="muted">{{ t('app.empty') }}</div>
      </section>

      <section v-else class="stack">
        <RouterLink
          v-for="item in toBuyItems"
          :key="item.id"
          class="card row product-card"
          :to="item.productId ? `/food/products/${item.productId}` : '/shopping'"
        >
          <div class="flex-1">
            <div class="product-name">
              {{ item.productName || item.label || t('app.unknownProduct') }}
            </div>
            <div class="product-meta">
              <span>× {{ item.quantity }}</span>
              <span v-if="item.rooms?.length">{{ item.rooms.join(' · ') }}</span>
            </div>
          </div>
        </RouterLink>
        <div v-if="!toBuyItems.length" class="muted">{{ t('app.empty') }}</div>
      </section>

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
    </div>

    <div class="pane-detail">
      <RouterView />
    </div>

    <div v-if="showProduct" class="sheet" @click.self="showProduct = false">
      <form class="panel stack" @submit.prevent="createProduct">
        <h3>{{ t('app.createProduct') }}</h3>
        <label>{{ t('app.name') }}<input v-model="productName" required /></label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.save') }}</button>
          <button type="button" @click="showProduct = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
    <div v-if="showMarket" class="sheet" @click.self="showMarket = false">
      <form class="panel stack" @submit.prevent="createMarket">
        <h3>{{ t('app.createMarket') }}</h3>
        <label>{{ t('app.name') }}<input v-model="marketName" required /></label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.save') }}</button>
          <button type="button" @click="showMarket = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

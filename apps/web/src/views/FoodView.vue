<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { foldDiacritics } from '@homestock/shared';
import { api } from '../api';
import FoodSwipeRow, { type FoodProductRow } from '../components/FoodSwipeRow.vue';
import ProductFacts from '../components/ProductFacts.vue';
import { useAutofocusOn } from '../composables/useAutofocusOn';

type ShoppingRow = {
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

type CatalogHit = {
  barcode: string;
  name: string;
  brand?: string;
  quantityLabel?: string;
  imageUrl?: string;
  attribution?: string;
};

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const products = ref<FoodProductRow[]>([]);
const shopping = ref<ShoppingRow[]>([]);
const markets = ref<any[]>([]);
const showMarket = ref(false);
const marketName = ref('');
const productName = ref('');
const showProduct = ref(false);
const productInput = useAutofocusOn(showProduct);
const marketInput = useAutofocusOn(showMarket);
const catalogHits = ref<CatalogHit[]>([]);
const catalogSearching = ref(false);
const savingProduct = ref(false);
const createError = ref('');
const listMode = ref<'stock' | 'toBuy'>('stock');
const marketFilter = ref('');
const nameFilter = ref('');
const sortBy = ref<'name' | 'expiring' | 'low'>('name');
const busyId = ref<string | null>(null);
const toast = ref<{ message: string; undo?: () => Promise<void> } | null>(null);
let toastTimer: number | undefined;
const showConsume = ref(false);
const consumeProduct = ref<FoodProductRow | null>(null);
const consumeQty = ref(1);
const consumeQtyInput = useAutofocusOn(showConsume);

const hasChild = computed(() => route.name === 'product');
const reducedMotion = computed(
  () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches,
);

const activeMarkets = computed(() => markets.value.filter((m) => m.active));

const filteredProducts = computed(() => {
  let list = products.value;
  if (marketFilter.value) {
    list = list.filter((p) => (p.marketIds ?? []).includes(marketFilter.value));
  }
  const q = foldDiacritics(nameFilter.value);
  if (q) {
    list = list.filter((p) => foldDiacritics(p.name).includes(q));
  }
  const sorted = [...list];
  if (sortBy.value === 'name') {
    sorted.sort((a, b) => a.name.localeCompare(b.name));
  } else if (sortBy.value === 'expiring') {
    sorted.sort((a, b) => {
      const ae = a.nextExpiresOn || '9999-99-99';
      const be = b.nextExpiresOn || '9999-99-99';
      return ae.localeCompare(be) || a.name.localeCompare(b.name);
    });
  } else if (sortBy.value === 'low') {
    sorted.sort((a, b) => {
      const aGap = (a.onHand ?? 0) - (a.minQuantity ?? 0);
      const bGap = (b.onHand ?? 0) - (b.minQuantity ?? 0);
      return aGap - bGap || a.name.localeCompare(b.name);
    });
  }
  return sorted;
});

const toBuyItems = computed(() => {
  const open = shopping.value.filter((s) => !s.checkedAt);
  if (!marketFilter.value) return open;
  const byId = new Map(products.value.map((p) => [p.id, p]));
  return open.filter((item) => {
    if (item.marketId === marketFilter.value) return true;
    if (item.marketId) return false;
    const product = item.productId ? byId.get(item.productId) : null;
    return (product?.marketIds ?? []).includes(marketFilter.value);
  });
});

function preferredMarketId(product: FoodProductRow): string | undefined {
  if (marketFilter.value) return marketFilter.value;
  const ids = product.marketIds ?? [];
  return ids.length === 1 ? ids[0] : undefined;
}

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
    const marketId = preferredMarketId(product);
    const created = await api<ShoppingRow>('/shopping', {
      method: 'POST',
      json: {
        productId: product.id,
        quantity: 1,
        unit: product.unit || 'piece',
        marketId,
      },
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
          marketId: snapshot?.marketId || preferredMarketId(product),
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

async function addOneStock(product: FoodProductRow) {
  if (busyId.value) return;
  busyId.value = product.id;
  try {
    // Undated add so a new pack does not merge into the soonest-expiring lot.
    // Omit containerId so the product's default place applies.
    await api('/stock/add', {
      method: 'POST',
      json: {
        productId: product.id,
        quantity: 1,
        unit: product.unit || 'piece',
      },
    });
    product.onHand = (product.onHand ?? 0) + 1;
  } finally {
    busyId.value = null;
  }
}

async function undoConsume(
  product: FoodProductRow,
  lot: NonNullable<FoodProductRow['soonestLot']>,
  quantity: number,
) {
  await api('/stock/add', {
    method: 'POST',
    json: {
      productId: product.id,
      quantity,
      unit: lot.unit || product.unit || 'piece',
      expiresOn: lot.expiresOn || undefined,
      containerId: lot.containerId ?? null,
    },
  });
  await load();
}

async function doConsume(product: FoodProductRow, quantity: number) {
  const lot = product.soonestLot;
  if (!lot || busyId.value || quantity <= 0) return;
  busyId.value = product.id;
  try {
    await api(`/stock/lots/${lot.id}/consume`, {
      method: 'POST',
      json: { quantity, reason: 'consume' },
    });
    product.onHand = Math.max(0, (product.onHand ?? 0) - quantity);
    showToast(t('app.consumedQty', { qty: quantity, name: product.name }), () =>
      undoConsume(product, lot, quantity),
    );
    // Refresh soonestLot after consume.
    void load();
  } finally {
    busyId.value = null;
  }
}

function minusOneStock(product: FoodProductRow) {
  if (!product.soonestLot || !(product.onHand ?? 0)) return;
  const unit = product.soonestLot.unit || product.unit || 'piece';
  if (unit === 'piece') {
    void doConsume(product, 1);
    return;
  }
  consumeProduct.value = product;
  consumeQty.value = Math.min(1, product.soonestLot.quantity);
  showConsume.value = true;
}

async function confirmConsume() {
  const product = consumeProduct.value;
  if (!product?.soonestLot) return;
  const qty = Math.min(consumeQty.value, product.soonestLot.quantity);
  showConsume.value = false;
  consumeProduct.value = null;
  await doConsume(product, qty);
}

function consumeAll() {
  const product = consumeProduct.value;
  if (!product?.soonestLot) return;
  consumeQty.value = product.soonestLot.quantity;
  void confirmConsume();
}

async function createMarket() {
  await api('/markets', { method: 'POST', json: { name: marketName.value, kind: 'supermarket' } });
  marketName.value = '';
  showMarket.value = false;
  await load();
}

function openCreateProduct() {
  productName.value = '';
  catalogHits.value = [];
  createError.value = '';
  showProduct.value = true;
}

function closeCreateProduct() {
  showProduct.value = false;
  catalogHits.value = [];
  createError.value = '';
  catalogSearching.value = false;
  savingProduct.value = false;
}

/** Search external catalogs by name, then let the user pick a hit or save as-is. */
async function searchProductApis() {
  const name = productName.value.trim();
  if (!name || catalogSearching.value) return;
  catalogSearching.value = true;
  createError.value = '';
  catalogHits.value = [];
  try {
    const result = await api<{ catalog?: CatalogHit[] }>(
      `/search?q=${encodeURIComponent(name)}`,
    );
    catalogHits.value = result.catalog ?? [];
    if (!catalogHits.value.length) {
      // No hits — save the typed name without attaching a random catalog match.
      await saveProduct({ enrichFromCatalog: false });
    }
  } catch (e) {
    createError.value = String(e);
  } finally {
    catalogSearching.value = false;
  }
}

async function saveProductAsIs() {
  await saveProduct({ enrichFromCatalog: false });
}

async function saveProduct(opts: { enrichFromCatalog: boolean }) {
  if (savingProduct.value) return;
  savingProduct.value = true;
  createError.value = '';
  try {
    const product = await api<{ id: string }>('/products', {
      method: 'POST',
      json: {
        name: productName.value.trim(),
        enrichFromCatalog: opts.enrichFromCatalog,
      },
    });
    closeCreateProduct();
    await load();
    await router.push(`/food/products/${product.id}`);
  } catch (e) {
    createError.value = String(e);
  } finally {
    savingProduct.value = false;
  }
}

async function saveFromCatalog(hit: CatalogHit) {
  if (savingProduct.value) return;
  savingProduct.value = true;
  createError.value = '';
  try {
    const product = await api<{ id: string }>('/products', {
      method: 'POST',
      json: {
        name: hit.name,
        barcode: hit.barcode,
        brand: hit.brand,
      },
    });
    closeCreateProduct();
    await load();
    await router.push(`/food/products/${product.id}`);
  } catch (e) {
    createError.value = String(e);
  } finally {
    savingProduct.value = false;
  }
}
</script>

<template>
  <div class="split-pane food-split" :class="{ 'has-child': hasChild }">
    <div class="food-chrome stack">
      <div class="pane-toolbar">
        <h2 class="page-title page-heading-hidden">{{ t('app.food') }}</h2>
        <button class="primary" type="button" @click="openCreateProduct">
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

      <div class="market-chips" role="tablist" :aria-label="t('app.markets')">
        <button
          type="button"
          :class="{ 'is-active': !marketFilter }"
          @click="marketFilter = ''"
        >
          {{ t('app.allMarkets') }}
        </button>
        <button
          v-for="m in activeMarkets"
          :key="m.id"
          type="button"
          :class="{ 'is-active': marketFilter === m.id }"
          @click="marketFilter = m.id"
        >
          {{ m.name }}
        </button>
      </div>

      <div v-if="listMode === 'stock'" class="row">
        <input
          v-model="nameFilter"
          class="flex-1"
          type="search"
          :placeholder="t('app.filterName')"
          :aria-label="t('app.filterName')"
        />
        <label class="row" style="gap: 0.35rem; flex-shrink: 0">
          <span class="muted">{{ t('app.sortBy') }}</span>
          <select v-model="sortBy" :aria-label="t('app.sortBy')">
            <option value="name">{{ t('app.sortName') }}</option>
            <option value="expiring">{{ t('app.sortExpiring') }}</option>
            <option value="low">{{ t('app.sortLow') }}</option>
          </select>
        </label>
      </div>
    </div>

    <div class="pane-list stack">
      <section v-if="listMode === 'stock'" class="stack">
        <FoodSwipeRow
          v-for="p in filteredProducts"
          :key="p.id"
          :product="p"
          :busy="busyId === p.id"
          :active="hasChild && String(route.params.id) === p.id"
          :reduced-motion="reducedMotion"
          @toggle="toggleToBuy(p)"
          @add-one="addOneStock(p)"
          @minus-one="minusOneStock(p)"
        />
        <div v-if="!filteredProducts.length" class="muted">
          {{ marketFilter ? t('app.noMatches') : t('app.empty') }}
        </div>
      </section>

      <section v-else class="stack">
        <RouterLink
          v-for="item in toBuyItems"
          :key="item.id"
          class="card row product-card"
          :class="{ 'is-active': hasChild && item.productId === String(route.params.id) }"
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

    <div v-if="showProduct" class="sheet" @click.self="closeCreateProduct">
      <form class="panel stack" @submit.prevent="searchProductApis">
        <h3>{{ t('app.createProduct') }}</h3>
        <label
          >{{ t('app.name')
          }}<input
            ref="productInput"
            v-model="productName"
            required
            :disabled="savingProduct"
        /></label>
        <p v-if="createError" class="error-text">{{ createError }}</p>
        <p v-if="catalogSearching" class="muted">{{ t('app.searching') }}</p>

        <div v-if="catalogHits.length" class="stack">
          <strong>{{ t('app.openFoodFacts') }}</strong>
          <div class="product-hit-list">
            <div v-for="hit in catalogHits" :key="hit.barcode" class="product-hit row">
              <img
                v-if="hit.imageUrl"
                class="thumb"
                :src="hit.imageUrl"
                alt=""
                width="40"
                height="40"
              />
              <div class="flex-1">
                <div class="product-name">{{ hit.name }}</div>
                <ProductFacts :catalog="hit" variant="compact" />
              </div>
              <button
                class="primary"
                type="button"
                :disabled="savingProduct"
                @click="saveFromCatalog(hit)"
              >
                {{ t('app.add') }}
              </button>
            </div>
          </div>
          <p class="muted" style="margin: 0; font-size: 0.85em">{{ t('app.attribution') }}</p>
        </div>

        <div class="sheet-actions">
          <button
            class="primary"
            type="submit"
            :disabled="catalogSearching || savingProduct || !productName.trim()"
          >
            {{ catalogSearching ? t('app.searching') : t('app.save') }}
          </button>
          <button
            v-if="catalogHits.length"
            type="button"
            :disabled="savingProduct"
            @click="saveProductAsIs"
          >
            {{ t('app.saveWithoutMatch') }}
          </button>
          <button type="button" @click="closeCreateProduct">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
    <div v-if="showMarket" class="sheet" @click.self="showMarket = false">
      <form class="panel stack" @submit.prevent="createMarket">
        <h3>{{ t('app.createMarket') }}</h3>
        <label>{{ t('app.name') }}<input ref="marketInput" v-model="marketName" required /></label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.save') }}</button>
          <button type="button" @click="showMarket = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>

    <div
      v-if="showConsume && consumeProduct?.soonestLot"
      class="sheet"
      @click.self="showConsume = false"
    >
      <form class="panel stack" @submit.prevent="confirmConsume">
        <h3>{{ t('app.consume') }}: {{ consumeProduct.name }}</h3>
        <label>
          {{ t('app.quantity') }}
          <input
            ref="consumeQtyInput"
            v-model.number="consumeQty"
            type="number"
            min="0.01"
            :max="consumeProduct.soonestLot.quantity"
            step="any"
            required
          />
        </label>
        <p class="muted" style="margin: 0">
          {{ t('app.onHand') }}: {{ consumeProduct.soonestLot.quantity }}
          {{ consumeProduct.soonestLot.unit }}
        </p>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.consume') }}</button>
          <button type="button" @click="consumeAll">{{ t('app.consumeAll') }}</button>
          <button type="button" @click="showConsume = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

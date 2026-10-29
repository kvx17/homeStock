<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api, mediaUrl, resizeImage, uploadMedia } from '../api';
import ProductFacts from '../components/ProductFacts.vue';

const route = useRoute();
const { t } = useI18n();
const data = ref<any>(null);
const prices = ref<any[]>([]);
const qty = ref(1);
const queryText = ref('');
const querying = ref(false);
const queryMsg = ref('');
const showCatalog = ref(false);
const busyLot = ref<string | null>(null);
const adding = ref(false);
const toast = ref('');

async function load() {
  data.value = await api(`/products/${route.params.id}`);
  prices.value = await api(`/products/${route.params.id}/prices`);
  if (!queryText.value && data.value?.product?.name) {
    queryText.value = data.value.product.name;
  }
}
onMounted(load);
watch(() => route.params.id, load);

async function addStock() {
  if (adding.value) return;
  adding.value = true;
  try {
    await api('/stock/add', {
      method: 'POST',
      json: { productId: route.params.id, quantity: qty.value },
    });
    toast.value = t('app.addedStock', {
      qty: qty.value,
      name: data.value?.product?.name || '',
    });
    window.setTimeout(() => {
      toast.value = '';
    }, 3000);
    await load();
  } finally {
    adding.value = false;
  }
}

async function consume(lotId: string, reason: 'consume' | 'waste') {
  if (busyLot.value) return;
  if (reason === 'waste' && !window.confirm(t('app.confirmWaste'))) return;
  busyLot.value = lotId;
  try {
    await api(`/stock/lots/${lotId}/consume`, {
      method: 'POST',
      json: { quantity: 1, reason },
    });
    await load();
  } finally {
    busyLot.value = null;
  }
}

async function openLot(lotId: string) {
  if (busyLot.value) return;
  busyLot.value = lotId;
  try {
    await api(`/stock/lots/${lotId}/open`, { method: 'POST', json: {} });
    await load();
  } finally {
    busyLot.value = null;
  }
}

async function onPhoto(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const blob = await resizeImage(file);
  await uploadMedia('product', String(route.params.id), blob);
  await load();
}

async function pushQuery() {
  if (!data.value?.product?.barcode || querying.value) return;
  querying.value = true;
  queryMsg.value = '';
  try {
    const body: { query?: string } = {};
    const q = queryText.value.trim();
    if (q) body.query = q;
    const res = await api<any>(`/products/${route.params.id}/query`, {
      method: 'POST',
      json: body,
    });
    queryMsg.value = res.updated ? t('app.queryDone') : t('app.queryNoNew');
    await load();
  } catch (e) {
    queryMsg.value = String(e);
  } finally {
    querying.value = false;
  }
}
</script>

<template>
  <div v-if="data" class="stack">
    <RouterLink class="handheld-only" to="/food">← {{ t('app.back') }}</RouterLink>
    <div class="row">
      <img
        v-if="data.product.coverMediaId"
        class="thumb"
        :src="mediaUrl(data.product.coverMediaId, 'card')"
        alt=""
        width="72"
        height="72"
        style="width: 72px; height: 72px"
      />
      <div class="flex-1">
        <h2 class="page-title">{{ data.product.name }}</h2>
      </div>
    </div>

    <section class="card stack">
      <strong>{{ t('app.quantity') }}</strong>
      <div v-for="lot in data.lots" :key="lot.id" class="stack" style="gap: 0.4rem">
        <div class="row">
          <span>× {{ lot.quantity }} {{ lot.unit }}</span>
          <span v-if="lot.expiresOn" class="badge">{{ lot.expiresOn }}</span>
          <span v-if="lot.openedOn" class="muted">{{ lot.openedOn }}</span>
        </div>
        <div v-if="lot.roomName || lot.containerName" class="muted" style="font-size: 0.85rem">
          {{ [lot.roomName, lot.containerName].filter(Boolean).join(' · ') }}
        </div>
        <div class="lot-actions">
          <button
            type="button"
            :disabled="busyLot === lot.id"
            @click="consume(lot.id, 'consume')"
          >
            {{ t('app.consume') }}
          </button>
          <button type="button" :disabled="busyLot === lot.id" @click="openLot(lot.id)">
            {{ t('app.open') }}
          </button>
          <button
            class="danger"
            type="button"
            :disabled="busyLot === lot.id"
            @click="consume(lot.id, 'waste')"
          >
            {{ t('app.waste') }}
          </button>
        </div>
      </div>
      <div v-if="!data.lots?.length" class="muted">{{ t('app.empty') }}</div>
      <div class="row" style="margin-top: 0.5rem">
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
        <button class="primary" type="button" :disabled="adding" @click="addStock">
          {{ adding ? t('app.loading') : t('app.addStock') }}
        </button>
      </div>
    </section>

    <section class="card stack">
      <strong>{{ t('app.details') }}</strong>
      <ProductFacts :product="data.product" :catalog="data.catalog" />
      <p v-if="data.catalog" class="muted fine">
        {{ data.catalog.attribution || t('app.attribution') }}
      </p>
    </section>

    <section class="card stack">
      <strong>{{ t('app.photos') }}</strong>
      <label>
        {{ t('app.takePhoto') }}
        <input type="file" accept="image/*" capture="environment" @change="onPhoto" />
      </label>
    </section>

    <section v-if="data.product.barcode" class="card stack">
      <button type="button" @click="showCatalog = !showCatalog">
        {{ showCatalog ? t('app.cancel') : t('app.queryCatalog') }}
      </button>
      <template v-if="showCatalog">
        <p class="muted" style="margin: 0; font-size: 0.9em">{{ t('app.queryCatalogHint') }}</p>
        <label>
          {{ t('app.searchQuery') }}
          <input
            v-model="queryText"
            type="text"
            maxlength="160"
            :placeholder="data.product.name"
          />
        </label>
        <div class="row">
          <button class="primary" type="button" :disabled="querying" @click="pushQuery">
            {{ querying ? t('app.loading') : t('app.queryCatalog') }}
          </button>
        </div>
        <p v-if="queryMsg" class="muted" style="margin: 0">{{ queryMsg }}</p>
      </template>
    </section>

    <section class="card stack">
      <strong>{{ t('app.price') }}</strong>
      <div v-for="p in prices" :key="p.id" class="row">
        <span>{{ (p.priceCents / 100).toFixed(2) }} €</span>
        <span class="muted">{{ new Date(p.seenAt).toLocaleDateString() }}</span>
      </div>
      <div v-if="!prices.length" class="muted">{{ t('app.empty') }}</div>
    </section>

    <div v-if="toast" class="toast">
      <span class="flex-1">{{ toast }}</span>
    </div>
  </div>
  <div v-else class="muted">{{ t('app.loading') }}</div>
</template>

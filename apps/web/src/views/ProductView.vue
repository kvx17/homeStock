<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api, mediaUrl, resizeImage, uploadMedia } from '../api';

const route = useRoute();
const { t } = useI18n();
const data = ref<any>(null);
const prices = ref<any[]>([]);
const qty = ref(1);

async function load() {
  data.value = await api(`/products/${route.params.id}`);
  prices.value = await api(`/products/${route.params.id}/prices`);
}
onMounted(load);
watch(() => route.params.id, load);

async function addStock() {
  await api('/stock/add', {
    method: 'POST',
    json: { productId: route.params.id, quantity: qty.value },
  });
  await load();
}

async function consume(lotId: string, reason: 'consume' | 'waste') {
  await api(`/stock/lots/${lotId}/consume`, {
    method: 'POST',
    json: { quantity: 1, reason },
  });
  await load();
}

async function openLot(lotId: string) {
  await api(`/stock/lots/${lotId}/open`, { method: 'POST', json: {} });
  await load();
}

async function onPhoto(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  const blob = await resizeImage(file);
  await uploadMedia('product', String(route.params.id), blob);
  await load();
}

async function refreshCatalog() {
  if (!data.value?.product?.barcode) return;
  await api(`/products/lookup?barcode=${encodeURIComponent(data.value.product.barcode)}&refresh=1`);
  await load();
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
        style="width:72px;height:72px"
      />
      <div class="flex-1">
        <h2 class="page-title">{{ data.product.name }}</h2>
        <div class="muted">{{ data.product.brand }} · {{ data.product.barcode }}</div>
      </div>
    </div>
    <p v-if="data.catalog" class="muted">{{ data.catalog.attribution || t('app.attribution') }}</p>
    <div class="row">
      <label class="flex-1" style="max-width:120px">
        {{ t('app.quantity') }}
        <input v-model.number="qty" type="number" min="0.01" step="any" />
      </label>
      <button class="primary" type="button" @click="addStock">{{ t('app.addStock') }}</button>
      <button v-if="data.product.barcode" type="button" @click="refreshCatalog">
        {{ t('app.refreshCatalog') }}
      </button>
      <label>
        {{ t('app.photos') }}
        <input type="file" accept="image/*" @change="onPhoto" />
      </label>
    </div>

    <section class="card stack">
      <strong>{{ t('app.quantity') }}</strong>
      <div v-for="lot in data.lots" :key="lot.id" class="row">
        <span>× {{ lot.quantity }} {{ lot.unit }}</span>
        <span v-if="lot.expiresOn" class="badge">{{ lot.expiresOn }}</span>
        <span v-if="lot.openedOn" class="muted">{{ lot.openedOn }}</span>
        <button type="button" @click="consume(lot.id, 'consume')">{{ t('app.consume') }}</button>
        <button type="button" @click="openLot(lot.id)">{{ t('app.open') }}</button>
        <button class="danger" type="button" @click="consume(lot.id, 'waste')">
          {{ t('app.waste') }}
        </button>
      </div>
      <div v-if="!data.lots?.length" class="muted">{{ t('app.empty') }}</div>
    </section>

    <section class="card stack">
      <strong>{{ t('app.price') }}</strong>
      <div v-for="p in prices" :key="p.id" class="row">
        <span>{{ (p.priceCents / 100).toFixed(2) }} €</span>
        <span class="muted">{{ new Date(p.seenAt).toLocaleDateString() }}</span>
      </div>
      <div v-if="!prices.length" class="muted">{{ t('app.empty') }}</div>
    </section>
  </div>
  <div v-else class="muted">{{ t('app.loading') }}</div>
</template>

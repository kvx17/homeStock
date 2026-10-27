<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api, mediaUrl } from '../api';

const { t } = useI18n();
const products = ref<any[]>([]);
const markets = ref<any[]>([]);
const showMarket = ref(false);
const marketName = ref('');
const productName = ref('');
const showProduct = ref(false);

async function load() {
  products.value = await api('/products');
  markets.value = await api('/markets');
}

onMounted(load);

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
  <div class="stack">
    <div class="row">
      <h2 style="flex:1;margin:0">{{ t('app.food') }}</h2>
      <RouterLink to="/shopping">{{ t('app.shopping') }}</RouterLink>
      <button @click="showProduct = true">{{ t('app.createProduct') }}</button>
      <button @click="showMarket = true">{{ t('app.createMarket') }}</button>
    </div>

    <section class="card stack">
      <strong>{{ t('app.market') }}</strong>
      <div class="row">
        <span v-for="m in markets.filter((x) => x.active)" :key="m.id" class="badge">{{ m.name }}</span>
      </div>
    </section>

    <section class="stack">
      <RouterLink
        v-for="p in products"
        :key="p.id"
        class="card row"
        :to="`/food/products/${p.id}`"
      >
        <img
          v-if="p.coverMediaId"
          class="thumb"
          :src="mediaUrl(p.coverMediaId)"
          alt=""
        />
        <div style="flex:1">
          <div>{{ p.name }}</div>
          <div class="muted">{{ p.brand || p.barcode || '—' }}</div>
        </div>
      </RouterLink>
      <div v-if="!products.length" class="muted">{{ t('app.empty') }}</div>
    </section>

    <div v-if="showProduct" class="sheet" @click.self="showProduct = false">
      <form class="panel stack" @submit.prevent="createProduct">
        <h3>{{ t('app.createProduct') }}</h3>
        <label>{{ t('app.name') }}<input v-model="productName" required /></label>
        <button class="primary" type="submit">{{ t('app.save') }}</button>
      </form>
    </div>
    <div v-if="showMarket" class="sheet" @click.self="showMarket = false">
      <form class="panel stack" @submit.prevent="createMarket">
        <h3>{{ t('app.createMarket') }}</h3>
        <label>{{ t('app.name') }}<input v-model="marketName" required /></label>
        <button class="primary" type="submit">{{ t('app.save') }}</button>
      </form>
    </div>
  </div>
</template>

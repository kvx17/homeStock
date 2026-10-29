<script setup lang="ts">
import { computed, onMounted, provide, ref } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api, mediaUrl } from '../api';
import ProductFacts from '../components/ProductFacts.vue';

const { t } = useI18n();
const route = useRoute();
const products = ref<any[]>([]);
const markets = ref<any[]>([]);
const showMarket = ref(false);
const marketName = ref('');
const productName = ref('');
const showProduct = ref(false);

const hasChild = computed(() => route.name === 'product');

async function load() {
  products.value = await api('/products');
  markets.value = await api('/markets');
}

onMounted(load);
provide('homestock:reload-products', load);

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
        <h2 class="page-title">{{ t('app.food') }}</h2>
        <RouterLink to="/shopping">{{ t('app.shopping') }}</RouterLink>
        <button class="primary" type="button" @click="showProduct = true">
          {{ t('app.createProduct') }}
        </button>
        <button type="button" @click="showMarket = true">{{ t('app.createMarket') }}</button>
      </div>

      <section class="card stack">
        <strong>{{ t('app.market') }}</strong>
        <div class="row">
          <span v-for="m in markets.filter((x) => x.active)" :key="m.id" class="badge">{{ m.name }}</span>
          <span v-if="!markets.filter((x) => x.active).length" class="muted">{{ t('app.empty') }}</span>
        </div>
      </section>

      <section class="stack">
        <RouterLink
          v-for="p in products"
          :key="p.id"
          class="card row product-card"
          :to="`/food/products/${p.id}`"
        >
          <img
            v-if="p.coverMediaId"
            class="thumb"
            :src="mediaUrl(p.coverMediaId)"
            alt=""
          />
          <div class="flex-1">
            <div class="product-name">{{ p.name }}</div>
            <ProductFacts :product="p" variant="compact" />
          </div>
        </RouterLink>
        <div v-if="!products.length" class="muted">{{ t('app.empty') }}</div>
      </section>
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

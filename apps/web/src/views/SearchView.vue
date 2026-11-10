<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import BarcodeScanPanel from '../components/BarcodeScanPanel.vue';
import ProductFacts from '../components/ProductFacts.vue';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const q = ref('');
const result = ref<any>(null);
const error = ref('');
const searching = ref(false);
const cameraOn = ref(false);
const searchInput = ref<HTMLInputElement | null>(null);
let timer: number | undefined;

const hasChild = computed(() => route.name !== 'search');

const selectedProductId = computed(() =>
  route.name === 'search-product' ? String(route.params.id) : '',
);
const selectedItemId = computed(() =>
  route.name === 'search-item' ? String(route.params.id) : '',
);
const selectedBarcode = computed(() =>
  route.name === 'search-catalog' ? String(route.params.barcode) : '',
);

watch(q, (value) => {
  window.clearTimeout(timer);
  if (!value.trim()) {
    result.value = null;
    error.value = '';
    searching.value = false;
    return;
  }
  searching.value = true;
  timer = window.setTimeout(async () => {
    try {
      error.value = '';
      result.value = await api(`/search?q=${encodeURIComponent(value.trim())}`);
    } catch (e) {
      result.value = null;
      error.value = String(e);
    } finally {
      searching.value = false;
    }
  }, 200);
});

function onScanned(raw: string) {
  const code = raw.trim();
  if (!code) return;
  const match = code.match(/\/s\/([A-Z0-9]+)/i);
  if (match) {
    cameraOn.value = false;
    void router.push(`/s/${match[1]}`);
    return;
  }
  q.value = code;
  cameraOn.value = false;
}

const emptyResult = () =>
  result.value &&
  !result.value.food?.length &&
  !result.value.catalog?.length &&
  !result.value.items?.length &&
  !result.value.places?.length &&
  !result.value.shopping?.length;

onMounted(() => {
  searchInput.value?.focus();
});
</script>

<template>
  <div class="split-pane search-split" :class="{ 'has-child': hasChild }">
    <div class="food-chrome stack">
      <h2 class="page-title page-heading-hidden">{{ t('app.search') }}</h2>
      <div class="row">
        <input
          ref="searchInput"
          v-model="q"
          class="flex-1"
          :placeholder="t('app.searchFoodHint')"
          :aria-label="t('app.search')"
        />
        <button
          type="button"
          class="icon-action"
          :class="{ 'is-on': cameraOn }"
          :aria-label="cameraOn ? t('app.stopCamera') : t('app.startCamera')"
          :aria-pressed="cameraOn"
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
      <BarcodeScanPanel v-model:active="cameraOn" @code="onScanned" />
      <p v-if="searching" class="muted">{{ t('app.searching') }}</p>
      <p v-if="error" class="error-text">{{ error }}</p>
    </div>

    <div class="pane-list stack">
      <div v-if="result" class="search-results-list stack">
        <section v-if="result.food?.length" class="card stack">
          <strong>{{ t('app.food') }}</strong>
          <div class="product-hit-list">
            <RouterLink
              v-for="p in result.food"
              :key="p.id"
              class="product-hit"
              :class="{ 'is-active': selectedProductId === p.id }"
              :to="`/search/products/${p.id}`"
            >
              <div class="product-name">{{ p.name }}</div>
              <ProductFacts :product="p" variant="compact" />
            </RouterLink>
          </div>
        </section>

        <section v-if="result.catalog?.length" class="card stack">
          <strong>{{ t('app.openFoodFacts') }}</strong>
          <div class="product-hit-list">
            <RouterLink
              v-for="c in result.catalog"
              :key="c.barcode"
              class="product-hit row"
              :class="{ 'is-active': selectedBarcode === c.barcode }"
              :to="`/search/catalog/${c.barcode}`"
            >
              <img
                v-if="c.imageUrl"
                class="thumb"
                :src="c.imageUrl"
                alt=""
                width="40"
                height="40"
              />
              <div class="flex-1">
                <div class="product-name">{{ c.name }}</div>
                <ProductFacts :catalog="c" variant="compact" />
              </div>
            </RouterLink>
          </div>
          <p class="muted" style="margin: 0; font-size: 0.85em">{{ t('app.attribution') }}</p>
        </section>

        <section v-if="result.items?.length" class="card stack">
          <strong>{{ t('app.items') }}</strong>
          <RouterLink
            v-for="i in result.items"
            :key="i.id"
            class="product-hit"
            :class="{ 'is-active': selectedItemId === i.id }"
            :to="`/search/items/${i.id}`"
          >
            {{ i.name }}
          </RouterLink>
        </section>

        <section v-if="result.places?.length" class="card stack">
          <strong>{{ t('app.house') }}</strong>
          <div v-for="p in result.places" :key="p.id + p.type">
            <RouterLink
              v-if="p.type === 'container'"
              :to="`/house/containers/${p.id}`"
            >
              {{ p.breadcrumb || p.name }}
            </RouterLink>
            <RouterLink
              v-else-if="p.type === 'room'"
              :to="`/house/rooms/${p.id}`"
            >
              {{ p.breadcrumb || p.name }}
            </RouterLink>
            <span v-else>{{ p.breadcrumb || p.name }}</span>
          </div>
        </section>

        <section v-if="result.shopping?.length" class="card stack">
          <strong>{{ t('app.shopping') }}</strong>
          <RouterLink v-for="s in result.shopping" :key="s.id" to="/shopping">
            {{ s.label || s.productName || s.productId }}
          </RouterLink>
        </section>

        <div v-if="emptyResult()" class="muted">{{ t('app.noMatches') }}</div>
      </div>
      <div v-else-if="!searching && !q.trim()" class="muted">{{ t('app.searchFoodHint') }}</div>
    </div>

    <div class="pane-detail">
      <RouterView />
    </div>
  </div>
</template>

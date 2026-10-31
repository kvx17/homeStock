<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import BarcodeScanPanel from '../components/BarcodeScanPanel.vue';
import ProductFacts from '../components/ProductFacts.vue';

const { t } = useI18n();
const router = useRouter();
const q = ref('');
const result = ref<any>(null);
const error = ref('');
const searching = ref(false);
const adding = ref<string | null>(null);
const cameraOn = ref(false);
const searchInput = ref<HTMLInputElement | null>(null);
let timer: number | undefined;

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

async function addFromCatalog(hit: { barcode: string; name: string; brand?: string }) {
  if (adding.value) return;
  adding.value = hit.barcode;
  try {
    const product = await api<any>('/products', {
      method: 'POST',
      json: {
        name: hit.name,
        barcode: hit.barcode,
        brand: hit.brand,
      },
    });
    await router.push(`/food/products/${product.id}`);
  } catch (e) {
    error.value = String(e);
  } finally {
    adding.value = null;
  }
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
  <div class="stack">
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
    <div v-if="result" class="search-results">
      <div class="stack">
        <section v-if="result.food?.length" class="card stack">
          <strong>{{ t('app.food') }}</strong>
          <div class="product-hit-list">
            <RouterLink
              v-for="p in result.food"
              :key="p.id"
              class="product-hit"
              :to="`/food/products/${p.id}`"
            >
              <div class="product-name">{{ p.name }}</div>
              <ProductFacts :product="p" variant="compact" />
            </RouterLink>
          </div>
        </section>
        <section v-if="result.catalog?.length" class="card stack">
          <strong>{{ t('app.openFoodFacts') }}</strong>
          <div class="product-hit-list">
            <div v-for="c in result.catalog" :key="c.barcode" class="product-hit row">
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
              <button
                class="primary"
                type="button"
                :disabled="adding === c.barcode"
                @click="addFromCatalog(c)"
              >
                {{ t('app.add') }}
              </button>
            </div>
          </div>
          <p class="muted" style="margin: 0; font-size: 0.85em">{{ t('app.attribution') }}</p>
        </section>
      </div>
      <div class="stack">
        <section v-if="result.items?.length" class="card stack">
          <strong>{{ t('app.items') }}</strong>
          <RouterLink v-for="i in result.items" :key="i.id" :to="`/house/items/${i.id}`">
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
      </div>
      <div v-if="emptyResult()" class="muted">{{ t('app.noMatches') }}</div>
    </div>
  </div>
</template>

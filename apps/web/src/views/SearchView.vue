<script setup lang="ts">
import { ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import ProductFacts from '../components/ProductFacts.vue';

const { t } = useI18n();
const router = useRouter();
const q = ref('');
const result = ref<any>(null);
const error = ref('');
const searching = ref(false);
const adding = ref<string | null>(null);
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
</script>

<template>
  <div class="stack">
    <h2 class="page-title page-heading-hidden">{{ t('app.search') }}</h2>
    <div class="row">
      <input
        v-model="q"
        class="flex-1"
        :placeholder="t('app.searchFoodHint')"
        :aria-label="t('app.search')"
      />
    </div>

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

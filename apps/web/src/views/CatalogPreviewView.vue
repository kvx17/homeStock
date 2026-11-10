<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError, api } from '../api';
import ProductFacts from '../components/ProductFacts.vue';
import { useToast } from '../composables/useToast';

type CatalogHit = {
  barcode?: string | null;
  name?: string;
  brand?: string;
  quantityLabel?: string;
  imageUrl?: string;
  description?: string;
  ingredientsText?: string;
  nutriScore?: string;
  attribution?: string;
};

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const { toast, showOk, showError } = useToast();

const loading = ref(true);
const adding = ref(false);
const err = ref('');
const barcode = ref('');
const catalog = ref<CatalogHit | null>(null);
const existing = ref<{ id: string; name: string } | null>(null);

async function load() {
  loading.value = true;
  err.value = '';
  catalog.value = null;
  existing.value = null;
  const code = String(route.params.barcode || '').trim();
  barcode.value = code;
  if (!code) {
    loading.value = false;
    err.value = t('app.noMatches');
    return;
  }
  try {
    const res = await api<{
      barcode: string | null;
      product: { id: string; name: string } | null;
      catalog: CatalogHit | null;
    }>(`/products/lookup?barcode=${encodeURIComponent(code)}`);
    barcode.value = res.barcode || code;
    catalog.value = res.catalog;
    if (res.product) {
      existing.value = { id: res.product.id, name: res.product.name };
    }
    if (!res.catalog && !res.product) {
      err.value = t('app.noMatches');
    }
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
watch(() => route.params.barcode, load);

async function addToStock() {
  if (adding.value || !catalog.value) return;
  if (existing.value) {
    await router.push(`/search/products/${existing.value.id}`);
    return;
  }
  adding.value = true;
  try {
    const product = await api<{ id: string }>('/products', {
      method: 'POST',
      json: {
        name: catalog.value.name || barcode.value,
        barcode: barcode.value || catalog.value.barcode,
        brand: catalog.value.brand,
      },
    });
    showOk(t('app.saved'));
    await router.push(`/search/products/${product.id}`);
  } catch (e) {
    showError(e instanceof ApiError ? e.message : String(e));
  } finally {
    adding.value = false;
  }
}

function openExisting() {
  if (existing.value) void router.push(`/search/products/${existing.value.id}`);
}
</script>

<template>
  <div class="stack">
    <p v-if="loading" class="muted">{{ t('app.loading') }}</p>
    <p v-else-if="err && !catalog && !existing" class="error-text">{{ err }}</p>

    <template v-else-if="catalog || existing">
      <div class="row" style="align-items: flex-start">
        <img
          v-if="catalog?.imageUrl"
          class="thumb"
          style="width: 96px; height: 96px; object-fit: contain"
          :src="catalog.imageUrl"
          alt=""
        />
        <div class="flex-1 stack" style="gap: 0.35rem">
          <h2 class="page-title" style="margin: 0">
            {{ catalog?.name || existing?.name || barcode }}
          </h2>
          <div v-if="barcode" class="muted fine">{{ t('app.barcode') }}: {{ barcode }}</div>
          <div v-if="existing" class="muted fine">{{ t('app.alreadyInStock') }}</div>
        </div>
      </div>

      <section v-if="catalog" class="card stack">
        <strong>{{ t('app.details') }}</strong>
        <ProductFacts :catalog="catalog" variant="full" />
        <p class="muted" style="margin: 0; font-size: 0.85em">
          {{ catalog.attribution || t('app.attribution') }}
        </p>
      </section>

      <div class="row">
        <button
          v-if="existing"
          class="primary"
          type="button"
          @click="openExisting"
        >
          {{ t('app.openProduct') }}
        </button>
        <button
          v-else
          class="primary"
          type="button"
          :disabled="adding || !catalog"
          @click="addToStock"
        >
          {{ adding ? t('app.loading') : t('app.addToStock') }}
        </button>
      </div>
    </template>

    <div v-if="toast" class="toast" :class="{ 'is-error': toast.tone === 'error' }">
      <span class="flex-1">{{ toast.message }}</span>
    </div>
  </div>
</template>

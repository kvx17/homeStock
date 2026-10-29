<script setup lang="ts">
import { ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';
import ProductFacts from '../components/ProductFacts.vue';
import { useBarcodeScanner } from '../composables/useBarcodeScanner';

const { t } = useI18n();
const router = useRouter();
const q = ref('');
const result = ref<any>(null);
const error = ref('');
const adding = ref<string | null>(null);
const cameraStatus = ref('');
let timer: number | undefined;

function onScannedCode(code: string) {
  q.value = code.trim();
  cameraStatus.value = code;
}

const {
  video,
  cameraOn,
  startCamera,
  stopCamera,
  toggleTorch,
} = useBarcodeScanner(onScannedCode);

async function beginCamera() {
  const result = await startCamera();
  if (!result.ok) {
    if (result.reason === 'https') cameraStatus.value = t('app.scanNeedsHttps');
    else if (result.reason === 'denied')
      cameraStatus.value = t('app.cameraDenied') + (result.error ? ' — ' + result.error : '');
    else cameraStatus.value = result.error || t('app.cameraDenied');
    return;
  }
  cameraStatus.value = t('app.scanHint');
}

watch(q, (value) => {
  window.clearTimeout(timer);
  if (!value.trim()) {
    result.value = null;
    error.value = '';
    return;
  }
  timer = window.setTimeout(async () => {
    try {
      error.value = '';
      result.value = await api(`/search?q=${encodeURIComponent(value.trim())}`);
    } catch (e) {
      result.value = null;
      error.value = String(e);
    }
  }, 200);
});

async function addFromCatalog(hit: {
  barcode: string;
  name: string;
  brand?: string;
}) {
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
</script>

<template>
  <div class="stack">
    <h2 class="page-title">{{ t('app.search') }}</h2>
    <div class="row">
      <input
        v-model="q"
        class="flex-1"
        autofocus
        :placeholder="t('app.searchFoodHint')"
        :aria-label="t('app.search')"
      />
      <button
        v-if="!cameraOn"
        type="button"
        class="primary"
        :title="t('app.startCamera')"
        @click="beginCamera"
      >
        {{ t('app.scan') }}
      </button>
      <button v-else type="button" @click="stopCamera">{{ t('app.stopCamera') }}</button>
      <button v-if="cameraOn" type="button" @click="toggleTorch">{{ t('app.torch') }}</button>
    </div>

    <video v-show="cameraOn" ref="video" class="scan-video" playsinline muted autoplay />
    <p v-if="cameraStatus" class="muted">{{ cameraStatus }}</p>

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
          <p class="muted" style="margin:0;font-size:0.85em">{{ t('app.attribution') }}</p>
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
            <span v-else>{{ p.breadcrumb || p.name }}</span>
          </div>
        </section>
        <section v-if="result.shopping?.length" class="card stack">
          <strong>{{ t('app.shopping') }}</strong>
          <div v-for="s in result.shopping" :key="s.id">{{ s.label || s.productId }}</div>
        </section>
      </div>
      <div
        v-if="
          !result.food?.length &&
          !result.catalog?.length &&
          !result.items?.length &&
          !result.places?.length &&
          !result.shopping?.length
        "
        class="muted"
      >
        {{ t('app.empty') }}
      </div>
    </div>
  </div>
</template>

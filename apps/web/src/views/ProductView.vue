<script setup lang="ts">
import { inject, nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api, mediaUrl, resizeImage, uploadMedia } from '../api';
import ProductFacts, { type ProductFactPatch } from '../components/ProductFacts.vue';

const route = useRoute();
const { t } = useI18n();
const reloadProducts = inject<(() => Promise<void>) | undefined>('homestock:reload-products');
const data = ref<any>(null);
const prices = ref<any[]>([]);
const qty = ref(1);
const queryText = ref('');
const querying = ref(false);
const queryMsg = ref('');
const editingName = ref(false);
const nameDraft = ref('');
const nameError = ref('');
const nameBusy = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);
let ignoreNameBlur = false;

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

async function saveProduct(patch: ProductFactPatch & { name?: string }) {
  await api(`/products/${route.params.id}`, { method: 'PATCH', json: patch });
  await load();
  await reloadProducts?.();
}

function beginName() {
  nameDraft.value = data.value?.product?.name ?? '';
  nameError.value = '';
  ignoreNameBlur = false;
  editingName.value = true;
  nextTick(() => {
    nameInput.value?.focus();
    nameInput.value?.select();
  });
}

function cancelName() {
  ignoreNameBlur = true;
  editingName.value = false;
  nameError.value = '';
}

async function commitName() {
  if (ignoreNameBlur) {
    ignoreNameBlur = false;
    return;
  }
  if (!editingName.value || nameBusy.value) return;
  const next = nameDraft.value.trim();
  const prev = String(data.value?.product?.name ?? '');
  if (!next) {
    nameError.value = t('app.enterName');
    return;
  }
  if (next === prev) {
    editingName.value = false;
    nameError.value = '';
    return;
  }
  nameBusy.value = true;
  editingName.value = false;
  try {
    await saveProduct({ name: next });
    if (queryText.value === prev) queryText.value = next;
    nameError.value = '';
  } catch (e) {
    nameDraft.value = next;
    editingName.value = true;
    nameError.value = e instanceof Error ? e.message : String(e);
    nextTick(() => nameInput.value?.focus());
  } finally {
    nameBusy.value = false;
  }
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
    queryMsg.value = res.updated
      ? t('app.queryDone')
      : t('app.queryNoNew');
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
        style="width:72px;height:72px"
      />
      <div class="flex-1">
        <h2 class="page-title">
          <input
            v-if="editingName"
            ref="nameInput"
            v-model="nameDraft"
            class="title-input"
            type="text"
            maxlength="160"
            :aria-label="t('app.name')"
            :disabled="nameBusy"
            @keydown.enter.prevent="commitName"
            @keydown.esc.prevent="cancelName"
            @blur="commitName"
          />
          <button v-else type="button" class="fact-title" @click="beginName">
            {{ data.product.name }}
          </button>
        </h2>
        <p v-if="nameError" class="error-text fact-error">{{ nameError }}</p>
      </div>
    </div>

    <section class="card stack">
      <strong>{{ t('app.details') }}</strong>
      <ProductFacts :product="data.product" :catalog="data.catalog" :save="saveProduct" />
      <p v-if="data.catalog" class="muted fine">
        {{ data.catalog.attribution || t('app.attribution') }}
      </p>
    </section>

    <div class="row">
      <label class="flex-1" style="max-width:120px">
        {{ t('app.quantity') }}
        <input v-model.number="qty" type="number" min="0.01" step="any" />
      </label>
      <button class="primary" type="button" @click="addStock">{{ t('app.addStock') }}</button>
      <label>
        {{ t('app.photos') }}
        <input type="file" accept="image/*" @change="onPhoto" />
      </label>
    </div>

    <section v-if="data.product.barcode" class="card stack">
      <strong>{{ t('app.queryCatalog') }}</strong>
      <p class="muted" style="margin:0;font-size:0.9em">{{ t('app.queryCatalogHint') }}</p>
      <label>
        {{ t('app.searchQuery') }}
        <input v-model="queryText" type="text" maxlength="160" :placeholder="data.product.name" />
      </label>
      <div class="row">
        <button class="primary" type="button" :disabled="querying" @click="pushQuery">
          {{ querying ? t('app.loading') : t('app.queryCatalog') }}
        </button>
      </div>
      <p v-if="queryMsg" class="muted" style="margin:0">{{ queryMsg }}</p>
    </section>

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

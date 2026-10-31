<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api, mediaUrl, resizeImage, uploadMedia } from '../api';
import ProductFacts, { type ProductFactPatch } from '../components/ProductFacts.vue';

const route = useRoute();
const { t } = useI18n();
const data = ref<any>(null);
const prices = ref<any[]>([]);
const media = ref<any[]>([]);
const containers = ref<any[]>([]);
const rooms = ref<any[]>([]);
const defaultContainerId = ref('');
const qty = ref(1);
const queryText = ref('');
const querying = ref(false);
const queryMsg = ref('');
const showCatalog = ref(false);
const busyLot = ref<string | null>(null);
const adding = ref(false);
const toast = ref('');
const editingName = ref(false);
const nameDraft = ref('');
const nameError = ref('');
const nameBusy = ref(false);
const removingFetched = ref(false);
const nameInput = ref<HTMLInputElement | null>(null);

function containerLabel(c: any): string {
  const room = rooms.value.find((r) => r.id === c.roomId);
  const byId = new Map(containers.value.map((x) => [x.id, x]));
  const parts: string[] = [];
  if (room) parts.push(room.name);
  for (const aid of c.ancestorIds || []) {
    const a = byId.get(aid);
    if (a) parts.push(a.name);
  }
  parts.push(c.name);
  return parts.join(' / ');
}

async function load() {
  data.value = await api(`/products/${route.params.id}`);
  prices.value = await api(`/products/${route.params.id}/prices`);
  media.value = await api(`/media?ownerType=product&ownerId=${route.params.id}`);
  containers.value = await api('/containers');
  rooms.value = await api('/rooms');
  defaultContainerId.value = data.value?.product?.defaultContainerId || '';
  if (!queryText.value && data.value?.product?.name) {
    queryText.value = data.value.product.name;
  }
}
onMounted(load);
watch(() => route.params.id, load);

async function saveDefaultPlace() {
  await api(`/products/${route.params.id}`, {
    method: 'PATCH',
    json: { defaultContainerId: defaultContainerId.value || null },
  });
  await load();
}

async function saveFacts(patch: ProductFactPatch) {
  await api(`/products/${route.params.id}`, {
    method: 'PATCH',
    json: patch,
  });
  // Reload so catalog visibility stays in sync after clears / suppress.
  await load();
}

async function beginNameEdit() {
  if (nameBusy.value) return;
  nameDraft.value = data.value?.product?.name || '';
  nameError.value = '';
  editingName.value = true;
  await nextTick();
  nameInput.value?.focus();
  nameInput.value?.select();
}

async function commitName() {
  if (!editingName.value || nameBusy.value) return;
  const next = nameDraft.value.trim();
  if (!next) {
    nameError.value = t('app.nameRequired');
    return;
  }
  if (next === data.value?.product?.name) {
    editingName.value = false;
    nameError.value = '';
    return;
  }
  nameBusy.value = true;
  try {
    await saveFacts({ name: next });
    editingName.value = false;
    nameError.value = '';
  } catch (e) {
    nameError.value = e instanceof Error ? e.message : String(e);
  } finally {
    nameBusy.value = false;
  }
}

function cancelName() {
  editingName.value = false;
  nameError.value = '';
}

async function removeFetched() {
  if (removingFetched.value || !data.value) return;
  if (!window.confirm(t('app.removeFetchedHint'))) return;
  removingFetched.value = true;
  try {
    const product = data.value.product;
    const catalog = data.value.catalog || {};
    const patch: Record<string, unknown> = { suppressCatalog: true };
    // Drop empty fields and values that still match the (possibly wrong) catalog hit.
    // Keep values the user clearly changed away from the catalog.
    const pairs: Array<[keyof typeof product, string]> = [
      ['brand', 'brand'],
      ['quantityLabel', 'quantityLabel'],
      ['description', 'description'],
      ['ingredientsText', 'ingredientsText'],
    ];
    for (const [ownKey, catKey] of pairs) {
      const key = String(ownKey);
      const own = product[ownKey];
      const cat = catalog[catKey];
      if (own == null || own === '') {
        patch[key] = null;
      } else if (typeof own === 'string' && typeof cat === 'string' && own.trim() === cat.trim()) {
        patch[key] = null;
      }
    }
    await api(`/products/${route.params.id}`, { method: 'PATCH', json: patch });
    toast.value = t('app.fetchedRemoved');
    window.setTimeout(() => {
      toast.value = '';
    }, 3000);
    await load();
  } finally {
    removingFetched.value = false;
  }
}

async function addStock(lot?: {
  expiresOn?: string | null;
  containerId?: string | null;
  unit?: string;
}) {
  if (adding.value || busyLot.value) return;
  adding.value = true;
  if (lot) busyLot.value = 'add';
  try {
    const body: Record<string, unknown> = {
      productId: route.params.id,
      quantity: lot ? 1 : qty.value,
      unit: lot?.unit || data.value?.product?.unit,
    };
    if (lot?.expiresOn) body.expiresOn = lot.expiresOn;
    if (lot?.containerId) body.containerId = lot.containerId;
    await api('/stock/add', { method: 'POST', json: body });
    toast.value = t('app.addedStock', {
      qty: lot ? 1 : qty.value,
      name: data.value?.product?.name || '',
    });
    window.setTimeout(() => {
      toast.value = '';
    }, 3000);
    await load();
  } finally {
    adding.value = false;
    if (lot) busyLot.value = null;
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

async function setCover(mediaId: string) {
  await api(`/media/product/${route.params.id}/cover`, {
    method: 'POST',
    json: { mediaId },
  });
  await load();
}

async function removePhoto(mediaId: string) {
  if (!window.confirm(t('app.confirmDelete'))) return;
  await api(`/media/${mediaId}`, { method: 'DELETE' });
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
        <template v-if="editingName">
          <input
            ref="nameInput"
            v-model="nameDraft"
            class="title-input"
            maxlength="160"
            :disabled="nameBusy"
            :aria-label="t('app.name')"
            @keydown.enter.prevent="commitName"
            @keydown.esc.prevent="cancelName"
            @blur="commitName"
          />
          <p v-if="nameError" class="error-text fact-error">{{ nameError }}</p>
        </template>
        <button v-else type="button" class="fact-title" @click="beginNameEdit">
          {{ data.product.name }}
        </button>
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
            :disabled="!!busyLot || adding"
            @click="
              addStock({
                expiresOn: lot.expiresOn,
                containerId: lot.containerId,
                unit: lot.unit,
              })
            "
          >
            +1
          </button>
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
        <button class="primary" type="button" :disabled="adding" @click="() => addStock()">
          {{ adding ? t('app.loading') : t('app.addStock') }}
        </button>
      </div>
    </section>

    <section class="card stack">
      <strong>{{ t('app.details') }}</strong>
      <p class="muted fine">{{ t('app.editHint') }}</p>
      <ProductFacts :product="data.product" :catalog="data.catalog" :save="saveFacts" />
      <p v-if="data.catalog" class="muted fine">
        {{ data.catalog.attribution || t('app.attribution') }}
      </p>
      <button
        v-if="data.catalog"
        type="button"
        class="danger"
        :disabled="removingFetched"
        @click="removeFetched"
      >
        {{ removingFetched ? t('app.loading') : t('app.removeFetched') }}
      </button>
    </section>

    <section class="card stack">
      <strong>{{ t('app.location') }}</strong>
      <label>
        {{ t('app.defaultPlace') }}
        <select v-model="defaultContainerId" @change="saveDefaultPlace">
          <option value="">—</option>
          <option v-for="c in containers" :key="c.id" :value="c.id">
            {{ containerLabel(c) }}
          </option>
        </select>
      </label>
    </section>

    <section class="card stack">
      <strong>{{ t('app.photos') }}</strong>
      <label>
        {{ t('app.takePhoto') }}
        <input type="file" accept="image/*" capture="environment" @change="onPhoto" />
      </label>
      <div class="row">
        <div v-for="m in media" :key="m.id" class="stack" style="width: 90px">
          <img
            class="thumb"
            style="width: 90px; height: 90px"
            :src="mediaUrl(m.id, 'card')"
            alt=""
          />
          <button type="button" @click="setCover(m.id)">{{ t('app.cover') }}</button>
          <button class="danger" type="button" @click="removePhoto(m.id)">{{ t('app.delete') }}</button>
        </div>
      </div>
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

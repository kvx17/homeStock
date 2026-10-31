<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { api } from '../api';

type LotAlert = {
  id: string;
  productId: string;
  productName?: string | null;
  expiresOn?: string;
  quantity: number;
  roomName?: string | null;
  containerName?: string | null;
};

const { t } = useI18n();
const inbox = ref<{
  expired: LotAlert[];
  expiring: LotAlert[];
  lowStock: { id: string; name: string }[];
  today: string;
} | null>(null);
const loadError = ref('');
const busy = ref(false);
const toast = ref('');

async function load() {
  loadError.value = '';
  try {
    inbox.value = await api('/inbox?days=7');
  } catch (e) {
    loadError.value = String(e);
    inbox.value = null;
  }
}

onMounted(load);

async function addShortages() {
  if (busy.value) return;
  busy.value = true;
  try {
    const res = await api<{ created: number }>('/shopping/add-shortages', { method: 'POST' });
    toast.value = t('app.shortagesAddedCount', { count: res.created ?? 0 });
    window.setTimeout(() => {
      toast.value = '';
    }, 3000);
  } catch (e) {
    toast.value = String(e);
  } finally {
    busy.value = false;
  }
}

function placeLabel(lot: LotAlert) {
  return [lot.roomName, lot.containerName].filter(Boolean).join(' · ');
}
</script>

<template>
  <div class="stack">
    <h2 class="page-title">{{ t('app.alerts') }}</h2>
    <div v-if="!inbox && !loadError" class="muted">{{ t('app.loading') }}</div>
    <div v-else-if="loadError" class="stack">
      <p class="error-text">{{ loadError }}</p>
      <button type="button" class="primary" @click="load">{{ t('app.loading') }}</button>
    </div>
    <template v-else-if="inbox">
      <section class="card stack">
        <div class="row">
          <strong>{{ t('app.expired') }}</strong>
          <span class="badge">{{ inbox.expired?.length ?? 0 }}</span>
        </div>
        <div v-if="!(inbox.expired?.length)" class="muted">{{ t('app.empty') }}</div>
        <RouterLink
          v-for="lot in inbox.expired || []"
          :key="lot.id"
          class="row card product-card"
          :to="`/food/products/${lot.productId}`"
          style="padding: 0.75rem"
        >
          <div class="flex-1">
            <div class="product-name">
              {{ lot.productName || t('app.unknownProduct') }}
            </div>
            <div class="product-meta">
              <span v-if="lot.expiresOn" class="badge">{{ lot.expiresOn }}</span>
              <span>× {{ lot.quantity }}</span>
              <span v-if="placeLabel(lot)">{{ placeLabel(lot) }}</span>
            </div>
          </div>
        </RouterLink>
      </section>
      <section class="card stack">
        <div class="row">
          <strong>{{ t('app.expiring') }}</strong>
          <span class="badge">{{ inbox.expiring.length }}</span>
        </div>
        <div v-if="!inbox.expiring.length" class="muted">{{ t('app.empty') }}</div>
        <RouterLink
          v-for="lot in inbox.expiring"
          :key="lot.id"
          class="row card product-card"
          :to="`/food/products/${lot.productId}`"
          style="padding: 0.75rem"
        >
          <div class="flex-1">
            <div class="product-name">
              {{ lot.productName || t('app.unknownProduct') }}
            </div>
            <div class="product-meta">
              <span v-if="lot.expiresOn" class="badge">{{ lot.expiresOn }}</span>
              <span>× {{ lot.quantity }}</span>
              <span v-if="placeLabel(lot)">{{ placeLabel(lot) }}</span>
            </div>
          </div>
        </RouterLink>
      </section>
      <section class="card stack">
        <div class="row">
          <strong class="flex-1">{{ t('app.lowStock') }}</strong>
          <span class="badge">{{ inbox.lowStock.length }}</span>
        </div>
        <button class="primary" type="button" :disabled="busy" @click="addShortages">
          {{ busy ? t('app.loading') : t('app.addShortages') }}
        </button>
        <div v-if="!inbox.lowStock.length" class="muted">{{ t('app.empty') }}</div>
        <RouterLink
          v-for="p in inbox.lowStock"
          :key="p.id"
          class="row"
          :to="`/food/products/${p.id}`"
        >
          {{ p.name }}
        </RouterLink>
      </section>
      <div class="shortcut-grid">
        <RouterLink class="card" to="/shopping">{{ t('app.shopping') }}</RouterLink>
        <RouterLink class="card" to="/map">{{ t('app.map') }}</RouterLink>
        <RouterLink class="card" to="/search">{{ t('app.search') }}</RouterLink>
      </div>
      <div v-if="toast" class="toast">
        <span class="flex-1">{{ toast }}</span>
      </div>
    </template>
  </div>
</template>

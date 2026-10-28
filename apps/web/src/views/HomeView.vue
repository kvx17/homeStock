<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';
import { api } from '../api';

const { t } = useI18n();
const inbox = ref<{ expiring: any[]; lowStock: any[]; today: string } | null>(null);

onMounted(async () => {
  inbox.value = await api('/inbox?days=7');
});

async function addShortages() {
  await api('/shopping/add-shortages', { method: 'POST' });
}
</script>

<template>
  <div class="stack">
    <h2 class="page-title">{{ t('app.alerts') }}</h2>
    <div v-if="!inbox" class="muted">{{ t('app.loading') }}</div>
    <template v-else>
      <section class="card stack">
        <div class="row">
          <strong>{{ t('app.expiring') }}</strong>
          <span class="badge">{{ inbox.expiring.length }}</span>
        </div>
        <div v-if="!inbox.expiring.length" class="muted">{{ t('app.empty') }}</div>
        <div v-for="lot in inbox.expiring" :key="lot.id" class="row">
          <span>{{ lot.expiresOn }}</span>
          <span class="muted">× {{ lot.quantity }}</span>
          <RouterLink :to="`/food/products/${lot.productId}`">{{ t('app.details') }}</RouterLink>
        </div>
      </section>
      <section class="card stack">
        <div class="row">
          <strong class="flex-1">{{ t('app.lowStock') }}</strong>
          <span class="badge">{{ inbox.lowStock.length }}</span>
        </div>
        <button class="primary" type="button" @click="addShortages">
          {{ t('app.addShortages') }}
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
        <RouterLink class="card" to="/scan">{{ t('app.scan') }}</RouterLink>
        <RouterLink class="card" to="/shopping">{{ t('app.shopping') }}</RouterLink>
        <RouterLink class="card" to="/map">{{ t('app.map') }}</RouterLink>
      </div>
    </template>
  </div>
</template>

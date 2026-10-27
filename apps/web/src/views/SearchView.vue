<script setup lang="ts">
import { ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const { t } = useI18n();
const q = ref('');
const result = ref<any>(null);
let timer: number | undefined;

watch(q, (value) => {
  window.clearTimeout(timer);
  if (!value.trim()) {
    result.value = null;
    return;
  }
  timer = window.setTimeout(async () => {
    result.value = await api(`/search?q=${encodeURIComponent(value.trim())}`);
  }, 200);
});
</script>

<template>
  <div class="stack">
    <h2>{{ t('app.search') }}</h2>
    <input v-model="q" autofocus :placeholder="t('app.search')" />
    <template v-if="result">
      <section v-if="result.food?.length" class="card stack">
        <strong>{{ t('app.food') }}</strong>
        <RouterLink v-for="p in result.food" :key="p.id" :to="`/food/products/${p.id}`">
          {{ p.name }}
        </RouterLink>
      </section>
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
      <div
        v-if="!result.food?.length && !result.items?.length && !result.places?.length"
        class="muted"
      >
        {{ t('app.empty') }}
      </div>
    </template>
  </div>
</template>

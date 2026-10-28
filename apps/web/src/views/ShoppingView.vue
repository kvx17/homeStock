<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const { t } = useI18n();
const items = ref<any[]>([]);
const markets = ref<any[]>([]);
const label = ref('');
const marketId = ref('');

const grouped = computed(() => {
  const map = new Map<string, any[]>();
  for (const item of items.value) {
    const key = item.marketId || '_none';
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }
  return [...map.entries()];
});

function marketName(id: string) {
  if (id === '_none') return '—';
  return markets.value.find((m) => m.id === id)?.name ?? id;
}

async function load() {
  items.value = await api('/shopping');
  markets.value = await api('/markets');
}
onMounted(load);

async function add() {
  await api('/shopping', {
    method: 'POST',
    json: { label: label.value, marketId: marketId.value || undefined },
  });
  label.value = '';
  await load();
}

async function toggle(item: any) {
  await api(`/shopping/${item.id}/${item.checkedAt ? 'uncheck' : 'check'}`, { method: 'POST' });
  await load();
}

async function bought(item: any) {
  await api(`/shopping/${item.id}/bought`, { method: 'POST', json: {} });
  await load();
}

async function remove(item: any) {
  await api(`/shopping/${item.id}`, { method: 'DELETE' });
  await load();
}
</script>

<template>
  <div class="stack">
    <h2 class="page-title">{{ t('app.shopping') }}</h2>
    <div class="shopping-layout">
      <form class="card stack" @submit.prevent="add">
        <label>
          {{ t('app.name') }}
          <input v-model="label" :placeholder="t('app.name')" required />
        </label>
        <label>
          {{ t('app.market') }}
          <select v-model="marketId">
            <option value="">{{ t('app.market') }}</option>
            <option v-for="m in markets" :key="m.id" :value="m.id">{{ m.name }}</option>
          </select>
        </label>
        <button class="primary" type="submit">{{ t('app.add') }}</button>
      </form>

      <div class="stack">
        <section v-for="[mid, list] in grouped" :key="mid" class="card stack">
          <strong>{{ t('app.byMarket') }}: {{ marketName(mid) }}</strong>
          <div v-for="item in list" :key="item.id" class="row">
            <input
              type="checkbox"
              :checked="!!item.checkedAt"
              :aria-label="t('app.checked')"
              @change="toggle(item)"
            />
            <span
              class="flex-1"
              :style="{ textDecoration: item.checkedAt ? 'line-through' : 'none' }"
            >
              {{ item.label || item.productId }} × {{ item.quantity }}
            </span>
            <button type="button" @click="bought(item)">{{ t('app.bought') }}</button>
            <button class="danger" type="button" @click="remove(item)">{{ t('app.delete') }}</button>
          </div>
        </section>
        <div v-if="!items.length" class="muted">{{ t('app.empty') }}</div>
      </div>
    </div>
  </div>
</template>

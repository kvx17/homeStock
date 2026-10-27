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
    <h2>{{ t('app.shopping') }}</h2>
    <form class="card row" @submit.prevent="add">
      <input v-model="label" :placeholder="t('app.name')" required style="flex:1" />
      <select v-model="marketId" style="max-width:160px">
        <option value="">{{ t('app.market') }}</option>
        <option v-for="m in markets" :key="m.id" :value="m.id">{{ m.name }}</option>
      </select>
      <button class="primary" type="submit">{{ t('app.add') }}</button>
    </form>

    <section v-for="[mid, list] in grouped" :key="mid" class="card stack">
      <strong>{{ t('app.byMarket') }}: {{ marketName(mid) }}</strong>
      <div v-for="item in list" :key="item.id" class="row">
        <input type="checkbox" :checked="!!item.checkedAt" @change="toggle(item)" />
        <span :style="{ textDecoration: item.checkedAt ? 'line-through' : 'none', flex: 1 }">
          {{ item.label || item.productId }} × {{ item.quantity }}
        </span>
        <button @click="bought(item)">{{ t('app.bought') }}</button>
        <button class="danger" @click="remove(item)">{{ t('app.delete') }}</button>
      </div>
    </section>
    <div v-if="!items.length" class="muted">{{ t('app.empty') }}</div>
  </div>
</template>

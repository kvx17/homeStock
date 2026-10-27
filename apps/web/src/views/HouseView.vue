<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const { t } = useI18n();
const rooms = ref<any[]>([]);
const name = ref('');

async function load() {
  rooms.value = await api('/rooms');
}
onMounted(load);

async function createRoom() {
  await api('/rooms', { method: 'POST', json: { name: name.value } });
  name.value = '';
  await load();
}
</script>

<template>
  <div class="stack">
    <div class="row">
      <h2 style="flex:1;margin:0">{{ t('app.house') }}</h2>
      <RouterLink to="/map">{{ t('app.map') }}</RouterLink>
      <RouterLink to="/labels">{{ t('app.printLabels') }}</RouterLink>
    </div>
    <form class="card row" @submit.prevent="createRoom">
      <input v-model="name" :placeholder="t('app.createRoom')" required style="flex:1" />
      <button class="primary" type="submit">{{ t('app.add') }}</button>
    </form>
    <RouterLink v-for="r in rooms" :key="r.id" class="card" :to="`/house/rooms/${r.id}`">
      {{ r.name }}
    </RouterLink>
    <div v-if="!rooms.length" class="muted">{{ t('app.empty') }}</div>
  </div>
</template>

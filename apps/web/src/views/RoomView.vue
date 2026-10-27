<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const route = useRoute();
const { t } = useI18n();
const containers = ref<any[]>([]);
const name = ref('');
const kind = ref('shelf');

async function load() {
  containers.value = await api(`/containers?roomId=${route.params.roomId}`);
}
onMounted(load);

async function create() {
  await api('/containers', {
    method: 'POST',
    json: { name: name.value, kind: kind.value, roomId: route.params.roomId },
  });
  name.value = '';
  await load();
}
</script>

<template>
  <div class="stack">
    <RouterLink to="/house">← {{ t('app.rooms') }}</RouterLink>
    <h2>{{ t('app.containers') }}</h2>
    <form class="card row" @submit.prevent="create">
      <input v-model="name" required style="flex:1" :placeholder="t('app.createContainer')" />
      <select v-model="kind" style="max-width:140px">
        <option>wardrobe</option>
        <option>drawer</option>
        <option>box</option>
        <option>shelf</option>
        <option>compartment</option>
        <option>pantry</option>
        <option>other</option>
      </select>
      <button class="primary" type="submit">{{ t('app.add') }}</button>
    </form>
    <RouterLink
      v-for="c in containers"
      :key="c.id"
      class="card row"
      :to="`/house/containers/${c.id}`"
    >
      <span style="flex:1">{{ c.name }}</span>
      <span class="muted">{{ c.kind }}</span>
    </RouterLink>
  </div>
</template>

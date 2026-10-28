<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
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
watch(() => route.params.roomId, load);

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
    <RouterLink class="handheld-only" to="/house">← {{ t('app.rooms') }}</RouterLink>
    <h2 class="page-title">{{ t('app.containers') }}</h2>
    <form class="card stack" @submit.prevent="create">
      <label>
        {{ t('app.createContainer') }}
        <input v-model="name" required :placeholder="t('app.name')" />
      </label>
      <label>
        {{ t('app.kind') }}
        <select v-model="kind">
          <option>wardrobe</option>
          <option>drawer</option>
          <option>box</option>
          <option>shelf</option>
          <option>compartment</option>
          <option>pantry</option>
          <option>other</option>
        </select>
      </label>
      <button class="primary" type="submit">{{ t('app.add') }}</button>
    </form>
    <RouterLink
      v-for="c in containers"
      :key="c.id"
      class="card row"
      :to="`/house/containers/${c.id}`"
    >
      <span class="flex-1">{{ c.name }}</span>
      <span class="muted">{{ c.kind }}</span>
    </RouterLink>
    <div v-if="!containers.length" class="muted">{{ t('app.empty') }}</div>
  </div>
</template>

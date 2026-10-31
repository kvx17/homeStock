<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const route = useRoute();
const { t } = useI18n();
const containers = ref<any[]>([]);
const room = ref<any>(null);
const name = ref('');
const kind = ref('shelf');
const showCreate = ref(false);

const kinds = ['wardrobe', 'drawer', 'box', 'shelf', 'compartment', 'pantry', 'other'] as const;

async function load() {
  containers.value = await api(`/containers?roomId=${route.params.roomId}`);
  try {
    const rooms = await api<any[]>('/rooms');
    room.value = rooms.find((r) => r.id === route.params.roomId) ?? null;
  } catch {
    room.value = null;
  }
}
onMounted(load);
watch(() => route.params.roomId, load);

async function create() {
  await api('/containers', {
    method: 'POST',
    json: { name: name.value, kind: kind.value, roomId: route.params.roomId },
  });
  name.value = '';
  showCreate.value = false;
  await load();
}

function kindLabel(k: string) {
  const key = `app.kinds.${k}`;
  const label = t(key);
  return label === key ? k : label;
}
</script>

<template>
  <div class="stack room-detail">
    <RouterLink class="handheld-only" to="/house">← {{ t('app.rooms') }}</RouterLink>
    <div class="pane-toolbar">
      <h2 class="page-title">{{ room?.name || t('app.containers') }}</h2>
      <button class="primary" type="button" @click="showCreate = true">
        {{ t('app.createContainer') }}
      </button>
    </div>
    <RouterLink
      v-for="c in containers"
      :key="c.id"
      class="card row"
      :to="`/house/containers/${c.id}`"
    >
      <span class="flex-1">{{ c.name }}</span>
      <span class="muted">{{ kindLabel(c.kind) }}</span>
    </RouterLink>
    <div v-if="!containers.length" class="muted">{{ t('app.empty') }}</div>

    <div v-if="showCreate" class="sheet" @click.self="showCreate = false">
      <form class="panel stack" @submit.prevent="create">
        <h3>{{ t('app.createContainer') }}</h3>
        <label>
          {{ t('app.name') }}
          <input v-model="name" required :placeholder="t('app.name')" />
        </label>
        <label>
          {{ t('app.kind') }}
          <select v-model="kind">
            <option v-for="k in kinds" :key="k" :value="k">{{ kindLabel(k) }}</option>
          </select>
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.add') }}</button>
          <button type="button" @click="showCreate = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

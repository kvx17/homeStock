<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const { t } = useI18n();
const route = useRoute();
const rooms = ref<any[]>([]);
const name = ref('');

const hasChild = computed(() =>
  ['room', 'container', 'item'].includes(String(route.name)),
);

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
  <div class="split-pane" :class="{ 'has-child': hasChild }">
    <div class="pane-list stack">
      <div class="row">
        <h2 class="page-title">{{ t('app.house') }}</h2>
        <RouterLink to="/map">{{ t('app.map') }}</RouterLink>
        <RouterLink to="/labels">{{ t('app.printLabels') }}</RouterLink>
      </div>
      <form class="card stack" @submit.prevent="createRoom">
        <label>
          {{ t('app.createRoom') }}
          <div class="row">
            <input v-model="name" class="flex-1" :placeholder="t('app.name')" required />
            <button class="primary" type="submit">{{ t('app.add') }}</button>
          </div>
        </label>
      </form>
      <RouterLink
        v-for="r in rooms"
        :key="r.id"
        class="card"
        :to="`/house/rooms/${r.id}`"
      >
        {{ r.name }}
      </RouterLink>
      <div v-if="!rooms.length" class="muted">{{ t('app.empty') }}</div>
    </div>

    <div class="pane-detail">
      <RouterView />
    </div>
  </div>
</template>

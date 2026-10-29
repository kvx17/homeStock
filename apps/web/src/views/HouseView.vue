<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const { t } = useI18n();
const route = useRoute();
const rooms = ref<any[]>([]);
const name = ref('');
const showCreate = ref(false);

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
  showCreate.value = false;
  await load();
}
</script>

<template>
  <div class="split-pane" :class="{ 'has-child': hasChild }">
    <div class="pane-list stack">
      <div class="row">
        <h2 class="page-title page-heading-hidden">{{ t('app.house') }}</h2>
        <button class="primary" type="button" @click="showCreate = true">
          {{ t('app.createRoom') }}
        </button>
        <RouterLink to="/map">{{ t('app.map') }}</RouterLink>
        <RouterLink to="/labels">{{ t('app.printLabels') }}</RouterLink>
      </div>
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

    <div v-if="showCreate" class="sheet" @click.self="showCreate = false">
      <form class="panel stack" @submit.prevent="createRoom">
        <h3>{{ t('app.createRoom') }}</h3>
        <label>
          {{ t('app.name') }}
          <input v-model="name" :placeholder="t('app.name')" required />
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.add') }}</button>
          <button type="button" @click="showCreate = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

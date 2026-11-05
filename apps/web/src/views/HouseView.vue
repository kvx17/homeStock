<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError, api } from '../api';
import { useAuthStore } from '../stores/auth';
import { useAutofocusOn } from '../composables/useAutofocusOn';

const { t } = useI18n();
const route = useRoute();
const auth = useAuthStore();
const rooms = ref<any[]>([]);
const name = ref('');
const editName = ref('');
const editId = ref('');
const showCreate = ref(false);
const showEdit = ref(false);
const err = ref('');
const createInput = useAutofocusOn(showCreate);
const editInput = useAutofocusOn(showEdit);

const isAdmin = computed(
  () => auth.user?.isSuperAdmin === true || auth.activeHousehold?.role === 'admin',
);

const hasChild = computed(() =>
  ['room', 'container', 'item'].includes(String(route.name)),
);

const activeRoomId = computed(() => {
  const id = route.params.roomId;
  return typeof id === 'string' ? id : '';
});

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

function openEdit(r: { id: string; name: string }, e: Event) {
  e.preventDefault();
  e.stopPropagation();
  editId.value = r.id;
  editName.value = r.name;
  showEdit.value = true;
  err.value = '';
}

async function saveEdit() {
  await api(`/rooms/${editId.value}`, { method: 'PATCH', json: { name: editName.value } });
  showEdit.value = false;
  await load();
}

async function swapRooms(i: number, j: number) {
  const a = rooms.value[i];
  const b = rooms.value[j];
  if (!a || !b) return;
  const aOrder = a.sortOrder ?? i;
  const bOrder = b.sortOrder ?? j;
  await Promise.all([
    api(`/rooms/${a.id}`, { method: 'PATCH', json: { sortOrder: bOrder } }),
    api(`/rooms/${b.id}`, { method: 'PATCH', json: { sortOrder: aOrder } }),
  ]);
  await load();
}

async function deleteRoom(r: { id: string; name: string }, e: Event) {
  e.preventDefault();
  e.stopPropagation();
  if (!window.confirm(t('app.confirmDeleteRoom'))) return;
  err.value = '';
  try {
    await api(`/rooms/${r.id}`, { method: 'DELETE' });
    await load();
  } catch (ex) {
    err.value = ex instanceof ApiError ? ex.message : String(ex);
  }
}
</script>

<template>
  <div class="split-pane" :class="{ 'has-child': hasChild }">
    <div class="pane-list stack">
      <div class="pane-toolbar">
        <h2 class="page-title page-heading-hidden">{{ t('app.house') }}</h2>
        <button class="primary" type="button" @click="showCreate = true">
          {{ t('app.createRoom') }}
        </button>
        <div class="pane-toolbar-links">
          <RouterLink to="/map">{{ t('app.map') }}</RouterLink>
          <RouterLink to="/labels">{{ t('app.printLabels') }}</RouterLink>
        </div>
      </div>
      <p v-if="err" class="error-text">{{ err }}</p>
      <nav class="room-list stack" :aria-label="t('app.rooms')">
        <div v-for="(r, i) in rooms" :key="r.id" class="row" style="gap: 0.35rem; align-items: stretch">
          <RouterLink
            class="card room-link flex-1"
            :class="{ 'is-active': activeRoomId === r.id }"
            :to="`/house/rooms/${r.id}`"
          >
            {{ r.name }}
          </RouterLink>
          <button type="button" :disabled="i === 0" :title="t('app.moveUp')" @click="swapRooms(i, i - 1)">
            ↑
          </button>
          <button
            type="button"
            :disabled="i === rooms.length - 1"
            :title="t('app.moveDown')"
            @click="swapRooms(i, i + 1)"
          >
            ↓
          </button>
          <button type="button" :title="t('app.edit')" @click="openEdit(r, $event)">✎</button>
          <button
            v-if="isAdmin"
            class="danger"
            type="button"
            :title="t('app.delete')"
            @click="deleteRoom(r, $event)"
          >
            ×
          </button>
        </div>
        <div v-if="!rooms.length" class="muted">{{ t('app.empty') }}</div>
      </nav>
    </div>

    <div class="pane-detail">
      <RouterView />
    </div>

    <div v-if="showCreate" class="sheet" @click.self="showCreate = false">
      <form class="panel stack" @submit.prevent="createRoom">
        <h3>{{ t('app.createRoom') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="createInput" v-model="name" :placeholder="t('app.name')" required />
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.add') }}</button>
          <button type="button" @click="showCreate = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>

    <div v-if="showEdit" class="sheet" @click.self="showEdit = false">
      <form class="panel stack" @submit.prevent="saveEdit">
        <h3>{{ t('app.edit') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="editInput" v-model="editName" :placeholder="t('app.name')" required />
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.save') }}</button>
          <button type="button" @click="showEdit = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

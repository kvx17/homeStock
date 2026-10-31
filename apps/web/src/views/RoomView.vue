<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError, api } from '../api';
import { useAuthStore } from '../stores/auth';
import { useAutofocusOn } from '../composables/useAutofocusOn';

const route = useRoute();
const auth = useAuthStore();
const { t } = useI18n();
const containers = ref<any[]>([]);
const room = ref<any>(null);
const name = ref('');
const kind = ref('shelf');
const showCreate = ref(false);
const showEdit = ref(false);
const editName = ref('');
const editKind = ref('shelf');
const editId = ref('');
const err = ref('');
const createInput = useAutofocusOn(showCreate);
const editInput = useAutofocusOn(showEdit);

const kinds = ['wardrobe', 'drawer', 'box', 'shelf', 'compartment', 'pantry', 'other'] as const;

const isAdmin = computed(
  () => auth.user?.isSuperAdmin === true || auth.activeHousehold?.role === 'admin',
);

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

function openEdit(c: { id: string; name: string; kind: string }) {
  editId.value = c.id;
  editName.value = c.name;
  editKind.value = c.kind;
  showEdit.value = true;
}

async function saveEdit() {
  await api(`/containers/${editId.value}`, {
    method: 'PATCH',
    json: { name: editName.value, kind: editKind.value },
  });
  showEdit.value = false;
  await load();
}

async function swapContainers(i: number, j: number) {
  const a = containers.value[i];
  const b = containers.value[j];
  if (!a || !b) return;
  const aOrder = a.sortOrder ?? i;
  const bOrder = b.sortOrder ?? j;
  await Promise.all([
    api(`/containers/${a.id}`, { method: 'PATCH', json: { sortOrder: bOrder } }),
    api(`/containers/${b.id}`, { method: 'PATCH', json: { sortOrder: aOrder } }),
  ]);
  await load();
}

async function deleteContainer(c: { id: string }) {
  if (!window.confirm(t('app.confirmDeleteContainer'))) return;
  err.value = '';
  try {
    await api(`/containers/${c.id}`, { method: 'DELETE' });
    await load();
  } catch (ex) {
    err.value = ex instanceof ApiError ? ex.message : String(ex);
  }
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
    <p v-if="err" class="error-text">{{ err }}</p>
    <div v-for="(c, i) in containers" :key="c.id" class="card row" style="gap: 0.35rem">
      <RouterLink class="flex-1 row" :to="`/house/containers/${c.id}`" style="text-decoration: none; color: inherit">
        <span class="flex-1">{{ c.name }}</span>
        <span class="muted">{{ kindLabel(c.kind) }}</span>
      </RouterLink>
      <button type="button" :disabled="i === 0" @click="swapContainers(i, i - 1)">↑</button>
      <button type="button" :disabled="i === containers.length - 1" @click="swapContainers(i, i + 1)">
        ↓
      </button>
      <button type="button" @click="openEdit(c)">✎</button>
      <button v-if="isAdmin" class="danger" type="button" @click="deleteContainer(c)">×</button>
    </div>
    <div v-if="!containers.length" class="muted">{{ t('app.empty') }}</div>

    <div v-if="showCreate" class="sheet" @click.self="showCreate = false">
      <form class="panel stack" @submit.prevent="create">
        <h3>{{ t('app.createContainer') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="createInput" v-model="name" required :placeholder="t('app.name')" />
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

    <div v-if="showEdit" class="sheet" @click.self="showEdit = false">
      <form class="panel stack" @submit.prevent="saveEdit">
        <h3>{{ t('app.edit') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="editInput" v-model="editName" required :placeholder="t('app.name')" />
        </label>
        <label>
          {{ t('app.kind') }}
          <select v-model="editKind">
            <option v-for="k in kinds" :key="k" :value="k">{{ kindLabel(k) }}</option>
          </select>
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.save') }}</button>
          <button type="button" @click="showEdit = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>
  </div>
</template>

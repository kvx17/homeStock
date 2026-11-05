<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { MAX_CONTAINER_DEPTH } from '@homestock/shared';
import {
  FlexRender,
  createColumnHelper,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useVueTable,
} from '@tanstack/vue-table';
import { ApiError, api, mediaUrl } from '../api';
import { useAuthStore } from '../stores/auth';
import { useAutofocusOn } from '../composables/useAutofocusOn';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { t } = useI18n();
const container = ref<any>(null);
const breadcrumb = ref<any>(null);
const items = ref<any[]>([]);
const stockLots = ref<any[]>([]);
const fields = ref<any[]>([]);
const children = ref<any[]>([]);
const itemName = ref('');
const childName = ref('');
const childKind = ref('box');
const globalFilter = ref('');
const moveTarget = ref('');
const moveError = ref('');
const rooms = ref<any[]>([]);
const allContainers = ref<any[]>([]);
const showAddChild = ref(false);
const showAddItem = ref(false);
const showMove = ref(false);
const showEdit = ref(false);
const editName = ref('');
const editKind = ref('box');
const err = ref('');
const addChildInput = useAutofocusOn(showAddChild);
const addItemInput = useAutofocusOn(showAddItem);
const editInput = useAutofocusOn(showEdit);

const kinds = ['wardrobe', 'drawer', 'box', 'shelf', 'compartment', 'pantry', 'other'] as const;

const isAdmin = computed(
  () => auth.user?.isSuperAdmin === true || auth.activeHousehold?.role === 'admin',
);

function kindLabel(k: string) {
  const key = `app.kinds.${k}`;
  const label = t(key);
  return label === key ? k : label;
}

function backTo() {
  if (breadcrumb.value?.ancestors?.length) {
    const last = breadcrumb.value.ancestors[breadcrumb.value.ancestors.length - 1];
    return `/house/containers/${last.id}`;
  }
  if (breadcrumb.value?.room?.id) return `/house/rooms/${breadcrumb.value.room.id}`;
  return '/house';
}

/** This container's public code plus every descendant's code for batch print. */
const labelsHref = computed(() => {
  if (!container.value) return '/labels';
  const selfId = container.value.id;
  const codes: string[] = [];
  if (container.value.publicCode) codes.push(container.value.publicCode);
  for (const c of allContainers.value) {
    if (!c.publicCode) continue;
    if ((c.ancestorIds || []).includes(selfId)) codes.push(c.publicCode);
  }
  return codes.length ? `/labels?codes=${codes.join(',')}` : '/labels';
});

function containerPath(c: any): string {
  const byId = new Map(allContainers.value.map((x) => [x.id, x]));
  const roomById = new Map(rooms.value.map((r) => [r.id, r]));
  const parts: string[] = [];
  let roomId = c.roomId;
  if (!roomId && Array.isArray(c.ancestorIds) && c.ancestorIds.length) {
    const root = byId.get(c.ancestorIds[0]);
    roomId = root?.roomId;
  }
  if (roomId && roomById.get(roomId)) parts.push(roomById.get(roomId)!.name);
  for (const aid of c.ancestorIds || []) {
    const a = byId.get(aid);
    if (a) parts.push(a.name);
  }
  parts.push(c.name);
  return parts.join(' / ');
}

function subtreeHeight(id: string): number {
  let max = 0;
  const kids = allContainers.value.filter((c) => c.parentId === id);
  for (const k of kids) {
    max = Math.max(max, 1 + subtreeHeight(k.id));
  }
  return max;
}

const moveOptions = computed(() => {
  if (!container.value) return { rooms: [] as any[], containers: [] as any[] };
  const selfId = container.value.id;
  const selfDepth = container.value.depth ?? 0;
  const height = subtreeHeight(selfId);
  const forbidden = new Set<string>([selfId]);
  for (const c of allContainers.value) {
    if ((c.ancestorIds || []).includes(selfId)) forbidden.add(c.id);
  }
  const containers = allContainers.value.filter((c) => {
    if (forbidden.has(c.id)) return false;
    const newDepth = (c.depth ?? 0) + 1 + height;
    return newDepth <= MAX_CONTAINER_DEPTH;
  });
  return { rooms: rooms.value, containers };
});

const columnHelper = createColumnHelper<any>();

const columns = computed(() => {
  const cols = [
    columnHelper.accessor('name', {
      header: t('app.name'),
      cell: (info) => info.getValue(),
    }),
    ...fields.value
      .filter((f) => {
        if (!f.showInTable) return false;
        const mode = f.appliesTo?.mode ?? 'all';
        if (mode === 'all') return true;
        if (mode === 'container') return f.appliesTo?.containerId === container.value?.id;
        // Tag-scoped fields stay on the item form; table shows all-or-container columns.
        return mode !== 'tag';
      })
      .map((f) =>
        columnHelper.accessor((row) => row.attributes?.[f.key], {
          id: f.key,
          header: f.label,
          cell: (info) => {
            const v = info.getValue();
            if (v == null || v === '') return '';
            if (Array.isArray(v)) return v.join(', ');
            return String(v);
          },
        }),
      ),
  ];
  return cols;
});

const table = useVueTable({
  get data() {
    return items.value;
  },
  get columns() {
    return columns.value;
  },
  state: {
    get globalFilter() {
      return globalFilter.value;
    },
  },
  onGlobalFilterChange: (v) => {
    globalFilter.value = String(v ?? '');
  },
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
  getFilteredRowModel: getFilteredRowModel(),
});

async function load() {
  const id = String(route.params.id);
  container.value = await api(`/containers/${id}`);
  breadcrumb.value = await api(`/containers/${id}/breadcrumb`);
  items.value = await api(`/items?containerId=${id}`);
  stockLots.value = await api(`/stock/lots?containerId=${id}`);
  fields.value = await api('/fields');
  children.value = await api(`/containers?parentId=${id}`);
  rooms.value = await api('/rooms');
  allContainers.value = await api('/containers');
}
onMounted(load);
watch(() => route.params.id, load);

async function addItem() {
  const created = await api<any>('/items', {
    method: 'POST',
    json: { containerId: route.params.id, name: itemName.value },
  });
  itemName.value = '';
  showAddItem.value = false;
  await load();
  router.push(`/house/items/${created.id}`);
}

const filteredItemCount = computed(() => table.getRowModel().rows.length);
const canQuickAddFromSearch = computed(
  () => Boolean(globalFilter.value.trim()) && filteredItemCount.value === 0,
);

async function quickAddFromSearch() {
  const name = globalFilter.value.trim();
  if (!name) return;
  const created = await api<any>('/items', {
    method: 'POST',
    json: { containerId: route.params.id, name },
  });
  globalFilter.value = '';
  await load();
  router.push(`/house/items/${created.id}`);
}

async function addChild() {
  await api('/containers', {
    method: 'POST',
    json: { name: childName.value, kind: childKind.value, parentId: route.params.id },
  });
  childName.value = '';
  childKind.value = 'box';
  showAddChild.value = false;
  await load();
}

function openEdit() {
  editName.value = container.value.name;
  editKind.value = container.value.kind;
  showEdit.value = true;
}

async function saveEdit() {
  await api(`/containers/${route.params.id}`, {
    method: 'PATCH',
    json: { name: editName.value, kind: editKind.value },
  });
  showEdit.value = false;
  await load();
}

async function swapChildren(i: number, j: number) {
  const a = children.value[i];
  const b = children.value[j];
  if (!a || !b) return;
  const aOrder = a.sortOrder ?? i;
  const bOrder = b.sortOrder ?? j;
  await Promise.all([
    api(`/containers/${a.id}`, { method: 'PATCH', json: { sortOrder: bOrder } }),
    api(`/containers/${b.id}`, { method: 'PATCH', json: { sortOrder: aOrder } }),
  ]);
  await load();
}

async function deleteContainer() {
  if (!window.confirm(t('app.confirmDeleteContainer'))) return;
  err.value = '';
  try {
    await api(`/containers/${route.params.id}`, { method: 'DELETE' });
    router.replace(backTo());
  } catch (ex) {
    err.value = ex instanceof ApiError ? ex.message : String(ex);
  }
}

async function moveHere() {
  if (!moveTarget.value) return;
  if (!window.confirm(t('app.confirmMove'))) return;
  moveError.value = '';
  const [type, id] = moveTarget.value.split(':');
  try {
    await api(`/containers/${route.params.id}/move`, {
      method: 'POST',
      json: type === 'room' ? { roomId: id } : { parentId: id },
    });
    showMove.value = false;
    await load();
  } catch (ex) {
    moveError.value = ex instanceof ApiError ? ex.message : String(ex);
  }
}
</script>

<template>
  <div v-if="container" class="stack">
    <RouterLink class="handheld-only" :to="backTo()">← {{ t('app.back') }}</RouterLink>
    <div class="muted desktop-only">
      <RouterLink to="/house">{{ t('app.house') }}</RouterLink>
      <template v-if="breadcrumb?.room">
        /
        <RouterLink :to="`/house/rooms/${breadcrumb.room.id}`">{{ breadcrumb.room.name }}</RouterLink>
      </template>
      <template v-for="a in breadcrumb?.ancestors || []" :key="a.id">
        / <RouterLink :to="`/house/containers/${a.id}`">{{ a.name }}</RouterLink>
      </template>
      / {{ container.name }}
    </div>
    <div class="stack" style="gap: 0.35rem">
      <div class="row" style="align-items: flex-start">
        <div class="flex-1 stack" style="gap: 0.15rem; min-width: 0">
          <h2 class="page-title" style="flex: none">{{ container.name }}</h2>
          <span class="muted" style="font-size: 0.9rem">
            {{ kindLabel(container.kind) }} · {{ container.publicCode }}
          </span>
        </div>
        <button type="button" @click="openEdit">{{ t('app.edit') }}</button>
        <button v-if="isAdmin" class="danger" type="button" @click="deleteContainer">
          {{ t('app.delete') }}
        </button>
      </div>
    </div>
    <p v-if="err" class="error-text">{{ err }}</p>
    <div class="row">
      <button type="button" @click="showAddChild = true">{{ t('app.createContainer') }}</button>
      <button class="primary" type="button" @click="showAddItem = true">
        {{ t('app.createItem') }}
      </button>
      <button type="button" @click="showMove = true; moveError = ''">{{ t('app.move') }}</button>
      <RouterLink
        :to="labelsHref"
      >
        {{ t('app.printLabels') }}
      </RouterLink>
    </div>

    <section class="card stack">
      <strong>{{ t('app.stockHere') }}</strong>
      <RouterLink
        v-for="lot in stockLots"
        :key="lot.id"
        class="row"
        :to="`/food/products/${lot.productId}`"
      >
        <span class="flex-1 product-name">{{ lot.productName || t('app.unknownProduct') }}</span>
        <span>× {{ lot.quantity }} {{ lot.unit }}</span>
        <span v-if="lot.expiresOn" class="badge">{{ lot.expiresOn }}</span>
      </RouterLink>
      <div v-if="!stockLots.length" class="muted">{{ t('app.empty') }}</div>
    </section>

    <section class="card stack">
      <strong>{{ t('app.containers') }}</strong>
      <div v-for="(c, i) in children" :key="c.id" class="row" style="gap: 0.35rem">
        <RouterLink class="flex-1 row" :to="`/house/containers/${c.id}`">
          {{ c.name }} <span class="muted">{{ kindLabel(c.kind) }}</span>
        </RouterLink>
        <button type="button" :disabled="i === 0" @click="swapChildren(i, i - 1)">↑</button>
        <button type="button" :disabled="i === children.length - 1" @click="swapChildren(i, i + 1)">
          ↓
        </button>
      </div>
      <div v-if="!children.length" class="muted">{{ t('app.empty') }}</div>
    </section>

    <section class="card stack">
      <div class="row">
        <strong class="flex-1">{{ t('app.items') }}</strong>
        <input
          v-model="globalFilter"
          class="flex-1"
          :placeholder="t('app.search')"
          style="max-width: 200px"
        />
        <button
          v-if="canQuickAddFromSearch"
          class="primary"
          type="button"
          :aria-label="t('app.createItem')"
          :title="t('app.quickAddItem', { name: globalFilter.trim() })"
          @click="quickAddFromSearch"
        >
          +
        </button>
      </div>
      <div class="table-wrap">
        <table class="data">
          <thead>
            <tr v-for="headerGroup in table.getHeaderGroups()" :key="headerGroup.id">
              <th
                v-for="header in headerGroup.headers"
                :key="header.id"
                @click="header.column.getToggleSortingHandler()?.($event)"
              >
                <FlexRender
                  v-if="!header.isPlaceholder"
                  :render="header.column.columnDef.header"
                  :props="header.getContext()"
                />
                <span v-if="header.column.getIsSorted() === 'asc'"> ↑</span>
                <span v-else-if="header.column.getIsSorted() === 'desc'"> ↓</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in table.getRowModel().rows"
              :key="row.id"
              style="cursor: pointer"
              @click="router.push(`/house/items/${row.original.id}`)"
            >
              <td
                v-for="cell in row.getVisibleCells()"
                :key="cell.id"
                :data-label="String(cell.column.columnDef.header ?? '')"
              >
                <img
                  v-if="cell.column.id === 'name' && row.original.coverMediaId"
                  class="thumb"
                  :src="mediaUrl(row.original.coverMediaId)"
                  alt=""
                  style="vertical-align: middle; margin-right: 0.4rem"
                />
                <FlexRender :render="cell.column.columnDef.cell" :props="cell.getContext()" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!items.length && !globalFilter.trim()" class="muted">{{ t('app.empty') }}</div>
      <div v-else-if="canQuickAddFromSearch" class="muted">
        {{ t('app.noMatches') }} — {{ t('app.quickAddHint') }}
      </div>
    </section>

    <div v-if="showAddChild" class="sheet" @click.self="showAddChild = false">
      <form class="panel stack" @submit.prevent="addChild">
        <h3>{{ t('app.createContainer') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="addChildInput" v-model="childName" required :placeholder="t('app.name')" />
        </label>
        <label>
          {{ t('app.kind') }}
          <select v-model="childKind">
            <option v-for="k in kinds" :key="k" :value="k">{{ kindLabel(k) }}</option>
          </select>
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.add') }}</button>
          <button type="button" @click="showAddChild = false">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>

    <div v-if="showAddItem" class="sheet" @click.self="showAddItem = false">
      <form class="panel stack" @submit.prevent="addItem">
        <h3>{{ t('app.createItem') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="addItemInput" v-model="itemName" required :placeholder="t('app.name')" />
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.add') }}</button>
          <button type="button" @click="showAddItem = false">{{ t('app.cancel') }}</button>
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

    <div v-if="showMove" class="sheet" @click.self="showMove = false">
      <div class="panel stack">
        <h3>{{ t('app.move') }}</h3>
        <p v-if="moveError" class="error-text">{{ moveError }}</p>
        <select v-model="moveTarget">
          <option value="">—</option>
          <option v-for="r in moveOptions.rooms" :key="r.id" :value="`room:${r.id}`">
            {{ t('app.rooms') }}: {{ r.name }}
          </option>
          <option
            v-for="c in moveOptions.containers"
            :key="c.id"
            :value="`container:${c.id}`"
          >
            {{ containerPath(c) }}
          </option>
        </select>
        <div class="sheet-actions">
          <button class="primary" type="button" @click="moveHere">{{ t('app.move') }}</button>
          <button type="button" @click="showMove = false">{{ t('app.cancel') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

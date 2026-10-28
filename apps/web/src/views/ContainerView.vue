<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, RouterLink, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import {
  FlexRender,
  createColumnHelper,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useVueTable,
} from '@tanstack/vue-table';
import { api, mediaUrl } from '../api';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const container = ref<any>(null);
const breadcrumb = ref<any>(null);
const items = ref<any[]>([]);
const fields = ref<any[]>([]);
const children = ref<any[]>([]);
const itemName = ref('');
const childName = ref('');
const globalFilter = ref('');
const moveTarget = ref('');
const rooms = ref<any[]>([]);
const allContainers = ref<any[]>([]);

const columnHelper = createColumnHelper<any>();

const columns = computed(() => {
  const cols = [
    columnHelper.accessor('name', {
      header: t('app.name'),
      cell: (info) => info.getValue(),
    }),
    ...fields.value
      .filter((f) => f.showInTable)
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
  await load();
  router.push(`/house/items/${created.id}`);
}

async function addChild() {
  await api('/containers', {
    method: 'POST',
    json: { name: childName.value, kind: 'box', parentId: route.params.id },
  });
  childName.value = '';
  await load();
}

async function moveHere() {
  if (!moveTarget.value) return;
  const [type, id] = moveTarget.value.split(':');
  await api(`/containers/${route.params.id}/move`, {
    method: 'POST',
    json: type === 'room' ? { roomId: id } : { parentId: id },
  });
  await load();
}
</script>

<template>
  <div v-if="container" class="stack">
    <div class="muted">
      <RouterLink to="/house">{{ t('app.house') }}</RouterLink>
      <template v-if="breadcrumb?.room"> / {{ breadcrumb.room.name }}</template>
      <template v-for="a in breadcrumb?.ancestors || []" :key="a.id">
        / <RouterLink :to="`/house/containers/${a.id}`">{{ a.name }}</RouterLink>
      </template>
      / {{ container.name }}
    </div>
    <div class="row">
      <h2 class="page-title">{{ container.name }}</h2>
      <span class="muted">{{ container.kind }} · {{ container.publicCode }}</span>
    </div>

    <section class="card stack">
      <strong>{{ t('app.containers') }}</strong>
      <form class="stack" @submit.prevent="addChild">
        <label>
          {{ t('app.createContainer') }}
          <div class="row">
            <input v-model="childName" class="flex-1" required :placeholder="t('app.name')" />
            <button class="primary" type="submit">{{ t('app.add') }}</button>
          </div>
        </label>
      </form>
      <RouterLink v-for="c in children" :key="c.id" class="row" :to="`/house/containers/${c.id}`">
        {{ c.name }} <span class="muted">{{ c.kind }}</span>
      </RouterLink>
    </section>

    <section class="card stack">
      <div class="row">
        <strong class="flex-1">{{ t('app.items') }}</strong>
        <input v-model="globalFilter" :placeholder="t('app.search')" style="max-width:200px" />
      </div>
      <form class="stack" @submit.prevent="addItem">
        <label>
          {{ t('app.createItem') }}
          <div class="row">
            <input v-model="itemName" class="flex-1" required :placeholder="t('app.name')" />
            <button class="primary" type="submit">{{ t('app.add') }}</button>
          </div>
        </label>
      </form>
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
              style="cursor:pointer"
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
                  style="vertical-align:middle;margin-right:0.4rem"
                />
                <FlexRender :render="cell.column.columnDef.cell" :props="cell.getContext()" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="!items.length" class="muted">{{ t('app.empty') }}</div>
    </section>

    <section class="card stack">
      <strong>{{ t('app.move') }}</strong>
      <div class="row">
        <select v-model="moveTarget" class="flex-1">
          <option value="">—</option>
          <option v-for="r in rooms" :key="r.id" :value="`room:${r.id}`">
            {{ t('app.rooms') }}: {{ r.name }}
          </option>
          <option
            v-for="c in allContainers.filter((x) => x.id !== container.id)"
            :key="c.id"
            :value="`container:${c.id}`"
          >
            {{ c.name }}
          </option>
        </select>
        <button type="button" @click="moveHere">{{ t('app.move') }}</button>
      </div>
    </section>
  </div>
</template>

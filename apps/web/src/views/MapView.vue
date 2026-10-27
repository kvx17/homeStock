<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import cytoscape from 'cytoscape';
// @ts-expect-error no types
import coseBilkent from 'cytoscape-cose-bilkent';
import { api } from '../api';

cytoscape.use(coseBilkent);

const { t } = useI18n();
const router = useRouter();
const el = ref<HTMLElement | null>(null);
const filter = ref<'all' | 'food' | 'expiring'>('all');
let cy: cytoscape.Core | null = null;

async function render() {
  const data = await api<any>('/graph');
  const elements: cytoscape.ElementDefinition[] = [];
  for (const room of data.rooms) {
    elements.push({
      data: { id: `room:${room.id}`, label: room.name, type: 'room' },
    });
  }
  for (const c of data.containers) {
    const parent = c.parentId
      ? `c:${c.parentId}`
      : c.roomId
        ? `room:${c.roomId}`
        : undefined;
    elements.push({
      data: {
        id: `c:${c.id}`,
        label: c.name,
        type: 'container',
        parent,
        href: `/house/containers/${c.id}`,
      },
    });
  }
  if (filter.value !== 'food') {
    for (const item of data.items) {
      elements.push({
        data: {
          id: `i:${item.id}`,
          label: item.name,
          type: 'item',
          parent: `c:${item.containerId}`,
          href: `/house/items/${item.id}`,
        },
      });
    }
  }
  for (const lot of data.lots) {
    if (filter.value === 'expiring' && !lot.expiresOn) continue;
    const name = data.productNames[lot.productId] || lot.productId;
    elements.push({
      data: {
        id: `lot:${lot.id}`,
        label: name,
        type: 'food',
        parent: lot.containerId ? `c:${lot.containerId}` : undefined,
        href: `/food/products/${lot.productId}`,
      },
    });
  }

  if (cy) cy.destroy();
  cy = cytoscape({
    container: el.value!,
    elements,
    style: [
      {
        selector: 'node',
        style: {
          label: 'data(label)',
          'font-size': 10,
          'text-wrap': 'wrap',
          'text-max-width': 80,
          'background-color': '#0d9488',
          color: '#0f172a',
          'text-valign': 'center',
        },
      },
      {
        selector: 'node[type="room"]',
        style: { 'background-color': '#334155', color: '#fff', shape: 'round-rectangle' },
      },
      {
        selector: 'node[type="container"]',
        style: { 'background-color': '#0ea5e9' },
      },
      {
        selector: 'node[type="item"]',
        style: { 'background-color': '#a78bfa', width: 18, height: 18 },
      },
      {
        selector: 'node[type="food"]',
        style: { 'background-color': '#f59e0b', width: 18, height: 18 },
      },
      {
        selector: ':parent',
        style: {
          'background-opacity': 0.12,
          'border-width': 1,
          'border-color': '#94a3b8',
          label: 'data(label)',
          'text-valign': 'top',
        },
      },
    ],
    layout: { name: 'cose-bilkent', animate: false, idealEdgeLength: 60 },
  });
  cy.on('tap', 'node', (evt) => {
    const href = evt.target.data('href');
    if (href) router.push(href);
  });
}

onMounted(render);
onBeforeUnmount(() => cy?.destroy());
</script>

<template>
  <div class="stack">
    <div class="row">
      <h2 style="flex:1;margin:0">{{ t('app.map') }}</h2>
      <select v-model="filter" @change="render">
        <option value="all">all</option>
        <option value="food">food</option>
        <option value="expiring">expiring</option>
      </select>
    </div>
    <div id="cy" ref="el" />
  </div>
</template>

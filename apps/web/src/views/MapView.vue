<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import cytoscape from 'cytoscape';
import coseBilkent from 'cytoscape-cose-bilkent';
import { api } from '../api';

cytoscape.use(coseBilkent as any);

const { t } = useI18n();
const router = useRouter();
const el = ref<HTMLElement | null>(null);
const filter = ref<'all' | 'food' | 'expiring'>('all');
let cy: cytoscape.Core | null = null;

function token(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

async function render() {
  const data = await api<any>('/graph');
  const elements: cytoscape.ElementDefinition[] = [];
  for (const room of data.rooms) {
    elements.push({
      data: {
        id: `room:${room.id}`,
        label: room.name,
        type: 'room',
        href: `/house/rooms/${room.id}`,
      },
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

  // Keep all food lots inside one compound "Food & Supplies" section
  // (not scattered as loose nodes when they have no house container).
  const foodLots = data.lots.filter(
    (lot: { expiresOn?: string | null }) =>
      !(filter.value === 'expiring' && !lot.expiresOn),
  );
  if (foodLots.length) {
    elements.push({
      data: {
        id: 'food-supplies',
        label: t('app.mapFood'),
        type: 'food-group',
      },
    });
    for (const lot of foodLots) {
      const name = data.productNames[lot.productId] || lot.productId;
      elements.push({
        data: {
          id: `lot:${lot.id}`,
          label: name,
          type: 'food',
          parent: 'food-supplies',
          href: `/food/products/${lot.productId}`,
        },
      });
    }
  }

  const black = token('--black', '#000000');
  const prussian = token('--prussian', '#14213d');
  const orange = token('--orange', '#fca311');
  const alabaster = token('--alabaster', '#e5e5e5');
  const white = token('--white', '#ffffff');
  const text = token('--text', white);
  const elev = token('--bg-elev', prussian);

  if (cy) cy.destroy();
  cy = cytoscape({
    container: el.value!,
    elements,
    style: [
      {
        selector: 'node',
        style: {
          label: 'data(label)',
          'font-size': '11px',
          'text-wrap': 'wrap',
          'text-max-width': '90px',
          'background-color': orange,
          color: text,
          'text-valign': 'center',
          'text-outline-width': 2,
          'text-outline-color': elev,
        },
      },
      {
        selector: 'node[type="room"]',
        style: {
          'background-color': prussian,
          color: white,
          shape: 'round-rectangle',
          width: '48px',
          height: '36px',
        },
      },
      {
        selector: 'node[type="container"]',
        style: {
          'background-color': orange,
          'background-opacity': 0.85,
          color: black,
          shape: 'round-rectangle',
        },
      },
      {
        selector: 'node[type="item"]',
        style: {
          'background-color': alabaster,
          width: '28px',
          height: '28px',
          shape: 'ellipse',
        },
      },
      {
        selector: 'node[type="food"]',
        style: {
          'background-color': orange,
          width: '28px',
          height: '28px',
          shape: 'ellipse',
        },
      },
      {
        selector: 'node[type="food-group"]',
        style: {
          'background-color': orange,
          'background-opacity': 0.12,
          'border-width': 2,
          'border-color': orange,
          color: orange,
          'text-valign': 'top',
          'text-halign': 'center',
          'font-size': '13px',
          'font-weight': 700,
          padding: '24px',
        },
      },
      {
        selector: ':parent',
        style: {
          'background-opacity': 0.14,
          'background-color': prussian,
          'border-width': 1,
          'border-color': alabaster,
          label: 'data(label)',
          'text-valign': 'top',
          color: text,
        },
      },
      {
        selector: ':parent[type="food-group"]',
        style: {
          'background-color': orange,
          'background-opacity': 0.12,
          'border-width': 2,
          'border-color': orange,
          color: orange,
          'font-weight': 700,
        },
      },
    ],
    layout: { name: 'cose-bilkent', idealEdgeLength: 60, nestingFactor: 0.9 } as any,
    userZoomingEnabled: true,
    userPanningEnabled: true,
    boxSelectionEnabled: false,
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
      <h2 class="page-title">{{ t('app.map') }}</h2>
      <label>
        {{ t('app.mapFilter') }}
        <select v-model="filter" @change="render">
          <option value="all">{{ t('app.mapFilterAll') }}</option>
          <option value="food">{{ t('app.mapFood') }}</option>
          <option value="expiring">{{ t('app.expiring') }}</option>
        </select>
      </label>
    </div>
    <div class="legend">
      <span class="legend-item"><span class="legend-swatch room" />{{ t('app.rooms') }}</span>
      <span class="legend-item"><span class="legend-swatch container" />{{ t('app.containers') }}</span>
      <span class="legend-item"><span class="legend-swatch item" />{{ t('app.items') }}</span>
      <span class="legend-item"><span class="legend-swatch food" />{{ t('app.mapFood') }}</span>
    </div>
    <div id="cy" ref="el" />
  </div>
</template>

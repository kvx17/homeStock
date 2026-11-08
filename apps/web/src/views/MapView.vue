<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import cytoscape from 'cytoscape';
import coseBilkent from 'cytoscape-cose-bilkent';
import { foldDiacritics } from '@homestock/shared';
import { api } from '../api';
import { useAuthStore } from '../stores/auth';
import { todayInTimezone, addDaysToDateOnly } from '../utils/dateOnly';

cytoscape.use(coseBilkent as any);

const { t } = useI18n();
const router = useRouter();
const auth = useAuthStore();
const el = ref<HTMLElement | null>(null);
const filter = ref<'all' | 'food' | 'expiring'>('all');
const search = ref('');
let cy: cytoscape.Core | null = null;
let lastData: any = null;
/** Collapsed compound node ids (rooms / containers / food-group). */
const collapsedIds = new Set<string>();

function token(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

type LotRow = {
  id: string;
  productId: string;
  containerId?: string | null;
  expiresOn?: string | null;
  quantity?: number;
  unit?: string;
};

function buildElements(data: any): cytoscape.ElementDefinition[] {
  const elements: cytoscape.ElementDefinition[] = [];
  const containerIds = new Set((data.containers ?? []).map((c: { id: string }) => c.id));
  const tz = auth.activeHousehold?.timezone || 'Europe/Bratislava';
  const today = todayInTimezone(tz);
  const until = addDaysToDateOnly(today, 7);

  const showItems = filter.value === 'all';
  const onlyExpiring = filter.value === 'expiring';

  type Agg = {
    productId: string;
    quantity: number;
    unit: string;
    expiresOn: string | null;
    parent: string;
  };
  const foodAggs = new Map<string, Agg>();
  const keepContainerIds = new Set<string>();
  const keepRoomIds = new Set<string>();
  let hasUnplaced = false;

  const lots: LotRow[] = data.lots ?? [];
  for (const lot of lots) {
    if (onlyExpiring) {
      if (!lot.expiresOn) continue;
      if (lot.expiresOn > until) continue;
    }
    const placed =
      lot.containerId && containerIds.has(lot.containerId)
        ? `c:${lot.containerId}`
        : 'food-supplies';
    if (placed === 'food-supplies') hasUnplaced = true;
    else {
      keepContainerIds.add(lot.containerId!);
    }
    const key = `${placed}|${lot.productId}`;
    const existing = foodAggs.get(key);
    const qty = lot.quantity ?? 0;
    if (!existing) {
      foodAggs.set(key, {
        productId: lot.productId,
        quantity: qty,
        unit: lot.unit || 'piece',
        expiresOn: lot.expiresOn ?? null,
        parent: placed,
      });
    } else {
      existing.quantity += qty;
      if (
        lot.expiresOn &&
        (!existing.expiresOn || lot.expiresOn < existing.expiresOn)
      ) {
        existing.expiresOn = lot.expiresOn;
      }
    }
  }

  // Ancestor chain for kept containers.
  const byId = new Map<string, any>(
    (data.containers ?? []).map((c: any) => [c.id as string, c]),
  );
  for (const id of [...keepContainerIds]) {
    let cur: any = byId.get(id);
    while (cur) {
      keepContainerIds.add(cur.id);
      if (cur.roomId) keepRoomIds.add(cur.roomId);
      for (const aid of cur.ancestorIds || []) keepContainerIds.add(aid);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
  }

  // Food filter: only containers that hold food (+ ancestors). All: everything.
  const foodOnly = filter.value === 'food' || filter.value === 'expiring';

  for (const room of data.rooms ?? []) {
    if (foodOnly && !keepRoomIds.has(room.id)) continue;
    elements.push({
      data: {
        id: `room:${room.id}`,
        label: room.name,
        type: 'room',
        href: `/house/rooms/${room.id}`,
        searchText: foldDiacritics(room.name),
      },
    });
  }

  for (const c of data.containers ?? []) {
    if (foodOnly && !keepContainerIds.has(c.id)) continue;
    const parent = c.parentId
      ? `c:${c.parentId}`
      : c.roomId
        ? `room:${c.roomId}`
        : undefined;
    const childCount =
      (data.items ?? []).filter((i: any) => i.containerId === c.id).length +
      [...foodAggs.values()].filter((a) => a.parent === `c:${c.id}`).length +
      (data.containers ?? []).filter((x: any) => x.parentId === c.id).length;
    elements.push({
      data: {
        id: `c:${c.id}`,
        label: childCount ? `${c.name} · ${childCount}` : c.name,
        type: 'container',
        parent,
        href: `/house/containers/${c.id}`,
        searchText: foldDiacritics(c.name),
      },
    });
  }

  if (showItems) {
    for (const item of data.items ?? []) {
      if (foodOnly) continue;
      elements.push({
        data: {
          id: `i:${item.id}`,
          label: item.name,
          type: 'item',
          parent: `c:${item.containerId}`,
          href: `/house/items/${item.id}`,
          searchText: foldDiacritics(item.name),
        },
      });
    }
  }

  if (foodAggs.size) {
    if (hasUnplaced || [...foodAggs.values()].some((a) => a.parent === 'food-supplies')) {
      elements.push({
        data: {
          id: 'food-supplies',
          label: t('app.mapFood'),
          type: 'food-group',
          searchText: foldDiacritics(t('app.mapFood')),
        },
      });
    }
    for (const [key, agg] of foodAggs) {
      const name = data.productNames[agg.productId] || agg.productId;
      const qtyPart = agg.quantity ? ` ×${agg.quantity}` : '';
      const expPart = agg.expiresOn ? ` · ${agg.expiresOn}` : '';
      elements.push({
        data: {
          id: `food:${key}`,
          label: `${name}${qtyPart}${expPart}`,
          type: 'food',
          parent: agg.parent,
          href: `/food/products/${agg.productId}`,
          searchText: foldDiacritics(name),
        },
      });
    }
  }

  // Drop orphan parents that were filtered out.
  const ids = new Set(elements.map((e) => e.data!.id as string));
  for (const e of elements) {
    const parent = e.data?.parent as string | undefined;
    if (parent && !ids.has(parent)) delete e.data!.parent;
  }

  return elements;
}

function applySearch() {
  if (!cy) return;
  const q = foldDiacritics(search.value);
  if (!q) {
    cy.nodes().removeClass('dimmed');
    return;
  }
  const matches = cy.nodes().filter((n) => {
    const text = String(n.data('searchText') || '');
    return text.includes(q);
  });
  const keep = new Set<string>();
  matches.forEach((n) => {
    keep.add(n.id());
    n.ancestors().forEach((a) => {
      keep.add(a.id());
    });
  });
  cy.nodes().forEach((n) => {
    if (keep.has(n.id())) n.removeClass('dimmed');
    else n.addClass('dimmed');
  });
  if (matches.length) {
    cy.fit(matches.union(matches.ancestors()), 40);
  }
}

async function render() {
  if (!lastData) {
    lastData = await api<any>('/graph');
  }
  const data = lastData;
  const elements = buildElements(data);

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
          'background-opacity': 0.14,
          color: white,
          shape: 'round-rectangle',
          'text-valign': 'top',
          'text-halign': 'center',
          'font-size': '13px',
          'font-weight': 700,
          padding: '40px',
          'border-width': 1,
          'border-color': alabaster,
        },
      },
      {
        selector: 'node[type="container"]',
        style: {
          'background-color': orange,
          'background-opacity': 0.18,
          color: text,
          shape: 'round-rectangle',
          'text-valign': 'top',
          'text-halign': 'center',
          'font-size': '12px',
          'font-weight': 600,
          padding: '32px',
          'border-width': 1,
          'border-color': orange,
        },
      },
      {
        selector: 'node[type="item"]',
        style: {
          'background-color': alabaster,
          width: '22px',
          height: '22px',
          shape: 'ellipse',
          'text-valign': 'bottom',
          'text-margin-y': 4,
          'min-zoomed-font-size': 10,
          'font-size': '10px',
        },
      },
      {
        selector: 'node[type="food"]',
        style: {
          'background-color': orange,
          width: '22px',
          height: '22px',
          shape: 'ellipse',
          'text-valign': 'bottom',
          'text-margin-y': 4,
          'min-zoomed-font-size': 10,
          'font-size': '10px',
          color: black,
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
          padding: '36px',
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
          padding: '36px',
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
      {
        selector: '.dimmed',
        style: {
          opacity: 0.18,
        },
      },
      {
        selector: '.collapsed',
        style: {
          padding: '18px',
          'font-style': 'italic',
        },
      },
    ],
    layout: {
      name: 'cose-bilkent',
      idealEdgeLength: 140,
      nestingFactor: 0.2,
      nodeRepulsion: 12000,
      gravity: 0.2,
      tile: true,
      padding: 48,
      animate: false,
    } as any,
    userZoomingEnabled: true,
    userPanningEnabled: true,
    boxSelectionEnabled: false,
  });

  function applyCollapseState() {
    if (!cy) return;
    cy.batch(() => {
      cy!.nodes().style('display', 'element');
      cy!.nodes().forEach((n) => {
        const id = n.id();
        const isCompound =
          n.data('type') === 'room' ||
          n.data('type') === 'container' ||
          n.data('type') === 'food-group';
        if (!isCompound) return;
        const base = String(n.data('baseLabel') || n.data('label') || '');
        if (!n.data('baseLabel')) n.data('baseLabel', base.replace(/^▸\s*/, ''));
        if (collapsedIds.has(id)) {
          n.addClass('collapsed');
          n.data('label', `▸ ${n.data('baseLabel')}`);
        } else {
          n.removeClass('collapsed');
          n.data('label', n.data('baseLabel'));
        }
      });
      for (const id of collapsedIds) {
        const n = cy!.getElementById(id);
        if (n.nonempty()) n.descendants().style('display', 'none');
      }
    });
  }

  function relayout() {
    if (!cy) return;
    cy.layout({
      name: 'cose-bilkent',
      idealEdgeLength: 140,
      nestingFactor: 0.2,
      nodeRepulsion: 12000,
      gravity: 0.2,
      tile: true,
      padding: 48,
      animate: false,
    } as any).run();
  }

  applyCollapseState();

  cy.on('tap', 'node', (evt) => {
    const node = evt.target;
    const type = node.data('type');
    const isCompound = type === 'room' || type === 'container' || type === 'food-group';
    // Double-tap a room/container opens it; single tap collapses/expands.
    if (isCompound) {
      if (evt.originalEvent && (evt.originalEvent as MouseEvent).detail === 2) {
        const href = node.data('href');
        if (href) router.push(href);
        return;
      }
      const id = node.id();
      if (collapsedIds.has(id)) collapsedIds.delete(id);
      else collapsedIds.add(id);
      applyCollapseState();
      relayout();
      applySearch();
      return;
    }
    const href = node.data('href');
    if (href) router.push(href);
  });
  applySearch();
}

async function onFilterChange() {
  await render();
}

async function reload() {
  lastData = null;
  await render();
}

onMounted(reload);
onBeforeUnmount(() => cy?.destroy());
</script>

<template>
  <div class="stack">
    <div class="row">
      <h2 class="page-title">{{ t('app.map') }}</h2>
      <label>
        {{ t('app.mapFilter') }}
        <select v-model="filter" @change="onFilterChange">
          <option value="all">{{ t('app.mapFilterAll') }}</option>
          <option value="food">{{ t('app.mapFood') }}</option>
          <option value="expiring">{{ t('app.expiring') }}</option>
        </select>
      </label>
    </div>
    <input
      v-model="search"
      type="search"
      :placeholder="t('app.mapSearch')"
      :aria-label="t('app.mapSearch')"
      @input="applySearch"
    />
    <div class="legend">
      <span class="legend-item"><span class="legend-swatch room" />{{ t('app.rooms') }}</span>
      <span class="legend-item"
        ><span class="legend-swatch container" />{{ t('app.containers') }}</span
      >
      <span class="legend-item"><span class="legend-swatch item" />{{ t('app.items') }}</span>
      <span class="legend-item"><span class="legend-swatch food" />{{ t('app.mapFood') }}</span>
    </div>
    <p class="muted fine">{{ t('app.mapCollapseHint') }}</p>
    <div id="cy" ref="el" />
  </div>
</template>

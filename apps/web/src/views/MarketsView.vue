<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { MARKET_KINDS } from '@homestock/shared';
import { ApiError, api } from '../api';
import { useAuthStore } from '../stores/auth';
import { useToast } from '../composables/useToast';
import { useAutofocusOn } from '../composables/useAutofocusOn';

type Market = {
  id: string;
  name: string;
  kind: string;
  active: boolean;
};

const { t } = useI18n();
const auth = useAuthStore();
const { toast, showOk, showError } = useToast();
const markets = ref<Market[]>([]);
const kinds = ref<string[]>([...MARKET_KINDS]);
const kindLabels = ref<Record<string, string>>({});
const showForm = ref(false);
const editingId = ref<string | null>(null);
const name = ref('');
const kind = ref('supermarket');
const customKind = ref('');
const active = ref(true);
const nameInput = useAutofocusOn(showForm);

const showKindForm = ref(false);
const editingKindKey = ref('');
const kindName = ref('');
const kindNameInput = useAutofocusOn(showKindForm);

const isAdmin = computed(
  () => auth.user?.isSuperAdmin === true || auth.activeHousehold?.role === 'admin',
);

const kindChoices = computed(() => {
  const set = new Set([...MARKET_KINDS, ...kinds.value]);
  return [...set];
});

const usingCustomKind = computed(() => kind.value === '__custom__');

function kindLabel(k: string) {
  if (kindLabels.value[k]) return kindLabels.value[k];
  const key = `app.marketKind.${k}`;
  const label = t(key);
  return label === key ? k : label;
}

async function load() {
  const [m, k] = await Promise.all([
    api<Market[]>('/markets'),
    api<{ kinds: string[]; labels: Record<string, string> } | string[]>('/markets/kinds'),
  ]);
  markets.value = m;
  if (Array.isArray(k)) {
    kinds.value = k.length ? k : [...MARKET_KINDS];
    kindLabels.value = {};
  } else {
    kinds.value = k.kinds?.length ? k.kinds : [...MARKET_KINDS];
    kindLabels.value = k.labels ?? {};
  }
}

onMounted(load);

function openCreate() {
  editingId.value = null;
  name.value = '';
  kind.value = 'supermarket';
  customKind.value = '';
  active.value = true;
  showForm.value = true;
}

function openEdit(m: Market) {
  editingId.value = m.id;
  name.value = m.name;
  const known =
    kindChoices.value.includes(m.kind) ? m.kind : m.kind === 'grocery' ? 'supermarket' : m.kind;
  if (kindChoices.value.includes(known)) {
    kind.value = known;
    customKind.value = '';
  } else {
    kind.value = '__custom__';
    customKind.value = known;
  }
  active.value = m.active !== false;
  showForm.value = true;
}

function closeForm() {
  showForm.value = false;
  editingId.value = null;
}

function openEditKind(k: string) {
  editingKindKey.value = k;
  kindName.value = kindLabel(k);
  showKindForm.value = true;
}

function closeKindForm() {
  showKindForm.value = false;
  editingKindKey.value = '';
  kindName.value = '';
}

async function saveKind() {
  const label = kindName.value.trim();
  if (!label || !editingKindKey.value) return;
  try {
    const res = await api<{ kinds: string[]; labels: Record<string, string> }>('/markets/kinds', {
      method: 'PATCH',
      json: { kind: editingKindKey.value, label },
    });
    kinds.value = res.kinds?.length ? res.kinds : kinds.value;
    kindLabels.value = res.labels ?? {};
    closeKindForm();
    await load();
    showOk(t('app.saved'));
  } catch (e) {
    showError(e instanceof ApiError ? e.message : t('app.saveFailed'));
  }
}

async function save() {
  const resolvedKind =
    kind.value === '__custom__' ? customKind.value.trim().toLowerCase() : kind.value;
  if (!name.value.trim() || !resolvedKind) return;
  try {
    if (editingId.value) {
      await api(`/markets/${editingId.value}`, {
        method: 'PATCH',
        json: { name: name.value.trim(), kind: resolvedKind, active: active.value },
      });
    } else {
      await api('/markets', {
        method: 'POST',
        json: { name: name.value.trim(), kind: resolvedKind, active: active.value },
      });
    }
    closeForm();
    await load();
    showOk(t('app.saved'));
  } catch (e) {
    showError(e instanceof ApiError ? e.message : t('app.saveFailed'));
  }
}

async function remove(m: Market) {
  if (!window.confirm(t('app.confirmDelete'))) return;
  try {
    await api(`/markets/${m.id}`, { method: 'DELETE' });
    await load();
    showOk(t('app.saved'));
  } catch (e) {
    showError(e instanceof ApiError ? e.message : t('app.saveFailed'));
  }
}

const byKind = computed(() => {
  const map = new Map<string, Market[]>();
  for (const m of markets.value) {
    const k = m.kind === 'grocery' ? 'supermarket' : m.kind;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(m);
  }
  // Include empty custom/builtin kinds that have a label but no markets yet.
  for (const k of kinds.value) {
    const key = k === 'grocery' ? 'supermarket' : k;
    if (!map.has(key)) map.set(key, []);
  }
  return [...map.entries()].sort(([a], [b]) => kindLabel(a).localeCompare(kindLabel(b)));
});
</script>

<template>
  <div class="stack">
    <div class="pane-toolbar">
      <h2 class="page-title">{{ t('app.markets') }}</h2>
      <button v-if="isAdmin" class="primary" type="button" @click="openCreate">
        {{ t('app.createMarket') }}
      </button>
    </div>

    <p class="muted fine">{{ t('app.marketsHint') }}</p>

    <section v-for="[k, list] in byKind" :key="k" class="card stack">
      <div class="row">
        <strong class="flex-1">{{ kindLabel(k) }}</strong>
        <button v-if="isAdmin" type="button" @click="openEditKind(k)">
          {{ t('app.editCategory') }}
        </button>
      </div>
      <div v-for="m in list" :key="m.id" class="row">
        <div class="flex-1">
          <div>{{ m.name }}</div>
          <div v-if="!m.active" class="muted fine">{{ t('app.inactive') }}</div>
        </div>
        <template v-if="isAdmin">
          <button type="button" @click="openEdit(m)">{{ t('app.edit') }}</button>
          <button class="danger" type="button" @click="remove(m)">{{ t('app.delete') }}</button>
        </template>
      </div>
      <div v-if="!list.length" class="muted fine">{{ t('app.noMarketsInCategory') }}</div>
    </section>
    <div v-if="!markets.length && !kinds.length" class="muted">{{ t('app.empty') }}</div>

    <div v-if="showForm" class="sheet" @click.self="closeForm">
      <form class="panel stack" @submit.prevent="save">
        <h3>{{ editingId ? t('app.editMarket') : t('app.createMarket') }}</h3>
        <label>
          {{ t('app.name') }}
          <input ref="nameInput" v-model="name" required />
        </label>
        <label>
          {{ t('app.marketCategory') }}
          <select v-model="kind">
            <option v-for="k in kindChoices" :key="k" :value="k">{{ kindLabel(k) }}</option>
            <option value="__custom__">{{ t('app.customCategory') }}</option>
          </select>
        </label>
        <label v-if="usingCustomKind">
          {{ t('app.customCategory') }}
          <input
            v-model="customKind"
            required
            :placeholder="t('app.customCategoryHint')"
            autocapitalize="none"
          />
        </label>
        <label class="row" style="gap: 0.5rem">
          <input v-model="active" type="checkbox" />
          {{ t('app.active') }}
        </label>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.save') }}</button>
          <button type="button" @click="closeForm">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>

    <div v-if="showKindForm" class="sheet" @click.self="closeKindForm">
      <form class="panel stack" @submit.prevent="saveKind">
        <h3>{{ t('app.editCategory') }}</h3>
        <label>
          {{ t('app.marketCategory') }}
          <input ref="kindNameInput" v-model="kindName" required maxlength="40" />
        </label>
        <p class="muted fine">{{ t('app.editCategoryHint') }}</p>
        <div class="sheet-actions">
          <button class="primary" type="submit">{{ t('app.save') }}</button>
          <button type="button" @click="closeKindForm">{{ t('app.cancel') }}</button>
        </div>
      </form>
    </div>

    <div v-if="toast" class="toast" :class="{ 'is-error': toast.tone === 'error' }">
      <span class="flex-1">{{ toast.message }}</span>
    </div>
  </div>
</template>

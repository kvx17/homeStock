<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import QRCode from 'qrcode';
import { api } from '../api';
import { containerLabel } from '../utils/containerLabel';

type LabelSource = {
  code: string;
  label: string;
  kind: 'container' | 'item' | 'manual';
};

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const sources = ref<LabelSource[]>([]);
const selected = ref<Record<string, boolean>>({});
const qrDataUrls = ref<Record<string, string>>({});
const manualCode = ref('');
const loading = ref(false);
const error = ref('');

const queryCodes = computed(() => {
  const single = typeof route.query.code === 'string' ? route.query.code : '';
  if (single) return [single.trim()].filter(Boolean);
  const multi = route.query.codes;
  if (typeof multi === 'string') {
    return multi
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
  }
  if (Array.isArray(multi)) {
    return multi.flatMap((c) => String(c).split(',')).map((c) => c.trim()).filter(Boolean);
  }
  return [] as string[];
});

const codes = computed(() => {
  const fromQuery = queryCodes.value;
  if (fromQuery.length) return fromQuery;
  return Object.entries(selected.value)
    .filter(([, on]) => on)
    .map(([code]) => code);
});

const labelByCode = computed(() => {
  const map = new Map<string, string>();
  for (const s of sources.value) map.set(s.code, s.label);
  return map;
});

async function ensureQr(code: string) {
  if (qrDataUrls.value[code]) return;
  const target = `${location.origin}/s/${code}`;
  const dataUrl = await QRCode.toDataURL(target, {
    width: 160,
    margin: 1,
    errorCorrectionLevel: 'M',
  });
  qrDataUrls.value = { ...qrDataUrls.value, [code]: dataUrl };
}

watch(
  codes,
  (list) => {
    for (const code of list) void ensureQr(code);
  },
  { immediate: true },
);

async function loadSources() {
  loading.value = true;
  error.value = '';
  try {
    const [containers, items, rooms] = await Promise.all([
      api<any[]>('/containers'),
      api<any[]>('/items'),
      api<any[]>('/rooms'),
    ]);
    const list: LabelSource[] = [];
    const byId = new Map((containers ?? []).map((c) => [c.id, c]));
    for (const c of containers ?? []) {
      if (c.publicCode) {
        list.push({
          code: c.publicCode,
          label: containerLabel(c, containers ?? [], rooms ?? []),
          kind: 'container',
        });
      }
    }
    for (const i of items ?? []) {
      if (i.publicCode) {
        const parent = i.containerId ? byId.get(i.containerId) : null;
        const place = parent
          ? containerLabel(parent, containers ?? [], rooms ?? [])
          : '';
        list.push({
          code: i.publicCode,
          label: place ? `${i.name || i.publicCode} · ${place}` : i.name || i.publicCode,
          kind: 'item',
        });
      }
    }
    sources.value = list;
    const next: Record<string, boolean> = { ...selected.value };
    for (const code of queryCodes.value) next[code] = true;
    selected.value = next;
  } catch (e) {
    error.value = String(e);
  } finally {
    loading.value = false;
  }
}

onMounted(loadSources);
watch(
  () => [route.query.code, route.query.codes],
  () => {
    for (const code of queryCodes.value) {
      selected.value = { ...selected.value, [code]: true };
    }
  },
);

function printPage() {
  window.print();
}

function toggle(code: string) {
  selected.value = { ...selected.value, [code]: !selected.value[code] };
}

function selectAll(on: boolean) {
  const next: Record<string, boolean> = {};
  for (const s of sources.value) next[s.code] = on;
  selected.value = next;
}

function addManual() {
  const code = manualCode.value.trim().toUpperCase();
  if (!code) return;
  if (!sources.value.some((s) => s.code === code)) {
    sources.value = [...sources.value, { code, label: code, kind: 'manual' }];
  }
  selected.value = { ...selected.value, [code]: true };
  manualCode.value = '';
  void router.replace({ query: { ...route.query, code } });
}

async function shareCode(code: string) {
  const url = `${location.origin}/s/${code}`;
  if (navigator.share) {
    await navigator.share({ url, title: code });
  } else {
    await navigator.clipboard.writeText(url);
  }
}
</script>

<template>
  <div class="stack">
    <div class="row no-print">
      <h2 class="page-title">{{ t('app.printLabels') }}</h2>
      <button class="primary" type="button" :disabled="!codes.length" @click="printPage">
        {{ t('app.print') }}
      </button>
    </div>
    <p class="muted no-print">{{ t('app.printLabelsHint') }}</p>
    <p v-if="error" class="error-text no-print">{{ error }}</p>
    <p v-if="loading" class="muted no-print">{{ t('app.loading') }}</p>

    <section class="card stack no-print">
      <div class="row">
        <strong class="flex-1">{{ t('app.selectLabels') }}</strong>
        <button type="button" @click="selectAll(true)">{{ t('app.selectAll') }}</button>
        <button type="button" @click="selectAll(false)">{{ t('app.clear') }}</button>
      </div>
      <label
        v-for="s in sources"
        :key="s.code"
        class="row"
        style="justify-content: flex-start"
      >
        <input type="checkbox" :checked="!!selected[s.code]" @change="toggle(s.code)" />
        <span class="flex-1">{{ s.label }}</span>
        <span class="muted">{{ s.code }} · {{ s.kind }}</span>
      </label>
      <div v-if="!sources.length && !loading" class="muted">{{ t('app.noPublicCodes') }}</div>
      <form class="row" @submit.prevent="addManual">
        <input
          v-model="manualCode"
          class="flex-1"
          :placeholder="t('app.publicCodePlaceholder')"
          autocomplete="off"
        />
        <button class="primary" type="submit">{{ t('app.add') }}</button>
      </form>
    </section>

    <div v-if="!codes.length" class="muted">{{ t('app.empty') }}</div>
    <div class="label-grid">
      <div v-for="c in codes" :key="c" class="card label-card">
        <img
          v-if="qrDataUrls[c]"
          :src="qrDataUrls[c]"
          :alt="c"
          width="160"
          height="160"
        />
        <div class="label-text">{{ labelByCode.get(c) || c }}</div>
        <div><strong>{{ c }}</strong></div>
        <div class="row no-print" style="justify-content: center">
          <button type="button" @click="shareCode(c)">{{ t('app.share') }}</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.label-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 1rem;
}
.label-card {
  text-align: center;
}
.label-text {
  font-size: 0.85rem;
  margin: 0.35rem 0;
  word-break: break-word;
}
</style>

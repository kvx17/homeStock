<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';

const route = useRoute();
const { t } = useI18n();
const codes = computed(() => {
  const single = typeof route.query.code === 'string' ? route.query.code : '';
  if (single) return [single];
  // generate a printable sheet of blank-ish codes from query count
  const n = Number(route.query.n || 12);
  return Array.from({ length: n }, (_, i) => `LABEL-${i + 1}`);
});

function qrUrl(code: string) {
  const target = `${location.origin}/s/${code}`;
  return `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(target)}`;
}

function printPage() {
  window.print();
}
</script>

<template>
  <div class="stack">
    <div class="row no-print">
      <h2 style="flex:1;margin:0">{{ t('app.printLabels') }}</h2>
      <button class="primary" @click="printPage">Print</button>
    </div>
    <p class="muted no-print">
      Prefer generating labels from a container/item publicCode. QR points to /s/CODE.
    </p>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:1rem">
      <div v-for="c in codes" :key="c" class="card" style="text-align:center">
        <img :src="qrUrl(c)" :alt="c" width="160" height="160" />
        <div><strong>{{ c }}</strong></div>
      </div>
    </div>
  </div>
</template>

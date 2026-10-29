<script setup lang="ts">
import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';

const route = useRoute();
const { t } = useI18n();
const codes = computed(() => {
  const single = typeof route.query.code === 'string' ? route.query.code : '';
  if (single) return [single];
  return [] as string[];
});

function qrUrl(code: string) {
  const target = `${location.origin}/s/${code}`;
  return `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(target)}`;
}

function printPage() {
  window.print();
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
      <button class="primary" type="button" @click="printPage">{{ t('app.print') }}</button>
    </div>
    <p class="muted no-print">{{ t('app.printLabelsHint') }}</p>
    <div v-if="!codes.length" class="muted">{{ t('app.empty') }}</div>
    <div class="label-grid">
      <div v-for="c in codes" :key="c" class="card label-card">
        <img :src="qrUrl(c)" :alt="c" width="160" height="160" />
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
</style>

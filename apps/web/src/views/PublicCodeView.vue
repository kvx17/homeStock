<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const error = ref('');

onMounted(async () => {
  try {
    const data = await api<any>(`/s/${route.params.code}`);
    if (data.type === 'container') {
      await router.replace(`/house/containers/${data.doc.id}`);
    } else if (data.type === 'item') {
      await router.replace(`/house/items/${data.doc.id}`);
    } else {
      await router.replace('/');
    }
  } catch (e) {
    error.value = String(e);
  }
});
</script>

<template>
  <div class="stack auth-wrap">
    <p v-if="!error" class="muted">{{ t('app.loading') }}</p>
    <p v-else class="error-text">{{ error }}</p>
  </div>
</template>

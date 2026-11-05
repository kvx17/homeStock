<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ApiError, api } from '../api';
import { useAuthStore } from '../stores/auth';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const { t } = useI18n();
const error = ref('');
const otherHouseholdId = ref<string | null>(null);
const switching = ref(false);

async function openCode() {
  error.value = '';
  otherHouseholdId.value = null;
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
    if (e instanceof ApiError && e.status === 409) {
      const body = e.body as { code?: string; householdId?: string; message?: string };
      if (body?.code === 'WRONG_HOUSEHOLD' && body.householdId) {
        otherHouseholdId.value = body.householdId;
        error.value = t('app.labelOtherHousehold');
        return;
      }
    }
    error.value = e instanceof ApiError ? e.message : String(e);
  }
}

async function switchAndRetry() {
  if (!otherHouseholdId.value) return;
  switching.value = true;
  try {
    await auth.switchHousehold(otherHouseholdId.value);
    await openCode();
  } catch (e) {
    error.value = e instanceof ApiError ? e.message : String(e);
  } finally {
    switching.value = false;
  }
}

onMounted(openCode);
</script>

<template>
  <div class="stack auth-wrap">
    <p v-if="!error" class="muted">{{ t('app.loading') }}</p>
    <template v-else>
      <p class="error-text">{{ error }}</p>
      <button
        v-if="otherHouseholdId"
        class="primary"
        type="button"
        :disabled="switching"
        @click="switchAndRetry"
      >
        {{ t('app.switchHousehold') }}
      </button>
    </template>
  </div>
</template>

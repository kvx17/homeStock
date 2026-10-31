<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { api } from '../api';

const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const displayName = ref('');
const password = ref('');
const error = ref('');

async function submit() {
  error.value = '';
  try {
    await api('/invites/redeem', {
      method: 'POST',
      json: {
        token: route.params.token,
        displayName: displayName.value,
        password: password.value,
      },
    });
    await router.replace({ name: 'login' });
  } catch (e) {
    error.value = String(e);
  }
}
</script>

<template>
  <div class="stack auth-wrap">
    <h1>{{ t('app.invite') }}</h1>
    <form class="card stack" @submit.prevent="submit">
      <p class="muted">{{ t('app.inviteExistingHint') }}</p>
      <label>
        {{ t('app.name') }}
        <input v-model="displayName" required minlength="1" />
      </label>
      <label>
        {{ t('app.password') }}
        <input v-model="password" type="password" required minlength="12" />
      </label>
      <p v-if="error" class="error-text">{{ error }}</p>
      <button class="primary" type="submit">{{ t('app.save') }}</button>
    </form>
  </div>
</template>

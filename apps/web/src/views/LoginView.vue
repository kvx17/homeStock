<script setup lang="ts">
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '../stores/auth';
import { ApiError } from '../api';

const login = ref('');
const password = ref('');
const error = ref('');
const loading = ref(false);
const auth = useAuthStore();
const router = useRouter();
const route = useRoute();
const { t } = useI18n();

async function submit() {
  error.value = '';
  loading.value = true;
  try {
    await auth.login(login.value, password.value);
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/';
    await router.replace(redirect);
  } catch (e) {
    error.value = e instanceof ApiError ? t('app.loginFailed') : String(e);
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="stack" style="max-width: 420px; margin: 10vh auto">
    <h1>{{ t('app.name') }}</h1>
    <p class="muted">{{ t('app.login') }}</p>
    <form class="card stack" @submit.prevent="submit">
      <label>
        {{ t('app.emailOrUsername') }}
        <input
          v-model="login"
          type="text"
          name="username"
          autocomplete="username"
          autocapitalize="none"
          autocorrect="off"
          spellcheck="false"
          required
        />
      </label>
      <label>
        {{ t('app.password') }}
        <input v-model="password" type="password" autocomplete="current-password" required />
      </label>
      <p v-if="error" style="color: var(--danger)">{{ error }}</p>
      <button class="primary" type="submit" :disabled="loading">{{ t('app.login') }}</button>
    </form>
  </div>
</template>

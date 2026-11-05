<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '../stores/auth';
import { api } from '../api';
import { useRouter } from 'vue-router';

const auth = useAuthStore();
const { t } = useI18n();
const router = useRouter();
const households = ref<any[]>([]);
const users = ref<any[]>([]);
const name = ref('');
const adminLogin = ref('');
const adminPassword = ref('');
const adminLocale = ref<'sk' | 'en'>('en');
const resetUserId = ref('');
const tempPassword = ref('');
const err = ref('');

onMounted(async () => {
  if (!auth.user?.isSuperAdmin) {
    router.replace('/');
    return;
  }
  households.value = await api('/admin/households');
  users.value = await api('/admin/users');
});

async function createHousehold() {
  err.value = '';
  try {
    await api('/admin/households', {
      method: 'POST',
      json: {
        name: name.value,
        adminLogin: adminLogin.value.trim(),
        adminPassword: adminPassword.value || undefined,
        locale: adminLocale.value,
      },
    });
    name.value = '';
    adminLogin.value = '';
    adminPassword.value = '';
    households.value = await api('/admin/households');
    await auth.refresh();
  } catch (e) {
    err.value = e instanceof Error ? e.message : String(e);
  }
}

async function resetPassword() {
  await api('/auth/reset-password', {
    method: 'POST',
    json: { userId: resetUserId.value, temporaryPassword: tempPassword.value },
  });
  tempPassword.value = '';
}
</script>

<template>
  <div class="stack">
    <h2 class="page-title">{{ t('app.admin') }}</h2>
    <section class="card stack">
      <strong>{{ t('app.createHousehold') }}</strong>
      <p v-if="err" class="error-text">{{ err }}</p>
      <label>
        {{ t('app.name') }}
        <input v-model="name" :placeholder="t('app.name')" required />
      </label>
      <label>
        {{ t('app.emailOrUsername') }}
        <input
          v-model="adminLogin"
          :placeholder="t('app.emailOrUsername')"
          autocapitalize="none"
          spellcheck="false"
          required
        />
      </label>
      <label>
        {{ t('app.password') }}
        <input v-model="adminPassword" type="password" :placeholder="t('app.password')" />
      </label>
      <label>
        {{ t('app.language') }}
        <select v-model="adminLocale">
          <option value="en">English</option>
          <option value="sk">Slovenčina</option>
        </select>
      </label>
      <button class="primary" type="button" @click="createHousehold">{{ t('app.add') }}</button>
      <div v-for="h in households" :key="h.id">{{ h.name }}</div>
      <div v-if="!households.length" class="muted">{{ t('app.empty') }}</div>
    </section>
    <section class="card stack">
      <strong>{{ t('app.resetPassword') }}</strong>
      <label>
        {{ t('app.users') }}
        <select v-model="resetUserId">
          <option value="">{{ t('app.users') }}</option>
          <option v-for="u in users" :key="u.id" :value="u.id">{{ u.email || u.username }}</option>
        </select>
      </label>
      <label>
        {{ t('app.temporaryPassword') }}
        <input
          v-model="tempPassword"
          type="password"
          :placeholder="t('app.temporaryPassword')"
          minlength="12"
        />
      </label>
      <button class="primary" type="button" @click="resetPassword">{{ t('app.resetPassword') }}</button>
    </section>
  </div>
</template>

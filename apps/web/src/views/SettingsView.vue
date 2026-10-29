<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '../stores/auth';
import { api } from '../api';

const auth = useAuthStore();
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const currentPassword = ref('');
const newPassword = ref('');
const showCurrent = ref(false);
const showNew = ref(false);
const inviteLogin = ref('');
const newUserLogin = ref('');
const newUserName = ref('');
const newUserPassword = ref('');
const newUserRole = ref<'member' | 'admin'>('member');
const newUserMustChange = ref(true);
const members = ref<any[]>([]);
const audit = ref<any[]>([]);
const fields = ref<any[]>([]);
const fieldLabel = ref('');
const fieldKey = ref('');
const fieldType = ref('text');
const msg = ref('');
const inviteUrl = ref('');
const darkOn = ref(
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
);
const force = route.query.forcePassword === '1';

onMounted(async () => {
  darkOn.value = document.documentElement.classList.contains('dark');
  try {
    members.value = await api('/household/members');
  } catch {
    /* member may lack admin */
  }
  try {
    fields.value = await api('/fields');
  } catch {
    /* ignore */
  }
});

async function addField() {
  await api('/fields', {
    method: 'POST',
    json: {
      key: fieldKey.value || fieldLabel.value.toLowerCase().replace(/\s+/g, '_'),
      label: fieldLabel.value,
      type: fieldType.value,
      showInTable: true,
      appliesTo: { mode: 'all' },
    },
  });
  fieldLabel.value = '';
  fieldKey.value = '';
  fields.value = await api('/fields');
}

async function removeField(id: string) {
  if (!window.confirm(t('app.confirmDelete'))) return;
  await api(`/fields/${id}`, { method: 'DELETE' });
  fields.value = await api('/fields');
}

async function changePassword() {
  await api('/auth/change-password', {
    method: 'POST',
    json: { currentPassword: currentPassword.value, newPassword: newPassword.value },
  });
  msg.value = 'OK';
  await auth.refresh();
  if (force) router.replace('/');
}

async function invite() {
  const res = await api<any>('/household/invites', {
    method: 'POST',
    json: { login: inviteLogin.value, role: 'member' },
  });
  inviteUrl.value = `${location.origin}/invite/${res.token}`;
  msg.value = '';
  inviteLogin.value = '';
}

async function copyInvite() {
  if (!inviteUrl.value) return;
  await navigator.clipboard.writeText(inviteUrl.value);
  msg.value = t('app.copied');
}

async function shareInvite() {
  if (!inviteUrl.value) return;
  if (navigator.share) {
    await navigator.share({ url: inviteUrl.value, title: t('app.invite') });
  } else {
    await copyInvite();
  }
}

async function createUser() {
  const res = await api<any>('/household/members', {
    method: 'POST',
    json: {
      login: newUserLogin.value,
      displayName: newUserName.value,
      password: newUserPassword.value,
      role: newUserRole.value,
      mustChangePassword: newUserMustChange.value,
    },
  });
  msg.value = res.created ? t('app.userCreated') : t('app.userAdded');
  newUserLogin.value = '';
  newUserName.value = '';
  newUserPassword.value = '';
  newUserRole.value = 'member';
  newUserMustChange.value = true;
  members.value = await api('/household/members');
}

async function exportHousehold() {
  const headers = new Headers();
  headers.set('x-homestock-csrf', '1');
  const res = await fetch('/api/household/export', { credentials: 'include', headers });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'homestock-export.json';
  a.click();
}

async function loadAudit() {
  audit.value = await api('/household/audit');
}

function toggleDark() {
  document.documentElement.classList.toggle('dark');
  const dark = document.documentElement.classList.contains('dark');
  darkOn.value = dark;
  localStorage.setItem('hs_dark', dark ? '1' : '0');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#000000' : '#e5e5e5');
}

async function logout() {
  await auth.logout();
  router.replace('/login');
}

const darkLabel = computed(() => (darkOn.value ? t('app.darkOn') : t('app.darkOff')));
</script>

<template>
  <div class="stack">
    <h2 class="page-heading-hidden">{{ t('app.settings') }}</h2>
    <p v-if="force" class="badge">{{ t('app.mustChangePassword') }}</p>
    <p v-if="msg" class="card">{{ msg }}</p>

    <section class="card stack">
      <strong>{{ t('app.about') }}</strong>
      <label>
        {{ t('app.language') }}
        <select v-model="locale">
          <option value="en">English</option>
          <option value="sk">Slovenčina</option>
        </select>
      </label>
      <button type="button" @click="toggleDark">{{ darkLabel }}</button>
      <RouterLink v-if="auth.user?.isSuperAdmin" class="card" to="/admin">
        {{ t('app.admin') }}
      </RouterLink>
      <button class="danger" type="button" @click="logout">{{ t('app.logout') }}</button>
    </section>

    <form class="card stack" @submit.prevent="changePassword">
      <strong>{{ t('app.changePassword') }}</strong>
      <label>
        {{ t('app.currentPassword') }}
        <div class="row">
          <input
            v-model="currentPassword"
            class="flex-1"
            :type="showCurrent ? 'text' : 'password'"
            required
          />
          <button type="button" @click="showCurrent = !showCurrent">
            {{ showCurrent ? t('app.hidePassword') : t('app.showPassword') }}
          </button>
        </div>
      </label>
      <label>
        {{ t('app.newPassword') }}
        <div class="row">
          <input
            v-model="newPassword"
            class="flex-1"
            :type="showNew ? 'text' : 'password'"
            required
            minlength="12"
          />
          <button type="button" @click="showNew = !showNew">
            {{ showNew ? t('app.hidePassword') : t('app.showPassword') }}
          </button>
        </div>
      </label>
      <button class="primary" type="submit">{{ t('app.save') }}</button>
    </form>

    <section class="card stack">
      <strong>{{ t('app.fields') }}</strong>
      <div class="row">
        <input v-model="fieldLabel" class="flex-1" :placeholder="t('app.name')" />
        <select v-model="fieldType" style="max-width: 140px">
          <option>text</option>
          <option>number</option>
          <option>boolean</option>
          <option>date</option>
          <option>select</option>
        </select>
        <button type="button" @click="addField">{{ t('app.add') }}</button>
      </div>
      <div v-for="f in fields" :key="f.id" class="row">
        <span class="flex-1"
          >{{ f.label }} <span class="muted">({{ f.key }} · {{ f.type }})</span></span
        >
        <button class="danger" type="button" @click="removeField(f.id)">
          {{ t('app.delete') }}
        </button>
      </div>
    </section>

    <section class="card stack">
      <strong>{{ t('app.createUser') }}</strong>
      <form class="stack" @submit.prevent="createUser">
        <label>
          {{ t('app.displayName') }}
          <input v-model="newUserName" required minlength="1" />
        </label>
        <label>
          {{ t('app.emailOrUsername') }}
          <input
            v-model="newUserLogin"
            type="text"
            autocomplete="off"
            autocapitalize="none"
            autocorrect="off"
            spellcheck="false"
            required
          />
        </label>
        <label>
          {{ t('app.password') }}
          <input v-model="newUserPassword" type="password" required minlength="12" />
        </label>
        <label>
          {{ t('app.role') }}
          <select v-model="newUserRole">
            <option value="member">{{ t('app.member') }}</option>
            <option value="admin">{{ t('app.admin') }}</option>
          </select>
        </label>
        <label class="row" style="color: inherit">
          <input v-model="newUserMustChange" type="checkbox" />
          {{ t('app.mustChangeOnLogin') }}
        </label>
        <button class="primary" type="submit">{{ t('app.createUser') }}</button>
      </form>

      <strong>{{ t('app.optionalInvite') }}</strong>
      <div class="row">
        <input
          v-model="inviteLogin"
          class="flex-1"
          type="text"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          :placeholder="t('app.emailOrUsername')"
        />
        <button type="button" @click="invite">{{ t('app.invite') }}</button>
      </div>
      <div v-if="inviteUrl" class="stack">
        <p class="muted" style="margin: 0; word-break: break-all">{{ inviteUrl }}</p>
        <div class="row">
          <button type="button" @click="copyInvite">{{ t('app.copy') }}</button>
          <button type="button" class="primary" @click="shareInvite">{{ t('app.share') }}</button>
        </div>
      </div>

      <strong>{{ t('app.members') }}</strong>
      <div v-for="m in members" :key="m.userId" class="row">
        <span class="flex-1">{{ m.displayName }} ({{ m.email || m.username }})</span>
        <span class="muted">{{ m.role }}</span>
      </div>
      <button type="button" @click="exportHousehold">{{ t('app.export') }}</button>
      <button type="button" @click="loadAudit">{{ t('app.audit') }}</button>
      <div v-for="a in audit" :key="a.id" class="muted">
        {{ a.createdAt }} · {{ a.action }}
      </div>
    </section>

    <p class="muted">{{ t('app.attribution') }}</p>
  </div>
</template>

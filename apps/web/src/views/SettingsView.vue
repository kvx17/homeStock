<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter, RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '../stores/auth';
import { ApiError, api } from '../api';
import { setAppLocale, type AppLocale } from '../i18n';

const auth = useAuthStore();
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const currentPassword = ref('');
const newPassword = ref('');
const showCurrent = ref(false);
const showNew = ref(false);
const inviteLogin = ref('');
const inviteRole = ref<'member' | 'admin'>('member');
const invites = ref<any[]>([]);
const newUserLogin = ref('');
const newUserName = ref('');
const newUserPassword = ref('');
const newUserRole = ref<'member' | 'admin'>('member');
const newUserMustChange = ref(true);
const members = ref<any[]>([]);
const audit = ref<any[]>([]);
const fields = ref<any[]>([]);
const editingFieldId = ref<string | null>(null);
const fieldLabel = ref('');
const fieldKey = ref('');
const fieldType = ref('text');
const fieldOptions = ref('');
const fieldUnit = ref('');
const fieldShowInTable = ref(true);
const fieldAppliesMode = ref<'all' | 'container' | 'tag'>('all');
const fieldAppliesTag = ref('');
const msg = ref('');
const err = ref('');
const inviteUrl = ref('');
const householdName = ref('');
const householdTimezone = ref('Europe/Bratislava');
const householdLocale = ref<'sk' | 'en'>('en');
const tokens = ref<any[]>([]);
const tokenName = ref('Hermes');
const createdToken = ref('');
const darkOn = ref(
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark'),
);
const force = route.query.forcePassword === '1';

const isHouseholdAdmin = computed(
  () => auth.user?.isSuperAdmin === true || auth.activeHousehold?.role === 'admin',
);

onMounted(async () => {
  darkOn.value = document.documentElement.classList.contains('dark');
  if (force) return;
  try {
    fields.value = await api('/fields');
  } catch {
    /* ignore */
  }
  try {
    tokens.value = await api('/household/tokens');
  } catch {
    /* ignore */
  }
  if (isHouseholdAdmin.value) {
    try {
      members.value = await api('/household/members');
    } catch {
      /* ignore */
    }
    try {
      invites.value = await api('/household/invites');
    } catch {
      /* ignore */
    }
    try {
      const res = await api<{ household: any }>('/household');
      if (res.household) {
        householdName.value = res.household.name || '';
        householdTimezone.value = res.household.timezone || 'Europe/Bratislava';
        householdLocale.value = res.household.locale === 'sk' ? 'sk' : 'en';
      }
    } catch {
      /* ignore */
    }
  }
});

function fieldKeyFromLabel(label: string): string {
  return label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^([^a-z])/, 'f_$1');
}

async function saveHousehold() {
  err.value = '';
  try {
    await api('/household', {
      method: 'PATCH',
      json: {
        name: householdName.value,
        timezone: householdTimezone.value,
        locale: householdLocale.value,
      },
    });
    msg.value = t('app.saved');
    await auth.refresh();
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
}

function resetFieldForm() {
  editingFieldId.value = null;
  fieldLabel.value = '';
  fieldKey.value = '';
  fieldType.value = 'text';
  fieldOptions.value = '';
  fieldUnit.value = '';
  fieldShowInTable.value = true;
  fieldAppliesMode.value = 'all';
  fieldAppliesTag.value = '';
}

function beginEditField(f: any) {
  editingFieldId.value = f.id;
  fieldLabel.value = f.label || '';
  fieldKey.value = f.key || '';
  fieldType.value = f.type || 'text';
  fieldOptions.value = Array.isArray(f.options) ? f.options.join(', ') : '';
  fieldUnit.value = f.unit || '';
  fieldShowInTable.value = f.showInTable !== false;
  fieldAppliesMode.value = f.appliesTo?.mode === 'tag' ? 'tag' : 'all';
  fieldAppliesTag.value = f.appliesTo?.tag || '';
}

function fieldPayload() {
  const options =
    fieldType.value === 'select' || fieldType.value === 'multiselect'
      ? fieldOptions.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
  const appliesTo =
    fieldAppliesMode.value === 'tag'
      ? { mode: 'tag' as const, tag: fieldAppliesTag.value.trim() }
      : { mode: 'all' as const };
  return {
    label: fieldLabel.value,
    type: fieldType.value,
    options,
    unit: fieldUnit.value.trim() || null,
    showInTable: fieldShowInTable.value,
    appliesTo,
  };
}

async function saveField() {
  err.value = '';
  msg.value = '';
  try {
    if (editingFieldId.value) {
      await api(`/fields/${editingFieldId.value}`, {
        method: 'PATCH',
        json: fieldPayload(),
      });
    } else {
      await api('/fields', {
        method: 'POST',
        json: {
          key: fieldKey.value || fieldKeyFromLabel(fieldLabel.value),
          ...fieldPayload(),
          unit: fieldUnit.value.trim() || undefined,
        },
      });
    }
    resetFieldForm();
    fields.value = await api('/fields');
    msg.value = t('app.saved');
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : t('app.saveFailed');
  }
}

async function removeField(id: string) {
  if (!window.confirm(t('app.confirmDelete'))) return;
  err.value = '';
  try {
    await api(`/fields/${id}`, { method: 'DELETE' });
    if (editingFieldId.value === id) resetFieldForm();
    fields.value = await api('/fields');
    msg.value = t('app.saved');
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : t('app.saveFailed');
  }
}

async function changePassword() {
  err.value = '';
  await api('/auth/change-password', {
    method: 'POST',
    json: { currentPassword: currentPassword.value, newPassword: newPassword.value },
  });
  msg.value = t('app.passwordChanged');
  await auth.refresh();
  if (force) router.replace('/');
}

async function invite() {
  err.value = '';
  const res = await api<any>('/household/invites', {
    method: 'POST',
    json: { login: inviteLogin.value, role: inviteRole.value },
  });
  inviteUrl.value = `${location.origin}/invite/${res.token}`;
  msg.value = '';
  inviteLogin.value = '';
  inviteRole.value = 'member';
  invites.value = await api('/household/invites');
}

async function revokeInvite(id: string) {
  if (!window.confirm(t('app.confirmRevokeInvite'))) return;
  err.value = '';
  try {
    await api(`/household/invites/${id}`, { method: 'DELETE' });
    invites.value = await api('/household/invites');
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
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
  err.value = '';
  const res = await api<any>('/household/members', {
    method: 'POST',
    json: {
      login: newUserLogin.value,
      displayName: newUserName.value || undefined,
      password: newUserPassword.value || undefined,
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

async function setMemberRole(userId: string, role: 'member' | 'admin') {
  err.value = '';
  try {
    await api(`/household/members/${userId}`, { method: 'PATCH', json: { role } });
    members.value = await api('/household/members');
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
}

async function removeMember(userId: string) {
  const isSelf = userId === auth.user?.id;
  if (!window.confirm(isSelf ? t('app.confirmLeave') : t('app.confirmRemoveMember'))) return;
  err.value = '';
  try {
    await api(`/household/members/${userId}`, { method: 'DELETE' });
    if (isSelf) {
      await auth.refresh();
      router.replace('/');
      return;
    }
    members.value = await api('/household/members');
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
}

async function exportHousehold() {
  err.value = '';
  const headers = new Headers();
  headers.set('x-homestock-csrf', '1');
  const res = await fetch('/api/household/export', { credentials: 'include', headers });
  if (!res.ok) {
    const data = await res.json().catch(() => ({ message: t('app.exportFailed') }));
    err.value = typeof data === 'object' && data && 'message' in data ? String(data.message) : t('app.exportFailed');
    return;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'homestock-export.json';
  a.click();
  URL.revokeObjectURL(url);
}

async function loadAudit() {
  err.value = '';
  try {
    audit.value = await api('/household/audit');
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
}

function toggleDark() {
  document.documentElement.classList.toggle('dark');
  const dark = document.documentElement.classList.contains('dark');
  darkOn.value = dark;
  localStorage.setItem('hs_dark', dark ? '1' : '0');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#000000' : '#e5e5e5');
}

function changeLanguage(next: string) {
  if (next === 'en' || next === 'sk') setAppLocale(next as AppLocale);
}

async function logout() {
  await auth.logout();
  router.replace('/login');
}

async function loadTokens() {
  tokens.value = await api('/household/tokens');
}

async function createToken() {
  err.value = '';
  createdToken.value = '';
  try {
    const res = await api<{ token: string }>('/household/tokens', {
      method: 'POST',
      json: { name: tokenName.value.trim() || 'Hermes' },
    });
    createdToken.value = res.token;
    msg.value = t('app.tokenCreatedOnce');
    await loadTokens();
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
}

async function copyToken() {
  if (!createdToken.value) return;
  await navigator.clipboard.writeText(createdToken.value);
  msg.value = t('app.copied');
}

async function revokeToken(id: string) {
  if (!window.confirm(t('app.confirmRevokeToken'))) return;
  err.value = '';
  try {
    await api(`/household/tokens/${id}`, { method: 'DELETE' });
    if (createdToken.value) createdToken.value = '';
    await loadTokens();
  } catch (e) {
    err.value = e instanceof ApiError ? e.message : String(e);
  }
}

const darkLabel = computed(() => (darkOn.value ? t('app.darkOn') : t('app.darkOff')));
</script>

<template>
  <div class="stack">
    <h2 class="page-heading-hidden">{{ t('app.settings') }}</h2>
    <p v-if="force" class="badge">{{ t('app.mustChangePassword') }}</p>
    <p v-if="msg" class="card">{{ msg }}</p>
    <p v-if="err" class="card danger">{{ err }}</p>

    <section class="card stack">
      <strong>{{ t('app.about') }}</strong>
      <label>
        {{ t('app.language') }}
        <select :value="locale" @change="changeLanguage(($event.target as HTMLSelectElement).value)">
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

    <section v-if="!force" class="card stack">
      <strong>{{ t('app.agentAccess') }}</strong>
      <p class="muted fine">{{ t('app.agentAccessHint') }}</p>
      <div class="row">
        <input v-model="tokenName" class="flex-1" :placeholder="t('app.tokenName')" />
        <button class="primary" type="button" @click="createToken">{{ t('app.createToken') }}</button>
      </div>
      <div v-if="createdToken" class="stack" style="gap: 0.35rem">
        <code style="word-break: break-all">{{ createdToken }}</code>
        <button type="button" @click="copyToken">{{ t('app.copyToken') }}</button>
      </div>
      <div v-for="tok in tokens" :key="tok.id" class="row">
        <div class="flex-1">
          <div>{{ tok.name }}</div>
          <div class="muted" style="font-size: 0.85rem">
            {{ tok.prefix }}…
            <span v-if="tok.lastUsedAt"> · {{ t('app.lastUsed') }} {{ tok.lastUsedAt.slice(0, 10) }}</span>
          </div>
        </div>
        <button class="danger" type="button" @click="revokeToken(tok.id)">
          {{ t('app.revoke') }}
        </button>
      </div>
      <div v-if="!tokens.length" class="muted">{{ t('app.empty') }}</div>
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

    <template v-if="!force">
      <section v-if="isHouseholdAdmin" class="card stack">
        <strong>{{ t('app.household') }}</strong>
        <label>
          {{ t('app.name') }}
          <input v-model="householdName" required />
        </label>
        <label>
          {{ t('app.timezone') }}
          <input v-model="householdTimezone" placeholder="Europe/Bratislava" />
        </label>
        <label>
          {{ t('app.language') }}
          <select v-model="householdLocale">
            <option value="en">English</option>
            <option value="sk">Slovenčina</option>
          </select>
        </label>
        <button class="primary" type="button" @click="saveHousehold">{{ t('app.save') }}</button>
      </section>

      <section v-if="isHouseholdAdmin" class="card stack">
        <strong>{{ t('app.fields') }}</strong>
        <div class="row">
          <input v-model="fieldLabel" class="flex-1" :placeholder="t('app.name')" />
          <select v-model="fieldType" style="max-width: 140px">
            <option>text</option>
            <option>number</option>
            <option>boolean</option>
            <option>date</option>
            <option>select</option>
            <option>multiselect</option>
          </select>
        </div>
        <label v-if="!editingFieldId">
          {{ t('app.fieldKey') }}
          <input
            v-model="fieldKey"
            :placeholder="t('app.fieldKeyHint')"
            autocapitalize="none"
            spellcheck="false"
          />
        </label>
        <p v-else class="muted fine">{{ t('app.fieldKey') }}: {{ fieldKey }}</p>
        <label v-if="fieldType === 'select' || fieldType === 'multiselect'">
          {{ t('app.fieldOptions') }}
          <input v-model="fieldOptions" :placeholder="t('app.fieldOptionsHint')" />
        </label>
        <label>
          {{ t('app.unit') }}
          <input v-model="fieldUnit" :placeholder="t('app.unit')" />
        </label>
        <label class="row" style="gap: 0.5rem">
          <input v-model="fieldShowInTable" type="checkbox" />
          {{ t('app.showInTable') }}
        </label>
        <label>
          {{ t('app.appliesTo') }}
          <select v-model="fieldAppliesMode">
            <option value="all">{{ t('app.appliesAll') }}</option>
            <option value="tag">{{ t('app.appliesTag') }}</option>
          </select>
        </label>
        <label v-if="fieldAppliesMode === 'tag'">
          {{ t('app.tags') }}
          <input v-model="fieldAppliesTag" :placeholder="t('app.tags')" />
        </label>
        <div class="row">
          <button class="primary" type="button" @click="saveField">
            {{ editingFieldId ? t('app.save') : t('app.add') }}
          </button>
          <button v-if="editingFieldId" type="button" @click="resetFieldForm">
            {{ t('app.cancel') }}
          </button>
        </div>
        <div v-for="f in fields" :key="f.id" class="row">
          <span class="flex-1"
            >{{ f.label }}
            <span class="muted"
              >({{ f.key }} · {{ f.type
              }}<template v-if="f.options?.length"> · {{ f.options.join(', ') }}</template>)</span
            ></span
          >
          <button type="button" @click="beginEditField(f)">{{ t('app.edit') }}</button>
          <button class="danger" type="button" @click="removeField(f.id)">
            {{ t('app.delete') }}
          </button>
        </div>
      </section>

      <section v-if="isHouseholdAdmin" class="card stack">
        <strong>{{ t('app.createUser') }}</strong>
        <form class="stack" @submit.prevent="createUser">
          <label>
            {{ t('app.displayName') }}
            <input v-model="newUserName" minlength="1" :placeholder="t('app.displayNameHint')" />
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
            <input
              v-model="newUserPassword"
              type="password"
              minlength="12"
              :placeholder="t('app.passwordOptionalExisting')"
            />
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
          <select v-model="inviteRole" style="max-width: 140px">
            <option value="member">{{ t('app.member') }}</option>
            <option value="admin">{{ t('app.admin') }}</option>
          </select>
          <button type="button" @click="invite">{{ t('app.invite') }}</button>
        </div>
        <div v-if="inviteUrl" class="stack">
          <p class="muted" style="margin: 0; word-break: break-all">{{ inviteUrl }}</p>
          <div class="row">
            <button type="button" @click="copyInvite">{{ t('app.copy') }}</button>
            <button type="button" class="primary" @click="shareInvite">{{ t('app.share') }}</button>
          </div>
        </div>
        <strong v-if="invites.length">{{ t('app.pendingInvites') }}</strong>
        <div v-for="inv in invites" :key="inv.id" class="row">
          <span class="flex-1"
            >{{ inv.login }}
            <span class="muted">({{ inv.role }} · {{ new Date(inv.expiresAt).toLocaleDateString() }})</span></span
          >
          <button class="danger" type="button" @click="revokeInvite(inv.id)">
            {{ t('app.revoke') }}
          </button>
        </div>

        <strong>{{ t('app.members') }}</strong>
        <div v-for="m in members" :key="m.userId" class="stack" style="gap: 0.35rem">
          <div class="row">
            <span class="flex-1">{{ m.displayName }} ({{ m.email || m.username }})</span>
          </div>
          <div class="row">
            <select
              :value="m.role"
              style="max-width: 140px"
              @change="setMemberRole(m.userId, ($event.target as HTMLSelectElement).value as 'member' | 'admin')"
            >
              <option value="member">{{ t('app.member') }}</option>
              <option value="admin">{{ t('app.admin') }}</option>
            </select>
            <button class="danger" type="button" @click="removeMember(m.userId)">
              {{ m.userId === auth.user?.id ? t('app.leave') : t('app.remove') }}
            </button>
          </div>
        </div>
        <button type="button" @click="exportHousehold">{{ t('app.export') }}</button>
        <button type="button" @click="loadAudit">{{ t('app.audit') }}</button>
        <div v-for="a in audit" :key="a.id" class="muted">
          {{ a.createdAt }} · {{ a.action }}
        </div>
      </section>

      <section v-else class="card stack">
        <strong>{{ t('app.members') }}</strong>
        <button class="danger" type="button" @click="removeMember(auth.user!.id)">
          {{ t('app.leave') }}
        </button>
      </section>
    </template>

    <p class="muted">{{ t('app.attribution') }}</p>
  </div>
</template>

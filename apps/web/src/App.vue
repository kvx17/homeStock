<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { useRoute, useRouter, RouterLink, RouterView } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from './stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();

const hideChrome = computed(() =>
  ['login', 'invite', 'scan'].includes(String(route.name)),
);

onMounted(() => {
  // Dark mode is default; only force light when user explicitly chose it.
  if (localStorage.getItem('hs_dark') !== '0') {
    document.documentElement.classList.add('dark');
    if (localStorage.getItem('hs_dark') == null) localStorage.setItem('hs_dark', '1');
  }
});

watch(locale, (l) => localStorage.setItem('hs_locale', String(l)));

async function onHouseholdChange(e: Event) {
  const id = (e.target as HTMLSelectElement).value;
  await auth.switchHousehold(id);
  router.go(0);
}
</script>

<template>
  <div class="app-shell">
    <aside v-if="auth.user && !hideChrome" class="sidebar">
      <strong>{{ t('app.name') }}</strong>
      <RouterLink to="/">{{ t('app.home') }}</RouterLink>
      <RouterLink to="/food">{{ t('app.food') }}</RouterLink>
      <RouterLink to="/shopping">{{ t('app.shopping') }}</RouterLink>
      <RouterLink to="/house">{{ t('app.house') }}</RouterLink>
      <RouterLink to="/map">{{ t('app.map') }}</RouterLink>
      <RouterLink to="/search">{{ t('app.search') }}</RouterLink>
      <RouterLink to="/scan">{{ t('app.scan') }}</RouterLink>
      <RouterLink to="/settings">{{ t('app.settings') }}</RouterLink>
      <RouterLink v-if="auth.user.isSuperAdmin" to="/admin">{{ t('app.admin') }}</RouterLink>
    </aside>

    <header v-if="auth.user && !hideChrome" class="topbar">
      <h1>{{ t('app.name') }}</h1>
      <select
        v-if="auth.households.length"
        :value="auth.activeHouseholdId ?? ''"
        @change="onHouseholdChange"
      >
        <option v-for="h in auth.households" :key="h.id" :value="h.id">{{ h.name }}</option>
      </select>
      <RouterLink class="search-btn" to="/search">🔍</RouterLink>
    </header>

    <main class="main">
      <RouterView />
    </main>

    <nav v-if="auth.user && !hideChrome" class="bottom-nav">
      <RouterLink to="/">{{ t('app.home') }}</RouterLink>
      <RouterLink to="/food">{{ t('app.food') }}</RouterLink>
      <RouterLink class="scan-fab" to="/scan">{{ t('app.scan') }}</RouterLink>
      <RouterLink to="/house">{{ t('app.house') }}</RouterLink>
      <RouterLink to="/search">{{ t('app.search') }}</RouterLink>
    </nav>
  </div>
</template>

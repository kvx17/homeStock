<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter, RouterLink, RouterView } from 'vue-router';
import { useI18n } from 'vue-i18n';
import QuickAddSheet from './components/QuickAddSheet.vue';
import { useAuthStore } from './stores/auth';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const { t } = useI18n();
const showQuickAdd = ref(false);
const quickAddToast = ref('');
let quickAddToastTimer: number | undefined;

const hideChrome = computed(() =>
  ['login', 'invite', 'scan'].includes(String(route.name)),
);

function onQuickAdded(message: string) {
  window.clearTimeout(quickAddToastTimer);
  quickAddToast.value = message;
  quickAddToastTimer = window.setTimeout(() => {
    quickAddToast.value = '';
  }, 3500);
}

const sectionTitle = computed(() => {
  const name = String(route.name);
  if (name === 'home') return t('app.home');
  if (name === 'food' || name === 'product') return t('app.food');
  if (name === 'shopping') return t('app.shopping');
  if (name === 'house' || name === 'room' || name === 'container' || name === 'item') {
    return t('app.house');
  }
  if (name === 'map') return t('app.map');
  if (name === 'markets') return t('app.markets');
  if (name === 'search' || name === 'search-product' || name === 'search-catalog' || name === 'search-item') {
    return t('app.search');
  }
  if (name === 'settings') return t('app.settings');
  if (name === 'admin') return t('app.admin');
  if (name === 'labels') return t('app.printLabels');
  return t('app.appName');
});

function syncThemeColor() {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const dark = document.documentElement.classList.contains('dark');
  meta.setAttribute('content', dark ? '#000000' : '#e5e5e5');
}

onMounted(() => {
  // Dark mode is default; only force light when user explicitly chose it.
  if (localStorage.getItem('hs_dark') !== '0') {
    document.documentElement.classList.add('dark');
    if (localStorage.getItem('hs_dark') == null) localStorage.setItem('hs_dark', '1');
  }
  syncThemeColor();
});

async function onHouseholdChange(e: Event) {
  const id = (e.target as HTMLSelectElement).value;
  await auth.switchHousehold(id);
  router.go(0);
}
</script>

<template>
  <div class="app-shell" :class="{ 'chrome-hidden': hideChrome }">
    <aside v-if="auth.user && !hideChrome" class="sidebar">
      <strong>{{ t('app.appName') }}</strong>
      <RouterLink
        to="/"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'home' }"
      >
        {{ t('app.home') }}
      </RouterLink>
      <RouterLink
        to="/food"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'food' || route.name === 'product' }"
      >
        {{ t('app.food') }}
      </RouterLink>
      <RouterLink
        to="/shopping"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'shopping' }"
      >
        {{ t('app.shopping') }}
      </RouterLink>
      <RouterLink
        to="/house"
        active-class=""
        exact-active-class=""
        :class="{
          'router-link-active':
            route.name === 'house' ||
            route.name === 'room' ||
            route.name === 'container' ||
            route.name === 'item',
        }"
      >
        {{ t('app.house') }}
      </RouterLink>
      <RouterLink
        to="/map"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'map' }"
      >
        {{ t('app.map') }}
      </RouterLink>
      <RouterLink
        to="/markets"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'markets' }"
      >
        {{ t('app.markets') }}
      </RouterLink>
      <RouterLink
        to="/search"
        active-class=""
        exact-active-class=""
        :class="{
          'router-link-active':
            route.name === 'search' ||
            route.name === 'search-product' ||
            route.name === 'search-catalog' ||
            route.name === 'search-item',
        }"
      >
        {{ t('app.search') }}
      </RouterLink>
      <RouterLink
        to="/scan"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'scan' }"
      >
        {{ t('app.scan') }}
      </RouterLink>
      <button type="button" class="nav-text" @click="showQuickAdd = true">
        {{ t('app.quickAdd') }}
      </button>
      <RouterLink
        to="/settings"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'settings' }"
      >
        {{ t('app.settings') }}
      </RouterLink>
      <RouterLink
        v-if="auth.user.isSuperAdmin"
        to="/admin"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'admin' }"
      >
        {{ t('app.admin') }}
      </RouterLink>
    </aside>

    <header v-if="auth.user && !hideChrome" class="topbar">
      <h1 class="brand-title">{{ t('app.appName') }}</h1>
      <RouterLink
        v-if="
          route.name === 'house' ||
          route.name === 'room' ||
          route.name === 'container' ||
          route.name === 'item'
        "
        class="section-title"
        to="/map"
      >
        {{ sectionTitle }}
      </RouterLink>
      <h1 v-else class="section-title">{{ sectionTitle }}</h1>
      <RouterLink
        class="icon-link"
        to="/search"
        :aria-label="t('app.search')"
        :class="{
          'router-link-active':
            route.name === 'search' ||
            route.name === 'search-product' ||
            route.name === 'search-catalog' ||
            route.name === 'search-item',
        }"
      >
        <span aria-hidden="true">⌕</span>
      </RouterLink>
      <select
        v-if="auth.households.length"
        :value="auth.activeHouseholdId ?? ''"
        :aria-label="t('app.household')"
        @change="onHouseholdChange"
      >
        <option v-for="h in auth.households" :key="h.id" :value="h.id">{{ h.name }}</option>
      </select>
      <RouterLink
        class="icon-link settings-link"
        to="/settings"
        :aria-label="t('app.settings')"
        :class="{ 'router-link-active': route.name === 'settings' }"
      >
        <span aria-hidden="true">⚙</span>
      </RouterLink>
    </header>

    <main class="main">
      <RouterView />
    </main>

    <nav v-if="auth.user && !hideChrome" class="bottom-nav" :aria-label="t('app.appName')">
      <RouterLink
        to="/"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'home' }"
      >
        <span class="nav-icon" aria-hidden="true">⌂</span>
        <span class="nav-label">{{ t('app.home') }}</span>
      </RouterLink>
      <RouterLink
        to="/food"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'food' || route.name === 'product' }"
      >
        <span class="nav-icon" aria-hidden="true">▤</span>
        <span class="nav-label">{{ t('app.food') }}</span>
      </RouterLink>

      <div class="nav-cluster" role="group" :aria-label="t('app.quickActions')">
        <RouterLink
          to="/search"
          active-class=""
          exact-active-class=""
          :aria-label="t('app.search')"
          :class="{
            'router-link-active':
              route.name === 'search' ||
              route.name === 'search-product' ||
              route.name === 'search-catalog' ||
              route.name === 'search-item',
          }"
        >
          <span class="nav-icon" aria-hidden="true">⌕</span>
          <span class="nav-label">{{ t('app.search') }}</span>
        </RouterLink>
        <RouterLink
          class="scan-fab"
          to="/scan"
          active-class=""
          exact-active-class=""
          :aria-label="t('app.scan')"
          :class="{ 'router-link-active': route.name === 'scan' }"
        >
          <span class="nav-icon" aria-hidden="true">◎</span>
          <span class="nav-label">{{ t('app.scan') }}</span>
        </RouterLink>
        <button
          type="button"
          class="nav"
          :aria-label="t('app.quickAdd')"
          @click="showQuickAdd = true"
        >
          <span class="nav-icon" aria-hidden="true">＋</span>
          <span class="nav-label">{{ t('app.add') }}</span>
        </button>
      </div>

      <RouterLink
        to="/shopping"
        active-class=""
        exact-active-class=""
        :class="{ 'router-link-active': route.name === 'shopping' }"
      >
        <span class="nav-icon" aria-hidden="true">☰</span>
        <span class="nav-label">{{ t('app.shopping') }}</span>
      </RouterLink>
      <RouterLink
        to="/house"
        active-class=""
        exact-active-class=""
        :class="{
          'router-link-active':
            route.name === 'house' ||
            route.name === 'room' ||
            route.name === 'container' ||
            route.name === 'item',
        }"
      >
        <span class="nav-icon" aria-hidden="true">▦</span>
        <span class="nav-label">{{ t('app.house') }}</span>
      </RouterLink>
    </nav>

    <QuickAddSheet
      :open="showQuickAdd"
      @close="showQuickAdd = false"
      @added="onQuickAdded"
    />
    <p v-if="quickAddToast" class="toast">
      <span class="flex-1">{{ quickAddToast }}</span>
    </p>
  </div>
</template>

import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { api } from '../api';

export interface AuthUser {
  id: string;
  email?: string;
  username?: string;
  displayName: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
}

export interface HouseholdInfo {
  id: string;
  name: string;
  role: string;
  timezone: string;
  locale: string;
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<AuthUser | null>(null);
  const households = ref<HouseholdInfo[]>([]);
  const activeHouseholdId = ref<string | null>(null);
  const loaded = ref(false);

  const activeHousehold = computed(() =>
    households.value.find((h) => h.id === activeHouseholdId.value) ?? null,
  );

  async function refresh() {
    try {
      const data = await api<{
        user: AuthUser;
        households: HouseholdInfo[];
      }>('/auth/me');
      user.value = data.user;
      households.value = data.households;
      if (!activeHouseholdId.value && data.households[0]) {
        activeHouseholdId.value = data.households[0].id;
        await api('/auth/switch-household', {
          method: 'POST',
          json: { householdId: data.households[0].id },
        });
      }
    } catch {
      user.value = null;
      households.value = [];
    } finally {
      loaded.value = true;
    }
  }

  async function login(login: string, password: string) {
    const data = await api<{
      user: AuthUser;
      households: HouseholdInfo[];
      activeHouseholdId: string | null;
    }>('/auth/login', { method: 'POST', json: { login, password } });
    user.value = data.user;
    households.value = data.households;
    activeHouseholdId.value = data.activeHouseholdId;
    if (!activeHouseholdId.value && data.households[0]) {
      await switchHousehold(data.households[0].id);
    }
  }

  async function logout() {
    await api('/auth/logout', { method: 'POST' });
    user.value = null;
    households.value = [];
    activeHouseholdId.value = null;
  }

  async function switchHousehold(id: string) {
    await api('/auth/switch-household', {
      method: 'POST',
      json: { householdId: id },
    });
    activeHouseholdId.value = id;
  }

  return {
    user,
    households,
    activeHouseholdId,
    activeHousehold,
    loaded,
    refresh,
    login,
    logout,
    switchHousehold,
  };
});

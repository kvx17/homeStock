import { computed, ref, watch } from 'vue';
import { useAuthStore } from '../stores/auth';

const MAX = 5;

function storageKey(householdId: string) {
  return `hs_recent_containers:${householdId}`;
}

function readIds(householdId: string | null): string[] {
  if (!householdId || typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey(householdId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeIds(householdId: string, ids: string[]) {
  if (typeof localStorage === 'undefined') return;
  localStorage.setItem(storageKey(householdId), JSON.stringify(ids.slice(0, MAX)));
}

/** Persist the last few containers the user added stock into (per household). */
export function useRecentContainers() {
  const auth = useAuthStore();
  const ids = ref<string[]>([]);

  function reload() {
    ids.value = readIds(auth.activeHouseholdId);
  }

  watch(
    () => auth.activeHouseholdId,
    () => reload(),
    { immediate: true },
  );

  const recentIds = computed(() => ids.value.slice(0, MAX));

  function remember(containerId: string | null | undefined) {
    if (!containerId || !auth.activeHouseholdId) return;
    const next = [containerId, ...ids.value.filter((id) => id !== containerId)].slice(0, MAX);
    ids.value = next;
    writeIds(auth.activeHouseholdId, next);
  }

  return { recentIds, remember, reload };
}

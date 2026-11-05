<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { containerLabel } from '../utils/containerLabel';

type Container = {
  id: string;
  name: string;
  roomId?: string;
  ancestorIds?: string[];
};

type Room = { id: string; name: string };

const props = withDefaults(
  defineProps<{
    modelValue: string;
    containers: Container[];
    rooms: Room[];
    recentIds?: string[];
  }>(),
  { recentIds: () => [] },
);

const emit = defineEmits<{ 'update:modelValue': [string] }>();

const { t } = useI18n();
const open = ref(false);
const query = ref('');

function labelFor(c: Container) {
  return containerLabel(c, props.containers, props.rooms);
}

const selectedLabel = computed(() => {
  if (!props.modelValue) return t('app.mapFood');
  const c = props.containers.find((x) => x.id === props.modelValue);
  return c ? labelFor(c) : t('app.mapFood');
});

const recentList = computed(() => {
  const q = query.value.trim().toLowerCase();
  const list: Container[] = [];
  for (const id of props.recentIds.slice(0, 5)) {
    const c = props.containers.find((x) => x.id === id);
    if (!c) continue;
    if (q && !labelFor(c).toLowerCase().includes(q)) continue;
    list.push(c);
  }
  return list;
});

const restList = computed(() => {
  const q = query.value.trim().toLowerCase();
  const recentSet = new Set(props.recentIds.slice(0, 5));
  return props.containers.filter((c) => {
    if (recentSet.has(c.id)) return false;
    if (q && !labelFor(c).toLowerCase().includes(q)) return false;
    return true;
  });
});

const foodMatchesQuery = computed(() => {
  const q = query.value.trim().toLowerCase();
  if (!q) return true;
  return t('app.mapFood').toLowerCase().includes(q);
});

function pick(id: string) {
  emit('update:modelValue', id);
  open.value = false;
  query.value = '';
}

function toggle() {
  open.value = !open.value;
  if (!open.value) query.value = '';
}
</script>

<template>
  <div class="place-picker">
    <button
      type="button"
      class="place-picker-trigger"
      :aria-expanded="open"
      @click="toggle"
    >
      <span class="place-picker-value">{{ selectedLabel }}</span>
      <span class="place-picker-chevron" aria-hidden="true">{{ open ? '▴' : '▾' }}</span>
    </button>

    <div v-if="open" class="place-picker-panel stack">
      <input
        v-model="query"
        type="search"
        enterkeyhint="search"
        autocomplete="off"
        :placeholder="t('app.searchContainers')"
        :aria-label="t('app.searchContainers')"
      />

      <button
        v-if="foodMatchesQuery"
        type="button"
        class="place-picker-option"
        :class="{ selected: !modelValue }"
        @click="pick('')"
      >
        {{ t('app.mapFood') }}
      </button>

      <template v-if="recentList.length">
        <p class="place-picker-heading">{{ t('app.recentPlaces') }}</p>
        <button
          v-for="c in recentList"
          :key="'r-' + c.id"
          type="button"
          class="place-picker-option"
          :class="{ selected: modelValue === c.id }"
          @click="pick(c.id)"
        >
          {{ labelFor(c) }}
        </button>
      </template>

      <template v-if="restList.length">
        <p v-if="recentList.length || foodMatchesQuery" class="place-picker-heading">
          {{ t('app.allContainers') }}
        </p>
        <button
          v-for="c in restList"
          :key="c.id"
          type="button"
          class="place-picker-option"
          :class="{ selected: modelValue === c.id }"
          @click="pick(c.id)"
        >
          {{ labelFor(c) }}
        </button>
      </template>

      <p
        v-if="!foodMatchesQuery && !recentList.length && !restList.length"
        class="muted"
        style="margin: 0"
      >
        {{ t('app.noMatches') }}
      </p>
    </div>
  </div>
</template>

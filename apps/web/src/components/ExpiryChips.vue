<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useAuthStore } from '../stores/auth';
import { addDaysToDateOnly, addMonthsToDateOnly, todayInTimezone } from '../utils/dateOnly';

const props = defineProps<{
  modelValue: string;
  /** When set, show a chip that copies this previous expiry. */
  sameAsLast?: string | null;
}>();

const emit = defineEmits<{ 'update:modelValue': [string] }>();

const { t } = useI18n();
const auth = useAuthStore();

const tz = computed(() => auth.activeHousehold?.timezone || 'Europe/Bratislava');

function setDays(days: number) {
  emit('update:modelValue', addDaysToDateOnly(todayInTimezone(tz.value), days));
}

function setYear() {
  emit('update:modelValue', addMonthsToDateOnly(todayInTimezone(tz.value), 12));
}

function setSame() {
  if (props.sameAsLast) emit('update:modelValue', props.sameAsLast);
}

function clear() {
  emit('update:modelValue', '');
}
</script>

<template>
  <div class="expiry-chips" role="group" :aria-label="t('app.expiry')">
    <button type="button" class="chip" @click="setDays(7)">{{ t('app.expiryPlus7') }}</button>
    <button type="button" class="chip" @click="setDays(30)">{{ t('app.expiryPlus30') }}</button>
    <button type="button" class="chip" @click="setDays(90)">{{ t('app.expiryPlus90') }}</button>
    <button type="button" class="chip" @click="setYear">{{ t('app.expiryPlus1y') }}</button>
    <button
      v-if="sameAsLast"
      type="button"
      class="chip"
      @click="setSame"
    >
      {{ t('app.expirySameAsLast') }}
    </button>
    <button v-if="modelValue" type="button" class="chip" @click="clear">
      {{ t('app.expiryClear') }}
    </button>
  </div>
</template>

<style scoped>
.expiry-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-top: 0.35rem;
}
.chip {
  min-height: var(--tap, 2.5rem);
  padding: 0.25rem 0.65rem;
  font-size: 0.85rem;
}
</style>

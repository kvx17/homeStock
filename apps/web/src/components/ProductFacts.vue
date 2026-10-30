<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { STOCK_UNITS } from '@homestock/shared';

/** Household product and/or catalog hit. Product values win when both are set. */
export type ProductFactsSource = {
  brand?: string | null;
  quantityLabel?: string | null;
  barcode?: string | null;
  description?: string | null;
  ingredientsText?: string | null;
  unit?: string;
  minQuantity?: number;
  categories?: string[];
  allergens?: string[];
  nutriments?: Record<string, number>;
  nutriScore?: string;
};

export type ProductFactPatch = {
  name?: string;
  brand?: string | null;
  quantityLabel?: string | null;
  barcode?: string | null;
  description?: string | null;
  ingredientsText?: string | null;
  unit?: string;
  minQuantity?: number;
};

const props = withDefaults(
  defineProps<{
    product?: ProductFactsSource | null;
    catalog?: ProductFactsSource | null;
    variant?: 'full' | 'compact';
    save?: (patch: ProductFactPatch) => Promise<void>;
  }>(),
  { variant: 'full' },
);

const { t } = useI18n();

const NUTRITION = [
  { key: 'energy-kcal_100g', label: 'app.energy', unit: 'kcal' },
  { key: 'fat_100g', label: 'app.fat', unit: 'g' },
  { key: 'saturated-fat_100g', label: 'app.saturatedFat', unit: 'g' },
  { key: 'carbohydrates_100g', label: 'app.carbs', unit: 'g' },
  { key: 'sugars_100g', label: 'app.sugars', unit: 'g' },
  { key: 'proteins_100g', label: 'app.protein', unit: 'g' },
  { key: 'salt_100g', label: 'app.salt', unit: 'g' },
] as const;

type ApiKey = keyof ProductFactPatch;

type Fact = {
  key: string;
  apiKey?: ApiKey;
  label: string;
  value: string;
  editValue: string;
  wide?: boolean;
  score?: boolean;
  editable?: boolean;
  control?: 'text' | 'textarea' | 'number' | 'select';
  maxLength?: number;
  inputMode?: 'text' | 'numeric' | 'decimal';
};

const editing = ref<string | null>(null);
const draft = ref('');
const editError = ref('');
const busy = ref(false);
let ignoreBlur = false;

const canEdit = computed(() => props.variant === 'full' && typeof props.save === 'function');

function text(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/**
 * Household product values win. `null` means the user cleared the field, so
 * catalog text stays hidden even when a catalog match exists.
 */
function shown(own: unknown, catalogValue: unknown): string {
  if (own === null) return '';
  return text(own, catalogValue);
}

/** Value stored on the product itself (not catalog fallback) for edit drafts. */
function ownText(own: unknown): string {
  if (own === null || own === undefined) return '';
  return typeof own === 'string' ? own : String(own);
}

function formatTag(tag: unknown): string {
  if (typeof tag !== 'string') return '';
  const raw = tag.includes(':') ? tag.slice(tag.indexOf(':') + 1) : tag;
  const words = raw.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words) return '';
  return words.replace(/\b\p{L}/gu, (ch) => ch.toLocaleUpperCase());
}

function tagList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  for (const item of list) {
    const label = formatTag(item);
    if (!label || out.includes(label)) continue;
    out.push(label);
    if (out.length >= 12) break;
  }
  return out;
}

function formatAmount(value: number, unit: string): string {
  const digits = unit === 'kcal' ? 0 : 1;
  const formatted = value.toLocaleString(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  });
  return `${formatted} ${unit}`;
}

const unitLabel = computed(() => {
  const unit = props.product?.unit;
  if (!unit) return '';
  const key = `app.units.${unit}`;
  const label = t(key);
  return label === key ? unit : label;
});

const brand = computed(() => shown(props.product?.brand, props.catalog?.brand));
const size = computed(() => shown(props.product?.quantityLabel, props.catalog?.quantityLabel));
const barcode = computed(() => shown(props.product?.barcode, props.catalog?.barcode));
const description = computed(() => shown(props.product?.description, props.catalog?.description));
const ingredients = computed(() =>
  shown(props.product?.ingredientsText, props.catalog?.ingredientsText),
);
const score = computed(() => {
  const raw = text(props.catalog?.nutriScore).toLowerCase();
  return /^[a-e]$/.test(raw) ? raw.toUpperCase() : '';
});

const fields = computed<Fact[]>(() => {
  const editable = canEdit.value;
  const rows: Fact[] = [
    {
      key: 'brand',
      apiKey: 'brand',
      label: t('app.brand'),
      value: brand.value,
      // Draft starts from owned value; empty means clear → catalog text stays hidden.
      editValue: ownText(props.product?.brand) || brand.value,
      editable,
      control: 'text',
      maxLength: 200,
    },
    {
      key: 'size',
      apiKey: 'quantityLabel',
      label: t('app.size'),
      value: size.value,
      editValue: ownText(props.product?.quantityLabel) || size.value,
      editable,
      control: 'text',
      maxLength: 120,
    },
    {
      key: 'barcode',
      apiKey: 'barcode',
      label: t('app.barcode'),
      value: barcode.value,
      editValue: ownText(props.product?.barcode) || barcode.value,
      editable,
      control: 'text',
      maxLength: 32,
      inputMode: 'numeric',
    },
  ];
  if (props.variant === 'full') {
    const min = props.product?.minQuantity;
    const minText =
      typeof min === 'number' && Number.isFinite(min)
        ? unitLabel.value
          ? `${min} ${unitLabel.value}`
          : String(min)
        : '';
    rows.push(
      {
        key: 'unit',
        apiKey: 'unit',
        label: t('app.unit'),
        value: unitLabel.value,
        editValue: props.product?.unit || 'piece',
        editable,
        control: 'select',
      },
      {
        key: 'min',
        apiKey: 'minQuantity',
        label: t('app.minStock'),
        value: minText,
        editValue: typeof min === 'number' && Number.isFinite(min) ? String(min) : '0',
        editable,
        control: 'number',
        inputMode: 'decimal',
      },
      { key: 'score', label: t('app.nutriScore'), value: score.value, editValue: score.value, score: true },
      {
        key: 'description',
        apiKey: 'description',
        label: t('app.description'),
        value: description.value,
        editValue: ownText(props.product?.description) || description.value,
        wide: true,
        editable,
        control: 'textarea',
        maxLength: 4000,
      },
      {
        key: 'ingredients',
        apiKey: 'ingredientsText',
        label: t('app.ingredients'),
        value: ingredients.value,
        editValue: ownText(props.product?.ingredientsText) || ingredients.value,
        wide: true,
        editable,
        control: 'textarea',
        maxLength: 8000,
      },
    );
  } else if (score.value) {
    rows.push({
      key: 'score',
      label: t('app.nutriScore'),
      value: score.value,
      editValue: score.value,
      score: true,
    });
  }
  return rows.filter((field) => {
    if (editable) return true;
    return Boolean(field.value);
  });
});

const categories = computed(() =>
  props.variant === 'full' ? tagList(props.catalog?.categories) : [],
);
const allergens = computed(() =>
  props.variant === 'full' ? tagList(props.catalog?.allergens) : [],
);

const nutrition = computed(() => {
  const raw = props.catalog?.nutriments ?? {};
  return NUTRITION.map((cell) => {
    const value = raw[cell.key];
    return {
      key: cell.key,
      label: t(cell.label),
      value: typeof value === 'number' && Number.isFinite(value) ? formatAmount(value, cell.unit) : '',
    };
  });
});

const showNutrition = computed(
  () => props.variant === 'full' && nutrition.value.some((cell) => cell.value),
);

let focused: HTMLElement | null = null;

function bindEditor(el: unknown) {
  if (!(el instanceof HTMLElement)) {
    focused = null;
    return;
  }
  if (el === focused) return;
  focused = el;
  el.focus();
  if (el instanceof HTMLSelectElement && typeof el.showPicker === 'function') {
    try {
      el.showPicker();
    } catch {
      /* The picker only opens from a direct user gesture. */
    }
  } else if (
    (el instanceof HTMLInputElement && el.type !== 'number') ||
    el instanceof HTMLTextAreaElement
  ) {
    el.select();
  }
}

function begin(field: Fact) {
  if (!field.editable || busy.value) return;
  ignoreBlur = false;
  editing.value = field.key;
  draft.value = field.editValue;
  editError.value = '';
}

function cancel() {
  ignoreBlur = true;
  editing.value = null;
  editError.value = '';
}

function patchFor(field: Fact, raw: string): ProductFactPatch | null {
  const key = field.apiKey;
  if (!key) return null;
  if (key === 'unit') return { unit: raw };
  if (key === 'minQuantity') {
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) return null;
    return { minQuantity: value };
  }
  if (key === 'name') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return { name: trimmed };
  }
  const trimmed = raw.trim();
  // Empty string → null so the API stores a clear and catalog text stays hidden.
  return { [key]: trimmed ? trimmed : null };
}

async function commit(field: Fact) {
  if (ignoreBlur) {
    ignoreBlur = false;
    return;
  }
  if (editing.value !== field.key || busy.value || !props.save) return;
  const next = draft.value;
  const patch = patchFor(field, next);
  if (!patch) {
    editError.value = t('app.invalidNumber');
    return;
  }
  const unchanged =
    field.control === 'number'
      ? Number(next) === Number(field.editValue)
      : next.trim() === field.editValue.trim();
  if (unchanged) {
    editing.value = null;
    editError.value = '';
    return;
  }
  busy.value = true;
  editing.value = null;
  try {
    await props.save(patch);
    editError.value = '';
  } catch (e) {
    draft.value = next;
    editing.value = field.key;
    editError.value = e instanceof Error ? e.message : String(e);
    await nextTick();
  } finally {
    busy.value = false;
  }
}

function onTextKeydown(event: KeyboardEvent, field: Fact) {
  if (event.key === 'Escape') {
    event.preventDefault();
    cancel();
    return;
  }
  if (event.key !== 'Enter') return;
  if (field.control === 'textarea' && !(event.metaKey || event.ctrlKey)) return;
  event.preventDefault();
  void commit(field);
}
</script>

<template>
  <div class="product-facts" :class="variant">
    <dl class="facts">
      <div v-for="field in fields" :key="field.key" :class="{ 'facts-wide': field.wide }">
        <dt :id="`fact-${field.key}`">{{ field.label }}</dt>
        <dd :class="{ 'is-empty': !field.value, editing: editing === field.key }">
          <template v-if="editing === field.key">
            <textarea
              v-if="field.control === 'textarea'"
              :ref="bindEditor"
              v-model="draft"
              rows="4"
              :maxlength="field.maxLength"
              :aria-labelledby="`fact-${field.key}`"
              :disabled="busy"
              @keydown="onTextKeydown($event, field)"
              @blur="commit(field)"
            />
            <select
              v-else-if="field.control === 'select'"
              :ref="bindEditor"
              v-model="draft"
              :aria-labelledby="`fact-${field.key}`"
              :disabled="busy"
              @change="commit(field)"
              @keydown.esc.prevent="cancel"
              @blur="commit(field)"
            >
              <option v-for="unit in STOCK_UNITS" :key="unit" :value="unit">
                {{ t(`app.units.${unit}`) }}
              </option>
            </select>
            <input
              v-else
              :ref="bindEditor"
              v-model="draft"
              :type="field.control === 'number' ? 'number' : 'text'"
              :inputmode="field.inputMode"
              :min="field.control === 'number' ? 0 : undefined"
              step="any"
              :maxlength="field.maxLength"
              :aria-labelledby="`fact-${field.key}`"
              autocomplete="off"
              :disabled="busy"
              @keydown="onTextKeydown($event, field)"
              @blur="commit(field)"
            />
            <p v-if="editError" class="error-text fact-error">{{ editError }}</p>
          </template>
          <button
            v-else-if="field.editable"
            type="button"
            class="fact-value"
            @click="begin(field)"
          >
            {{ field.value || '—' }}
          </button>
          <span v-else-if="field.score && field.value" class="nutri-score">{{ field.value }}</span>
          <template v-else>{{ field.value || '—' }}</template>
        </dd>
      </div>
    </dl>

    <div v-if="categories.length" class="facts-block">
      <div class="facts-label">{{ t('app.categories') }}</div>
      <div class="chip-row">
        <span v-for="category in categories" :key="category" class="badge">{{ category }}</span>
      </div>
    </div>

    <div v-if="allergens.length" class="facts-block">
      <div class="facts-label">{{ t('app.allergens') }}</div>
      <div class="chip-row">
        <span v-for="allergen in allergens" :key="allergen" class="badge">{{ allergen }}</span>
      </div>
    </div>

    <div v-if="showNutrition" class="facts-block">
      <div class="facts-label">{{ t('app.nutrition') }}</div>
      <dl class="nutrition">
        <div v-for="cell in nutrition" :key="cell.key">
          <dt>{{ cell.label }}</dt>
          <dd :class="{ 'is-empty': !cell.value }">{{ cell.value || '—' }}</dd>
        </div>
      </dl>
    </div>
  </div>
</template>

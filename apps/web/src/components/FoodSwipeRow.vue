<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { mediaUrl } from '../api';
import ProductFacts from './ProductFacts.vue';
import { useSwipeAction } from '../composables/useSwipeAction';

export type SoonestLot = {
  id: string;
  quantity: number;
  unit: string;
  expiresOn?: string | null;
  containerId?: string | null;
};

export type FoodProductRow = {
  id: string;
  name: string;
  coverMediaId?: string | null;
  unit?: string;
  onHand?: number;
  minQuantity?: number;
  nextExpiresOn?: string | null;
  rooms?: string[];
  shoppingItemId?: string | null;
  marketIds?: string[];
  brand?: string | null;
  quantityLabel?: string | null;
  barcode?: string | null;
  nutriScore?: string;
  soonestLot?: SoonestLot | null;
};

const props = defineProps<{
  product: FoodProductRow;
  busy?: boolean;
  active?: boolean;
  reducedMotion?: boolean;
}>();

const emit = defineEmits<{ toggle: []; addOne: []; minusOne: [] }>();
const { t } = useI18n();

const disabled = computed(() => Boolean(props.busy || props.reducedMotion));
const { offset, dragging, handlers } = useSwipeAction(() => emit('toggle'), {
  disabled,
});

const marked = computed(() => Boolean(props.product.shoppingItemId));

const qtyLabel = computed(() => {
  const n = props.product.onHand ?? 0;
  const unitKey = props.product.unit ? `app.units.${props.product.unit}` : '';
  const unit = unitKey ? t(unitKey) : '';
  return unit && unit !== unitKey ? `${n} ${unit}` : String(n);
});

const frontStyle = computed(() =>
  offset.value ? { transform: `translateX(${offset.value}px)` } : undefined,
);
</script>

<template>
  <div
    class="swipe-row"
    :class="{ 'is-dragging': dragging }"
    @pointerdown="reducedMotion ? undefined : handlers.onPointerdown($event)"
    @pointermove="reducedMotion ? undefined : handlers.onPointermove($event)"
    @pointerup="reducedMotion ? undefined : handlers.onPointerup()"
    @pointercancel="reducedMotion ? undefined : handlers.onPointercancel()"
  >
    <div class="swipe-action" :class="{ 'is-remove': marked }" aria-hidden="true">
      {{ marked ? t('app.removeFromBuy') : t('app.toBuy') }}
    </div>
    <div class="swipe-front" :style="frontStyle">
      <div class="card row product-card" :class="{ 'is-to-buy': marked, 'is-active': active }">
        <RouterLink class="row flex-1 product-card-link" :to="`/food/products/${product.id}`">
          <img
            v-if="product.coverMediaId"
            class="thumb"
            :src="mediaUrl(product.coverMediaId)"
            alt=""
          />
          <div class="flex-1">
            <div class="product-name">{{ product.name }}</div>
            <div class="product-meta">
              <span>{{ t('app.onHand') }}: {{ qtyLabel }}</span>
              <span v-if="product.rooms?.length">{{ product.rooms.join(' · ') }}</span>
              <span v-if="product.nextExpiresOn" class="badge">{{ product.nextExpiresOn }}</span>
              <span v-if="marked" class="badge">{{ t('app.onToBuy') }}</span>
            </div>
            <ProductFacts :product="product" variant="compact" />
          </div>
        </RouterLink>
        <button
          type="button"
          class="to-buy-btn"
          :disabled="busy || !(product.onHand ?? 0)"
          :aria-label="t('app.consume')"
          @click.stop="emit('minusOne')"
        >
          −1
        </button>
        <button
          type="button"
          class="to-buy-btn"
          :disabled="busy"
          :aria-label="t('app.addStock')"
          @click.stop="emit('addOne')"
        >
          +1
        </button>
        <button
          type="button"
          class="to-buy-btn"
          :disabled="busy"
          :aria-label="marked ? t('app.removeFromBuy') : t('app.addToBuy')"
          @click.stop="emit('toggle')"
        >
          {{ marked ? '✓' : '+' }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.product-card-link {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  min-width: 0;
  color: inherit;
}
.to-buy-btn {
  flex-shrink: 0;
  align-self: center;
  min-width: var(--tap);
  min-height: var(--tap);
  font-size: 1.25rem;
  font-weight: 700;
  padding: 0;
}
.product-card.is-to-buy .to-buy-btn {
  background: var(--accent);
  color: var(--accent-text);
  border-color: transparent;
}
</style>

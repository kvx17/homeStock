import { onBeforeUnmount, ref, unref, type MaybeRef } from 'vue';

/** Horizontal swipe that commits past a threshold; vertical scroll stays free. */
export function useSwipeAction(
  onCommit: () => void | Promise<void>,
  opts?: { threshold?: number; max?: number; disabled?: MaybeRef<boolean> },
) {
  const threshold = opts?.threshold ?? 72;
  const max = opts?.max ?? 112;
  const offset = ref(0);
  const dragging = ref(false);
  let startX = 0;
  let startY = 0;
  let axis: 'x' | 'y' | null = null;
  let active = false;

  function onPointerDown(e: PointerEvent) {
    if (unref(opts?.disabled)) return;
    // Mouse clicks must reach nested links; swipe is touch/pen only.
    if (e.pointerType === 'mouse') return;
    if (e.button !== 0) return;
    active = true;
    dragging.value = true;
    axis = null;
    startX = e.clientX;
    startY = e.clientY;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e: PointerEvent) {
    if (!active) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (axis === 'y') {
        active = false;
        dragging.value = false;
        offset.value = 0;
        return;
      }
    }
    if (axis !== 'x') return;
    e.preventDefault();
    offset.value = Math.max(0, Math.min(max, dx));
  }

  async function end() {
    if (!active && !dragging.value) return;
    const commit = offset.value >= threshold;
    active = false;
    dragging.value = false;
    offset.value = 0;
    if (commit) await onCommit();
  }

  function onPointerUp() {
    void end();
  }

  function onPointerCancel() {
    active = false;
    dragging.value = false;
    offset.value = 0;
  }

  onBeforeUnmount(() => {
    active = false;
  });

  return {
    offset,
    dragging,
    handlers: {
      onPointerdown: onPointerDown,
      onPointermove: onPointerMove,
      onPointerup: onPointerUp,
      onPointercancel: onPointerCancel,
    },
  };
}

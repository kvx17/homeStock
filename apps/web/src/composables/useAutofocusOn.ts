import { nextTick, ref, watch, type WatchSource } from 'vue';

/** Focus (and select) an input when `open` becomes true — for create/edit sheets. */
export function useAutofocusOn(open: WatchSource<boolean>) {
  const el = ref<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null>(null);
  watch(open, async (isOpen) => {
    if (!isOpen) return;
    await nextTick();
    const node = el.value;
    if (!node) return;
    node.focus();
    if ('select' in node && typeof node.select === 'function') {
      try {
        node.select();
      } catch {
        /* select() can throw on some input types */
      }
    }
  });
  return el;
}

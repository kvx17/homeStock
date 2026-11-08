import { onBeforeUnmount, ref } from 'vue';

export type ToastState = {
  message: string;
  tone?: 'ok' | 'error';
  undo?: () => void | Promise<void>;
};

/** Shared sticky toast used after saves / failures. */
export function useToast(timeoutMs = 3500) {
  const toast = ref<ToastState | null>(null);
  let timer: number | undefined;

  function clear() {
    window.clearTimeout(timer);
    toast.value = null;
  }

  function show(message: string, opts?: { tone?: 'ok' | 'error'; undo?: () => void | Promise<void> }) {
    window.clearTimeout(timer);
    toast.value = { message, tone: opts?.tone ?? 'ok', undo: opts?.undo };
    timer = window.setTimeout(() => {
      toast.value = null;
    }, timeoutMs);
  }

  function showOk(message: string) {
    show(message, { tone: 'ok' });
  }

  function showError(message: string) {
    show(message, { tone: 'error' });
  }

  onBeforeUnmount(() => window.clearTimeout(timer));

  return { toast, show, showOk, showError, clear };
}

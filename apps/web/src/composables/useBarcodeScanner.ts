import { nextTick, onBeforeUnmount, ref, type Ref } from 'vue';
import { BrowserMultiFormatReader } from '@zxing/browser';

export type BarcodeHandler = (code: string) => void | Promise<void>;

export type CameraStartResult =
  | { ok: true }
  | { ok: false; reason: 'https' | 'denied' | 'zxing'; error?: string };

/**
 * Camera barcode/QR scanning.
 * Uses an existing MediaStream with ZXing decodeFromStream (avoids opening the camera twice).
 */
export function useBarcodeScanner(onCode: BarcodeHandler) {
  const video = ref<HTMLVideoElement | null>(null);
  const cameraOn = ref(false);
  const scanning = ref(false);
  const secureOk = ref(
    typeof window !== 'undefined' &&
      window.isSecureContext &&
      !!navigator.mediaDevices?.getUserMedia,
  );
  const hasNfc = ref(typeof window !== 'undefined' && 'NDEFReader' in window);

  let stream: MediaStream | null = null;
  let stopZxing: (() => void) | null = null;
  let raf = 0;
  let detector: any = null;
  let lastCode = '';
  let lastAt = 0;
  let wedgeBuffer = '';
  let wedgeLastAt = 0;
  let wedgeArmed = false;

  async function emitCode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    const now = Date.now();
    if (code === lastCode && now - lastAt < 800) return;
    lastCode = code;
    lastAt = now;
    if (navigator.vibrate) navigator.vibrate(30);
    await onCode(code);
  }

  function onWedgeKeydown(e: KeyboardEvent) {
    if (!wedgeArmed) return;
    const el = e.target as HTMLElement | null;
    const tag = el?.tagName?.toLowerCase();
    // Leave form fields alone — USB wedges usually fire with body/button focus.
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

    const now = Date.now();
    if (now - wedgeLastAt > 80) wedgeBuffer = '';
    wedgeLastAt = now;

    if (e.key === 'Enter') {
      if (wedgeBuffer.length >= 4) {
        e.preventDefault();
        const code = wedgeBuffer;
        wedgeBuffer = '';
        void emitCode(code);
      }
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      wedgeBuffer += e.key;
    }
  }

  function armWedge(on: boolean) {
    if (on === wedgeArmed) return;
    wedgeArmed = on;
    if (on) window.addEventListener('keydown', onWedgeKeydown);
    else window.removeEventListener('keydown', onWedgeKeydown);
  }

  async function startCamera(): Promise<CameraStartResult> {
    secureOk.value =
      window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;
    if (!secureOk.value) {
      cameraOn.value = false;
      return { ok: false, reason: 'https' };
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
    } catch (e) {
      cameraOn.value = false;
      return { ok: false, reason: 'denied', error: String(e) };
    }

    cameraOn.value = true;
    scanning.value = true;
    await nextTick();
    if (video.value) {
      video.value.srcObject = stream;
      await video.value.play().catch(() => undefined);
    }

    let useNative = false;
    if ('BarcodeDetector' in window) {
      try {
        // @ts-expect-error native
        const formats: string[] = (await BarcodeDetector.getSupportedFormats?.()) ?? [];
        useNative =
          !formats.length ||
          formats.includes('ean_13') ||
          formats.includes('ean_8') ||
          formats.includes('upc_a');
      } catch {
        useNative = true;
      }
    }

    if (useNative && 'BarcodeDetector' in window) {
      try {
        // @ts-expect-error native
        detector = new BarcodeDetector({
          formats: ['ean_13', 'ean_8', 'upc_a', 'qr_code', 'code_128'],
        });
        const loop = async () => {
          if (!scanning.value || !video.value || !detector) return;
          try {
            const codes = await detector.detect(video.value);
            if (codes[0]?.rawValue) await emitCode(codes[0].rawValue);
          } catch {
            /* ignore frame errors */
          }
          raf = requestAnimationFrame(loop);
        };
        raf = requestAnimationFrame(loop);
        return { ok: true };
      } catch {
        detector = null;
      }
    }

    // Decode from the stream we already opened — do not call decodeFromVideoDevice
    // (that opens a second camera and often fails / freezes the page).
    if (video.value && stream) {
      try {
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromStream(stream, video.value, (result, err) => {
          if (result && scanning.value) void emitCode(result.getText());
          void err;
        });
        stopZxing = () => controls.stop();
      } catch (e) {
        stopCamera();
        return { ok: false, reason: 'zxing', error: String(e) };
      }
    }
    return { ok: true };
  }

  function stopCamera() {
    scanning.value = false;
    cameraOn.value = false;
    cancelAnimationFrame(raf);
    raf = 0;
    stopZxing?.();
    stopZxing = null;
    detector = null;
    stream?.getTracks().forEach((tr) => tr.stop());
    stream = null;
    if (video.value) video.value.srcObject = null;
  }

  async function toggleTorch() {
    const track = stream?.getVideoTracks()[0];
    const caps = track?.getCapabilities?.() as any;
    if (!track || !caps?.torch) return;
    const settings = track.getSettings() as any;
    await track.applyConstraints({ advanced: [{ torch: !settings.torch }] } as any);
  }

  async function nfcScan() {
    if (!hasNfc.value) return;
    // @ts-expect-error Web NFC
    const ndef = new NDEFReader();
    await ndef.scan();
    ndef.onreading = (event: any) => {
      for (const record of event.message.records) {
        if (record.recordType === 'url' || record.recordType === 'text') {
          void emitCode(new TextDecoder().decode(record.data));
        }
      }
    };
  }

  onBeforeUnmount(() => {
    armWedge(false);
    stopCamera();
  });

  return {
    video: video as Ref<HTMLVideoElement | null>,
    cameraOn,
    scanning,
    secureOk,
    hasNfc,
    startCamera,
    stopCamera,
    toggleTorch,
    nfcScan,
    armWedge,
    emitCode,
  };
}

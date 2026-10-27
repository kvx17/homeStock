import { CSRF_HEADER } from '@homestock/shared';

export class ApiError extends Error {
  status: number;
  body: unknown;
  constructor(status: number, body: unknown) {
    super(typeof body === 'object' && body && 'message' in body ? String((body as { message: string }).message) : 'Request failed');
    this.status = status;
    this.body = body;
  }
}

export async function api<T = unknown>(
  path: string,
  options: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set(CSRF_HEADER, '1');
  let body = options.body;
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.json);
  }
  const res = await fetch(`/api${path}`, {
    ...options,
    headers,
    body,
    credentials: 'include',
  });
  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError(res.status, data);
  return data as T;
}

export async function uploadMedia(ownerType: string, ownerId: string, file: Blob) {
  const fd = new FormData();
  fd.append('file', file, 'photo.jpg');
  fd.append('ownerType', ownerType);
  fd.append('ownerId', ownerId);
  const headers = new Headers();
  headers.set(CSRF_HEADER, '1');
  const res = await fetch('/api/media/upload', {
    method: 'POST',
    headers,
    body: fd,
    credentials: 'include',
  });
  const data = await res.json();
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

export function mediaUrl(id: string, variant: 'thumb' | 'card' | 'original' = 'thumb') {
  return `/api/media/${id}/${variant}`;
}

/** Client-side resize to max 2000px JPEG before upload. */
export async function resizeImage(file: File, max = 2000): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, w, h);
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', 0.85);
  });
}

import { ObjectId } from 'mongodb';

export function serialize<T>(doc: T): unknown {
  if (doc == null) return doc;
  if (doc instanceof ObjectId) return doc.toHexString();
  if (doc instanceof Date) return doc.toISOString();
  if (Array.isArray(doc)) return doc.map(serialize);
  if (typeof doc === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(doc as Record<string, unknown>)) {
      if (k === 'passwordHash' || k === 'tokenHash') continue;
      out[k === '_id' ? 'id' : k] = serialize(v);
    }
    return out;
  }
  return doc;
}

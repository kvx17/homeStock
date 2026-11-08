export const SCHEMA_VERSION = 1;
export const MAX_CONTAINER_DEPTH = 12;
export const MAX_MEDIA_PER_OWNER = 20;
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
export const HOUSEHOLD_MEDIA_QUOTA_BYTES = 2 * 1024 * 1024 * 1024;
export const SESSION_IDLE_MS = 12 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_COOKIE = 'hs_session';
export const CSRF_HEADER = 'x-homestock-csrf';

/** Personal access token scopes for agent / MCP access. */
export const API_TOKEN_SCOPES = [
  'read',
  'shopping:write',
  'stock:write',
  'items:write',
] as const;

export const API_TOKEN_PREFIX = 'hs_live_';

export const CONTAINER_KINDS = [
  'wardrobe',
  'drawer',
  'box',
  'shelf',
  'compartment',
  'pantry',
  'other',
] as const;

export const FIELD_TYPES = [
  'text',
  'number',
  'boolean',
  'date',
  'select',
  'multiselect',
] as const;

export const MEMBERSHIP_ROLES = ['admin', 'member'] as const;

export const STOCK_UNITS = ['piece', 'g', 'ml', 'kg', 'l'] as const;

export const MOVEMENT_TYPES = ['add', 'consume', 'adjust', 'waste', 'move'] as const;

/** Built-in market categories shown in the Markets UI (custom kinds may also be stored). */
export const MARKET_KINDS = [
  'supermarket',
  'pharmacy',
  'drugstore',
  'specialty',
  'other',
] as const;

/** Legacy kind values still accepted from older households. */
export const LEGACY_MARKET_KINDS = ['grocery'] as const;

export const MARKET_PRESETS = [
  { key: 'billa', name: 'Billa', kind: 'supermarket' as const },
  { key: 'kaufland', name: 'Kaufland', kind: 'supermarket' as const },
  { key: 'lidl', name: 'Lidl', kind: 'supermarket' as const },
  { key: 'tesco', name: 'Tesco', kind: 'supermarket' as const },
  { key: 'coop', name: 'Coop Jednota', kind: 'supermarket' as const },
  { key: 'dm', name: 'dm', kind: 'drugstore' as const },
  { key: 'drmax', name: 'Dr. Max', kind: 'pharmacy' as const },
  { key: '101', name: '101 Drogérie', kind: 'drugstore' as const },
  { key: 'teta', name: 'Teta', kind: 'drugstore' as const },
] as const;

export const CATALOG_SOURCES = [
  'openfoodfacts',
  'openproductsfacts',
  'openbeautyfacts',
  'openpetfoodfacts',
  'upcitemdb',
  'opengtindb',
  'manual_global',
] as const;

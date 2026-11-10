import { ObjectId } from 'mongodb';
import type {
  API_TOKEN_SCOPES,
  CATALOG_SOURCES,
  CONTAINER_KINDS,
  FIELD_TYPES,
  MEMBERSHIP_ROLES,
  MOVEMENT_TYPES,
  STOCK_UNITS,
} from '@homestock/shared';

export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];
export type ContainerKind = (typeof CONTAINER_KINDS)[number];
export type FieldType = (typeof FIELD_TYPES)[number];
/** Built-in or household-custom market category (e.g. supermarket, pharmacy). */
export type MarketKind = string;
export type StockUnit = (typeof STOCK_UNITS)[number];
export type MovementType = (typeof MOVEMENT_TYPES)[number];
export type CatalogSource = (typeof CATALOG_SOURCES)[number];
export type ApiTokenScope = (typeof API_TOKEN_SCOPES)[number];

export interface TenantBase {
  _id: ObjectId;
  householdId: ObjectId;
  schemaVersion: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy?: ObjectId;
}

export interface UserDoc {
  _id: ObjectId;
  /** Set when the account was registered with an email. */
  email?: string;
  /** Set when the account was registered with a username. */
  username?: string;
  passwordHash: string;
  displayName: string;
  isSuperAdmin: boolean;
  mustChangePassword: boolean;
  disabledAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface HouseholdDoc {
  _id: ObjectId;
  name: string;
  timezone: string;
  currency: 'EUR';
  locale: 'sk' | 'en';
  /** Extra market categories beyond built-in MARKET_KINDS. */
  customMarketKinds?: string[];
  /** Household display names for market kinds (built-in or custom). */
  marketKindLabels?: Record<string, string>;
  schemaVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface MembershipDoc {
  _id: ObjectId;
  userId: ObjectId;
  householdId: ObjectId;
  role: MembershipRole;
  createdAt: Date;
}

export interface SessionDoc {
  _id: ObjectId;
  userId: ObjectId;
  tokenHash: string;
  activeHouseholdId?: ObjectId | null;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  userAgent?: string;
  ip?: string;
  createdAt: Date;
}

/** Household-scoped personal access token for agents (Hermes MCP). */
export interface ApiTokenDoc {
  _id: ObjectId;
  householdId: ObjectId;
  userId: ObjectId;
  name: string;
  tokenHash: string;
  /** Visible prefix for Settings UI (e.g. hs_live_abcd1234). */
  prefix: string;
  scopes: ApiTokenScope[];
  expiresAt?: Date | null;
  revokedAt?: Date | null;
  lastUsedAt?: Date | null;
  createdAt: Date;
  createdBy: ObjectId;
}

export interface InviteDoc {
  _id: ObjectId;
  householdId: ObjectId;
  email?: string;
  username?: string;
  role: MembershipRole;
  tokenHash: string;
  expiresAt: Date;
  createdBy: ObjectId;
  redeemedAt?: Date | null;
  createdAt: Date;
}

export interface RoomDoc extends TenantBase {
  name: string;
  sortOrder: number;
  searchText: string;
}

export interface ContainerDoc extends TenantBase {
  name: string;
  kind: ContainerKind;
  roomId?: ObjectId | null;
  parentId?: ObjectId | null;
  ancestorIds: ObjectId[];
  depth: number;
  sortOrder: number;
  publicCode: string;
  searchText: string;
}

export interface FieldDefinitionDoc extends TenantBase {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  unit?: string;
  showInTable: boolean;
  appliesTo: {
    mode: 'all' | 'container' | 'tag';
    containerId?: ObjectId;
    tag?: string;
  };
}

export interface ItemDoc extends TenantBase {
  containerId: ObjectId;
  name: string;
  tags: string[];
  notes?: string;
  attributes: Record<string, unknown>;
  coverMediaId?: ObjectId | null;
  publicCode: string;
  searchText: string;
}

export interface MediaDoc extends TenantBase {
  ownerType: 'item' | 'product' | 'container' | 'catalog';
  ownerId: ObjectId;
  storageKey: string;
  mimeType: string;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
  isCover: boolean;
}

export interface MarketDoc extends TenantBase {
  name: string;
  kind: MarketKind;
  presetKey?: string;
  active: boolean;
}

export interface CatalogProductDoc {
  _id: ObjectId;
  barcode: string;
  name: string;
  brand?: string;
  quantityLabel?: string;
  description?: string;
  ingredientsText?: string;
  categories: string[];
  allergens: string[];
  nutriments?: Record<string, number>;
  nutriScore?: string;
  imageStorageKey?: string;
  source: CatalogSource;
  /** All sources that contributed fields during enrichment. */
  sources?: string[];
  attribution?: string;
  fetchedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductDoc extends TenantBase {
  catalogProductId?: ObjectId | null;
  /** User dismissed catalog match; do not show fetched enrichment. */
  suppressCatalog?: boolean;
  barcode?: string | null;
  name: string;
  brand?: string | null;
  description?: string | null;
  ingredientsText?: string | null;
  quantityLabel?: string | null;
  minQuantity: number;
  unit: StockUnit;
  defaultContainerId?: ObjectId | null;
  coverMediaId?: ObjectId | null;
  /** Markets where this product is typically bought (for filtering in-store). */
  marketIds?: ObjectId[];
  searchText: string;
}

export interface ProductOfferDoc extends TenantBase {
  productId: ObjectId;
  marketId: ObjectId;
  lastPriceCents: number;
  lastSeenAt: Date;
}

export interface PriceObservationDoc extends TenantBase {
  productId: ObjectId;
  marketId: ObjectId;
  priceCents: number;
  seenAt: Date;
}

export interface StockLotDoc extends TenantBase {
  productId: ObjectId;
  containerId?: ObjectId | null;
  quantity: number;
  unit: StockUnit;
  baseQuantity: number;
  expiresOn?: string | null;
  openedOn?: string | null;
  marketId?: ObjectId | null;
  priceCents?: number | null;
}

export interface StockMovementDoc extends TenantBase {
  productId: ObjectId;
  lotId: ObjectId;
  type: MovementType;
  delta: number;
  unit: StockUnit;
  note?: string;
  actorId: ObjectId;
}

export interface ShoppingItemDoc extends TenantBase {
  productId?: ObjectId | null;
  label?: string;
  quantity: number;
  unit: StockUnit;
  marketId?: ObjectId | null;
  checkedAt?: Date | null;
  sortOrder: number;
}

export interface AuditEventDoc {
  _id: ObjectId;
  actorId?: ObjectId;
  action: string;
  targetType?: string;
  targetId?: string;
  householdId?: ObjectId;
  ip?: string;
  meta?: Record<string, unknown>;
  createdAt: Date;
}

export interface TableLayoutDoc extends TenantBase {
  userId: ObjectId;
  containerId: ObjectId;
  columns: string[];
  hidden: string[];
}

export interface HouseholdScope {
  householdId: ObjectId;
  userId: ObjectId;
  role: MembershipRole | 'superadmin';
}

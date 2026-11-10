import { z } from 'zod';
import {
  API_TOKEN_SCOPES,
  CONTAINER_KINDS,
  FIELD_TYPES,
  MEMBERSHIP_ROLES,
  MOVEMENT_TYPES,
  STOCK_UNITS,
} from './constants';

export const emailSchema = z.string().trim().email().transform((e) => e.toLowerCase());
export const passwordSchema = z.string().min(12).max(128);

/** 2–32 chars, starts and ends with a letter or number. Separators are . _ - */
const USERNAME_PATTERN = /^[a-z0-9](?:[a-z0-9]|[._-][a-z0-9]){1,31}$/i;

export type AccountIdentity =
  | { kind: 'email'; email: string }
  | { kind: 'username'; username: string };

/** One field: an email address, or a username when the value has no @. */
export const accountIdentitySchema = z
  .string()
  .trim()
  .max(254)
  .superRefine((value, ctx) => {
    if (value.includes('@')) {
      if (!emailSchema.safeParse(value).success) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Enter a valid email or username',
        });
      }
      return;
    }
    if (!USERNAME_PATTERN.test(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Enter a valid email or username (2–32 letters, numbers, . _ -)',
      });
    }
  })
  .transform((value): AccountIdentity => {
    if (value.includes('@')) return { kind: 'email', email: value.toLowerCase() };
    return { kind: 'username', username: value.toLowerCase() };
  });

export function accountFields(
  identity: AccountIdentity,
): { email: string } | { username: string } {
  return identity.kind === 'email' ? { email: identity.email } : { username: identity.username };
}

export function accountLabel(identity: AccountIdentity): string {
  return identity.kind === 'email' ? identity.email : identity.username;
}
export const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
export const dateOnlySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const publicCodeSchema = z.string().min(6).max(16);

export const loginSchema = z
  .object({
    login: accountIdentitySchema,
    password: z.string().min(1),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1),
    newPassword: passwordSchema,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    userId: objectIdSchema,
    temporaryPassword: passwordSchema,
  })
  .strict();

export const createHouseholdSchema = z
  .object({
    name: z.string().min(1).max(80),
    timezone: z.string().default('Europe/Bratislava'),
    locale: z.enum(['sk', 'en']).default('en'),
    adminLogin: accountIdentitySchema,
    adminDisplayName: z.string().min(1).max(80).optional(),
    adminPassword: passwordSchema.optional(),
  })
  .strict();

export const updateHouseholdSchema = z
  .object({
    name: z.string().min(1).max(80).optional(),
    timezone: z.string().min(1).max(80).optional(),
    locale: z.enum(['sk', 'en']).optional(),
    customMarketKinds: z.array(z.string().min(1).max(40)).max(40).optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.name !== undefined ||
      d.timezone !== undefined ||
      d.locale !== undefined ||
      d.customMarketKinds !== undefined,
    { message: 'At least one field required' },
  );

export const inviteCreateSchema = z
  .object({
    login: accountIdentitySchema,
    role: z.enum(MEMBERSHIP_ROLES).default('member'),
  })
  .strict();

export const inviteRedeemSchema = z
  .object({
    token: z.string().min(16),
    displayName: z.string().min(1).max(80),
    password: passwordSchema,
  })
  .strict();

/** Household admin creates a user directly (no invite link). Password required only for new accounts. */
export const createMemberSchema = z
  .object({
    login: accountIdentitySchema,
    displayName: z.string().min(1).max(80).optional(),
    password: passwordSchema.optional(),
    role: z.enum(MEMBERSHIP_ROLES).default('member'),
    mustChangePassword: z.boolean().default(true),
  })
  .strict();

export const updateMemberSchema = z
  .object({
    role: z.enum(MEMBERSHIP_ROLES),
  })
  .strict();

export const switchHouseholdSchema = z
  .object({
    householdId: objectIdSchema,
  })
  .strict();

export const createApiTokenSchema = z
  .object({
    name: z.string().min(1).max(80),
    scopes: z.array(z.enum(API_TOKEN_SCOPES)).min(1).optional(),
    expiresAt: z.string().datetime().optional().nullable(),
  })
  .strict();

export const createRoomSchema = z
  .object({
    name: z.string().min(1).max(80),
    sortOrder: z.number().int().optional(),
  })
  .strict();

export const updateRoomSchema = createRoomSchema.partial().strict();

export const createContainerSchema = z
  .object({
    name: z.string().min(1).max(80),
    kind: z.enum(CONTAINER_KINDS).default('other'),
    roomId: objectIdSchema.optional(),
    parentId: objectIdSchema.optional(),
    sortOrder: z.number().int().optional(),
  })
  .strict()
  .refine((d) => Boolean(d.roomId) || Boolean(d.parentId), {
    message: 'Provide roomId for top-level or parentId for nested containers',
  });

export const updateContainerSchema = z
  .object({
    name: z.string().min(1).max(80).optional(),
    kind: z.enum(CONTAINER_KINDS).optional(),
    sortOrder: z.number().int().optional(),
  })
  .strict();

export const moveContainerSchema = z
  .object({
    parentId: objectIdSchema.nullable().optional(),
    roomId: objectIdSchema.optional(),
  })
  .strict();

export const fieldDefinitionSchema = z
  .object({
    key: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[a-z][a-z0-9_]*$/, 'key must be snake_case'),
    label: z.string().min(1).max(80),
    type: z.enum(FIELD_TYPES),
    options: z.array(z.string().min(1).max(80)).max(50).optional(),
    unit: z.string().max(20).optional(),
    showInTable: z.boolean().default(true),
    appliesTo: z
      .object({
        mode: z.enum(['all', 'container', 'tag']),
        containerId: objectIdSchema.optional(),
        tag: z.string().optional(),
      })
      .default({ mode: 'all' }),
  })
  .strict();

/** Update field definition — key is immutable after create. */
export const updateFieldDefinitionSchema = z
  .object({
    label: z.string().min(1).max(80).optional(),
    type: z.enum(FIELD_TYPES).optional(),
    options: z.array(z.string().min(1).max(80)).max(50).optional().nullable(),
    unit: z.string().max(20).optional().nullable(),
    showInTable: z.boolean().optional(),
    appliesTo: z
      .object({
        mode: z.enum(['all', 'container', 'tag']),
        containerId: objectIdSchema.optional(),
        tag: z.string().optional(),
      })
      .optional(),
  })
  .strict()
  .refine(
    (d) =>
      d.label !== undefined ||
      d.type !== undefined ||
      d.options !== undefined ||
      d.unit !== undefined ||
      d.showInTable !== undefined ||
      d.appliesTo !== undefined,
    { message: 'At least one field required' },
  );

export const createItemSchema = z
  .object({
    containerId: objectIdSchema,
    name: z.string().min(1).max(120),
    tags: z.array(z.string().min(1).max(40)).max(20).default([]),
    notes: z.string().max(2000).optional(),
    attributes: z.record(z.unknown()).default({}),
  })
  .strict();

export const updateItemSchema = z
  .object({
    name: z.string().min(1).max(120).optional(),
    tags: z.array(z.string().min(1).max(40)).max(20).optional(),
    notes: z.string().max(2000).optional().nullable(),
    attributes: z.record(z.unknown()).optional(),
    containerId: objectIdSchema.optional(),
    coverMediaId: objectIdSchema.optional().nullable(),
  })
  .strict();

const marketKindSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .transform((s) => s.toLowerCase());

export const createMarketSchema = z
  .object({
    name: z.string().min(1).max(80),
    kind: marketKindSchema.default('supermarket'),
    presetKey: z.string().max(40).optional(),
    active: z.boolean().default(true),
  })
  .strict();

export const updateMarketSchema = z
  .object({
    name: z.string().min(1).max(80).optional(),
    kind: marketKindSchema.optional(),
    presetKey: z.string().max(40).optional().nullable(),
    active: z.boolean().optional(),
  })
  .strict();

/** Rename / relabel a market category for the household. */
export const renameMarketKindSchema = z
  .object({
    /** Existing kind key (e.g. supermarket, bakery). */
    kind: marketKindSchema,
    /** New display name; also used as the new key for custom kinds. */
    label: z.string().trim().min(1).max(40),
  })
  .strict();

export const createProductSchema = z
  .object({
    barcode: z.string().max(32).optional(),
    name: z.string().min(1).max(160),
    brand: z.string().max(80).optional(),
    description: z.string().max(2000).optional(),
    minQuantity: z.number().nonnegative().default(0),
    unit: z.enum(STOCK_UNITS).default('piece'),
    defaultContainerId: objectIdSchema.optional(),
    /** Markets where this product is typically bought. */
    marketIds: z.array(objectIdSchema).max(40).optional(),
    /** When false, skip Open Food Facts name search on create. Default true. */
    enrichFromCatalog: z.boolean().optional(),
  })
  .strict();

export const updateProductSchema = z
  .object({
    name: z.string().min(1).max(160).optional(),
    brand: z.string().max(200).optional().nullable(),
    quantityLabel: z.string().max(120).optional().nullable(),
    description: z.string().max(4000).optional().nullable(),
    ingredientsText: z.string().max(8000).optional().nullable(),
    barcode: z.string().max(32).optional().nullable(),
    minQuantity: z.number().nonnegative().optional(),
    unit: z.enum(STOCK_UNITS).optional(),
    defaultContainerId: objectIdSchema.optional().nullable(),
    coverMediaId: objectIdSchema.optional().nullable(),
    /** Markets where this product is typically bought. */
    marketIds: z.array(objectIdSchema).max(40).optional(),
    /** When true, hide all Open Food Facts / catalog enrichment for this product. */
    suppressCatalog: z.boolean().optional(),
  })
  .strict();

/** Manual catalog re-query for a household product (optional custom search text). */
export const productQuerySchema = z
  .object({
    query: z.string().min(1).max(160).optional(),
  })
  .strict();


export const stockAddSchema = z
  .object({
    productId: objectIdSchema.optional(),
    barcode: z.string().max(32).optional(),
    name: z.string().min(1).max(160).optional(),
    quantity: z.number().positive().default(1),
    /** Omit to use the product's unit (or piece for brand-new products). */
    unit: z.enum(STOCK_UNITS).optional(),
    /**
     * Omit to use the product's default place.
     * null = explicitly unplaced (Food & Supplies).
     */
    containerId: objectIdSchema.nullable().optional(),
    expiresOn: dateOnlySchema.optional(),
    openedOn: dateOnlySchema.optional(),
    marketId: objectIdSchema.optional(),
    priceCents: z.number().int().nonnegative().optional(),
  })
  .strict()
  .refine((d) => d.productId || d.barcode || d.name, {
    message: 'productId, barcode, or name required',
  });

export const stockConsumeSchema = z
  .object({
    quantity: z.number().positive().default(1),
    reason: z.enum(['consume', 'waste']).default('consume'),
    note: z.string().max(200).optional(),
  })
  .strict();

export const stockOpenSchema = z
  .object({
    openedOn: dateOnlySchema.optional(),
  })
  .strict();

export const stockLotUpdateSchema = z
  .object({
    expiresOn: dateOnlySchema.nullable().optional(),
    containerId: objectIdSchema.nullable().optional(),
  })
  .strict()
  .refine((d) => d.expiresOn !== undefined || d.containerId !== undefined, {
    message: 'expiresOn or containerId required',
  });

export const shoppingItemCreateSchema = z
  .object({
    productId: objectIdSchema.optional(),
    label: z.string().min(1).max(160).optional(),
    quantity: z.number().positive().default(1),
    unit: z.enum(STOCK_UNITS).default('piece'),
    marketId: objectIdSchema.optional(),
  })
  .strict()
  .refine((d) => d.productId || d.label, { message: 'productId or label required' });

export const shoppingItemUpdateSchema = z
  .object({
    quantity: z.number().positive().optional(),
    marketId: objectIdSchema.nullable().optional(),
    label: z.string().min(1).max(160).optional(),
  })
  .strict()
  .refine(
    (d) => d.quantity !== undefined || d.marketId !== undefined || d.label !== undefined,
    { message: 'quantity, marketId, or label required' },
  );

export const shoppingBoughtSchema = z
  .object({
    quantity: z.number().positive().optional(),
    /** Omit = product default; null = unplaced. */
    containerId: objectIdSchema.nullable().optional(),
    expiresOn: dateOnlySchema.optional(),
    marketId: objectIdSchema.optional(),
    priceCents: z.number().int().nonnegative().optional(),
  })
  .strict();

export const priceObserveSchema = z
  .object({
    productId: objectIdSchema,
    marketId: objectIdSchema,
    priceCents: z.number().int().nonnegative(),
    seenAt: z.string().datetime().optional(),
  })
  .strict();

export const searchQuerySchema = z
  .object({
    q: z.string().min(1).max(120),
  })
  .strict();

export const setCoverSchema = z
  .object({
    mediaId: objectIdSchema,
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;
export type CreateHouseholdInput = z.infer<typeof createHouseholdSchema>;
export type UpdateHouseholdInput = z.infer<typeof updateHouseholdSchema>;
export type CreateMemberInput = z.infer<typeof createMemberSchema>;
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>;
export type InviteCreateInput = z.infer<typeof inviteCreateSchema>;
export type CreateContainerInput = z.infer<typeof createContainerSchema>;
export type CreateItemInput = z.infer<typeof createItemSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type StockAddInput = z.infer<typeof stockAddSchema>;
export type FieldDefinitionInput = z.infer<typeof fieldDefinitionSchema>;

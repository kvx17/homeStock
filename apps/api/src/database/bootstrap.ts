import argon2 from 'argon2';
import { ObjectId } from 'mongodb';
import { MARKET_PRESETS, SCHEMA_VERSION, buildSearchText } from '@homestock/shared';
import { env } from '../config/env';
import { logger } from '../common/logger';
import { cols } from './collections';
import { getDb } from './mongo';

export async function bootstrapDatabase(): Promise<void> {
  const db = getDb();
  const c = cols(db);

  // Fresh DBs have no users collection yet — listIndexes throws NamespaceNotFound (26).
  let userIndexes: Awaited<ReturnType<typeof c.users.indexes>> = [];
  try {
    userIndexes = await c.users.indexes();
  } catch (err) {
    const code = (err as { code?: number }).code;
    if (code !== 26) throw err;
  }
  const emailIndex = userIndexes.find((index) => index.name === 'email_1');
  if (emailIndex && !emailIndex.partialFilterExpression) {
    await c.users.dropIndex('email_1');
  }

  await Promise.all([
    c.users.createIndex(
      { email: 1 },
      {
        unique: true,
        name: 'email_1',
        partialFilterExpression: { email: { $type: 'string' } },
      },
    ),
    c.users.createIndex(
      { username: 1 },
      {
        unique: true,
        name: 'username_1',
        partialFilterExpression: { username: { $type: 'string' } },
      },
    ),
    c.memberships.createIndex({ userId: 1, householdId: 1 }, { unique: true }),
    c.memberships.createIndex({ householdId: 1 }),
    c.sessions.createIndex({ tokenHash: 1 }, { unique: true }),
    c.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    c.sessions.createIndex({ userId: 1 }),
    c.apiTokens.createIndex({ tokenHash: 1 }, { unique: true }),
    c.apiTokens.createIndex({ householdId: 1, userId: 1 }),
    c.invites.createIndex({ tokenHash: 1 }, { unique: true }),
    c.invites.createIndex({ householdId: 1, email: 1 }),
    c.invites.createIndex({ householdId: 1, username: 1 }),
    c.rooms.createIndex({ householdId: 1, sortOrder: 1 }),
    c.rooms.createIndex({ householdId: 1, searchText: 1 }),
    c.containers.createIndex({ householdId: 1, parentId: 1, sortOrder: 1 }),
    c.containers.createIndex({ householdId: 1, ancestorIds: 1 }),
    c.containers.createIndex({ publicCode: 1 }, { unique: true }),
    c.containers.createIndex({ householdId: 1, searchText: 1 }),
    c.fieldDefinitions.createIndex({ householdId: 1, key: 1 }, { unique: true }),
    c.items.createIndex({ householdId: 1, containerId: 1 }),
    c.items.createIndex({ publicCode: 1 }, { unique: true }),
    c.items.createIndex({ householdId: 1, searchText: 1 }),
    c.media.createIndex({ householdId: 1, ownerType: 1, ownerId: 1 }),
    c.markets.createIndex({ householdId: 1, name: 1 }),
    c.catalogProducts.createIndex({ barcode: 1 }, { unique: true }),
    c.products.createIndex(
      { householdId: 1, barcode: 1 },
      { unique: true, partialFilterExpression: { barcode: { $type: 'string' } } },
    ),
    c.products.createIndex({ householdId: 1, searchText: 1 }),
    c.productOffers.createIndex({ householdId: 1, productId: 1, marketId: 1 }, { unique: true }),
    c.priceObservations.createIndex({ householdId: 1, productId: 1, seenAt: -1 }),
    c.stockLots.createIndex({ householdId: 1, productId: 1 }),
    c.stockLots.createIndex({ householdId: 1, expiresOn: 1 }),
    c.stockMovements.createIndex({ householdId: 1, productId: 1, createdAt: -1 }),
    c.shoppingItems.createIndex({ householdId: 1, checkedAt: 1, sortOrder: 1 }),
    c.auditEvents.createIndex({ createdAt: -1 }),
    c.auditEvents.createIndex({ householdId: 1, createdAt: -1 }),
    c.tableLayouts.createIndex({ householdId: 1, userId: 1, containerId: 1 }, { unique: true }),
  ]);

  // Text indexes for search (best-effort; ignore if already exist with different options)
  try {
    await c.products.createIndex({ searchText: 'text', name: 'text' }, { name: 'products_text' });
  } catch {
    /* exists */
  }
  try {
    await c.items.createIndex({ searchText: 'text', name: 'text' }, { name: 'items_text' });
  } catch {
    /* exists */
  }
  try {
    await c.containers.createIndex({ searchText: 'text', name: 'text' }, { name: 'containers_text' });
  } catch {
    /* exists */
  }
  try {
    await c.rooms.createIndex({ searchText: 'text', name: 'text' }, { name: 'rooms_text' });
  } catch {
    /* exists */
  }

  await seedSuperAdmin(c);
  logger.info('Database bootstrap complete');
}

async function seedSuperAdmin(c: ReturnType<typeof cols>): Promise<void> {
  const existing = await c.users.findOne({ isSuperAdmin: true });
  if (existing) return;

  if (!env.superadminPassword) {
    logger.warn('No SUPERADMIN_PASSWORD set; skipping super-admin seed');
    return;
  }

  const now = new Date();
  const passwordHash = await argon2.hash(env.superadminPassword, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const userId = new ObjectId();
  await c.users.insertOne({
    _id: userId,
    email: env.superadminEmail,
    passwordHash,
    displayName: 'Super Admin',
    isSuperAdmin: true,
    mustChangePassword: true,
    createdAt: now,
    updatedAt: now,
  });

  const householdId = new ObjectId();
  await c.households.insertOne({
    _id: householdId,
    name: env.firstHouseholdName,
    timezone: 'Europe/Bratislava',
    currency: 'EUR',
    locale: 'en',
    schemaVersion: SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
  });

  // Super-admin is break-glass; create optional household admin if email provided
  let adminUserId = userId;
  if (env.firstHouseholdAdminEmail && env.firstHouseholdAdminEmail !== env.superadminEmail) {
    const adminId = new ObjectId();
    // Temporary password same as superadmin until invite/reset — better: require invite.
    // For setup simplicity, create admin with mustChangePassword and same temp password.
    await c.users.insertOne({
      _id: adminId,
      email: env.firstHouseholdAdminEmail,
      passwordHash,
      displayName: 'Household Admin',
      isSuperAdmin: false,
      mustChangePassword: true,
      createdAt: now,
      updatedAt: now,
    });
    adminUserId = adminId;
  }

  await c.memberships.insertOne({
    _id: new ObjectId(),
    userId: adminUserId,
    householdId,
    role: 'admin',
    createdAt: now,
  });

  // Seed Slovak market presets for first household
  await c.markets.insertMany(
    MARKET_PRESETS.map((p, i) => ({
      _id: new ObjectId(),
      householdId,
      schemaVersion: SCHEMA_VERSION,
      createdAt: now,
      updatedAt: now,
      createdBy: adminUserId,
      name: p.name,
      kind: p.kind,
      presetKey: p.key,
      active: true,
      sortHint: i,
    })) as never,
  );

  await c.auditEvents.insertOne({
    _id: new ObjectId(),
    actorId: userId,
    action: 'bootstrap.seed',
    householdId,
    createdAt: now,
    meta: { searchNote: buildSearchText(env.firstHouseholdName) },
  });

  logger.info({ email: env.superadminEmail }, 'Seeded super-admin');
}

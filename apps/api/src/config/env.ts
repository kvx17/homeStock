import path from 'node:path';

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 3000),
  mongodbUri: required(
    'MONGODB_URI',
    'mongodb://homestock:homestock@127.0.0.1:27017/homestock?authSource=homestock&replicaSet=rs0&directConnection=true',
  ),
  sessionSecret: required('SESSION_SECRET', 'dev-session-secret-change-me-please'),
  uploadDir: path.resolve(process.env.UPLOAD_DIR ?? path.join(process.cwd(), 'uploads')),
  cookieSecure: (process.env.COOKIE_SECURE ?? 'false') === 'true',
  superadminEmail: (process.env.SUPERADMIN_EMAIL ?? 'admin@homestock.local').toLowerCase(),
  superadminPassword: process.env.SUPERADMIN_PASSWORD ?? '',
  firstHouseholdName: process.env.FIRST_HOUSEHOLD_NAME ?? 'Home',
  firstHouseholdAdminEmail: process.env.FIRST_HOUSEHOLD_ADMIN_EMAIL?.toLowerCase() ?? '',
  logLevel: process.env.LOG_LEVEL ?? 'info',
  appVersion: process.env.APP_VERSION ?? '1.0.0',
  isProd: (process.env.NODE_ENV ?? 'development') === 'production',
  /** Optional Open EAN/GTIN Database userid (https://www.opengtindb.org/). */
  openGtinDbUserId: process.env.OPENGTINDB_USERID?.trim() || '',
};

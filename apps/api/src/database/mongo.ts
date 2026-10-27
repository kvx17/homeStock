import { Db, MongoClient } from 'mongodb';
import { env } from '../config/env';
import { logger } from '../common/logger';

let client: MongoClient | null = null;
let db: Db | null = null;

export async function connectMongo(): Promise<Db> {
  if (db) return db;
  client = new MongoClient(env.mongodbUri, {
    maxPoolSize: 10,
  });
  await client.connect();
  db = client.db();
  logger.info('Connected to MongoDB');
  return db;
}

export function getDb(): Db {
  if (!db) throw new Error('MongoDB not connected');
  return db;
}

export function getClient(): MongoClient {
  if (!client) throw new Error('MongoDB not connected');
  return client;
}

export async function closeMongo(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}

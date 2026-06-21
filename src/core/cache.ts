import fs from 'node:fs/promises';
import path from 'node:path';

const CONFIG_DIR = path.join(process.env.HOME || '~', '.zhiwho');
const CACHE_FILE = path.join(CONFIG_DIR, 'cache-db.json');
const CACHE_VERSION = 1;

interface CacheRecord<T = unknown> {
  updatedAt: string;
  value: T;
}

interface CacheDatabase {
  version: number;
  records: Record<string, CacheRecord>;
}

async function loadDatabase(): Promise<CacheDatabase> {
  try {
    const raw = await fs.readFile(CACHE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<CacheDatabase>;
    if (parsed.version !== CACHE_VERSION || !parsed.records) {
      return { version: CACHE_VERSION, records: {} };
    }
    return { version: CACHE_VERSION, records: parsed.records };
  } catch {
    return { version: CACHE_VERSION, records: {} };
  }
}

async function saveDatabase(database: CacheDatabase): Promise<void> {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  const temporaryFile = CACHE_FILE + '.tmp';
  await fs.writeFile(temporaryFile, JSON.stringify(database, null, 2));
  await fs.rename(temporaryFile, CACHE_FILE);
}

export interface CacheMeta {
  updatedAt: string;
  ageMs: number;
}

export async function readCache<T>(key: string): Promise<{ value: T; meta: CacheMeta } | null> {
  const database = await loadDatabase();
  const record = database.records[key] as CacheRecord<T> | undefined;
  if (!record) return null;
  const updatedAtMs = Date.parse(record.updatedAt);
  return {
    value: record.value,
    meta: {
      updatedAt: record.updatedAt,
      ageMs: Number.isFinite(updatedAtMs) ? Math.max(0, Date.now() - updatedAtMs) : 0,
    },
  };
}

export async function writeCache<T>(key: string, value: T): Promise<void> {
  const database = await loadDatabase();
  database.records[key] = {
    updatedAt: new Date().toISOString(),
    value,
  };
  await saveDatabase(database);
}

export async function getCacheMeta(key: string): Promise<CacheMeta | null> {
  const cached = await readCache<unknown>(key);
  return cached?.meta ?? null;
}

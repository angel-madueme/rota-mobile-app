import { PrismaClient as GlobalPrismaClient } from '../generated/global/index.js';
import { PrismaClient as ShardPrismaClient } from '../generated/shard/index.js';
import { getDbConfig } from '../config/db-env.js';

export type Mode = 'write' | 'read';

interface DatabasePair<T> {
  write: T;
  read: T;
}

interface ClientRegistry {
  global: DatabasePair<GlobalPrismaClient>;
  shards: Record<number, DatabasePair<ShardPrismaClient>>;
}

function withConnectionLimit(rawUrl: string, limit: number = 10): string {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', String(limit));
    }
    return parsed.toString();
  } catch {
    // If URL parsing fails for any reason, return as-is
    return rawUrl;
  }
}

function createClients(): ClientRegistry {
  const cfg = getDbConfig();

  // 1. Global client pair
  const globalWriteUrl = withConnectionLimit(cfg.DATABASE_URL, 10);
  const globalWrite = new GlobalPrismaClient({
    datasources: { db: { url: globalWriteUrl } },
  });

  const globalRead =
    cfg.DATABASE_READ_URL === cfg.DATABASE_URL
      ? globalWrite
      : new GlobalPrismaClient({
          datasources: { db: { url: withConnectionLimit(cfg.DATABASE_READ_URL, 10) } },
        });

  // 2. Shard client pairs
  const shard0WriteUrl = withConnectionLimit(cfg.SHARD_0_URL, 10);
  const shard0Write = new ShardPrismaClient({
    datasources: { db: { url: shard0WriteUrl } },
  });
  const shard0Read =
    cfg.SHARD_0_READ_URL === cfg.SHARD_0_URL
      ? shard0Write
      : new ShardPrismaClient({
          datasources: { db: { url: withConnectionLimit(cfg.SHARD_0_READ_URL, 10) } },
        });

  const shard1WriteUrl = withConnectionLimit(cfg.SHARD_1_URL, 10);
  const shard1Write = new ShardPrismaClient({
    datasources: { db: { url: shard1WriteUrl } },
  });
  const shard1Read =
    cfg.SHARD_1_READ_URL === cfg.SHARD_1_URL
      ? shard1Write
      : new ShardPrismaClient({
          datasources: { db: { url: withConnectionLimit(cfg.SHARD_1_READ_URL, 10) } },
        });

  return {
    global: { write: globalWrite, read: globalRead },
    shards: {
      0: { write: shard0Write, read: shard0Read },
      1: { write: shard1Write, read: shard1Read },
    },
  };
}

// Preserve singletons across hot reload in development
interface CustomGlobal {
  __rota_db_clients?: ClientRegistry;
}

const customGlobal = globalThis as unknown as CustomGlobal;

if (!customGlobal.__rota_db_clients) {
  customGlobal.__rota_db_clients = createClients();
}

const registry: ClientRegistry = customGlobal.__rota_db_clients;

export function getGlobal(mode: Mode = 'write'): GlobalPrismaClient {
  return registry.global[mode];
}

export function getShardClient(shardIndex: number, mode: Mode = 'write'): ShardPrismaClient {
  const shard = registry.shards[shardIndex];
  if (!shard) {
    throw new Error(`Unknown shard index: ${shardIndex}`);
  }
  return shard[mode];
}

export async function disconnectAll(): Promise<void> {
  const promises: Promise<void>[] = [];
  promises.push(registry.global.write.$disconnect());
  if (registry.global.read !== registry.global.write) {
    promises.push(registry.global.read.$disconnect());
  }

  for (const pair of Object.values(registry.shards)) {
    promises.push(pair.write.$disconnect());
    if (pair.read !== pair.write) {
      promises.push(pair.read.$disconnect());
    }
  }

  await Promise.all(promises);
}

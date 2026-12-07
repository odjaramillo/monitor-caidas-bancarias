import type { Status } from './levels.js';
import type { StatusStore } from './status-store.js';

// What the status cache needs from a Redis client. The real client from redis.ts fits it.
export interface RedisKeyValue {
  get(key: string): Promise<string | null>;
  set(
    key: string,
    value: string,
    options: { expiration: { type: 'EX'; value: number } }
  ): Promise<unknown>;
}

// The cache holds one key: the last status as JSON. Keys of the limits (#30) use other names.
export const STATUS_KEY = 'status';
// The worker writes every 30 s (STATUS_INTERVAL_MS). The value lives as long as one interval,
// so a dead worker leaves no status older than that in the cache. The memory copy in
// createCachedStatusStore covers the short gap between the expiry and the next write.
export const STATUS_TTL_SECONDS = 30;

export function createRedisStatusStore(redis: RedisKeyValue, key = STATUS_KEY): StatusStore {
  return {
    async get() {
      const raw = await redis.get(key);
      return raw === null ? undefined : (JSON.parse(raw) as Status);
    },
    async set(status) {
      await redis.set(key, JSON.stringify(status), {
        expiration: { type: 'EX', value: STATUS_TTL_SECONDS }
      });
    }
  };
}

export interface CachedStatusStoreDeps {
  // Shared between API instances. Can be slow, empty or down.
  cache: StatusStore;
  // The copy of this process. Always answers.
  memory: StatusStore;
  log: { error(obj: object, msg: string): void };
}

// createCachedStatusStore reads the cache first and writes both. A cache that fails or has no
// value never fails the caller: the memory copy answers, and the failure goes to the log.
export function createCachedStatusStore({
  cache,
  memory,
  log
}: CachedStatusStoreDeps): StatusStore {
  return {
    async get() {
      try {
        const cached = await cache.get();
        if (cached) return cached;
      } catch (err) {
        log.error({ err }, 'status cache read failed');
      }
      return memory.get();
    },
    async set(status) {
      await memory.set(status);
      try {
        await cache.set(status);
      } catch (err) {
        log.error({ err }, 'status cache write failed');
      }
    }
  };
}

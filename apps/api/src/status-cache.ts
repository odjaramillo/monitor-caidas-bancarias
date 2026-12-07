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

// A Redis socket can stay connected and stop answering. A call to the cache never waits longer.
export const CACHE_TIMEOUT_MS = 500;
// While Redis is down, every request fails its read. The log gets one line per window.
export const LOG_THROTTLE_MS = 30_000;

// withTimeout races the call against a timer. The timer always ends, so no timer outlives the call.
// The rate limiter of #30 uses it too, so a Redis that stops answering never holds a request.
export async function withTimeout<T>(call: () => Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`status cache timed out after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([call(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// everyWindow returns a gate. It opens once at the first call, then once per LOG_THROTTLE_MS.
function everyWindow(now: () => number): () => boolean {
  let last: number | undefined;
  return () => {
    const at = now();
    if (last !== undefined && at - last < LOG_THROTTLE_MS) return false;
    last = at;
    return true;
  };
}

export interface CachedStatusStoreDeps {
  // Shared between API instances. Can be slow, empty or down.
  cache: StatusStore;
  // The copy of this process. Always answers.
  memory: StatusStore;
  log: { error(obj: object, msg: string): void };
  // The longest wait for one call to the cache. Defaults to CACHE_TIMEOUT_MS.
  timeoutMs?: number;
  // The clock of the read-failure throttle. Defaults to Date.now.
  now?: () => number;
}

// createCachedStatusStore reads the cache first and writes both. A cache that fails or has no
// value never fails the caller: the memory copy answers, and the failure goes to the log.
// A call that exceeds timeoutMs counts as a failure. Only the read-failure log is throttled,
// because the worker writes once per interval and a request reads.
export function createCachedStatusStore({
  cache,
  memory,
  log,
  timeoutMs = CACHE_TIMEOUT_MS,
  now = Date.now
}: CachedStatusStoreDeps): StatusStore {
  const mayLogRead = everyWindow(now);
  return {
    async get() {
      try {
        const cached = await withTimeout(() => cache.get(), timeoutMs);
        if (cached) return cached;
      } catch (err) {
        if (mayLogRead()) log.error({ err }, 'status cache read failed');
      }
      return memory.get();
    },
    async set(status) {
      await memory.set(status);
      try {
        await withTimeout(() => cache.set(status), timeoutMs);
      } catch (err) {
        log.error({ err }, 'status cache write failed');
      }
    }
  };
}

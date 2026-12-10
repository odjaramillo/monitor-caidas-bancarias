import { REDIS_TIMEOUT_MS, withTimeout } from './redis.js';

// What a limit answers: let the request pass, or say how long until the window reopens.
export type ConsumeResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

// A fixed-window counter (#30). The first consume of a key starts its window. The window ends
// windowSeconds later, and the count starts again. The memory backup of #38 sits behind this interface.
export interface RateLimiter {
  // Takes one unit of key. At most limit units fit in the window.
  consume(key: string, limit: number, windowSeconds: number): Promise<ConsumeResult>;
  // Gives back one unit of key, for a request that did not save its report. The count never goes below 0.
  release(key: string): Promise<void>;
}

// The whole seconds left in the window, and never less than 1: a client that waits 0 s fails again.
function retryAfter(msLeft: number): number {
  return Math.max(1, Math.ceil(msLeft / 1000));
}

interface MemoryWindow {
  count: number;
  endsAt: number;
}

// The most keys that the memory limiter keeps. The device key holds a UUID that the client
// chooses, so without a cap the map grows with every new UUID.
export const MAX_MEMORY_KEYS = 20_000;

// Makes room for one new key when the map is full. First it deletes every window that ended.
// If the map is still full, it deletes the oldest keys (the map keeps insertion order).
// An evicted key loses its window, so its next request passes: the limit fails open for it.
function makeRoom(windows: Map<string, MemoryWindow>, at: number, maxKeys: number): void {
  if (windows.size < maxKeys) return;
  for (const [key, window] of windows) {
    if (at >= window.endsAt) windows.delete(key);
  }
  for (const key of windows.keys()) {
    if (windows.size < maxKeys) return;
    windows.delete(key);
  }
}

// Keeps the counters in this process. The API uses it without REDIS_URL, and the tests use it
// with a fake clock. Each instance has its own counters, so two instances do not share a limit.
// It keeps at most maxKeys keys (see makeRoom).
export function createMemoryRateLimiter({
  now = Date.now,
  maxKeys = MAX_MEMORY_KEYS
}: { now?: () => number; maxKeys?: number } = {}): RateLimiter {
  const windows = new Map<string, MemoryWindow>();
  return {
    async consume(key, limit, windowSeconds) {
      const at = now();
      const current = windows.get(key);
      if (!current || at >= current.endsAt) {
        // A new window goes to the end of the insertion order, so it is the last to go.
        windows.delete(key);
        makeRoom(windows, at, maxKeys);
        windows.set(key, { count: 1, endsAt: at + windowSeconds * 1000 });
        return { allowed: true };
      }
      if (current.count >= limit) {
        return { allowed: false, retryAfterSeconds: retryAfter(current.endsAt - at) };
      }
      current.count += 1;
      return { allowed: true };
    },
    async release(key) {
      const current = windows.get(key);
      if (!current) return;
      if (current.count <= 1) windows.delete(key);
      else current.count -= 1;
    }
  };
}

// What the limiter needs from a Redis client. The real client from redis.ts fits it.
export interface RedisEval {
  eval(script: string, options: { keys: string[]; arguments: string[] }): Promise<unknown>;
}

// One script does the whole step, so Redis never runs half of it. A crash between INCR and
// PEXPIRE cannot leave a key without a TTL. A blocked call gives its unit back at once, so the
// count never passes the limit and release() gives back a real unit.
// KEYS[1] is the key, ARGV[1] the limit and ARGV[2] the window in milliseconds.
// The script returns {1 or 0 for allowed, milliseconds left in the window}.
const CONSUME_SCRIPT = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[2]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  ttl = tonumber(ARGV[2])
end
if count > tonumber(ARGV[1]) then
  redis.call('DECR', KEYS[1])
  return {0, ttl}
end
return {1, ttl}`;

// Gives back one unit. At 1 or less the key goes away, so the count never goes below 0.
const RELEASE_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]))
if not count then return 0 end
if count <= 1 then
  redis.call('DEL', KEYS[1])
else
  redis.call('DECR', KEYS[1])
end
return 0`;

export interface RedisRateLimiterOptions {
  // Put before every key, so the limits do not mix with other data in the same Redis.
  prefix?: string;
  // The longest wait for one call. Defaults to REDIS_TIMEOUT_MS.
  timeoutMs?: number;
}

// Keeps the counters in Redis, so every API instance shares them. A call that fails or exceeds
// the timeout rejects, and the caller decides what to do (the API counts in memory, see below).
export function createRedisRateLimiter(
  redis: RedisEval,
  { prefix = 'ratelimit:', timeoutMs = REDIS_TIMEOUT_MS }: RedisRateLimiterOptions = {}
): RateLimiter {
  return {
    async consume(key, limit, windowSeconds) {
      const reply = await withTimeout(
        () =>
          redis.eval(CONSUME_SCRIPT, {
            keys: [prefix + key],
            arguments: [String(limit), String(windowSeconds * 1000)]
          }),
        timeoutMs
      );
      const [allowed, msLeft] = reply as [number, number];
      return allowed === 1
        ? { allowed: true }
        : { allowed: false, retryAfterSeconds: retryAfter(msLeft) };
    },
    async release(key) {
      await withTimeout(
        () => redis.eval(RELEASE_SCRIPT, { keys: [prefix + key], arguments: [] }),
        timeoutMs
      );
    }
  };
}

export interface FallbackRateLimiterOptions {
  // The most units that one IP key may take in the fallback, below the normal IP limit.
  fallbackIpMax: number;
  // Gets the error each time the primary fails. The caller logs it.
  onFallback?: (err: unknown) => void;
}

// The prefix of the IP keys that rate-limit-hook.ts builds.
const IP_KEY_PREFIX = 'ip:';

// Uses the primary while it answers. When a call to the primary fails, the same call goes to the
// fallback, so a Redis outage never removes the limits (#38). The fallback counts each instance
// alone, so an IP key takes at most fallbackIpMax units there. A device key keeps its limit:
// it is already 1 per pair. Each call tries the primary again, so the counters go back to Redis
// as soon as Redis answers.
export function createFallbackRateLimiter(
  primary: RateLimiter,
  fallback: RateLimiter,
  { fallbackIpMax, onFallback }: FallbackRateLimiterOptions
): RateLimiter {
  return {
    async consume(key, limit, windowSeconds) {
      try {
        return await primary.consume(key, limit, windowSeconds);
      } catch (err) {
        onFallback?.(err);
        const max = key.startsWith(IP_KEY_PREFIX) ? Math.min(limit, fallbackIpMax) : limit;
        return fallback.consume(key, max, windowSeconds);
      }
    },
    async release(key) {
      try {
        await primary.release(key);
      } catch (err) {
        onFallback?.(err);
        await fallback.release(key);
      }
    }
  };
}

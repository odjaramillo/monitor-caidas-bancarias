import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  MAX_MEMORY_KEYS,
  createMemoryRateLimiter,
  createRedisRateLimiter,
  type RateLimiter
} from './rate-limiter.js';
import { createRedisClient } from './redis.js';
import { TEST_REDIS_URL } from './testing/redis.js';

const WINDOW = 60;
// Every key of this file run lives under one prefix, so the cleanup deletes only its own keys.
const prefix = `ratelimit-test:${randomUUID()}:`;
const redis = createRedisClient(TEST_REDIS_URL, { error: () => undefined });

beforeAll(() => redis.connect());
afterAll(async () => {
  try {
    for await (const keys of redis.scanIterator({ MATCH: `${prefix}*`, COUNT: 100 })) {
      if (keys.length > 0) await redis.del(keys);
    }
  } finally {
    await redis.close();
  }
});

// What a test needs from an implementation: the limiter, and a way to end the window of a key.
interface Harness {
  limiter: RateLimiter;
  endWindow(key: string): Promise<void>;
}

const implementations: [string, () => Harness][] = [
  [
    'memory',
    () => {
      let clock = 1_000_000;
      return {
        limiter: createMemoryRateLimiter({ now: () => clock }),
        endWindow: async () => {
          clock += WINDOW * 1000;
        }
      };
    }
  ],
  [
    'redis',
    () => ({
      limiter: createRedisRateLimiter(redis, { prefix }),
      // The window ends when Redis expires the key. A real wait of 60 s would make the test slow.
      endWindow: async (key) => {
        await redis.pExpire(prefix + key, 1);
      }
    })
  ]
];

// The two implementations pass the same suite, so the Redis one can replace the memory one (#38).
describe.each(implementations)('RateLimiter (%s)', (_name, create) => {
  const newKey = () => `key:${randomUUID()}`;

  it('allows the calls up to the limit', async () => {
    const { limiter } = create();
    const key = newKey();

    const results = [
      await limiter.consume(key, 3, WINDOW),
      await limiter.consume(key, 3, WINDOW),
      await limiter.consume(key, 3, WINDOW)
    ];

    expect(results).toEqual([{ allowed: true }, { allowed: true }, { allowed: true }]);
  });

  it('blocks the next call and says how many whole seconds are left in the window', async () => {
    const { limiter } = create();
    const key = newKey();
    await limiter.consume(key, 1, WINDOW);

    const blocked = await limiter.consume(key, 1, WINDOW);

    expect(blocked).toEqual({ allowed: false, retryAfterSeconds: expect.any(Number) });
    if (blocked.allowed) throw new Error('expected a blocked answer');
    expect(Number.isInteger(blocked.retryAfterSeconds)).toBe(true);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(WINDOW);
  });

  it('keeps every key apart', async () => {
    const { limiter } = create();
    const [first, second] = [newKey(), newKey()];
    await limiter.consume(first, 1, WINDOW);

    expect(await limiter.consume(first, 1, WINDOW)).toMatchObject({ allowed: false });
    expect(await limiter.consume(second, 1, WINDOW)).toEqual({ allowed: true });
  });

  it('opens the window again when it ends', async () => {
    const { limiter, endWindow } = create();
    const key = newKey();
    await limiter.consume(key, 1, WINDOW);
    await endWindow(key);

    await vi.waitFor(async () => {
      expect(await limiter.consume(key, 1, WINDOW)).toEqual({ allowed: true });
    });
    expect(await limiter.consume(key, 1, WINDOW)).toMatchObject({ allowed: false });
  });

  it('gives back one unit on release', async () => {
    const { limiter } = create();
    const key = newKey();
    await limiter.consume(key, 1, WINDOW);

    await limiter.release(key);

    expect(await limiter.consume(key, 1, WINDOW)).toEqual({ allowed: true });
    expect(await limiter.consume(key, 1, WINDOW)).toMatchObject({ allowed: false });
  });

  it('never goes below 0 on release', async () => {
    const { limiter } = create();
    const [unknown, used] = [newKey(), newKey()];

    await limiter.release(unknown);
    await limiter.release(unknown);
    await limiter.consume(used, 2, WINDOW);
    await limiter.release(used);
    await limiter.release(used);

    expect(await limiter.consume(unknown, 1, WINDOW)).toEqual({ allowed: true });
    expect(await limiter.consume(unknown, 1, WINDOW)).toMatchObject({ allowed: false });
    expect(await limiter.consume(used, 2, WINDOW)).toEqual({ allowed: true });
    expect(await limiter.consume(used, 2, WINDOW)).toEqual({ allowed: true });
    expect(await limiter.consume(used, 2, WINDOW)).toMatchObject({ allowed: false });
  });

  it('does not count a blocked call, so one release makes room for one call', async () => {
    const { limiter } = create();
    const key = newKey();
    await limiter.consume(key, 2, WINDOW);
    await limiter.consume(key, 2, WINDOW);
    await limiter.consume(key, 2, WINDOW);
    await limiter.consume(key, 2, WINDOW);

    await limiter.release(key);

    expect(await limiter.consume(key, 2, WINDOW)).toEqual({ allowed: true });
    expect(await limiter.consume(key, 2, WINDOW)).toMatchObject({ allowed: false });
  });

  it('never allows more than the limit when the calls arrive together', async () => {
    const { limiter } = create();
    const key = newKey();

    const results = await Promise.all(
      Array.from({ length: 20 }, () => limiter.consume(key, 5, WINDOW))
    );

    expect(results.filter((result) => result.allowed)).toHaveLength(5);
  });
});

describe('createMemoryRateLimiter', () => {
  it('counts the seconds left from the clock and rounds up to a whole second', async () => {
    let clock = 5_000;
    const limiter = createMemoryRateLimiter({ now: () => clock });
    await limiter.consume('k', 1, WINDOW);

    clock += 10_500;
    expect(await limiter.consume('k', 1, WINDOW)).toEqual({
      allowed: false,
      retryAfterSeconds: 50
    });
    clock += 49_400;
    expect(await limiter.consume('k', 1, WINDOW)).toEqual({ allowed: false, retryAfterSeconds: 1 });
  });

  it('opens the window again at the exact end and starts a new one from there', async () => {
    let clock = 5_000;
    const limiter = createMemoryRateLimiter({ now: () => clock });
    await limiter.consume('k', 1, WINDOW);

    clock += WINDOW * 1000 - 1;
    expect(await limiter.consume('k', 1, WINDOW)).toMatchObject({ allowed: false });
    clock += 1;
    expect(await limiter.consume('k', 1, WINDOW)).toEqual({ allowed: true });
    clock += 1_000;
    expect(await limiter.consume('k', 1, WINDOW)).toEqual({
      allowed: false,
      retryAfterSeconds: 59
    });
  });

  it('deletes the windows that ended before it evicts a live key', async () => {
    let clock = 5_000;
    const limiter = createMemoryRateLimiter({ now: () => clock, maxKeys: 3 });
    await limiter.consume('live', 1, 600);
    await limiter.consume('old-a', 1, WINDOW);
    await limiter.consume('old-b', 1, WINDOW);

    clock += WINDOW * 1000;
    await limiter.consume('new', 1, WINDOW);

    // The oldest key keeps its window, because the two ended windows made the room.
    expect(await limiter.consume('live', 1, 600)).toMatchObject({ allowed: false });
    expect(await limiter.consume('new', 1, WINDOW)).toMatchObject({ allowed: false });
  });

  it('keeps at most maxKeys keys and evicts the oldest first', async () => {
    const limiter = createMemoryRateLimiter({ now: () => 5_000, maxKeys: 5 });
    const keys = Array.from({ length: 15 }, (_, index) => `k${index}`);
    for (const key of keys) await limiter.consume(key, 1, WINDOW);

    // The five newest keys are still blocked. The oldest key lost its window, so it passes.
    for (const key of keys.slice(-5)) {
      expect(await limiter.consume(key, 1, WINDOW)).toMatchObject({ allowed: false });
    }
    expect(await limiter.consume('k0', 1, WINDOW)).toEqual({ allowed: true });
  });

  it('keeps up to MAX_MEMORY_KEYS keys by default', async () => {
    const limiter = createMemoryRateLimiter({ now: () => 5_000 });
    for (let index = 0; index < MAX_MEMORY_KEYS; index += 1) {
      await limiter.consume(`k${index}`, 1, WINDOW);
    }

    expect(await limiter.consume('k0', 1, WINDOW)).toMatchObject({ allowed: false });
    await limiter.consume('one-more', 1, WINDOW);
    expect(await limiter.consume('k0', 1, WINDOW)).toEqual({ allowed: true });
  });

  it('uses the system clock by default', async () => {
    const limiter = createMemoryRateLimiter();
    await limiter.consume('k', 1, WINDOW);

    const blocked = await limiter.consume('k', 1, WINDOW);

    expect(blocked).toMatchObject({ allowed: false, retryAfterSeconds: WINDOW });
  });
});

describe('createRedisRateLimiter', () => {
  const newKey = () => `key:${randomUUID()}`;

  it('stores the counter under the prefix', async () => {
    const key = newKey();
    await createRedisRateLimiter(redis, { prefix }).consume(key, 5, WINDOW);

    expect(await redis.get(prefix + key)).toBe('1');
  });

  it('uses the prefix ratelimit: by default', async () => {
    const key = newKey();
    await createRedisRateLimiter(redis).consume(key, 5, WINDOW);

    try {
      expect(await redis.get(`ratelimit:${key}`)).toBe('1');
    } finally {
      await redis.del(`ratelimit:${key}`);
    }
  });

  it('gives the key a life of the window at its first call', async () => {
    const key = newKey();
    const limiter = createRedisRateLimiter(redis, { prefix });

    await limiter.consume(key, 1, WINDOW);
    const first = await redis.pTTL(prefix + key);
    await limiter.consume(key, 1, WINDOW);
    const second = await redis.pTTL(prefix + key);

    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThanOrEqual(WINDOW * 1000);
    // A blocked call does not start a new window.
    expect(second).toBeGreaterThan(0);
    expect(second).toBeLessThanOrEqual(first);
  });

  it('gives a TTL to a key that has none', async () => {
    const key = newKey();
    await redis.set(prefix + key, '0');

    await createRedisRateLimiter(redis, { prefix }).consume(key, 1, WINDOW);

    expect(await redis.pTTL(prefix + key)).toBeGreaterThan(0);
  });

  it('deletes the key when the last unit goes back', async () => {
    const key = newKey();
    const limiter = createRedisRateLimiter(redis, { prefix });
    await limiter.consume(key, 1, WINDOW);

    await limiter.release(key);

    expect(await redis.exists(prefix + key)).toBe(0);
  });

  it('keeps the window of the key when a unit goes back and others remain', async () => {
    const key = newKey();
    const limiter = createRedisRateLimiter(redis, { prefix });
    await limiter.consume(key, 2, WINDOW);
    await limiter.consume(key, 2, WINDOW);

    await limiter.release(key);

    expect(await redis.get(prefix + key)).toBe('1');
    expect(await redis.pTTL(prefix + key)).toBeGreaterThan(0);
  });

  it('rejects instead of waiting when Redis does not answer', async () => {
    const silent = { eval: () => new Promise<never>(() => undefined) };
    const limiter = createRedisRateLimiter(silent, { timeoutMs: 20 });

    await expect(limiter.consume('k', 1, WINDOW)).rejects.toThrow(/timed out/);
    await expect(limiter.release('k')).rejects.toThrow(/timed out/);
  });

  it('rejects while Redis is down', async () => {
    // Nothing listens on port 1, so every connection attempt is refused.
    const down = createRedisClient('redis://127.0.0.1:1', { error: () => undefined });
    down.connect().catch(() => undefined);
    const limiter = createRedisRateLimiter(down);
    const started = Date.now();

    try {
      await expect(limiter.consume('k', 1, WINDOW)).rejects.toThrow();
      await expect(limiter.release('k')).rejects.toThrow();
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      await down.close();
    }
  });
});

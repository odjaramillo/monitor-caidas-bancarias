import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Status } from './levels.js';
import { createRedisClient, type RedisClient } from './redis.js';
import {
  CACHE_TIMEOUT_MS,
  LOG_THROTTLE_MS,
  STATUS_KEY,
  STATUS_TTL_SECONDS,
  createCachedStatusStore,
  createRedisStatusStore,
  type RedisKeyValue
} from './status-cache.js';
import { createMemoryStatusStore, type StatusStore } from './status-store.js';
import { TEST_REDIS_URL } from './testing/redis.js';

const status: Status = { updatedAt: '2026-10-28T14:05:30.000Z', windowMinutes: 15, pairs: [] };
const older: Status = { ...status, updatedAt: '2026-10-28T14:00:00.000Z' };

function fakeRedis(value: string | null = null) {
  return { get: vi.fn().mockResolvedValue(value), set: vi.fn().mockResolvedValue('OK') };
}

describe('createRedisStatusStore', () => {
  it('keeps the status for 30 seconds', () => {
    expect(STATUS_TTL_SECONDS).toBe(30);
    expect(STATUS_KEY).toBe('status');
  });

  it('has no status when the key is empty', async () => {
    const store = createRedisStatusStore(fakeRedis(null));

    expect(await store.get()).toBeUndefined();
  });

  it('parses the JSON in the key', async () => {
    const store = createRedisStatusStore(fakeRedis(JSON.stringify(status)));

    expect(await store.get()).toEqual(status);
  });

  it('writes the JSON with a 30 second expiration', async () => {
    const redis = fakeRedis();

    await createRedisStatusStore(redis).set(status);

    expect(redis.set).toHaveBeenCalledOnce();
    expect(redis.set).toHaveBeenCalledWith('status', JSON.stringify(status), {
      expiration: { type: 'EX', value: 30 }
    });
  });

  it('uses the key it receives', async () => {
    const redis = fakeRedis(JSON.stringify(status));
    const store = createRedisStatusStore(redis, 'other');

    await store.set(status);
    await store.get();

    expect(redis.set).toHaveBeenCalledWith('other', expect.any(String), expect.anything());
    expect(redis.get).toHaveBeenCalledWith('other');
  });

  it('rejects when the value is not JSON', async () => {
    const store = createRedisStatusStore(fakeRedis('not json'));

    await expect(store.get()).rejects.toThrow(SyntaxError);
  });
});

describe('createCachedStatusStore', () => {
  function setup(cache: StatusStore) {
    const memory = createMemoryStatusStore();
    const log = { error: vi.fn() };
    return { memory, log, store: createCachedStatusStore({ cache, memory, log }) };
  }

  const failing = (err: Error): StatusStore => ({
    get: () => Promise.reject(err),
    set: () => Promise.reject(err)
  });

  it('writes the memory and the cache', async () => {
    const cache = createMemoryStatusStore();
    const { memory, store, log } = setup(cache);

    await store.set(status);

    expect(await memory.get()).toBe(status);
    expect(await cache.get()).toBe(status);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('logs a failed cache write and still saves the memory copy', async () => {
    const err = new Error('redis is down');
    const { memory, store, log } = setup(failing(err));

    await expect(store.set(status)).resolves.toBeUndefined();

    expect(log.error).toHaveBeenCalledWith({ err }, 'status cache write failed');
    expect(await memory.get()).toBe(status);
  });

  it('reads the cache first', async () => {
    const cache = createMemoryStatusStore();
    const { memory, store, log } = setup(cache);
    await cache.set(status);
    await memory.set(older);

    expect(await store.get()).toBe(status);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('reads the memory copy on a cache miss', async () => {
    const { memory, store, log } = setup(createMemoryStatusStore());
    await memory.set(older);

    expect(await store.get()).toBe(older);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('reads the memory copy and logs when the cache read fails', async () => {
    const err = new Error('redis is down');
    const { memory, store, log } = setup(failing(err));
    await memory.set(older);

    expect(await store.get()).toBe(older);
    expect(log.error).toHaveBeenCalledWith({ err }, 'status cache read failed');
  });

  it('has no status when the cache and the memory are empty', async () => {
    const { store } = setup(createMemoryStatusStore());

    expect(await store.get()).toBeUndefined();
  });
});

describe('createCachedStatusStore with a cache that stops answering', () => {
  const hanging: StatusStore = {
    get: () => new Promise(() => undefined),
    set: () => new Promise(() => undefined)
  };
  const timedOut = (ms: number) =>
    expect.objectContaining({ message: `status cache timed out after ${ms} ms` });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits at most 500 ms by default', () => {
    expect(CACHE_TIMEOUT_MS).toBe(500);
  });

  it('reads the memory copy and logs when the cache read hangs', async () => {
    vi.useFakeTimers();
    const memory = createMemoryStatusStore();
    const log = { error: vi.fn() };
    const store = createCachedStatusStore({ cache: hanging, memory, log });
    await memory.set(older);

    const read = store.get();
    await vi.advanceTimersByTimeAsync(CACHE_TIMEOUT_MS);

    expect(await read).toBe(older);
    expect(log.error).toHaveBeenCalledWith(
      { err: timedOut(CACHE_TIMEOUT_MS) },
      'status cache read failed'
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('saves the memory copy and logs when the cache write hangs', async () => {
    vi.useFakeTimers();
    const memory = createMemoryStatusStore();
    const log = { error: vi.fn() };
    const store = createCachedStatusStore({ cache: hanging, memory, log });

    const write = store.set(status);
    await vi.advanceTimersByTimeAsync(CACHE_TIMEOUT_MS);

    await expect(write).resolves.toBeUndefined();
    expect(await memory.get()).toBe(status);
    expect(log.error).toHaveBeenCalledWith(
      { err: timedOut(CACHE_TIMEOUT_MS) },
      'status cache write failed'
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the timeout it receives', async () => {
    vi.useFakeTimers();
    const memory = createMemoryStatusStore();
    const log = { error: vi.fn() };
    const store = createCachedStatusStore({ cache: hanging, memory, log, timeoutMs: 50 });

    const write = store.set(status);
    await vi.advanceTimersByTimeAsync(50);
    await write;

    expect(log.error).toHaveBeenCalledWith({ err: timedOut(50) }, 'status cache write failed');
  });

  it('leaves no timer behind when the cache answers at once', async () => {
    vi.useFakeTimers();
    const cache = createMemoryStatusStore();
    const memory = createMemoryStatusStore();
    const log = { error: vi.fn() };
    const store = createCachedStatusStore({ cache, memory, log });

    await store.set(status);
    expect(vi.getTimerCount()).toBe(0);
    expect(await store.get()).toBe(status);
    expect(vi.getTimerCount()).toBe(0);
    expect(log.error).not.toHaveBeenCalled();
  });

  it('logs a failed cache read once per throttle window', async () => {
    const err = new Error('redis is down');
    const cache: StatusStore = { get: () => Promise.reject(err), set: () => Promise.reject(err) };
    const memory = createMemoryStatusStore();
    const log = { error: vi.fn() };
    let clock = 1_000_000;
    const store = createCachedStatusStore({ cache, memory, log, now: () => clock });

    await store.get();
    clock += 1;
    await store.get();
    clock += LOG_THROTTLE_MS - 2;
    await store.get();
    expect(log.error).toHaveBeenCalledTimes(1);

    clock += 1;
    await store.get();
    expect(log.error).toHaveBeenCalledTimes(2);
    expect(LOG_THROTTLE_MS).toBe(30_000);
  });

  it('does not throttle the log of a failed cache write', async () => {
    const err = new Error('redis is down');
    const cache: StatusStore = { get: () => Promise.reject(err), set: () => Promise.reject(err) };
    const log = { error: vi.fn() };
    const store = createCachedStatusStore({
      cache,
      memory: createMemoryStatusStore(),
      log,
      now: () => 1_000_000
    });

    await store.set(status);
    await store.set(status);

    expect(log.error).toHaveBeenCalledTimes(2);
  });
});

describe('createRedisStatusStore against Redis', () => {
  let client: RedisClient;
  let key: string;
  let store: StatusStore;

  beforeAll(async () => {
    client = createRedisClient(TEST_REDIS_URL, { error: () => undefined });
    await client.connect();
  });

  afterAll(async () => {
    await client.close();
  });

  // Each test has its own key, so test files that run in parallel never meet.
  const useKey = () => {
    key = `status:test:${randomUUID()}`;
    store = createRedisStatusStore(client satisfies RedisKeyValue, key);
  };

  afterEach(async () => {
    await client.del(key);
  });

  it('returns the status that was set', async () => {
    useKey();

    await store.set(status);

    expect(await store.get()).toEqual(status);
  });

  it('gives the key a life of at most 30 seconds', async () => {
    useKey();

    await store.set(status);
    const ttl = await client.ttl(key);

    expect(ttl).toBeGreaterThanOrEqual(1);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it('has no status once the key is gone', async () => {
    useKey();
    await store.set(status);

    await client.del(key);

    expect(await store.get()).toBeUndefined();
  });
});

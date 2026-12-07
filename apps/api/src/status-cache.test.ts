import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Status } from './levels.js';
import { createRedisClient, type RedisClient } from './redis.js';
import {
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

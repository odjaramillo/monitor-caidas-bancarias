import { describe, expect, it, vi } from 'vitest';
import { ConfigError } from './config.js';
import { createRedisClient } from './redis.js';
import { createServer } from './start.js';
import { TEST_DATABASE_URL } from './testing/database.js';
import { TEST_REDIS_URL } from './testing/redis.js';

describe('createServer', () => {
  it('refuses to build the server without DATABASE_URL', () => {
    expect(() => createServer({})).toThrow(ConfigError);
  });

  it('answers /health with the database from the environment', async () => {
    const { app } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, DB_POOL_MAX: '2' },
      { logger: false }
    );

    const res = await app.inject({ method: 'GET', url: '/health' });
    await app.close();

    expect(res.json()).toEqual({ status: 'ok', database: 'ok' });
  });

  it('hands CORS_ORIGIN and RENDER_GIT_COMMIT from the environment to the app', async () => {
    const { app } = createServer(
      {
        DATABASE_URL: TEST_DATABASE_URL,
        CORS_ORIGIN: 'https://mcb.vercel.app',
        RENDER_GIT_COMMIT: '7c10c71'
      },
      { logger: false }
    );

    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://mcb.vercel.app' }
    });
    await app.close();

    expect(res.headers['access-control-allow-origin']).toBe('https://mcb.vercel.app');
    expect(res.json()).toEqual({ status: 'ok', database: 'ok', commit: '7c10c71' });
  });

  it('refuses to build the server with an invalid LOG_LEVEL', () => {
    expect(() => createServer({ DATABASE_URL: TEST_DATABASE_URL, LOG_LEVEL: 'loud' })).toThrow(
      ConfigError
    );
  });

  it('closes the database pool when the server closes', async () => {
    const { app, pool } = createServer({ DATABASE_URL: TEST_DATABASE_URL }, { logger: false });
    await app.ready();

    await app.close();

    expect(pool.ended).toBe(true);
  });

  it('logs an idle connection error instead of crashing', async () => {
    const { app, pool } = createServer({ DATABASE_URL: TEST_DATABASE_URL }, { logger: false });
    const logError = vi.spyOn(app.log, 'error');

    pool.emit('error', new Error('connection terminated'));
    await app.close();

    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      expect.any(String)
    );
  });
});

describe('createServer status worker', () => {
  it('serves GET /status once the first pass finishes', async () => {
    const { app, worker } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, STATUS_INTERVAL_MS: '60000' },
      { logger: false }
    );
    await app.ready();
    await worker.runOnce();

    const res = await app.inject({ method: 'GET', url: '/status' });
    await app.close();

    expect(res.statusCode).toBe(200);
    expect(res.json().pairs).toHaveLength(100);
  });

  it('logs a failed pass with the app logger and keeps the server up', async () => {
    // Nothing listens on port 1, so every query of the pass is refused.
    const { app, worker } = createServer(
      { DATABASE_URL: 'postgres://user:pass@127.0.0.1:1/monitor' },
      { logger: false }
    );
    const logError = vi.spyOn(app.log, 'error');

    await app.ready();
    await worker.runOnce();
    const res = await app.inject({ method: 'GET', url: '/status' });
    await app.close();

    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.anything() }),
      'status pass failed'
    );
    expect(res.statusCode).toBe(503);
  });

  it('starts the worker when the server is ready and stops it when the server closes', async () => {
    const { app, worker } = createServer({ DATABASE_URL: TEST_DATABASE_URL }, { logger: false });
    const start = vi.spyOn(worker, 'start');
    const stop = vi.spyOn(worker, 'stop');

    await app.ready();
    expect(start).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();

    await app.close();
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe('createServer status cache', () => {
  it('keeps the status in memory only without REDIS_URL', () => {
    const { app, redis } = createServer({ DATABASE_URL: TEST_DATABASE_URL }, { logger: false });
    void app.close();

    expect(redis).toBeUndefined();
  });

  it('refuses to build the server with an invalid REDIS_URL', () => {
    expect(() => createServer({ DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: 'http://x' })).toThrow(
      ConfigError
    );
  });

  it('saves the status in Redis for 30 seconds on every pass', async () => {
    const { app, worker, redis } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: TEST_REDIS_URL, STATUS_INTERVAL_MS: '60000' },
      { logger: false }
    );
    const reader = createRedisClient(TEST_REDIS_URL, { error: () => undefined });
    await reader.connect();
    try {
      await app.ready();
      // onReady connects in the background, and a command fails while the client is offline.
      await vi.waitFor(() => expect(redis?.isReady).toBe(true));
      await worker.runOnce();

      const res = await app.inject({ method: 'GET', url: '/status' });
      const stored = await reader.get('status');
      const ttl = await reader.ttl('status');

      expect(res.statusCode).toBe(200);
      expect(JSON.parse(stored ?? 'null')).toEqual(res.json());
      expect(ttl).toBeGreaterThanOrEqual(1);
      expect(ttl).toBeLessThanOrEqual(30);
    } finally {
      await reader.del('status');
      await reader.close();
      await app.close();
    }
  });

  it('closes the database pool even when closing Redis fails', async () => {
    const { app, pool, redis } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: TEST_REDIS_URL },
      { logger: false }
    );
    if (!redis) throw new Error('expected a Redis client');
    const close = vi.spyOn(redis, 'close').mockRejectedValue(new Error('close failed'));
    await app.ready();
    await vi.waitFor(() => expect(redis.isReady).toBe(true));

    try {
      await expect(app.close()).rejects.toThrow('close failed');
      expect(pool.ended).toBe(true);
    } finally {
      close.mockRestore();
      await redis.close();
    }
  });

  it('serves the status from memory and logs when Redis is down', async () => {
    // Nothing listens on port 1, so Redis refuses every connection.
    const { app, worker } = createServer(
      {
        DATABASE_URL: TEST_DATABASE_URL,
        REDIS_URL: 'redis://127.0.0.1:1',
        STATUS_INTERVAL_MS: '60000'
      },
      { logger: false }
    );
    const logError = vi.spyOn(app.log, 'error');

    await app.ready();
    await worker.runOnce();
    const res = await app.inject({ method: 'GET', url: '/status' });
    await app.close();

    expect(res.statusCode).toBe(200);
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.anything() }),
      'status cache write failed'
    );
  });
});

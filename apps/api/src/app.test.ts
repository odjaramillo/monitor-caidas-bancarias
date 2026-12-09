import { afterAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';
import { createPool, type Db } from './db.js';
import type { ErrorReporter } from './error-reporter.js';
import type { Status } from './levels.js';
import { createMemoryRateLimiter } from './rate-limiter.js';
import { createMemoryStatusStore } from './status-store.js';
import { TEST_DATABASE_URL } from './testing/database.js';

describe('GET /health', () => {
  it('answers 200 when the database responds', async () => {
    const pool = createPool({ databaseUrl: TEST_DATABASE_URL, dbPoolMax: 1 });
    const app = buildApp(
      { db: pool, rateLimiter: createMemoryRateLimiter(), statusStore: createMemoryStatusStore() },
      { logger: false }
    );
    afterAll(async () => {
      await app.close();
      await pool.end();
    });

    const res = await app.inject({ method: 'GET', url: '/health' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', database: 'ok' });
  });

  it('answers 503 when the database does not respond', async () => {
    const brokenDb: Db = {
      query: () => Promise.reject(new Error('connection refused'))
    } as unknown as Db;
    const app = buildApp(
      {
        db: brokenDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore()
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/health' });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ status: 'error', database: 'unreachable' });
  });
});

describe('GET /health with the deployed commit', () => {
  const deployedCommit = '7c10c71a2b3c4d5e6f708192a3b4c5d6e7f80912';
  // These tests only check the response shape, so a fake database that always answers is enough.
  const healthyDb: Db = { query: () => Promise.resolve({ rows: [] }) } as unknown as Db;
  const brokenDb: Db = {
    query: () => Promise.reject(new Error('connection refused'))
  } as unknown as Db;

  it('adds the commit that Render deployed, so the post-deploy check can tell the new deploy apart', async () => {
    const app = buildApp(
      {
        db: healthyDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore(),
        commit: deployedCommit
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/health' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      status: 'ok',
      database: 'ok',
      commit: deployedCommit
    });
  });

  it('keeps exactly the existing fields without a commit', async () => {
    const app = buildApp(
      {
        db: healthyDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore()
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/health' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('{"status":"ok","database":"ok"}');
  });

  it('keeps the 503 answer unchanged when the database does not respond', async () => {
    const app = buildApp(
      {
        db: brokenDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore(),
        commit: deployedCommit
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/health' });

    expect(res.statusCode).toBe(503);
    expect(res.body).toBe('{"status":"error","database":"unreachable"}');
  });
});

async function storeWith(status: Status) {
  const store = createMemoryStatusStore();
  await store.set(status);
  return store;
}

describe('GET /status', () => {
  // The route must answer from memory: a database that fails on any query proves it.
  const untouchableDb: Db = {
    query: () => Promise.reject(new Error('GET /status must not query the database'))
  } as unknown as Db;

  const status: Status = {
    updatedAt: '2026-10-28T14:05:30.000Z',
    windowMinutes: 15,
    pairs: [
      {
        origin: 'banesco',
        destination: 'mercantil',
        level: 'muchos_reportes',
        reports: 12,
        message:
          '12 personas reportan problemas con pagos de Banesco a Mercantil en los últimos 15 minutos'
      }
    ]
  };

  it('answers 200 with the last computed status', async () => {
    const app = buildApp(
      {
        db: untouchableDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: await storeWith(status)
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/status' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual(status);
  });

  it('lets a shared cache such as the Vercel CDN keep the status for 10 seconds', async () => {
    const app = buildApp(
      {
        db: untouchableDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: await storeWith(status)
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/status' });

    expect(res.headers['cache-control']).toBe(
      'public, max-age=0, s-maxage=10, stale-while-revalidate=10'
    );
  });

  it('keeps the 503 out of every cache', async () => {
    const app = buildApp(
      {
        db: untouchableDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore()
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/status' });

    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('answers 503 before the first pass finishes', async () => {
    const app = buildApp(
      {
        db: untouchableDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore()
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/status' });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Status has not been computed yet'
    });
  });

  it('serves the newest status on every call', async () => {
    const store = createMemoryStatusStore();
    const app = buildApp(
      { db: untouchableDb, rateLimiter: createMemoryRateLimiter(), statusStore: store },
      { logger: false }
    );
    afterAll(() => app.close());

    const before = await app.inject({ method: 'GET', url: '/status' });
    await store.set(status);
    const after = await app.inject({ method: 'GET', url: '/status' });

    expect([before.statusCode, after.statusCode]).toEqual([503, 200]);
  });
});

describe('the error reporter of buildApp', () => {
  const untouchableDb: Db = { query: () => Promise.reject(new Error('unused')) } as unknown as Db;
  const brokenStore = {
    get: () => Promise.reject(new Error('store broke')),
    set: () => Promise.resolve()
  };

  it('receives a route that fails with the route pattern and the 500', async () => {
    const capture = vi.fn<ErrorReporter['capture']>();
    const app = buildApp(
      {
        db: untouchableDb,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: brokenStore,
        errorReporter: { capture }
      },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/status' });

    expect(res.statusCode).toBe(500);
    expect(capture).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0]?.[1]).toMatchObject({
      route: '/status',
      method: 'GET',
      statusCode: 500
    });
  });

  it('is optional: without it a failing route still answers 500', async () => {
    const app = buildApp(
      { db: untouchableDb, rateLimiter: createMemoryRateLimiter(), statusStore: brokenStore },
      { logger: false }
    );
    afterAll(() => app.close());

    const res = await app.inject({ method: 'GET', url: '/status' });

    expect(res.statusCode).toBe(500);
  });
});

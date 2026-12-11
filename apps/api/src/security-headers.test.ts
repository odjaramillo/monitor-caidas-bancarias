import type { InjectOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp, type AppDeps } from './app.js';
import type { Db } from './db.js';
import type { Status } from './levels.js';
import { createMetrics } from './metrics.js';
import { createMemoryRateLimiter } from './rate-limiter.js';
import { createMemoryStatusStore } from './status-store.js';

// The headers that docs/seguridad.md lists for the API. The values are written out here on purpose:
// a change of a value must change this test too.
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000'
};

const frontend = 'https://mcb.vercel.app';
const valid = { origin: 'banesco', destination: 'mercantil', type: 'sale_no_llega' };
const TOKEN = 'a-long-enough-token-0123456789';

const status: Status = { updatedAt: '2026-12-11T12:00:00.000Z', windowMinutes: 15, pairs: [] };

const savedDb = {
  query: () => Promise.resolve({ rows: [{ id: '7', created_at: new Date() }] })
} as unknown as Db;
const brokenDb = { query: () => Promise.reject(new Error('connection refused')) } as unknown as Db;
// A table that does not exist is not a failed connection: the error ends as a 500.
const failingDb = {
  query: () =>
    Promise.reject(Object.assign(new Error('relation "reports" does not exist'), { code: '42P01' }))
} as unknown as Db;

async function inject(opts: InjectOptions, deps: Partial<AppDeps> = {}) {
  const store = createMemoryStatusStore();
  const app = buildApp(
    {
      db: savedDb,
      rateLimiter: createMemoryRateLimiter(),
      statusStore: store,
      corsOrigin: frontend,
      ...deps
    },
    { logger: false }
  );
  const res = await app.inject(opts);
  await app.close();
  return res;
}

async function storeWith(value: Status) {
  const store = createMemoryStatusStore();
  await store.set(value);
  return store;
}

describe('the security headers of the API', () => {
  const get = (url: string): InjectOptions => ({ method: 'GET', url });
  const post = (payload: object): InjectOptions => ({ method: 'POST', url: '/reports', payload });
  const preflight: InjectOptions = {
    method: 'OPTIONS',
    url: '/reports',
    headers: {
      origin: frontend,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,x-device-id'
    }
  };

  it.each([
    ['a 200 of /health', 200, get('/health'), {}],
    ['a 503 of /health', 503, get('/health'), { db: brokenDb }],
    ['a 200 of /status', 200, get('/status'), {}],
    ['a 503 of /status', 503, get('/status'), { statusStore: createMemoryStatusStore() }],
    ['a 404 of an unknown route', 404, get('/no-existe'), {}],
    ['a 400 of an invalid report', 400, post({ origin: 'banesco' }), {}],
    ['a 201 of a saved report', 201, post(valid), {}],
    ['a 500 of a report that the database fails to save', 500, post(valid), { db: failingDb }],
    ['a 204 of the CORS preflight', 204, preflight, {}]
  ])('are on %s', async (_case, statusCode, opts, deps: Partial<AppDeps>) => {
    const res = await inject(opts, { statusStore: await storeWith(status), ...deps });

    expect(res.statusCode).toBe(statusCode);
    expect(res.headers).toMatchObject(SECURITY_HEADERS);
  });

  it('are on a 429 of the rate limit', async () => {
    const rateLimiter = createMemoryRateLimiter();
    await inject(post(valid), { rateLimiter, ipMax: 1 });

    const res = await inject(post(valid), { rateLimiter, ipMax: 1 });

    expect(res.statusCode).toBe(429);
    expect(res.headers).toMatchObject(SECURITY_HEADERS);
  });

  describe('on GET /metrics', () => {
    const metricsDeps = (): Partial<AppDeps> => {
      const store = createMemoryStatusStore();
      const metrics = createMetrics({
        pool: () => ({ total: 1, idle: 1, waiting: 0, max: 1 }),
        store
      });
      return { statusStore: store, metrics, metricsAccess: { token: TOKEN } };
    };

    it('are on the 200 with the token', async () => {
      const res = await inject(
        { ...get('/metrics'), headers: { authorization: `Bearer ${TOKEN}` } },
        metricsDeps()
      );

      expect(res.statusCode).toBe(200);
      expect(res.headers).toMatchObject(SECURITY_HEADERS);
    });

    it('are on the 401 without the token', async () => {
      const res = await inject(get('/metrics'), metricsDeps());

      expect(res.statusCode).toBe(401);
      expect(res.headers).toMatchObject(SECURITY_HEADERS);
    });
  });

  it('leave the CORS headers as @fastify/cors writes them', async () => {
    const res = await inject(preflight);

    expect(res.headers['access-control-allow-origin']).toBe(frontend);
    expect(res.headers['access-control-allow-headers']).toBe('Content-Type, X-Device-Id');
    expect(res.headers['access-control-allow-methods']).toMatch(/POST/);
  });

  it('leave the exposed Retry-After and the cache rules of a route as they are', async () => {
    const res = await inject(get('/status'), { statusStore: await storeWith(status) });

    expect(res.headers['access-control-expose-headers']).toBe('Retry-After');
    expect(res.headers['cache-control']).toBe(
      'public, max-age=0, s-maxage=10, stale-while-revalidate=10'
    );
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.json()).toEqual(status);
  });

  it('do not add Cross-Origin-Resource-Policy, because the web app reads the API from another origin', async () => {
    const res = await inject(get('/health'));

    expect(res.headers['cross-origin-resource-policy']).toBeUndefined();
  });
});

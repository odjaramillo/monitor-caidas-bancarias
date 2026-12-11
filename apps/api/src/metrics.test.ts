import { describe, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from './app.js';
import type { MetricsAccess } from './config.js';
import type { Db } from './db.js';
import type { Status } from './levels.js';
import { createMetrics } from './metrics.js';
import { createMemoryRateLimiter } from './rate-limiter.js';
import { createMemoryStatusStore } from './status-store.js';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const valid = { origin: 'banesco', destination: 'mercantil', type: 'sale_no_llega' };
const device = '3f2b8c1e-5d4a-4b7e-9c10-a1b2c3d4e5f6';
const TOKEN = 'a-long-enough-token-0123456789';

function statusAt(updatedAt: Date): Status {
  return { updatedAt: updatedAt.toISOString(), windowMinutes: 15, pairs: [] };
}

// The pool numbers and the clock are fixed, so the gauges have exact values.
function setup(deps: Partial<AppDeps> = {}, access: MetricsAccess = 'open') {
  const store = createMemoryStatusStore();
  const pool = { total: 4, idle: 1, waiting: 2, max: 10 };
  const metrics = createMetrics({ pool: () => pool, store, now: () => NOW });
  const query = vi.fn(async () => ({ rows: [{ id: '7', created_at: NOW }] }));
  const app = buildApp(
    {
      db: { query } as unknown as Db,
      rateLimiter: createMemoryRateLimiter(),
      statusStore: store,
      metrics,
      metricsAccess: access,
      ...deps
    },
    { logger: false }
  );
  return { app, store, query, metrics };
}

type App = ReturnType<typeof setup>['app'];

async function scrape(app: App, headers: Record<string, string> = {}) {
  return app.inject({ method: 'GET', url: '/metrics', headers });
}

function report(app: App, headers: Record<string, string> = {}) {
  return app.inject({ method: 'POST', url: '/reports', payload: valid, headers });
}

describe('GET /metrics format', () => {
  it('answers the Prometheus text format and tells every cache not to keep it', async () => {
    const { app } = setup();

    const res = await scrape(app);

    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/plain; version=0.0.4; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toContain('# TYPE mcb_http_requests_total counter\n');
  });
});

describe('reports per minute and the error and 429 rates', () => {
  it('counts an accepted report by method, route pattern and status', async () => {
    const { app } = setup();

    await report(app);
    await report(app);

    const { body } = await scrape(app);
    expect(body).toContain(
      'mcb_http_requests_total{method="POST",route="/reports",status="201"} 2\n'
    );
  });

  it('counts a 429 of the report limits', async () => {
    const { app } = setup({ ipMax: 1 });

    await report(app);
    const limited = await report(app);

    expect(limited.statusCode).toBe(429);
    const { body } = await scrape(app);
    expect(body).toContain(
      'mcb_http_requests_total{method="POST",route="/reports",status="201"} 1\n'
    );
    expect(body).toContain(
      'mcb_http_requests_total{method="POST",route="/reports",status="429"} 1\n'
    );
  });

  it('counts a 5xx answer', async () => {
    const { app, query } = setup();
    query.mockRejectedValueOnce(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }));

    const failed = await report(app);

    expect(failed.statusCode).toBe(503);
    const { body } = await scrape(app);
    expect(body).toContain(
      'mcb_http_requests_total{method="POST",route="/reports",status="503"} 1\n'
    );
  });

  it('counts a request that matches no route under one label, never under its URL', async () => {
    const { app } = setup();

    await app.inject({ method: 'GET', url: '/nope/123' });
    await app.inject({ method: 'GET', url: '/nope/456' });

    const { body } = await scrape(app);
    expect(body).toContain(
      'mcb_http_requests_total{method="GET",route="unmatched",status="404"} 2\n'
    );
    expect(body).not.toContain('/nope');
  });

  it('does not count the scrape itself', async () => {
    const { app } = setup();

    await scrape(app);
    const { body } = await scrape(app);

    expect(body).not.toContain('route="/metrics"');
  });
});

describe('latency', () => {
  it('records each request in a histogram per method and route, with buckets for the p95', async () => {
    const { app } = setup();

    await app.inject({ method: 'GET', url: '/health' });

    const { body } = await scrape(app);
    expect(body).toContain('# TYPE mcb_http_request_duration_seconds histogram\n');
    expect(body).toContain(
      'mcb_http_request_duration_seconds_bucket{method="GET",route="/health",le="0.005"}'
    );
    expect(body).toContain(
      'mcb_http_request_duration_seconds_bucket{method="GET",route="/health",le="+Inf"} 1\n'
    );
    expect(body).toContain(
      'mcb_http_request_duration_seconds_count{method="GET",route="/health"} 1\n'
    );
    expect(body).toMatch(
      /^mcb_http_request_duration_seconds_sum\{method="GET",route="\/health"\} [0-9.e-]+$/m
    );
  });
});

describe('cache hits of GET /status', () => {
  it('counts a miss while the worker has not saved a status and a hit once it has', async () => {
    const { app, store } = setup();

    await app.inject({ method: 'GET', url: '/status' });
    await store.set(statusAt(NOW));
    await app.inject({ method: 'GET', url: '/status' });
    await app.inject({ method: 'GET', url: '/status' });

    const { body } = await scrape(app);
    expect(body).toContain('mcb_status_cache_lookups_total{result="miss"} 1\n');
    expect(body).toContain('mcb_status_cache_lookups_total{result="hit"} 2\n');
  });
});

describe('worker lag', () => {
  it('reports the age in seconds of the last status the worker saved', async () => {
    const { app, store } = setup();
    await store.set(statusAt(new Date(NOW.getTime() - 90_000)));

    const { body } = await scrape(app);

    expect(body).toContain('# TYPE mcb_status_age_seconds gauge\nmcb_status_age_seconds 90\n');
  });

  it('reports no age before the first pass, so an absent series is the alarm', async () => {
    const { app } = setup();

    const { body } = await scrape(app);

    expect(body).toContain('# TYPE mcb_status_age_seconds gauge\n');
    expect(body).not.toMatch(/^mcb_status_age_seconds /m);
  });

  it('never reports a negative age when the status carries a time ahead of the clock', async () => {
    const { app, store } = setup();
    await store.set(statusAt(new Date(NOW.getTime() + 5_000)));

    const { body } = await scrape(app);

    expect(body).toContain('mcb_status_age_seconds 0\n');
  });

  it('counts the passes of the worker by result', async () => {
    const { app, metrics } = setup();

    metrics.recordStatusPass('ok');
    metrics.recordStatusPass('ok');
    metrics.recordStatusPass('error');

    const { body } = await scrape(app);
    expect(body).toContain('mcb_status_passes_total{result="ok"} 2\n');
    expect(body).toContain('mcb_status_passes_total{result="error"} 1\n');
  });
});

describe('connection pool', () => {
  it('reports the connections of the pool by state, and its maximum', async () => {
    const { app } = setup();

    const { body } = await scrape(app);

    expect(body).toContain('mcb_db_pool_connections{state="total"} 4\n');
    expect(body).toContain('mcb_db_pool_connections{state="idle"} 1\n');
    expect(body).toContain('mcb_db_pool_connections{state="waiting"} 2\n');
    expect(body).toContain('mcb_db_pool_max_connections 10\n');
  });
});

describe('the answers of the other routes', () => {
  // The Date header changes between two calls, and nothing else may.
  async function answers(app: App) {
    const calls = [
      { method: 'GET' as const, url: '/health' },
      { method: 'GET' as const, url: '/status' },
      { method: 'POST' as const, url: '/reports', payload: valid },
      { method: 'GET' as const, url: '/nope' }
    ];
    const results = [];
    for (const call of calls) {
      const res = await app.inject(call);
      const headers = { ...res.headers, date: undefined };
      results.push({
        code: res.statusCode,
        headers,
        body: res.body.replace(/"createdAt":"[^"]+"/, '')
      });
    }
    return results;
  }

  it('are the same with and without metrics', async () => {
    const withMetrics = await answers(setup().app);
    const without = await answers(setup({ metrics: undefined }).app);

    expect(withMetrics).toEqual(without);
  });
});

describe('what /metrics never shows', () => {
  it('holds no report content, no device identifier and no address', async () => {
    const { app } = setup();

    await report(app, { 'x-device-id': device });
    await app.inject({ method: 'GET', url: '/status' });
    const { body } = await scrape(app);

    for (const secret of [device, 'banesco', 'mercantil', 'sale_no_llega', '127.0.0.1']) {
      expect(body).not.toContain(secret);
    }
  });
});

describe('access to /metrics', () => {
  it('is open when the access is open', async () => {
    const { app } = setup({}, 'open');

    expect((await scrape(app)).statusCode).toBe(200);
  });

  it('does not exist when the access is closed', async () => {
    const { app } = setup({}, 'closed');

    const res = await scrape(app);

    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('mcb_');
  });

  it('does not exist when the app sets no access at all, which is the safe default', async () => {
    const { app } = setup({ metricsAccess: undefined });

    expect((await scrape(app)).statusCode).toBe(404);
  });

  it('does not exist when the app has no metrics, so a test app is not affected', async () => {
    const { app } = setup({ metrics: undefined });

    expect((await scrape(app)).statusCode).toBe(404);
  });

  it.each([
    ['no header', {}],
    ['the wrong token', { authorization: 'Bearer wrong-token-0123456789' }],
    ['another scheme', { authorization: `Basic ${TOKEN}` }],
    ['the token without its scheme', { authorization: TOKEN }],
    ['a longer token', { authorization: `Bearer ${TOKEN}-extra` }]
  ])('answers 401 with %s when a token is set', async (_name, headers) => {
    const { app } = setup({}, { token: TOKEN });

    const res = await scrape(app, headers);

    expect(res.statusCode).toBe(401);
    expect(res.headers['www-authenticate']).toBe('Bearer');
    expect(res.json()).toEqual({
      statusCode: 401,
      error: 'Unauthorized',
      message: 'Missing or invalid token'
    });
    expect(res.body).not.toContain('mcb_');
  });

  it('answers 200 with the right token, and the scheme is case insensitive', async () => {
    const { app } = setup({}, { token: TOKEN });

    expect((await scrape(app, { authorization: `Bearer ${TOKEN}` })).statusCode).toBe(200);
    expect((await scrape(app, { authorization: `bearer ${TOKEN}` })).statusCode).toBe(200);
  });

  it('does not count a refused scrape in the request counter', async () => {
    const { app } = setup({}, { token: TOKEN });

    await scrape(app);
    const { body } = await scrape(app, { authorization: `Bearer ${TOKEN}` });

    expect(body).not.toContain('route="/metrics"');
  });
});

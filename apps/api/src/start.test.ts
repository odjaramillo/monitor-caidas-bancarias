import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError } from './config.js';
import type { SentrySdk } from './error-reporter.js';
import { createRedisClient } from './redis.js';
import { createServer } from './start.js';
import { TEST_DATABASE_URL } from './testing/database.js';
import { TEST_REDIS_URL } from './testing/redis.js';
import { runMaintenance } from './maintenance.js';

// A real maintenance pass would commit totals and delete reports in the shared test database.
vi.mock('./maintenance.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./maintenance.js')>()),
  runMaintenance: vi.fn(async () => ({ deleted: 0, dropped: [] }))
}));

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

  it('starts the maintenance job when the server is ready and stops it when the server closes', async () => {
    const { app, maintenance, pool } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL },
      { logger: false }
    );
    const start = vi.spyOn(maintenance, 'start');
    const stop = vi.spyOn(maintenance, 'stop');
    vi.mocked(runMaintenance).mockClear();

    await app.ready();
    expect(start).toHaveBeenCalledOnce();
    expect(stop).not.toHaveBeenCalled();

    await app.close();
    expect(stop).toHaveBeenCalledOnce();
    // The first pass ran at start, with the database pool of the server.
    expect(runMaintenance).toHaveBeenCalledOnce();
    expect(runMaintenance).toHaveBeenCalledWith(pool, expect.any(Date));
  });
});

describe('createServer status store', () => {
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

  // GET /status answers from the memory of the process. Each instance runs its own worker, so it
  // never needs a copy in Redis. Redis keeps only the report limits (#30).
  it('keeps the status in memory and writes nothing to Redis, even with REDIS_URL', async () => {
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

      expect(res.statusCode).toBe(200);
      expect(await reader.exists('status')).toBe(0);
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

  it('serves the status from memory when Redis is down', async () => {
    // Nothing listens on port 1, so Redis refuses every connection.
    const { app, worker } = createServer(
      {
        DATABASE_URL: TEST_DATABASE_URL,
        REDIS_URL: 'redis://127.0.0.1:1',
        STATUS_INTERVAL_MS: '60000'
      },
      { logger: false }
    );

    await app.ready();
    await worker.runOnce();
    const res = await app.inject({ method: 'GET', url: '/status' });
    await app.close();

    expect(res.statusCode).toBe(200);
  });
});

// The real database is not rolled back here, so every saved report is deleted at once. Other test
// files run at the same time and could see it meanwhile, so it uses a pair no other test uses.
async function postReport(
  server: ReturnType<typeof createServer>,
  headers: Record<string, string>,
  remoteAddress = '203.0.113.7'
) {
  const res = await server.app.inject({
    method: 'POST',
    url: '/reports',
    payload: { origin: 'bdt', destination: 'venezuela', type: 'no_sale' },
    remoteAddress,
    headers
  });
  if (res.statusCode === 201) {
    await server.pool.query('delete from reports where id = $1', [res.json().id]);
  }
  return res;
}

const uniqueAddress = () =>
  `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.7`;

describe('createServer report limits', () => {
  const env = { DATABASE_URL: TEST_DATABASE_URL, RATE_LIMIT_IP_MAX: '1' };

  it('limits the reports per IP in memory without REDIS_URL', async () => {
    const server = createServer(env, { logger: false });

    const first = await postReport(server, {});
    const second = await postReport(server, {});
    const other = await postReport(server, {}, '203.0.113.8');
    await server.app.close();

    expect(server.redis).toBeUndefined();
    expect([first.statusCode, second.statusCode, other.statusCode]).toEqual([201, 429, 201]);
    expect(second.headers['retry-after']).toMatch(/^[1-9]\d*$/);
    expect(second.json()).toMatchObject({ statusCode: 429, error: 'Too Many Requests' });
  });

  it('counts in Redis with REDIS_URL, so two instances share the limit', async () => {
    const ip = uniqueAddress();
    const redisEnv = { ...env, REDIS_URL: TEST_REDIS_URL };
    const [one, two] = [
      createServer(redisEnv, { logger: false }),
      createServer(redisEnv, { logger: false })
    ];
    const reader = createRedisClient(TEST_REDIS_URL, { error: () => undefined });
    await reader.connect();
    try {
      await Promise.all([one.app.ready(), two.app.ready()]);
      await vi.waitFor(() =>
        expect([one.redis?.isReady, two.redis?.isReady]).toEqual([true, true])
      );

      const first = await postReport(one, {}, ip);
      const second = await postReport(two, {}, ip);

      expect([first.statusCode, second.statusCode]).toEqual([201, 429]);
      expect(await reader.get(`ratelimit:ip:${ip}`)).toBe('1');
      expect(await reader.pTTL(`ratelimit:ip:${ip}`)).toBeGreaterThan(0);
    } finally {
      await reader.del(`ratelimit:ip:${ip}`);
      await reader.close();
      await Promise.all([one.app.close(), two.app.close()]);
    }
  });

  it('keeps taking reports with the stricter memory limit and logs when Redis is down', async () => {
    // Nothing listens on port 1, so Redis refuses every connection.
    const server = createServer(
      {
        ...env,
        RATE_LIMIT_IP_MAX: '5',
        RATE_LIMIT_FALLBACK_IP_MAX: '2',
        REDIS_URL: 'redis://127.0.0.1:1'
      },
      { logger: false }
    );
    const logError = vi.spyOn(server.app.log, 'error');
    await server.app.ready();

    const first = await postReport(server, {});
    const second = await postReport(server, {});
    const third = await postReport(server, {});
    await server.app.close();

    expect([first.statusCode, second.statusCode, third.statusCode]).toEqual([201, 201, 429]);
    expect(third.headers['retry-after']).toMatch(/^[1-9]\d*$/);
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'rate limiter failed, using the memory fallback'
    );
  });

  it('limits the device and the pair with the window from the environment', async () => {
    const server = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, RATE_LIMIT_DEVICE_WINDOW_SECONDS: '120' },
      { logger: false }
    );
    const headers = { 'x-device-id': randomUUID() };

    const first = await postReport(server, headers);
    const second = await postReport(server, headers);
    await server.app.close();

    expect([first.statusCode, second.statusCode]).toEqual([201, 429]);
    expect(Number(second.headers['retry-after'])).toBeLessThanOrEqual(120);
    expect(second.json().message).toBe('You already reported this pair. Try again later.');
  });
});

describe('createServer proxy depth', () => {
  const env = { DATABASE_URL: TEST_DATABASE_URL, RATE_LIMIT_IP_MAX: '1' };
  const forwarded = (value: string) => ({ 'x-forwarded-for': value });

  it('counts the client that the proxy forwards by default (one hop)', async () => {
    const server = createServer(env, { logger: false });

    const first = await postReport(server, forwarded('198.51.100.1'));
    const other = await postReport(server, forwarded('198.51.100.2'));
    const again = await postReport(server, forwarded('198.51.100.1'));
    await server.app.close();

    expect([first.statusCode, other.statusCode, again.statusCode]).toEqual([201, 201, 429]);
  });

  it('ignores the addresses that a client puts before the one the proxy adds', async () => {
    const server = createServer(env, { logger: false });

    const first = await postReport(server, forwarded('9.9.9.9, 198.51.100.1'));
    const forged = await postReport(server, forwarded('8.8.8.8, 198.51.100.1'));
    await server.app.close();

    expect([first.statusCode, forged.statusCode]).toEqual([201, 429]);
  });

  it('ignores X-Forwarded-For with TRUST_PROXY_HOPS=0', async () => {
    const server = createServer({ ...env, TRUST_PROXY_HOPS: '0' }, { logger: false });

    const first = await postReport(server, forwarded('198.51.100.1'));
    const other = await postReport(server, forwarded('198.51.100.2'));
    await server.app.close();

    expect([first.statusCode, other.statusCode]).toEqual([201, 429]);
  });

  it('keeps the proxy depth that the caller sets in opts', async () => {
    const server = createServer(env, { logger: false, trustProxy: false });

    const first = await postReport(server, forwarded('198.51.100.1'));
    const other = await postReport(server, forwarded('198.51.100.2'));
    await server.app.close();

    expect([first.statusCode, other.statusCode]).toEqual([201, 429]);
  });
});

// The fake has the shape of the Sentry SDK and keeps every call. No event reaches the network.
function fakeSentry() {
  const calls: string[] = [];
  const scope = { setTag: vi.fn(), setExtra: vi.fn() };
  const sdk = {
    init: vi.fn(() => calls.push('init')),
    withScope: vi.fn((callback: (scope: unknown) => void) => callback(scope)),
    captureException: vi.fn(() => calls.push('capture')),
    flush: vi.fn(async () => {
      calls.push('flush');
      return true;
    })
  };
  return { calls, scope, sdk, asSdk: sdk as unknown as SentrySdk };
}

describe('createServer error reporting', () => {
  const dsn = 'https://public@o0.ingest.example.invalid/1';

  it('starts no Sentry SDK without SENTRY_DSN, and an error stays local', async () => {
    const { sdk, asSdk } = fakeSentry();
    const { app, errorReporter } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL },
      { logger: false },
      { sdk: asSdk }
    );
    app.get('/boom', async () => {
      throw new Error('boom');
    });

    const res = await app.inject({ method: 'GET', url: '/boom' });
    await app.close();

    expect(res.statusCode).toBe(500);
    expect(errorReporter.flush).toBeUndefined();
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.captureException).not.toHaveBeenCalled();
    expect(sdk.flush).not.toHaveBeenCalled();
  });

  it('refuses to build the server with an invalid SENTRY_DSN', () => {
    expect(() => createServer({ DATABASE_URL: TEST_DATABASE_URL, SENTRY_DSN: 'http://x' })).toThrow(
      ConfigError
    );
  });

  it('starts the SDK with the DSN and the deployed commit as release', async () => {
    const { sdk, asSdk } = fakeSentry();
    const { app } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, SENTRY_DSN: dsn, RENDER_GIT_COMMIT: '7c10c71' },
      { logger: false },
      { sdk: asSdk }
    );
    await app.close();

    expect(sdk.init.mock.calls[0]).toMatchObject([{ dsn, release: '7c10c71' }]);
  });

  it('sends an error that ends as a 5xx to Sentry with its route', async () => {
    const { sdk, scope, asSdk } = fakeSentry();
    const { app } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, SENTRY_DSN: dsn },
      { logger: false },
      { sdk: asSdk }
    );
    const err = new Error('boom');
    app.get('/boom', async () => {
      throw err;
    });

    const res = await app.inject({ method: 'GET', url: '/boom' });
    await app.close();

    expect(res.statusCode).toBe(500);
    expect(sdk.captureException.mock.calls).toEqual([[err]]);
    expect(scope.setTag).toHaveBeenCalledWith('route', '/boom');
    expect(scope.setTag).toHaveBeenCalledWith('statusCode', 500);
  });

  it('flushes Sentry for at most 2 seconds when the server closes, after the worker stops', async () => {
    const { calls, sdk, asSdk } = fakeSentry();
    const { app, worker } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, SENTRY_DSN: dsn },
      { logger: false },
      { sdk: asSdk }
    );
    const stop = vi.spyOn(worker, 'stop').mockImplementation(async () => {
      calls.push('stop');
    });
    await app.ready();

    await app.close();

    expect(sdk.flush).toHaveBeenCalledExactlyOnceWith(2000);
    expect(calls).toEqual(['init', 'stop', 'flush']);
    stop.mockRestore();
  });

  it('flushes Sentry and closes Redis and the pool even when the worker fails to stop', async () => {
    const { sdk, asSdk } = fakeSentry();
    const { app, worker, redis, pool } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, REDIS_URL: TEST_REDIS_URL, SENTRY_DSN: dsn },
      { logger: false },
      { sdk: asSdk }
    );
    if (!redis) throw new Error('expected a Redis client');
    const stop = vi.spyOn(worker, 'stop').mockRejectedValue(new Error('stop failed'));
    const close = vi.spyOn(redis, 'close');
    await app.ready();
    await vi.waitFor(() => expect(redis.isReady).toBe(true));

    try {
      await expect(app.close()).rejects.toThrow('stop failed');
      expect(sdk.flush).toHaveBeenCalledExactlyOnceWith(2000);
      expect(close).toHaveBeenCalledOnce();
      expect(pool.ended).toBe(true);
    } finally {
      stop.mockRestore();
      close.mockRestore();
      if (redis.isOpen) await redis.close();
    }
  });

  it('closes the database pool even when the flush fails', async () => {
    const { sdk, asSdk } = fakeSentry();
    sdk.flush.mockRejectedValue(new Error('network down'));
    const { app, pool } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, SENTRY_DSN: dsn },
      { logger: false },
      { sdk: asSdk }
    );
    await app.ready();

    await app.close();

    expect(pool.ended).toBe(true);
  });
});

describe('createServer metrics', () => {
  const token = 'a-long-enough-token-0123456789';

  it('serves /metrics with the pool of the server and the passes of its worker', async () => {
    const { app, worker } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, DB_POOL_MAX: '4', METRICS_TOKEN: token },
      { logger: false }
    );
    await app.ready();
    await worker.runOnce();

    const res = await app.inject({
      method: 'GET',
      url: '/metrics',
      headers: { authorization: `Bearer ${token}` }
    });
    await app.close();

    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('mcb_db_pool_max_connections 4\n');
    expect(res.body).toContain('mcb_status_passes_total{result="ok"}');
    expect(res.body).toMatch(/^mcb_status_age_seconds [0-9.]+$/m);
  });

  it('asks for the token that METRICS_TOKEN sets', async () => {
    const { app } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, METRICS_TOKEN: token },
      { logger: false }
    );

    const res = await app.inject({ method: 'GET', url: '/metrics' });
    await app.close();

    expect(res.statusCode).toBe(401);
  });

  it('hides /metrics in production when METRICS_TOKEN is not set', async () => {
    const { app } = createServer(
      { DATABASE_URL: TEST_DATABASE_URL, NODE_ENV: 'production' },
      { logger: false }
    );

    const res = await app.inject({ method: 'GET', url: '/metrics' });
    await app.close();

    expect(res.statusCode).toBe(404);
  });

  it('counts the requests that the server answers', async () => {
    const { app } = createServer({ DATABASE_URL: TEST_DATABASE_URL }, { logger: false });

    await app.inject({ method: 'GET', url: '/health' });
    const res = await app.inject({ method: 'GET', url: '/metrics' });
    await app.close();

    expect(res.body).toContain(
      'mcb_http_requests_total{method="GET",route="/health",status="200"} 1\n'
    );
  });
});

describe('createServer Turnstile', () => {
  const secret = 'test-secret-never-printed';
  const env = { DATABASE_URL: TEST_DATABASE_URL };
  // A pair that no other test counts: they run at the same time against the same database.
  const payload = { origin: 'exterior', destination: 'bdt', type: 'no_sale' };

  // The report is not saved: the tests of other files count the reports of the same database.
  function withoutSaving(server: ReturnType<typeof createServer>) {
    vi.spyOn(server.pool, 'query').mockResolvedValue({
      rows: [{ id: '1', created_at: new Date('2026-12-10T12:00:00.000Z') }]
    } as never);
    return server;
  }

  function post(server: ReturnType<typeof createServer>, body: object) {
    return server.app.inject({
      method: 'POST',
      url: '/reports',
      payload: body,
      remoteAddress: uniqueAddress()
    });
  }

  // The lines that the server logs, as objects.
  function capture() {
    const lines: Record<string, unknown>[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(JSON.parse(String(chunk)));
        done();
      }
    });
    return { lines, logger: { level: 'info', stream } };
  }

  afterEach(() => vi.restoreAllMocks());

  it('verifies the token with TURNSTILE_SECRET_KEY before it saves the report', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ success: true }));
    const server = withoutSaving(
      createServer({ ...env, TURNSTILE_SECRET_KEY: secret }, { logger: false })
    );

    const res = await post(server, { ...payload, turnstileToken: 'browser-token' });
    await server.app.close();

    expect(res.statusCode).toBe(201);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const form = new URLSearchParams(String(init?.body));
    expect(form.get('secret')).toBe(secret);
    expect(form.get('response')).toBe('browser-token');
  });

  it('answers 403 to a report without token when the key is set', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const server = createServer({ ...env, TURNSTILE_SECRET_KEY: secret }, { logger: false });

    const res = await post(server, payload);
    await server.app.close();

    expect(res.statusCode).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses RATE_LIMIT_FALLBACK_IP_MAX when Cloudflare does not answer, and logs without the key', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const { lines, logger } = capture();
    const server = withoutSaving(
      createServer(
        { ...env, TURNSTILE_SECRET_KEY: secret, RATE_LIMIT_FALLBACK_IP_MAX: '1' },
        { logger }
      )
    );
    const ip = uniqueAddress();
    const send = () =>
      server.app.inject({
        method: 'POST',
        url: '/reports',
        payload: { ...payload, turnstileToken: 'browser-token' },
        remoteAddress: ip
      });

    const first = await send();
    const second = await send();
    await server.app.close();

    expect([first.statusCode, second.statusCode]).toEqual([201, 429]);
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: 'turnstile verification failed, using the lower limit' })
    );
    expect(JSON.stringify(lines)).not.toContain(secret);
    expect(JSON.stringify(lines)).not.toContain('browser-token');
  });

  it('warns once at start, and verifies nothing, without TURNSTILE_SECRET_KEY', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const { lines, logger } = capture();
    const server = withoutSaving(createServer(env, { logger }));
    await server.app.ready();

    const without = await post(server, payload);
    const withToken = await post(server, { ...payload, turnstileToken: 'ignored' });
    await server.app.close();

    expect([without.statusCode, withToken.statusCode]).toEqual([201, 201]);
    expect(fetch).not.toHaveBeenCalled();
    const warnings = lines.filter((line) => String(line.msg).includes('TURNSTILE_SECRET_KEY'));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatchObject({ level: 40 });
  });

  it('does not warn when the key is set', async () => {
    const { lines, logger } = capture();
    const server = createServer({ ...env, TURNSTILE_SECRET_KEY: secret }, { logger });
    await server.app.ready();
    await server.app.close();

    expect(lines.filter((line) => String(line.msg).includes('TURNSTILE_SECRET_KEY'))).toEqual([]);
  });
});

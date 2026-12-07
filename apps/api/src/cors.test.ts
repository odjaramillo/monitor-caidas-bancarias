import type { InjectOptions } from 'fastify';
import { describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import type { Db } from './db.js';
import { createMemoryRateLimiter } from './rate-limiter.js';
import { createMemoryStatusStore } from './status-store.js';

// The CORS rules in docs/api.md: only the origin in CORS_ORIGIN, and the preflight before POST /reports.
const frontend = 'https://mcb.vercel.app';
const db = { query: () => Promise.resolve({ rows: [] }) } as unknown as Db;

describe('CORS', () => {
  // Without a second argument the app allows the frontend. Pass {} to build it without CORS.
  async function inject(
    opts: InjectOptions,
    deps: { corsOrigin?: string } = { corsOrigin: frontend }
  ) {
    const app = buildApp(
      {
        db,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore(),
        ...deps
      },
      { logger: false }
    );
    const res = await app.inject(opts);
    await app.close();
    return res;
  }

  it('answers the preflight before POST /reports with 204', async () => {
    const res = await inject({
      method: 'OPTIONS',
      url: '/reports',
      headers: {
        origin: frontend,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type'
      }
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe(frontend);
    expect(res.headers['access-control-allow-methods']).toMatch(/POST/);
  });

  it('allows the device identifier header in the preflight of POST /reports', async () => {
    const res = await inject({
      method: 'OPTIONS',
      url: '/reports',
      headers: {
        origin: frontend,
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'content-type,x-device-id'
      }
    });

    expect(res.statusCode).toBe(204);
    expect(res.headers['access-control-allow-headers']).toBe('Content-Type, X-Device-Id');
  });

  it('exposes Retry-After so the form can read the wait of a 429', async () => {
    const res = await inject({ method: 'GET', url: '/health', headers: { origin: frontend } });

    expect(res.headers['access-control-expose-headers']).toBe('Retry-After');
  });

  it('allows the frontend origin on GET routes', async () => {
    const res = await inject({ method: 'GET', url: '/health', headers: { origin: frontend } });

    expect(res.headers['access-control-allow-origin']).toBe(frontend);
  });

  it('answers a foreign origin with the frontend origin, so the browser blocks it', async () => {
    const res = await inject({
      method: 'GET',
      url: '/health',
      headers: { origin: 'https://otro-sitio.example' }
    });

    // The header always names the frontend; it does not match, so the browser drops the response.
    expect(res.headers['access-control-allow-origin']).toBe(frontend);
  });

  it('stays off without CORS_ORIGIN', async () => {
    const res = await inject({ method: 'GET', url: '/health', headers: { origin: frontend } }, {});

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});

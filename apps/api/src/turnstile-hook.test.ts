import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from './app.js';
import type { Db } from './db.js';
import { createMemoryRateLimiter, type RateLimiter } from './rate-limiter.js';
import { createMemoryStatusStore } from './status-store.js';
import type { TurnstileVerifier } from './turnstile.js';

const valid = { origin: 'banesco', destination: 'mercantil', type: 'sale_no_llega' };
const TOKEN = 'token-from-the-browser';

// A fake database that counts the inserts.
function fakeDb() {
  const query = vi.fn<(...args: unknown[]) => Promise<unknown>>(async () => ({
    rows: [{ id: '7', created_at: new Date('2026-10-28T14:05:30.000Z') }]
  }));
  return { db: { query } as unknown as Db, query };
}

// The logger writes JSON lines to this stream, so a test can read what the app logged.
function logLines() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(String(chunk));
      done();
    }
  });
  return { lines, stream };
}

type Verify = TurnstileVerifier['verify'];

function setup(verify: Verify | undefined, extra: Partial<AppDeps> = {}) {
  const fake = fakeDb();
  const log = logLines();
  const turnstile = verify ? { verify: vi.fn(verify) } : undefined;
  const app = buildApp(
    {
      db: fake.db,
      statusStore: createMemoryStatusStore(),
      rateLimiter: createMemoryRateLimiter(),
      turnstile,
      ...extra
    },
    { logger: { level: 'error', stream: log.stream } }
  );
  return { app, turnstile, ...fake, log };
}

function report(
  app: ReturnType<typeof buildApp>,
  payload: object = { ...valid, turnstileToken: TOKEN },
  ip = '203.0.113.7'
) {
  return app.inject({ method: 'POST', url: '/reports', payload, remoteAddress: ip });
}

const forbidden = (message: string) => ({ statusCode: 403, error: 'Forbidden', message });

describe('POST /reports with a Turnstile verifier', () => {
  it('saves the report when Cloudflare approves the token', async () => {
    const { app, turnstile, query } = setup(async () => true);

    const res = await report(app);
    await app.close();

    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject(valid);
    expect(turnstile?.verify).toHaveBeenCalledWith(TOKEN, '203.0.113.7');
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('never saves or returns the token', async () => {
    const { app, query } = setup(async () => true);

    const res = await report(app);
    await app.close();

    expect(JSON.stringify(query.mock.calls)).not.toContain(TOKEN);
    expect(res.body).not.toContain(TOKEN);
  });

  it('answers 403 and saves nothing when Cloudflare rejects the token', async () => {
    const { app, query } = setup(async () => false);

    const res = await report(app);
    await app.close();

    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(forbidden('The Turnstile token was rejected.'));
    expect(res.headers['retry-after']).toBeUndefined();
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ['without the field', { ...valid }],
    ['with an empty token', { ...valid, turnstileToken: '' }]
  ])('answers 403 without asking Cloudflare when the report comes %s', async (_case, payload) => {
    const { app, turnstile, query } = setup(async () => true);

    const res = await report(app, payload);
    await app.close();

    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(forbidden('The Turnstile token is missing.'));
    expect(turnstile?.verify).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('still answers 400 first when the body is invalid', async () => {
    const { app, turnstile } = setup(async () => true);

    const res = await report(app, { ...valid, type: 'se_cayo', turnstileToken: TOKEN });
    await app.close();

    expect(res.statusCode).toBe(400);
    expect(turnstile?.verify).not.toHaveBeenCalled();
  });

  it('answers 400 to a token longer than 2048 characters, and accepts one of 2048', async () => {
    const { app, turnstile } = setup(async () => true);

    const tooLong = await report(app, { ...valid, turnstileToken: 'a'.repeat(2049) });
    const longest = await report(app, { ...valid, turnstileToken: 'a'.repeat(2048) });
    await app.close();

    expect(tooLong.statusCode).toBe(400);
    expect(tooLong.json().message).toMatch(/turnstileToken/);
    expect(longest.statusCode).toBe(201);
    expect(turnstile?.verify).toHaveBeenCalledTimes(1);
  });

  it('answers 400 to a token that is not text', async () => {
    const { app } = setup(async () => true);

    const res = await report(app, { ...valid, turnstileToken: 42 });
    await app.close();

    expect(res.statusCode).toBe(400);
  });

  it('does not use up the limits of a report that the token rejects', async () => {
    const answers = [false, true];
    const { app } = setup(async () => answers.shift() ?? true, { ipMax: 1 });

    const rejected = await report(app);
    const accepted = await report(app);
    const limited = await report(app);
    await app.close();

    expect([rejected.statusCode, accepted.statusCode, limited.statusCode]).toEqual([403, 201, 429]);
  });

  it('keeps the normal IP limit while Cloudflare answers', async () => {
    const { app } = setup(async () => true, { ipMax: 3, fallbackIpMax: 1 });

    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await report(app)).statusCode);
    await app.close();

    expect(codes).toEqual([201, 201, 201, 429]);
  });
});

describe('POST /reports when Cloudflare does not answer', () => {
  const down: Verify = async () => {
    throw new Error('Turnstile did not answer.');
  };

  it('lets the report through and logs the error without the token', async () => {
    const { app, query, log } = setup(down);

    const res = await report(app);
    await app.close();

    expect(res.statusCode).toBe(201);
    expect(query).toHaveBeenCalledTimes(1);
    const entry = log.lines
      .map((line) => JSON.parse(line))
      .find((l) => l.msg?.includes('turnstile'));
    expect(entry).toMatchObject({
      level: 50,
      msg: 'turnstile verification failed, using the lower limit',
      err: { message: expect.stringContaining('Turnstile did not answer') }
    });
    expect(log.lines.join('')).not.toContain(TOKEN);
  });

  it('applies the lower IP limit to that IP and keeps the normal one for the others', async () => {
    // Cloudflare fails for 203.0.113.7 only.
    const { app } = setup(async (_token, ip) => (ip === '203.0.113.7' ? down(_token, ip) : true), {
      ipMax: 5,
      fallbackIpMax: 2
    });

    const first = await report(app);
    const second = await report(app);
    const blocked = await report(app);
    const others = [];
    for (let i = 0; i < 3; i++)
      others.push((await report(app, undefined, '203.0.113.8')).statusCode);
    await app.close();

    expect([first.statusCode, second.statusCode]).toEqual([201, 201]);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({
      statusCode: 429,
      message: 'Too many reports from this network. Try again later.'
    });
    expect(blocked.headers['retry-after']).toMatch(/^[1-9]\d*$/);
    expect(others).toEqual([201, 201, 201]);
  });

  it('defaults the lower limit to 10 reports per IP', async () => {
    const { app } = setup(down, { ipMax: 60 });

    const codes = [];
    for (let i = 0; i < 11; i++) codes.push((await report(app)).statusCode);
    await app.close();

    expect(codes.slice(0, 10).every((code) => code === 201)).toBe(true);
    expect(codes[10]).toBe(429);
  });

  it('never raises the limit above the normal one', async () => {
    const { app } = setup(down, { ipMax: 1, fallbackIpMax: 5 });

    const first = await report(app);
    const second = await report(app);
    await app.close();

    expect([first.statusCode, second.statusCode]).toEqual([201, 429]);
  });

  it('still answers 403 to a report without token', async () => {
    const { app } = setup(down);

    const res = await report(app, { ...valid });
    await app.close();

    expect(res.statusCode).toBe(403);
  });
});

describe('POST /reports without a Turnstile verifier', () => {
  it('saves the report with or without the token, and logs nothing', async () => {
    const { app, query, log } = setup(undefined);

    const without = await report(app, { ...valid });
    const withToken = await report(app);
    await app.close();

    expect([without.statusCode, withToken.statusCode]).toEqual([201, 201]);
    expect(query).toHaveBeenCalledTimes(2);
    expect(log.lines).toEqual([]);
  });

  it('keeps the normal IP limit', async () => {
    const { app } = setup(undefined, { ipMax: 3, fallbackIpMax: 1 });

    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await report(app, { ...valid })).statusCode);
    await app.close();

    expect(codes).toEqual([201, 201, 201, 429]);
  });
});

describe('the limiter and the verifier together', () => {
  it('takes the units of the IP only after the token passes', async () => {
    const consume = vi.fn(async () => ({ allowed: true as const }));
    const rateLimiter: RateLimiter = { consume, release: async () => undefined };
    const { app } = setup(async () => false, { rateLimiter });

    await report(app);
    await app.close();

    expect(consume).not.toHaveBeenCalled();
  });
});

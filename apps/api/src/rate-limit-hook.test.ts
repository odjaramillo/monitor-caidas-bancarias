import { Writable } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { buildApp, type AppDeps } from './app.js';
import type { Db } from './db.js';
import { createMemoryRateLimiter, type RateLimiter } from './rate-limiter.js';
import { createMemoryStatusStore } from './status-store.js';

const valid = { origin: 'banesco', destination: 'mercantil', type: 'sale_no_llega' };
const otherPair = { origin: 'banesco', destination: 'provincial', type: 'sale_no_llega' };
const deviceA = '3f2b8c1e-5d4a-4b7e-9c10-a1b2c3d4e5f6';
const deviceB = '8a7b6c5d-4e3f-4a1b-8c2d-1e2f3a4b5c6d';

const IP_MESSAGE = 'Too many reports from this network. Try again later.';
const DEVICE_MESSAGE = 'You already reported this pair. Try again later.';

// A fake database that counts the inserts and can be told to fail.
function fakeDb() {
  const state = { failure: undefined as Error | undefined };
  const query = vi.fn(async () => {
    if (state.failure) throw state.failure;
    return { rows: [{ id: '7', created_at: new Date('2026-10-28T14:05:30.000Z') }] };
  });
  return { db: { query } as unknown as Db, query, state };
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

type Limits = Pick<AppDeps, 'ipMax' | 'ipWindowSeconds' | 'deviceWindowSeconds' | 'rateLimiter'>;

function setup(limits: Partial<Limits> = {}) {
  const fake = fakeDb();
  const log = logLines();
  const app = buildApp(
    {
      db: fake.db,
      statusStore: createMemoryStatusStore(),
      rateLimiter: createMemoryRateLimiter(),
      ...limits
    },
    { logger: { level: 'error', stream: log.stream } }
  );
  return { app, ...fake, log };
}

interface Request {
  payload?: object;
  device?: string;
  ip?: string;
}

function report(app: ReturnType<typeof buildApp>, { payload = valid, device, ip }: Request = {}) {
  return app.inject({
    method: 'POST',
    url: '/reports',
    payload,
    remoteAddress: ip,
    headers: device === undefined ? {} : { 'x-device-id': device }
  });
}

const tooMany = (message: string) => ({
  statusCode: 429,
  error: 'Too Many Requests',
  message
});

describe('POST /reports device limit', () => {
  it('answers 429 to the second report of a device and pair, and saves nothing', async () => {
    const { app, query } = setup();

    const first = await report(app, { device: deviceA });
    const second = await report(app, { device: deviceA });
    await app.close();

    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(429);
    expect(second.json()).toEqual(tooMany(DEVICE_MESSAGE));
    expect(second.headers['retry-after']).toMatch(/^[1-9]\d*$/);
    expect(Number(second.headers['retry-after'])).toBeLessThanOrEqual(900);
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('blocks the pair whatever the type of failure', async () => {
    const { app } = setup();

    await report(app, { device: deviceA });
    const second = await report(app, { device: deviceA, payload: { ...valid, type: 'no_sale' } });
    await app.close();

    expect(second.statusCode).toBe(429);
  });

  it('accepts a different pair, the opposite direction and a different device', async () => {
    const { app } = setup();
    const opposite = { ...valid, origin: valid.destination, destination: valid.origin };

    await report(app, { device: deviceA });
    const results = [
      await report(app, { device: deviceA, payload: otherPair }),
      await report(app, { device: deviceA, payload: opposite }),
      await report(app, { device: deviceB })
    ];
    await app.close();

    expect(results.map((res) => res.statusCode)).toEqual([201, 201, 201]);
  });

  it('treats the identifier without regard to case', async () => {
    const { app } = setup();

    await report(app, { device: deviceA });
    const second = await report(app, { device: deviceA.toUpperCase() });
    await app.close();

    expect(second.statusCode).toBe(429);
  });

  it.each([
    ['no header', undefined],
    ['an empty header', ''],
    ['text that is not a UUID', 'my-phone'],
    ['a UUID of another version', '3f2b8c1e-5d4a-1b7e-9c10-a1b2c3d4e5f6'],
    ['a UUID with a wrong variant', '3f2b8c1e-5d4a-4b7e-cc10-a1b2c3d4e5f6']
  ])('skips the device limit with %s', async (_case, device) => {
    const { app, query } = setup();

    const first = await report(app, { device });
    const second = await report(app, { device });
    await app.close();

    expect([first.statusCode, second.statusCode]).toEqual([201, 201]);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('opens the pair again when the window ends', async () => {
    let clock = 1_000_000;
    const { app } = setup({
      rateLimiter: createMemoryRateLimiter({ now: () => clock }),
      deviceWindowSeconds: 600
    });

    await report(app, { device: deviceA });
    clock += 599_000;
    const early = await report(app, { device: deviceA });
    clock += 1_000;
    const late = await report(app, { device: deviceA });
    await app.close();

    expect(early.statusCode).toBe(429);
    expect(early.headers['retry-after']).toBe('1');
    expect(late.statusCode).toBe(201);
  });
});

describe('POST /reports IP limit', () => {
  it('answers 429 after ipMax reports from one address, and accepts another address', async () => {
    const { app, query } = setup({ ipMax: 2 });
    const ip = '203.0.113.7';

    const results = [
      await report(app, { ip }),
      await report(app, { ip }),
      await report(app, { ip })
    ];
    const other = await report(app, { ip: '203.0.113.8' });
    await app.close();

    expect(results.map((res) => res.statusCode)).toEqual([201, 201, 429]);
    expect(results[2].json()).toEqual(tooMany(IP_MESSAGE));
    expect(results[2].headers['retry-after']).toMatch(/^[1-9]\d*$/);
    expect(other.statusCode).toBe(201);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it('counts the reports of every device behind the same address', async () => {
    const { app } = setup({ ipMax: 2, deviceWindowSeconds: 900 });

    await report(app, { device: deviceA });
    await report(app, { device: deviceB });
    const third = await report(app, { device: '11111111-2222-4333-8444-555555555555' });
    await app.close();

    expect(third.statusCode).toBe(429);
    expect(third.json().message).toBe(IP_MESSAGE);
  });

  it('opens again when the IP window ends', async () => {
    let clock = 1_000_000;
    const { app } = setup({
      rateLimiter: createMemoryRateLimiter({ now: () => clock }),
      ipMax: 1,
      ipWindowSeconds: 30
    });

    await report(app);
    const blocked = await report(app);
    clock += 30_000;
    const open = await report(app);
    await app.close();

    expect([blocked.statusCode, open.statusCode]).toEqual([429, 201]);
  });

  it('checks the IP before the device', async () => {
    const { app } = setup({ ipMax: 1 });

    await report(app, { device: deviceA, ip: '203.0.113.7' });
    const sameBoth = await report(app, { device: deviceA, ip: '203.0.113.7' });
    const otherIp = await report(app, { device: deviceA, ip: '203.0.113.8' });
    await app.close();

    expect(sameBoth.json().message).toBe(IP_MESSAGE);
    expect(otherIp.json().message).toBe(DEVICE_MESSAGE);
  });

  it('gives back the IP unit when the device limit blocks the request', async () => {
    const { app } = setup({ ipMax: 2 });
    const ip = '203.0.113.7';

    await report(app, { device: deviceA, ip });
    const blocked = await report(app, { device: deviceA, ip });
    const next = await report(app, { device: deviceB, ip });
    await app.close();

    expect(blocked.json().message).toBe(DEVICE_MESSAGE);
    expect(next.statusCode).toBe(201);
  });

  it('does not count a request that validation rejects', async () => {
    const { app } = setup({ ipMax: 1 });

    const invalid = await report(app, { payload: { ...valid, type: 'se_cayo' } });
    const accepted = await report(app);
    await app.close();

    expect([invalid.statusCode, accepted.statusCode]).toEqual([400, 201]);
  });
});

describe('POST /reports when the report is not saved', () => {
  it('gives back the units, so the same device and address can try again', async () => {
    const { app, state } = setup({ ipMax: 1 });
    state.failure = Object.assign(new Error('refused'), { code: 'ECONNREFUSED' });

    const failed = await report(app, { device: deviceA });
    state.failure = undefined;
    const retry = await report(app, { device: deviceA });
    const next = await report(app, { device: deviceA });
    await app.close();

    expect(failed.statusCode).toBe(503);
    expect(retry.statusCode).toBe(201);
    expect(next.json().message).toBe(IP_MESSAGE);
  });

  it('gives back the units when the bank does not exist', async () => {
    const { app, state } = setup();
    state.failure = Object.assign(new Error('fk'), { code: '23503' });

    const failed = await report(app, { device: deviceA });
    state.failure = undefined;
    const retry = await report(app, { device: deviceA });
    await app.close();

    expect([failed.statusCode, retry.statusCode]).toEqual([400, 201]);
  });

  it('answers the database error, and logs it, when the release fails too', async () => {
    const limiter = createMemoryRateLimiter();
    const release = vi.fn().mockRejectedValue(new Error('redis down'));
    const { app, state, log } = setup({ rateLimiter: { ...limiter, release } });
    state.failure = new Error('boom');

    const res = await report(app, { device: deviceA });
    await app.close();

    expect(res.statusCode).toBe(500);
    expect(release).toHaveBeenCalledTimes(2);
    expect(log.lines.join('')).toContain('rate limiter failed');
  });

  it('keeps the units of a report that is saved', async () => {
    const limiter = createMemoryRateLimiter();
    const release = vi.spyOn(limiter, 'release');
    const { app } = setup({ rateLimiter: limiter });

    await report(app, { device: deviceA });
    await app.close();

    expect(release).not.toHaveBeenCalled();
  });
});

describe('POST /reports when the limiter fails', () => {
  const broken: RateLimiter = {
    consume: () => Promise.reject(new Error('redis down')),
    release: () => Promise.reject(new Error('redis down'))
  };

  it('lets the report through and logs the failure', async () => {
    const { app, query, log } = setup({ rateLimiter: broken });

    const res = await report(app, { device: deviceA });
    await app.close();

    expect(res.statusCode).toBe(201);
    expect(query).toHaveBeenCalledTimes(1);
    expect(log.lines.join('')).toContain('rate limiter failed');
  });

  it('lets the report through when only the device step fails', async () => {
    const limiter = createMemoryRateLimiter();
    const consume = vi
      .fn<RateLimiter['consume']>()
      .mockImplementationOnce(limiter.consume)
      .mockRejectedValueOnce(new Error('redis down'));
    const { app, query, log } = setup({ rateLimiter: { ...limiter, consume } });

    const res = await report(app, { device: deviceA });
    await app.close();

    expect(res.statusCode).toBe(201);
    expect(query).toHaveBeenCalledTimes(1);
    expect(log.lines.join('')).toContain('rate limiter failed');
  });
});

describe('POST /reports without limits reached', () => {
  it('answers 201 with the saved report, as before', async () => {
    const { app } = setup();

    const res = await report(app, { device: deviceA });
    await app.close();

    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: 7,
      ...valid,
      createdAt: '2026-10-28T14:05:30.000Z'
    });
    expect(res.headers['retry-after']).toBeUndefined();
  });
});

import * as Sentry from '@sentry/node';
import type { ErrorEvent } from '@sentry/node';
import { describe, expect, it, vi } from 'vitest';
import { buildApp } from './app.js';
import type { Db } from './db.js';
import {
  chooseIntegrations,
  createNoopErrorReporter,
  createSentryErrorReporter,
  PRIVATE_DATA_OFF,
  sentryCheck,
  stripRequestData,
  type SentrySdk
} from './error-reporter.js';
import { createMemoryRateLimiter } from './rate-limiter.js';
import { createMemoryStatusStore } from './status-store.js';

// The real SDK stays. Only the factory of the unhandled-rejection integration is a spy, so a test
// can read its options without a rejection that ends the process.
vi.mock('@sentry/node', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sentry/node')>();
  return {
    ...actual,
    onUnhandledRejectionIntegration: vi.fn(actual.onUnhandledRejectionIntegration)
  };
});

// A DSN that cannot reach any server: the reserved .invalid domain never resolves.
const FAKE_DSN = 'https://public@o0.ingest.example.invalid/1';

// The fake has the shape of the SDK and records every call. Nothing leaves the process.
function fakeSdk() {
  const scope = { setTag: vi.fn(), setExtra: vi.fn() };
  const sdk = {
    init: vi.fn(),
    withScope: vi.fn((callback: (scope: unknown) => void) => callback(scope)),
    captureException: vi.fn(),
    flush: vi.fn(async () => true)
  };
  return { sdk, scope, asSdk: sdk as unknown as SentrySdk };
}

describe('createSentryErrorReporter', () => {
  it('starts the SDK with the DSN, the release, no personal data and no tracing', () => {
    const { sdk, asSdk } = fakeSdk();

    createSentryErrorReporter({ dsn: FAKE_DSN, release: '7c10c71', sdk: asSdk });

    expect(sdk.init).toHaveBeenCalledOnce();
    expect(sdk.init.mock.calls[0]?.[0]).toMatchObject({
      dsn: FAKE_DSN,
      release: '7c10c71',
      integrations: chooseIntegrations,
      dataCollection: PRIVATE_DATA_OFF,
      beforeSend: stripRequestData
    });
    // The value 0 turns the tracing integrations on, so the option must be absent.
    expect(sdk.init.mock.calls[0]?.[0]).not.toHaveProperty('tracesSampleRate');
  });

  it('removes the Fastify capture and keeps the unhandled rejection in strict mode', () => {
    const defaults = ['Dedupe', 'Fastify', 'OnUnhandledRejection', 'OnUncaughtException'].map(
      (name) => ({ name })
    );

    const names = chooseIntegrations(defaults).map((integration) => integration.name);

    expect(names).toEqual(['Dedupe', 'OnUncaughtException', 'OnUnhandledRejection']);
    expect(Sentry.onUnhandledRejectionIntegration).toHaveBeenLastCalledWith({ mode: 'strict' });
  });

  it('turns off every category of data that the SDK collects', () => {
    expect(PRIVATE_DATA_OFF).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false
    });
  });

  it('passes the transport to the SDK only when there is one', () => {
    const { sdk, asSdk } = fakeSdk();
    const transport = vi.fn();

    createSentryErrorReporter({ dsn: FAKE_DSN, sdk: asSdk });
    createSentryErrorReporter({ dsn: FAKE_DSN, sdk: asSdk, transport });

    expect(sdk.init.mock.calls[0]?.[0]).not.toHaveProperty('transport');
    expect(sdk.init.mock.calls[1]?.[0]).toHaveProperty('transport', transport);
  });

  it('tags the route, the method and the status, and sends the original error', () => {
    const { sdk, scope, asSdk } = fakeSdk();
    const err = new Error('boom');

    createSentryErrorReporter({ dsn: FAKE_DSN, sdk: asSdk }).capture(err, {
      route: '/reports',
      method: 'POST',
      statusCode: 500,
      requestId: 'req-1'
    });

    expect(scope.setTag.mock.calls).toEqual([
      ['route', '/reports'],
      ['method', 'POST'],
      ['statusCode', 500]
    ]);
    expect(scope.setExtra).toHaveBeenCalledWith('requestId', 'req-1');
    expect(sdk.captureException).toHaveBeenCalledOnce();
    expect(sdk.captureException.mock.calls[0]?.[0]).toBe(err);
  });

  it('skips the tags that the context does not have', () => {
    const { sdk, scope, asSdk } = fakeSdk();

    createSentryErrorReporter({ dsn: FAKE_DSN, sdk: asSdk }).capture(new Error('x'), {});

    expect(scope.setTag).not.toHaveBeenCalled();
    expect(scope.setExtra).not.toHaveBeenCalled();
    expect(sdk.captureException).toHaveBeenCalledOnce();
  });

  it('never throws when the SDK throws while it captures', () => {
    const { sdk, asSdk } = fakeSdk();
    sdk.captureException.mockImplementation(() => {
      throw new Error('sdk broke');
    });
    const reporter = createSentryErrorReporter({ dsn: FAKE_DSN, sdk: asSdk });

    expect(() => reporter.capture(new Error('x'), { route: '/x' })).not.toThrow();

    sdk.withScope.mockImplementation(() => {
      throw new Error('scope broke');
    });
    expect(() => reporter.capture(new Error('x'), {})).not.toThrow();
  });

  it('waits for the SDK to flush with the time it was given', async () => {
    const { sdk, asSdk } = fakeSdk();

    await createSentryErrorReporter({ dsn: FAKE_DSN, sdk: asSdk }).flush?.(2000);

    expect(sdk.flush).toHaveBeenCalledWith(2000);
  });

  it('never rejects when the flush fails', async () => {
    const { sdk, asSdk } = fakeSdk();
    sdk.flush.mockRejectedValue(new Error('network down'));

    const reporter = createSentryErrorReporter({ dsn: FAKE_DSN, sdk: asSdk });

    await expect(reporter.flush?.(2000)).resolves.toBeUndefined();
  });
});

describe('stripRequestData', () => {
  it('removes the headers, the cookies and the body, and keeps the rest', () => {
    const event = {
      message: 'boom',
      tags: { route: '/reports' },
      request: {
        url: 'http://localhost/reports',
        method: 'POST',
        headers: { cookie: 'session=1', 'x-device-id': 'abc' },
        cookies: { session: '1' },
        data: { origin: 'banesco' }
      }
    } as unknown as ErrorEvent;

    const stripped = stripRequestData(event);

    expect(stripped).toEqual({
      message: 'boom',
      tags: { route: '/reports' },
      request: { url: 'http://localhost/reports', method: 'POST' }
    });
  });

  it('returns an event without request as it is', () => {
    const event = { message: 'boom' } as ErrorEvent;

    expect(stripRequestData(event)).toBe(event);
  });
});

describe('createNoopErrorReporter', () => {
  it('does nothing and has nothing to flush', () => {
    const reporter = createNoopErrorReporter();

    expect(reporter.capture(new Error('x'), { route: '/x' })).toBeUndefined();
    expect(reporter.flush).toBeUndefined();
  });
});

describe('the real SDK with a transport that keeps the envelope', () => {
  it('sends the route, the status and the stack trace, and no request data', async () => {
    const bodies: string[] = [];
    const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
      Sentry.createTransport(options, async (request) => {
        bodies.push(String(request.body));
        return { statusCode: 200 };
      });
    const reporter = createSentryErrorReporter({ dsn: FAKE_DSN, release: 'abc123', transport });

    try {
      reporter.capture(new Error('deliberate'), {
        route: '/reports',
        method: 'POST',
        statusCode: 500
      });
      await reporter.flush?.(2000);
    } finally {
      await Sentry.close(2000);
    }

    const event = bodies
      .flatMap((body) => body.split('\n'))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((item) => 'exception' in item);
    expect(event).toMatchObject({
      release: 'abc123',
      tags: { route: '/reports', method: 'POST', statusCode: 500 },
      exception: { values: [{ type: 'Error', value: 'deliberate' }] }
    });
    const frames = (event as { exception: { values: { stacktrace: { frames: unknown[] } }[] } })
      .exception.values[0]?.stacktrace.frames;
    expect(frames?.length).toBeGreaterThan(0);
    expect(event).not.toHaveProperty('request.headers');
    expect(event).not.toHaveProperty('request.cookies');
    expect(event).not.toHaveProperty('request.data');
  });
});

// A transport that keeps each event in memory. Nothing reaches the network.
function keepEvents() {
  const bodies: string[] = [];
  const transport = (options: Parameters<typeof Sentry.createTransport>[0]) =>
    Sentry.createTransport(options, async (request) => {
      bodies.push(String(request.body));
      return { statusCode: 200 };
    });
  const events = () =>
    bodies
      .flatMap((body) => body.split('\n'))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((item) => 'exception' in item);
  return { transport, events };
}

describe('the real SDK behind a Fastify route that throws', () => {
  it('sends one event with the route pattern, the method, the status and the stack', async () => {
    const { transport, events } = keepEvents();
    const reporter = createSentryErrorReporter({ dsn: FAKE_DSN, transport });
    const db = { query: () => Promise.reject(new Error('not used')) } as unknown as Db;
    const app = buildApp(
      {
        db,
        rateLimiter: createMemoryRateLimiter(),
        statusStore: createMemoryStatusStore(),
        errorReporter: reporter
      },
      { logger: false }
    );
    app.get('/probe/:id', async () => {
      throw new Error('probe failed');
    });

    try {
      const res = await app.inject({
        method: 'GET',
        url: '/probe/42?token=abc',
        headers: { cookie: 'session=1' }
      });
      expect(res.statusCode).toBe(500);
      await reporter.flush?.(2000);
    } finally {
      await app.close();
      await Sentry.close(2000);
    }

    const sent = events();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      tags: { route: '/probe/:id', method: 'GET', statusCode: 500 },
      exception: { values: [{ type: 'Error', value: 'probe failed' }] }
    });
    const frames = (sent[0] as { exception: { values: { stacktrace: { frames: unknown[] } }[] } })
      .exception.values[0]?.stacktrace.frames;
    expect(frames?.length).toBeGreaterThan(0);
    expect(sent[0]).not.toHaveProperty('request.headers');
    expect(sent[0]).not.toHaveProperty('request.cookies');
    expect(sent[0]).not.toHaveProperty('request.data');
    expect(sent[0]).not.toHaveProperty('request.query_string');
    expect(JSON.stringify(sent[0])).not.toContain('token=abc');
    expect(JSON.stringify(sent[0])).not.toContain('session=1');
  });
});

describe('sentryCheck', () => {
  const env = { DATABASE_URL: 'postgresql://mcb:mcb@localhost:5432/mcb' };

  function io(extra: object = {}) {
    return { log: vi.fn(), error: vi.fn(), ...extra };
  }

  it('exits 1 with a clear message and sends nothing when SENTRY_DSN is not set', async () => {
    const { sdk, asSdk } = fakeSdk();
    const output = io({ sdk: asSdk });

    const code = await sentryCheck(env, output);

    expect(code).toBe(1);
    expect(output.error).toHaveBeenCalledWith(
      'SENTRY_DSN is not set. Set it in .env or in the shell, then run this command again.'
    );
    expect(sdk.init).not.toHaveBeenCalled();
    expect(sdk.captureException).not.toHaveBeenCalled();
  });

  it('treats a blank SENTRY_DSN as not set', async () => {
    const output = io();

    expect(await sentryCheck({ ...env, SENTRY_DSN: '  ' }, output)).toBe(1);
    expect(output.error).toHaveBeenCalledWith(expect.stringMatching(/^SENTRY_DSN is not set/));
  });

  it('exits 1 with the reason and without the value when the DSN is not an https URL', async () => {
    const output = io();

    const code = await sentryCheck({ ...env, SENTRY_DSN: 'http://key:secret@host/1' }, output);

    expect(code).toBe(1);
    expect(output.error).toHaveBeenCalledWith(
      'The check cannot start: SENTRY_DSN must be an https URL.'
    );
    expect(JSON.stringify(output.error.mock.calls)).not.toContain('secret');
  });

  it('exits 1 when DATABASE_URL is not set, like the API', async () => {
    const output = io();

    expect(await sentryCheck({}, output)).toBe(1);
    expect(output.error).toHaveBeenCalledWith(expect.stringMatching(/DATABASE_URL is not set/));
  });

  it('does not hide an error that is not a configuration error', async () => {
    const broken = {
      get DATABASE_URL(): string {
        throw new TypeError('env broke');
      }
    };

    await expect(sentryCheck(broken, io())).rejects.toThrow('env broke');
  });

  it('sends one error with the route /sentry-check, flushes and exits 0', async () => {
    const { sdk, scope, asSdk } = fakeSdk();
    const output = io({ sdk: asSdk });

    const code = await sentryCheck(
      { ...env, SENTRY_DSN: FAKE_DSN, RENDER_GIT_COMMIT: '7c10c71' },
      output
    );

    expect(code).toBe(0);
    expect(sdk.init.mock.calls[0]?.[0]).toMatchObject({ dsn: FAKE_DSN, release: '7c10c71' });
    expect(scope.setTag).toHaveBeenCalledWith('route', '/sentry-check');
    expect(sdk.captureException).toHaveBeenCalledOnce();
    expect(sdk.captureException.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect(sdk.flush).toHaveBeenCalledWith(2000);
    expect(output.error).not.toHaveBeenCalled();
    expect(output.log).toHaveBeenCalledWith(expect.stringContaining('/sentry-check'));
  });
});

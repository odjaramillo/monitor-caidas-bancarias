import { Writable } from 'node:stream';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { createNoopErrorReporter, type ErrorReporter } from './error-reporter.js';
import { isUnreachable, registerErrorHandler } from './errors.js';

function pgError(code: string, message = 'database error') {
  return Object.assign(new Error(message), { code });
}

// A bare server whose only route throws, so the test shows the handler works for any route.
async function failWith(
  err: Error,
  reporter: ErrorReporter = createNoopErrorReporter(),
  url = '/boom'
) {
  const app = Fastify({ logger: false });
  registerErrorHandler(app, reporter);
  app.get('/boom', async () => {
    throw err;
  });
  app.get('/items/:id', async () => {
    throw err;
  });
  const res = await app.inject({ method: 'GET', url });
  await app.close();
  return res;
}

describe('registerErrorHandler', () => {
  it('answers 400 for a foreign key violation', async () => {
    const res = await failWith(pgError('23503'));

    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Unknown bank in origin or destination'
    });
  });

  it('answers 503 when the database did not answer', async () => {
    const res = await failWith(pgError('ECONNREFUSED'));

    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Database unavailable, try again in a few seconds'
    });
  });

  it('leaves any other error to Fastify, which answers 500', async () => {
    const res = await failWith(pgError('42P01', 'relation "reports" does not exist'));

    expect(res.statusCode).toBe(500);
    expect(res.json()).toMatchObject({ statusCode: 500, error: 'Internal Server Error' });
  });

  it('keeps the status of an error that Fastify already classified', async () => {
    // A timeout message with a statusCode is an HTTP error, not a database one.
    const res = await failWith(
      Object.assign(new Error('Request body timeout'), { statusCode: 408 })
    );

    expect(res.statusCode).toBe(408);
  });
});

describe('registerErrorHandler masking', () => {
  const internal = 'relation "reports" does not exist';

  it('answers an unknown error with a body that holds no detail of the failure', async () => {
    const res = await failWith(pgError('42P01', internal));

    expect(res.statusCode).toBe(500);
    // Only these three fields: no message of the error, no code, no stack.
    expect(res.json()).toEqual({
      statusCode: 500,
      error: 'Internal Server Error',
      message: 'Unexpected error. Try again later.'
    });
  });

  it('hides the message of an error that carries its own 5xx status', async () => {
    const res = await failWith(
      Object.assign(new Error('upstream 10.0.0.5 refused the connection'), { statusCode: 502 })
    );

    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({
      statusCode: 502,
      error: 'Bad Gateway',
      message: 'Unexpected error. Try again later.'
    });
  });

  it('hides the message of an error with a 5xx status that has no standard name', async () => {
    const res = await failWith(Object.assign(new Error('secret detail'), { statusCode: 599 }));

    expect(res.statusCode).toBe(599);
    expect(res.json()).toEqual({
      statusCode: 599,
      error: 'Internal Server Error',
      message: 'Unexpected error. Try again later.'
    });
  });

  it('keeps the detail in the log, for the person who debugs', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, done) {
        lines.push(String(chunk));
        done();
      }
    });
    const app = Fastify({ logger: { level: 'error', stream } });
    registerErrorHandler(app, createNoopErrorReporter());
    app.get('/boom', async () => {
      throw pgError('42P01', internal);
    });

    const res = await app.inject({ method: 'GET', url: '/boom' });
    await app.close();

    const logged = lines.map((line) => JSON.parse(line) as { err?: { message?: string } });
    expect(res.body).not.toContain(internal);
    expect(logged.map((entry) => entry.err?.message)).toContain(internal);
  });

  it('still shows the message of a client error, which only repeats what the client sent', async () => {
    const res = await failWith(
      Object.assign(new Error('Request body timeout'), { statusCode: 408 })
    );

    expect(res.statusCode).toBe(408);
    expect(res.json()).toMatchObject({ statusCode: 408, message: 'Request body timeout' });
  });
});

// A reporter that records what the handler hands to it.
function spyReporter() {
  const capture = vi.fn<ErrorReporter['capture']>();
  return { capture, reporter: { capture } satisfies ErrorReporter };
}

describe('registerErrorHandler reporting', () => {
  it('reports an unknown error that ends as a 500, with the route pattern', async () => {
    const { capture, reporter } = spyReporter();
    const err = pgError('42P01', 'relation "reports" does not exist');

    const res = await failWith(err, reporter, '/items/42?token=secret');

    expect(res.statusCode).toBe(500);
    expect(capture).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0]?.[0]).toBe(err);
    expect(capture.mock.calls[0]?.[1]).toEqual({
      route: '/items/:id',
      method: 'GET',
      statusCode: 500,
      requestId: expect.any(String)
    });
  });

  it('reports the 503 of an unreachable database', async () => {
    const { capture, reporter } = spyReporter();

    const res = await failWith(pgError('ECONNREFUSED'), reporter);

    expect(res.statusCode).toBe(503);
    expect(capture).toHaveBeenCalledOnce();
    expect(capture.mock.calls[0]?.[1]).toMatchObject({
      route: '/boom',
      method: 'GET',
      statusCode: 503
    });
  });

  it('reports an error that carries its own 5xx status', async () => {
    const { capture, reporter } = spyReporter();

    const res = await failWith(
      Object.assign(new Error('bad gateway'), { statusCode: 502 }),
      reporter
    );

    expect(res.statusCode).toBe(502);
    expect(capture.mock.calls[0]?.[1]).toMatchObject({ statusCode: 502 });
  });

  it('does not report the 400 of a foreign key violation', async () => {
    const { capture, reporter } = spyReporter();

    const res = await failWith(pgError('23503'), reporter);

    expect(res.statusCode).toBe(400);
    expect(capture).not.toHaveBeenCalled();
  });

  it('does not report an error that Fastify classified as 4xx', async () => {
    const { capture, reporter } = spyReporter();

    const res = await failWith(
      Object.assign(new Error('Request body timeout'), { statusCode: 408 }),
      reporter
    );

    expect(res.statusCode).toBe(408);
    expect(capture).not.toHaveBeenCalled();
  });

  it('does not report a validation error', async () => {
    const { capture, reporter } = spyReporter();
    const app = Fastify({ logger: false });
    registerErrorHandler(app, reporter);
    app.post(
      '/items',
      { schema: { body: { type: 'object', required: ['name'] } } },
      async () => 'ok'
    );

    const res = await app.inject({ method: 'POST', url: '/items', payload: {} });
    await app.close();

    expect(res.statusCode).toBe(400);
    expect(capture).not.toHaveBeenCalled();
  });

  it('answers the same when the reporter throws', async () => {
    const reporter: ErrorReporter = {
      capture: () => {
        throw new Error('reporter broke');
      }
    };
    const unknown = await failWith(pgError('42P01'), reporter);
    const unreachable = await failWith(pgError('ECONNREFUSED'), reporter);

    expect(unknown.statusCode).toBe(500);
    expect(unknown.json()).toMatchObject({ statusCode: 500, error: 'Internal Server Error' });
    expect(unreachable.statusCode).toBe(503);
    expect(unreachable.json()).toEqual({
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Database unavailable, try again in a few seconds'
    });
  });
});

describe('isUnreachable', () => {
  it.each(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', '08006', '08001'])(
    'is true for the code %s',
    (code) => {
      expect(isUnreachable(pgError(code))).toBe(true);
    }
  );

  it('is true for a pool timeout without a code', () => {
    expect(isUnreachable(new Error('timeout exceeded when trying to connect'))).toBe(true);
  });

  it.each([pgError('23503'), pgError('42P01'), new Error('boom'), 'text', undefined, null])(
    'is false for %j',
    (err) => {
      expect(isUnreachable(err)).toBe(false);
    }
  );
});

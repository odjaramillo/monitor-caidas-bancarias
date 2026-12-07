import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { isUnreachable, registerErrorHandler } from './errors.js';

function pgError(code: string, message = 'database error') {
  return Object.assign(new Error(message), { code });
}

// A bare server whose only route throws, so the test shows the handler works for any route.
async function failWith(err: Error) {
  const app = Fastify({ logger: false });
  registerErrorHandler(app);
  app.get('/boom', async () => {
    throw err;
  });
  const res = await app.inject({ method: 'GET', url: '/boom' });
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

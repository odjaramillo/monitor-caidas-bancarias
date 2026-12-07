import type { FastifyError, FastifyInstance } from 'fastify';

// PostgreSQL error code for a foreign key violation: the bank id is not in the banks table.
const FOREIGN_KEY_VIOLATION = '23503';
// Errors that mean the database did not answer, not that the query was wrong.
const UNREACHABLE_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND']);

function errorCode(err: unknown): string | undefined {
  return typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : undefined;
}

// True when the database did not answer: refused or dropped connection, or the pool timed out.
export function isUnreachable(err: unknown): boolean {
  const code = errorCode(err);
  if (code !== undefined && (UNREACHABLE_CODES.has(code) || code.startsWith('08'))) return true;
  return err instanceof Error && /timeout/i.test(err.message);
}

interface HttpFailure {
  statusCode: number;
  error: string;
  message: string;
}

// The HTTP answer for an error that a route did not handle, or undefined when Fastify answers it.
// Fastify errors (validation, bad JSON, payload too large) carry their own statusCode, so they never
// reach the database rules below.
function translate(err: unknown): HttpFailure | undefined {
  if (typeof err === 'object' && err !== null && 'statusCode' in err) return undefined;
  if (errorCode(err) === FOREIGN_KEY_VIOLATION) {
    return {
      statusCode: 400,
      error: 'Bad Request',
      message: 'Unknown bank in origin or destination'
    };
  }
  if (isUnreachable(err)) {
    return {
      statusCode: 503,
      error: 'Service Unavailable',
      message: 'Database unavailable, try again in a few seconds'
    };
  }
  return undefined;
}

// registerErrorHandler is the one place that turns an error into an HTTP code (docs/api.md).
// A route throws, and this handler answers. Register it before the routes.
export function registerErrorHandler(app: FastifyInstance) {
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const failure = translate(err);
    if (!failure) return reply.send(err);
    if (failure.statusCode >= 500) req.log.error({ err }, 'database unreachable');
    return reply.code(failure.statusCode).send(failure);
  });
}

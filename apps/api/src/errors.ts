import { STATUS_CODES } from 'node:http';
import type { FastifyError, FastifyInstance, FastifyRequest } from 'fastify';
import type { ErrorReporter } from './error-reporter.js';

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

// The status of an error that no rule above translates: its own 4xx or 5xx, else 500.
function statusOf(err: FastifyError): number {
  const status = err.statusCode;
  return typeof status === 'number' && status >= 400 ? status : 500;
}

// The body of a 5xx that no rule above translates. Fastify would put the message and the code of
// the error in it, such as the text of a failed SQL query. The body holds neither of them (#32).
const MASKED_MESSAGE = 'Unexpected error. Try again later.';

function masked(statusCode: number): HttpFailure {
  const error = STATUS_CODES[statusCode] ?? 'Internal Server Error';
  return { statusCode, error, message: MASKED_MESSAGE };
}

// Sends a server error to the reporter. A client error (4xx) is not a bug of the API, so it stays out.
// The reporter never throws and never delays the answer, but a broken one must not change it either.
function report(
  reporter: ErrorReporter,
  err: FastifyError,
  req: FastifyRequest,
  statusCode: number
) {
  if (statusCode < 500) return;
  try {
    reporter.capture(err, {
      route: req.routeOptions.url,
      method: req.method,
      statusCode,
      requestId: req.id
    });
  } catch {
    // The message carries no detail of the failure, because it could hold a secret.
    req.log.warn('error report failed');
  }
}

// registerErrorHandler is the one place that turns an error into an HTTP code (docs/api.md).
// A route throws, and this handler answers. Register it before the routes.
// Every error that ends as a 5xx also goes to the reporter (#42).
// The body of a 5xx never holds the detail of the error. The log and the reporter keep it.
// A 4xx keeps the message that Fastify gives it, because it only describes what the client sent.
export function registerErrorHandler(app: FastifyInstance, reporter: ErrorReporter) {
  app.setErrorHandler((err: FastifyError, req, reply) => {
    const failure = translate(err);
    const statusCode = failure?.statusCode ?? statusOf(err);
    report(reporter, err, req, statusCode);
    if (failure) {
      if (statusCode >= 500) req.log.error({ err }, 'database unreachable');
      return reply.code(statusCode).send(failure);
    }
    if (statusCode < 500) return reply.send(err);
    req.log.error({ err }, 'request failed');
    return reply.code(statusCode).send(masked(statusCode));
  });
}

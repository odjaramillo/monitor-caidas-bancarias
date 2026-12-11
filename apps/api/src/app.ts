import cors from '@fastify/cors';
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import {
  DEFAULT_RATE_LIMIT_FALLBACK_IP_MAX,
  DEFAULT_RATE_LIMIT_IP_MAX,
  DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  type MetricsAccess
} from './config.js';
import type { Db } from './db.js';
import { createNoopErrorReporter, type ErrorReporter } from './error-reporter.js';
import { registerErrorHandler } from './errors.js';
import { registerMetrics, type Metrics } from './metrics.js';
import { createRateLimitHooks } from './rate-limit-hook.js';
import type { RateLimiter } from './rate-limiter.js';
import { reportRoutes } from './reports.js';
import { registerSecurityHeaders } from './security-headers.js';
import type { StatusStore } from './status-store.js';
import type { TurnstileVerifier } from './turnstile.js';
import { createTurnstileGuard, type TurnstileGuard } from './turnstile-hook.js';

export interface AppDeps {
  db: Db;
  // Holds the last status the worker computed, which is empty before the first pass finishes.
  statusStore: StatusStore;
  // The one origin the browser may call from. Without it CORS stays off. Comes from loadConfig.
  corsOrigin?: string;
  // The commit Render deployed. Without it /health answers without the field. Comes from loadConfig.
  commit?: string;
  // Counts the reports per IP and per device (#30). Memory in tests, Redis in production.
  rateLimiter: RateLimiter;
  // Receives every error that ends as a 5xx (#42). Without it nothing is reported.
  errorReporter?: ErrorReporter;
  // Checks the CAPTCHA token of POST /reports (#27). Without it the API checks nothing.
  turnstile?: TurnstileVerifier;
  // The limits on POST /reports. They default to the values of config.ts.
  ipMax?: number;
  // The lower IP limit of a report that the CAPTCHA could not check, because Cloudflare did not answer.
  fallbackIpMax?: number;
  ipWindowSeconds?: number;
  deviceWindowSeconds?: number;
  // Counts the requests and serves GET /metrics (#44). Without it the API records nothing.
  metrics?: Metrics;
  // Who may read GET /metrics. Without it the route does not exist. Comes from loadConfig.
  metricsAccess?: MetricsAccess;
}

// buildApp creates the server without listening, so tests can call app.inject().
// Everything it needs arrives as a dependency: tests pass the local database or a fake one.
export function buildApp(deps: AppDeps, opts: FastifyServerOptions = {}) {
  const app = Fastify({
    ...opts,
    // By default Fastify drops unknown fields and turns 42 into "42". The contract answers 400 instead
    // (docs/api.md), so the body is validated exactly as it arrives.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } }
  });

  // The security headers go first, so every route below, and the 404 too, answers with them (#32).
  registerSecurityHeaders(app);
  registerErrorHandler(app, deps.errorReporter ?? createNoopErrorReporter());
  app.register(cors, {
    origin: deps.corsOrigin ?? false,
    // The form sends the device identifier (#30), so the preflight must allow it.
    allowedHeaders: ['Content-Type', 'X-Device-Id'],
    // The browser hides Retry-After from a cross-origin page unless the API exposes it.
    exposedHeaders: ['Retry-After']
  });

  // The metrics hook goes first, so it also counts the answers of the routes below.
  if (deps.metrics) registerMetrics(app, deps.metrics, deps.metricsAccess ?? 'closed');
  healthRoute(app, deps);
  reportRoutes(app, deps.db, reportHooks(deps));
  statusRoute(app, deps.statusStore, deps.metrics);

  return app;
}

// The CAPTCHA runs first, because a report without a valid token takes no unit of the limits.
function reportHooks(deps: AppDeps) {
  const turnstile = createTurnstileGuard(deps.turnstile);
  const limits = rateLimitHooks(deps, turnstile);
  return { preHandler: [turnstile.preHandler, limits.preHandler], onSend: limits.onSend };
}

function rateLimitHooks(deps: AppDeps, turnstile: TurnstileGuard) {
  return createRateLimitHooks({
    limiter: deps.rateLimiter,
    ipMax: deps.ipMax ?? DEFAULT_RATE_LIMIT_IP_MAX,
    ipWindowSeconds: deps.ipWindowSeconds ?? DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
    deviceWindowSeconds: deps.deviceWindowSeconds ?? DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
    degraded: {
      when: turnstile.degraded,
      ipMax: deps.fallbackIpMax ?? DEFAULT_RATE_LIMIT_FALLBACK_IP_MAX
    }
  });
}

// The uptime monitor and the post-deploy check call this route (docs/api.md).
// The post-deploy check compares the commit with the one it deployed.
function healthRoute(app: FastifyInstance, { db, commit }: AppDeps) {
  app.get('/health', async (req, reply) => {
    try {
      await db.query('select 1');
      return commit ? { status: 'ok', database: 'ok', commit } : { status: 'ok', database: 'ok' };
    } catch (err) {
      req.log.error({ err }, 'database health check failed');
      return reply.code(503).send({ status: 'error', database: 'unreachable' });
    }
  });
}

// A shared cache, such as the Vercel CDN in front of /api/status, may keep the status 10 seconds and
// serve it 10 more while it asks again. The browser always asks the CDN (max-age=0). The worker
// recomputes every 30 seconds, so the status a person sees is at most about 50 seconds old.
export const STATUS_CACHE_CONTROL = 'public, max-age=0, s-maxage=10, stale-while-revalidate=10';

// Answers from the status store and never queries the database (docs/api.md): the worker keeps it fresh.
function statusRoute(app: FastifyInstance, store: StatusStore, metrics?: Metrics) {
  app.get('/status', async (_req, reply) => {
    const status = await store.get();
    metrics?.recordStatusLookup(status !== undefined);
    if (!status) {
      // A cached 503 would hide the status for the life of the cache after the first pass ends.
      return reply.code(503).header('Cache-Control', 'no-store').send({
        statusCode: 503,
        error: 'Service Unavailable',
        message: 'Status has not been computed yet'
      });
    }
    reply.header('Cache-Control', STATUS_CACHE_CONTROL);
    return status;
  });
}

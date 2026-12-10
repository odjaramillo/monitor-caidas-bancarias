import type { FastifyServerOptions } from 'fastify';
import { buildApp } from './app.js';
import { loadConfig, type Config } from './config.js';
import { createPool, type Db } from './db.js';
import {
  createNoopErrorReporter,
  createSentryErrorReporter,
  SENTRY_FLUSH_TIMEOUT_MS,
  type ErrorReporter,
  type SentryReporterOptions
} from './error-reporter.js';
import { createMaintenanceJob, MAINTENANCE_INTERVAL_MS, runMaintenance } from './maintenance.js';
import { createMemoryRateLimiter, createRedisRateLimiter } from './rate-limiter.js';
import { connectInBackground, createRedisClient, type RedisClient } from './redis.js';
import { readStatus } from './status-reader.js';
import { createMemoryStatusStore, type StatusStore } from './status-store.js';
import { createStatusWorker, type WorkerLog } from './status-worker.js';

// The limits of POST /reports live in Redis, so every API instance counts together (#30).
// Without REDIS_URL each instance counts alone, which is enough for one process.
function createRateLimiter(redis: RedisClient | undefined) {
  return redis ? createRedisRateLimiter(redis) : createMemoryRateLimiter();
}

// The errors go to Sentry only when SENTRY_DSN is set. Without it the API sends nothing (#42).
// The release is the deployed commit, so each error links to the code that raised it.
function createErrorReporter(
  config: Config,
  sentry: Pick<SentryReporterOptions, 'sdk' | 'transport'>
): ErrorReporter {
  if (!config.sentryDsn) return createNoopErrorReporter();
  return createSentryErrorReporter({ dsn: config.sentryDsn, release: config.commit, ...sentry });
}

interface Wiring {
  config: Config;
  pool: Db;
  store: StatusStore;
  redis: RedisClient | undefined;
  errorReporter: ErrorReporter;
}

function appDeps({ config, pool, store, redis, errorReporter }: Wiring) {
  return {
    db: pool,
    statusStore: store,
    errorReporter,
    corsOrigin: config.corsOrigin,
    commit: config.commit,
    rateLimiter: createRateLimiter(redis),
    ipMax: config.rateLimitIpMax,
    ipWindowSeconds: config.rateLimitIpWindowSeconds,
    deviceWindowSeconds: config.rateLimitDeviceWindowSeconds
  };
}

// The logger level comes from LOG_LEVEL and the proxy depth from TRUST_PROXY_HOPS, unless opts sets its own.
// The address of the client is the one that sits that many hops from the API, so a header that a
// client forges cannot move it (#30).
function serverOptions(config: Config, opts: FastifyServerOptions): FastifyServerOptions {
  return {
    logger: { level: config.logLevel },
    trustProxy: (_address: string, hop: number) => hop < config.trustProxyHops,
    ...opts
  };
}

interface Resources {
  worker: ReturnType<typeof createStatusWorker>;
  maintenance: ReturnType<typeof createMaintenanceJob>;
  errorReporter: ErrorReporter;
  redis: RedisClient | undefined;
  pool: ReturnType<typeof createPool>;
}

// The flush and the closes run even when a job fails to stop. That error still reaches app.close().
async function shutDown({ worker, maintenance, errorReporter, redis, pool }: Resources) {
  try {
    await Promise.all([worker.stop(), maintenance.stop()]);
  } finally {
    // The last errors leave before the process ends. The flush never fails and waits at most 2 s.
    await errorReporter.flush?.(SENTRY_FLUSH_TIMEOUT_MS);
    // The pool closes even when the Redis close fails. The error still reaches app.close().
    try {
      await redis?.close();
    } finally {
      await pool.end();
    }
  }
}

// The two intervals that run inside the API process (D1).
function createJobs({
  config,
  pool,
  store,
  log
}: Pick<Wiring, 'config' | 'pool' | 'store'> & { log: WorkerLog }) {
  const worker = createStatusWorker({
    readStatus: (now) => readStatus(pool, now),
    intervalMs: config.statusIntervalMs,
    log,
    store
  });
  // Totals the closed hours and deletes the reports older than 30 days, once an hour (#39).
  const maintenance = createMaintenanceJob({
    run: (now) => runMaintenance(pool, now),
    intervalMs: MAINTENANCE_INTERVAL_MS,
    log
  });
  return { worker, maintenance };
}

// createServer wires the real dependencies from the environment. server.ts only listens.
// It throws ConfigError before opening any connection when a variable is missing or invalid.
// The logger level comes from LOG_LEVEL unless opts sets its own logger.
// Tests pass `sentry` to replace the Sentry SDK or its transport, so no event reaches the network.
export function createServer(
  env: NodeJS.ProcessEnv,
  opts: FastifyServerOptions = {},
  sentry: Pick<SentryReporterOptions, 'sdk' | 'transport'> = {}
) {
  const config = loadConfig(env);
  const errorReporter = createErrorReporter(config, sentry);
  const pool = createPool(config);
  // The worker needs the app logger, and the app needs the worker's snapshot: the log is read lazily.
  const log: WorkerLog = { error: (obj, msg) => app.log.error(obj, msg) };
  const redis = config.redisUrl ? createRedisClient(config.redisUrl, log) : undefined;
  // The status lives in the memory of the process. Each instance runs its own worker, so no
  // instance needs a copy from Redis. The Vercel CDN caches GET /status (STATUS_CACHE_CONTROL).
  const store = createMemoryStatusStore();
  const { worker, maintenance } = createJobs({ config, pool, store, log });
  const wiring = { config, pool, store, redis, errorReporter };
  const app = buildApp(appDeps(wiring), serverOptions(config, opts));

  // An idle connection can drop (for example, when Supabase restarts). Log it instead of crashing.
  pool.on('error', (err) => app.log.error({ err }, 'idle database connection failed'));
  // Start with the server, not at import time, so building the app in a test stays quiet.
  app.addHook('onReady', async () => {
    if (redis) connectInBackground(redis, log);
    worker.start();
    maintenance.start();
  });
  // app.close() runs this hook, so SIGTERM stops the intervals first and then closes the pools.
  app.addHook('onClose', () => shutDown({ worker, maintenance, errorReporter, redis, pool }));

  return { app, pool, worker, maintenance, config, redis, errorReporter };
}

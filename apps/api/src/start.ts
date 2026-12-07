import type { FastifyServerOptions } from 'fastify';
import { buildApp } from './app.js';
import { loadConfig, type Config } from './config.js';
import { createPool, type Db } from './db.js';
import { createMemoryRateLimiter, createRedisRateLimiter } from './rate-limiter.js';
import { connectInBackground, createRedisClient, type RedisClient } from './redis.js';
import { createCachedStatusStore, createRedisStatusStore } from './status-cache.js';
import { readStatus } from './status-reader.js';
import { createMemoryStatusStore, type StatusStore } from './status-store.js';
import { createStatusWorker, type WorkerLog } from './status-worker.js';

// The status lives in memory. With REDIS_URL it also goes to Redis, with a short life, so
// every API instance can read one copy (#37). Without REDIS_URL the API behaves as before.
function createStatusStore(redis: RedisClient | undefined, log: WorkerLog) {
  const memory = createMemoryStatusStore();
  if (!redis) return memory;
  return createCachedStatusStore({ cache: createRedisStatusStore(redis), memory, log });
}

// The limits of POST /reports live in Redis, so every API instance counts together (#30).
// Without REDIS_URL each instance counts alone, which is enough for one process.
function createRateLimiter(redis: RedisClient | undefined) {
  return redis ? createRedisRateLimiter(redis) : createMemoryRateLimiter();
}

function appDeps(config: Config, pool: Db, store: StatusStore, redis: RedisClient | undefined) {
  return {
    db: pool,
    statusStore: store,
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

// createServer wires the real dependencies from the environment. server.ts only listens.
// It throws ConfigError before opening any connection when a variable is missing or invalid.
// The logger level comes from LOG_LEVEL unless opts sets its own logger.
export function createServer(env: NodeJS.ProcessEnv, opts: FastifyServerOptions = {}) {
  const config = loadConfig(env);
  const pool = createPool(config);
  // The worker needs the app logger, and the app needs the worker's snapshot: the log is read lazily.
  const log: WorkerLog = { error: (obj, msg) => app.log.error(obj, msg) };
  const redis = config.redisUrl ? createRedisClient(config.redisUrl, log) : undefined;
  const store = createStatusStore(redis, log);
  const worker = createStatusWorker({
    readStatus: (now) => readStatus(pool, now),
    intervalMs: config.statusIntervalMs,
    log,
    store
  });
  const app = buildApp(appDeps(config, pool, store, redis), serverOptions(config, opts));

  // An idle connection can drop (for example, when Supabase restarts). Log it instead of crashing.
  pool.on('error', (err) => app.log.error({ err }, 'idle database connection failed'));
  // Start with the server, not at import time, so building the app in a test stays quiet.
  app.addHook('onReady', async () => {
    if (redis) connectInBackground(redis, log);
    worker.start();
  });
  // app.close() runs this hook, so SIGTERM stops the interval first and then closes the pools.
  app.addHook('onClose', async () => {
    await worker.stop();
    // The pool closes even when the Redis close fails. The error still reaches app.close().
    try {
      await redis?.close();
    } finally {
      await pool.end();
    }
  });

  return { app, pool, worker, config, redis };
}

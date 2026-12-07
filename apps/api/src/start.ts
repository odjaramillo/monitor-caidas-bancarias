import type { FastifyServerOptions } from 'fastify';
import { buildApp } from './app.js';
import { loadConfig, type Config } from './config.js';
import { createPool } from './db.js';
import { connectInBackground, createRedisClient } from './redis.js';
import { createCachedStatusStore, createRedisStatusStore } from './status-cache.js';
import { readStatus } from './status-reader.js';
import { createMemoryStatusStore } from './status-store.js';
import { createStatusWorker, type WorkerLog } from './status-worker.js';

// The status lives in memory. With REDIS_URL it also goes to Redis, with a short life, so
// every API instance can read one copy (#37). Without REDIS_URL the API behaves as before.
function createStatusStore({ redisUrl }: Pick<Config, 'redisUrl'>, log: WorkerLog) {
  const memory = createMemoryStatusStore();
  if (!redisUrl) return { store: memory, redis: undefined };

  const redis = createRedisClient(redisUrl, log);
  const cache = createRedisStatusStore(redis);
  return { store: createCachedStatusStore({ cache, memory, log }), redis };
}

// createServer wires the real dependencies from the environment. server.ts only listens.
// It throws ConfigError before opening any connection when a variable is missing or invalid.
// The logger level comes from LOG_LEVEL unless opts sets its own logger.
export function createServer(env: NodeJS.ProcessEnv, opts: FastifyServerOptions = {}) {
  const config = loadConfig(env);
  const pool = createPool(config);
  // The worker needs the app logger, and the app needs the worker's snapshot: the log is read lazily.
  const log: WorkerLog = { error: (obj, msg) => app.log.error(obj, msg) };
  const { store, redis } = createStatusStore(config, log);
  const worker = createStatusWorker({
    readStatus: (now) => readStatus(pool, now),
    intervalMs: config.statusIntervalMs,
    log,
    store
  });
  const app = buildApp(
    { db: pool, statusStore: store, corsOrigin: config.corsOrigin, commit: config.commit },
    { logger: { level: config.logLevel }, ...opts }
  );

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

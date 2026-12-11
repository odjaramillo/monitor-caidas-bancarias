import pg from 'pg';
import type { Config } from './config.js';

// The routes only need query(), so tests can pass a fake that fails on purpose.
export type Db = Pick<pg.Pool, 'query'>;

// How full the pool is. The worker and the routes share it, so a rising `waiting` is the first sign
// that the database is the bottleneck (docs/observabilidad.md).
export interface PoolStats {
  // Open connections, idle or in use.
  total: number;
  idle: number;
  // Requests that wait for a free connection.
  waiting: number;
  max: number;
}

// `max` is the size that createPool received, because pg does not promise it back.
export function poolStats(
  pool: Pick<pg.Pool, 'totalCount' | 'idleCount' | 'waitingCount'>,
  max: number
): PoolStats {
  return {
    total: pool.totalCount,
    idle: pool.idleCount,
    waiting: pool.waitingCount,
    max
  };
}

// createPool opens connections lazily: nothing touches the database until the first query.
export function createPool(config: Pick<Config, 'databaseUrl' | 'dbPoolMax'>): pg.Pool {
  return new pg.Pool({
    connectionString: config.databaseUrl,
    max: config.dbPoolMax,
    // Fail fast instead of hanging a request when the database does not answer.
    connectionTimeoutMillis: 5_000,
    // Give idle connections back, so the API does not hold Supabase slots it is not using.
    idleTimeoutMillis: 30_000
  });
}

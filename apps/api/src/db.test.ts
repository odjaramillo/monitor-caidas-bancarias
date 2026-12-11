import { afterAll, describe, expect, it } from 'vitest';
import { createPool, poolStats } from './db.js';
import { TEST_DATABASE_URL } from './testing/database.js';

describe('createPool', () => {
  const pool = createPool({ databaseUrl: TEST_DATABASE_URL, dbPoolMax: 3 });
  afterAll(() => pool.end());

  it('runs queries against the local database', async () => {
    const { rows } = await pool.query<{ answer: number }>('select 1 as answer');

    expect(rows).toEqual([{ answer: 1 }]);
  });

  it('never opens more connections than the configured size', () => {
    expect(pool.options.max).toBe(3);
  });
});

describe('poolStats', () => {
  it('reads the size of the pool, with no connection before the first query', () => {
    const pool = createPool({ databaseUrl: TEST_DATABASE_URL, dbPoolMax: 3 });

    expect(poolStats(pool, 3)).toEqual({ total: 0, idle: 0, waiting: 0, max: 3 });
    return pool.end();
  });

  it('counts the connection that a query leaves idle', async () => {
    const pool = createPool({ databaseUrl: TEST_DATABASE_URL, dbPoolMax: 3 });
    await pool.query('select 1');

    expect(poolStats(pool, 3)).toEqual({ total: 1, idle: 1, waiting: 0, max: 3 });
    await pool.end();
  });

  it('counts the requests that wait for a free connection', async () => {
    const pool = createPool({ databaseUrl: TEST_DATABASE_URL, dbPoolMax: 1 });
    const held = await pool.connect();
    const waiting = pool.query('select 1');

    expect(poolStats(pool, 1)).toEqual({ total: 1, idle: 0, waiting: 1, max: 1 });
    held.release();
    await waiting;
    await pool.end();
  });
});

import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  DEFAULT_DB_POOL_SIZE,
  DEFAULT_HOST,
  DEFAULT_LOG_LEVEL,
  DEFAULT_PORT,
  DEFAULT_STATUS_INTERVAL_MS,
  loadConfig
} from './config.js';

const url = 'postgresql://mcb:mcb@localhost:5432/mcb';

describe('loadConfig', () => {
  it('reads DATABASE_URL and uses the default pool size', () => {
    expect(loadConfig({ DATABASE_URL: url })).toEqual({
      databaseUrl: url,
      dbPoolMax: DEFAULT_DB_POOL_SIZE,
      statusIntervalMs: DEFAULT_STATUS_INTERVAL_MS,
      port: DEFAULT_PORT,
      host: DEFAULT_HOST,
      logLevel: DEFAULT_LOG_LEVEL,
      corsOrigin: undefined,
      commit: undefined,
      redisUrl: undefined
    });
  });

  it('reads the pool size from DB_POOL_MAX', () => {
    expect(loadConfig({ DATABASE_URL: url, DB_POOL_MAX: '5' }).dbPoolMax).toBe(5);
  });

  it.each([undefined, '', '   '])('refuses to start when DATABASE_URL is %j', (value) => {
    expect(() => loadConfig({ DATABASE_URL: value })).toThrow(ConfigError);
    expect(() => loadConfig({ DATABASE_URL: value })).toThrow(/DATABASE_URL is not set/);
  });

  it.each(['0', '16', '2.5', 'ten', '-1'])('rejects DB_POOL_MAX=%s', (value) => {
    expect(() => loadConfig({ DATABASE_URL: url, DB_POOL_MAX: value })).toThrow(
      /DB_POOL_MAX must be/
    );
  });

  it('accepts the Supabase limit of 15 connections', () => {
    expect(loadConfig({ DATABASE_URL: url, DB_POOL_MAX: '15' }).dbPoolMax).toBe(15);
  });

  it('reads the status interval from STATUS_INTERVAL_MS', () => {
    expect(loadConfig({ DATABASE_URL: url, STATUS_INTERVAL_MS: '5000' }).statusIntervalMs).toBe(
      5000
    );
  });

  it.each(['999', '3600001', '1.5', 'soon', '-1', '0'])(
    'rejects STATUS_INTERVAL_MS=%s',
    (value) => {
      expect(() => loadConfig({ DATABASE_URL: url, STATUS_INTERVAL_MS: value })).toThrow(
        /STATUS_INTERVAL_MS must be/
      );
    }
  );
});

describe('loadConfig server variables', () => {
  it('reads PORT, HOST and LOG_LEVEL', () => {
    const config = loadConfig({
      DATABASE_URL: url,
      PORT: '8080',
      HOST: '127.0.0.1',
      LOG_LEVEL: 'debug'
    });

    expect(config).toMatchObject({ port: 8080, host: '127.0.0.1', logLevel: 'debug' });
  });

  it.each([undefined, '', '  '])(
    'uses the defaults when PORT, HOST and LOG_LEVEL are %j',
    (value) => {
      const config = loadConfig({ DATABASE_URL: url, PORT: value, HOST: value, LOG_LEVEL: value });

      expect(config).toMatchObject({
        port: DEFAULT_PORT,
        host: DEFAULT_HOST,
        logLevel: DEFAULT_LOG_LEVEL
      });
    }
  );

  it.each(['-1', '65536', '30.5', 'http', '3000x'])('rejects PORT=%s', (value) => {
    expect(() => loadConfig({ DATABASE_URL: url, PORT: value })).toThrow(/PORT must be/);
  });

  it('accepts the edges of the port range', () => {
    expect(loadConfig({ DATABASE_URL: url, PORT: '0' }).port).toBe(0);
    expect(loadConfig({ DATABASE_URL: url, PORT: '65535' }).port).toBe(65535);
  });

  it.each(['verbose', 'INFO', 'warning'])('rejects LOG_LEVEL=%s', (value) => {
    expect(() => loadConfig({ DATABASE_URL: url, LOG_LEVEL: value })).toThrow(
      /LOG_LEVEL must be one of/
    );
  });

  it.each(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])(
    'accepts LOG_LEVEL=%s',
    (value) => {
      expect(loadConfig({ DATABASE_URL: url, LOG_LEVEL: value }).logLevel).toBe(value);
    }
  );
});

describe('loadConfig optional variables', () => {
  it('reads CORS_ORIGIN and RENDER_GIT_COMMIT', () => {
    const config = loadConfig({
      DATABASE_URL: url,
      CORS_ORIGIN: 'https://mcb.vercel.app',
      RENDER_GIT_COMMIT: '7c10c71a2b3c4d5e6f708192a3b4c5d6e7f80912'
    });

    expect(config.corsOrigin).toBe('https://mcb.vercel.app');
    expect(config.commit).toBe('7c10c71a2b3c4d5e6f708192a3b4c5d6e7f80912');
  });

  it.each([undefined, '', '  '])(
    'treats CORS_ORIGIN and RENDER_GIT_COMMIT %j as not set',
    (value) => {
      const config = loadConfig({
        DATABASE_URL: url,
        CORS_ORIGIN: value,
        RENDER_GIT_COMMIT: value
      });

      expect(config.corsOrigin).toBeUndefined();
      expect(config.commit).toBeUndefined();
    }
  );

  it('trims the commit', () => {
    expect(loadConfig({ DATABASE_URL: url, RENDER_GIT_COMMIT: ' abc123\n' }).commit).toBe('abc123');
  });
});

describe('loadConfig REDIS_URL', () => {
  it.each(['redis://localhost:6379', 'rediss://default:secret@x.upstash.io:6379'])(
    'reads REDIS_URL=%s as given',
    (value) => {
      expect(loadConfig({ DATABASE_URL: url, REDIS_URL: value }).redisUrl).toBe(value);
    }
  );

  it.each([undefined, '', '   '])('treats REDIS_URL %j as not set', (value) => {
    expect(loadConfig({ DATABASE_URL: url, REDIS_URL: value }).redisUrl).toBeUndefined();
  });

  it.each(['http://localhost:6379', 'localhost:6379', 'not a url'])(
    'rejects REDIS_URL=%s',
    (value) => {
      expect(() => loadConfig({ DATABASE_URL: url, REDIS_URL: value })).toThrow(ConfigError);
      expect(() => loadConfig({ DATABASE_URL: url, REDIS_URL: value })).toThrow(
        /REDIS_URL must be/
      );
    }
  );

  it('does not print the rejected value, because it can carry a password', () => {
    expect(() => loadConfig({ DATABASE_URL: url, REDIS_URL: 'http://user:secret@host' })).toThrow(
      /REDIS_URL must be/
    );
    expect(() =>
      loadConfig({ DATABASE_URL: url, REDIS_URL: 'http://user:secret@host' })
    ).not.toThrow(/secret/);
  });
});

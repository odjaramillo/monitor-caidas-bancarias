import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  DEFAULT_DB_POOL_SIZE,
  DEFAULT_HOST,
  DEFAULT_LOG_LEVEL,
  DEFAULT_PORT,
  DEFAULT_RATE_LIMIT_FALLBACK_IP_MAX,
  DEFAULT_RATE_LIMIT_IP_MAX,
  DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
  DEFAULT_STATUS_INTERVAL_MS,
  DEFAULT_TRUST_PROXY_HOPS,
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
      redisUrl: undefined,
      sentryDsn: undefined,
      turnstileSecretKey: undefined,
      rateLimitIpMax: DEFAULT_RATE_LIMIT_IP_MAX,
      rateLimitFallbackIpMax: DEFAULT_RATE_LIMIT_FALLBACK_IP_MAX,
      rateLimitIpWindowSeconds: DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
      rateLimitDeviceWindowSeconds: DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
      trustProxyHops: DEFAULT_TRUST_PROXY_HOPS,
      metricsAccess: 'open'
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

describe('loadConfig report limits', () => {
  it('defaults to 60 reports per IP and one report per device and pair every 15 minutes', () => {
    const config = loadConfig({ DATABASE_URL: url });

    expect(config).toMatchObject({
      rateLimitIpMax: 60,
      rateLimitFallbackIpMax: 10,
      rateLimitIpWindowSeconds: 900,
      rateLimitDeviceWindowSeconds: 900,
      trustProxyHops: 1
    });
  });

  it('treats a blank value as not set', () => {
    const config = loadConfig({
      DATABASE_URL: url,
      RATE_LIMIT_IP_MAX: ' ',
      RATE_LIMIT_FALLBACK_IP_MAX: ' ',
      TRUST_PROXY_HOPS: ''
    });

    expect(config).toMatchObject({
      rateLimitIpMax: 60,
      rateLimitFallbackIpMax: 10,
      trustProxyHops: 1
    });
  });

  it('reads the five values from the environment', () => {
    const config = loadConfig({
      DATABASE_URL: url,
      RATE_LIMIT_IP_MAX: '5',
      RATE_LIMIT_FALLBACK_IP_MAX: '3',
      RATE_LIMIT_IP_WINDOW_SECONDS: '120',
      RATE_LIMIT_DEVICE_WINDOW_SECONDS: '300',
      TRUST_PROXY_HOPS: '2'
    });

    expect(config).toMatchObject({
      rateLimitIpMax: 5,
      rateLimitFallbackIpMax: 3,
      rateLimitIpWindowSeconds: 120,
      rateLimitDeviceWindowSeconds: 300,
      trustProxyHops: 2
    });
  });

  it('accepts the edges of each range', () => {
    const low = loadConfig({
      DATABASE_URL: url,
      RATE_LIMIT_IP_MAX: '1',
      RATE_LIMIT_FALLBACK_IP_MAX: '1',
      RATE_LIMIT_IP_WINDOW_SECONDS: '1',
      RATE_LIMIT_DEVICE_WINDOW_SECONDS: '1',
      TRUST_PROXY_HOPS: '0'
    });
    const high = loadConfig({
      DATABASE_URL: url,
      RATE_LIMIT_IP_MAX: '10000',
      RATE_LIMIT_FALLBACK_IP_MAX: '10000',
      RATE_LIMIT_IP_WINDOW_SECONDS: '86400',
      RATE_LIMIT_DEVICE_WINDOW_SECONDS: '86400',
      TRUST_PROXY_HOPS: '5'
    });

    expect([
      low.rateLimitIpMax,
      low.rateLimitFallbackIpMax,
      low.rateLimitIpWindowSeconds,
      low.trustProxyHops
    ]).toEqual([1, 1, 1, 0]);
    expect([
      high.rateLimitIpMax,
      high.rateLimitFallbackIpMax,
      high.rateLimitDeviceWindowSeconds,
      high.trustProxyHops
    ]).toEqual([10000, 10000, 86400, 5]);
  });

  it.each([
    ['RATE_LIMIT_IP_MAX', ['0', '10001', '1.5', 'many', '-1']],
    ['RATE_LIMIT_FALLBACK_IP_MAX', ['0', '10001', '1.5', 'many', '-1']],
    ['RATE_LIMIT_IP_WINDOW_SECONDS', ['0', '86401', '1.5', 'soon', '-1']],
    ['RATE_LIMIT_DEVICE_WINDOW_SECONDS', ['0', '86401', '1.5', 'soon', '-1']],
    ['TRUST_PROXY_HOPS', ['-1', '6', '1.5', 'one']]
  ])('rejects %s with a value out of range', (name, values) => {
    for (const value of values) {
      expect(() => loadConfig({ DATABASE_URL: url, [name]: value })).toThrow(
        new RegExp(`${name} must be a whole number from \\d+ to \\d+, got "${value}"`)
      );
    }
  });
});

describe('loadConfig SENTRY_DSN', () => {
  const dsn = 'https://public@o0.ingest.example.invalid/1';

  it('leaves the DSN undefined by default', () => {
    expect(loadConfig({ DATABASE_URL: url }).sentryDsn).toBeUndefined();
  });

  it.each([undefined, '', '   '])('treats SENTRY_DSN %j as not set', (value) => {
    expect(loadConfig({ DATABASE_URL: url, SENTRY_DSN: value }).sentryDsn).toBeUndefined();
  });

  it('reads an https URL, trimmed', () => {
    expect(loadConfig({ DATABASE_URL: url, SENTRY_DSN: ` ${dsn} ` }).sentryDsn).toBe(dsn);
  });

  it.each([
    'https://public@o0.ingest.us.sentry.io/4508',
    'https://public:secret@o0.ingest.example.invalid:8443/path/1'
  ])('reads the Sentry DSN %s', (value) => {
    expect(loadConfig({ DATABASE_URL: url, SENTRY_DSN: value }).sentryDsn).toBe(value);
  });

  it.each([
    'http://x',
    'not a url',
    'redis://host:6379',
    'https://pub:pa.ss@host/1',
    'https://example.com/',
    'https://public@host/project',
    'https://public@host/1?query=1'
  ])('rejects SENTRY_DSN=%s', (value) => {
    expect(() => loadConfig({ DATABASE_URL: url, SENTRY_DSN: value })).toThrow(ConfigError);
    expect(() => loadConfig({ DATABASE_URL: url, SENTRY_DSN: value })).toThrow(
      /SENTRY_DSN must be an https URL\./
    );
  });

  it('never prints the value, because the DSN is a secret', () => {
    expect(() =>
      loadConfig({ DATABASE_URL: url, SENTRY_DSN: 'http://public:hunter2@host/1' })
    ).toThrow(/^SENTRY_DSN must be an https URL\.$/);
  });
});

describe('loadConfig metrics access', () => {
  const token = 'a-long-enough-token-0123456789';

  it('leaves /metrics open outside production when no token is set', () => {
    expect(loadConfig({ DATABASE_URL: url }).metricsAccess).toBe('open');
    expect(loadConfig({ DATABASE_URL: url, NODE_ENV: 'development' }).metricsAccess).toBe('open');
  });

  it('closes /metrics in production when no token is set', () => {
    expect(loadConfig({ DATABASE_URL: url, NODE_ENV: 'production' }).metricsAccess).toBe('closed');
  });

  it.each(['', '   '])('treats METRICS_TOKEN=%j as not set', (value) => {
    const env = { DATABASE_URL: url, METRICS_TOKEN: value };

    expect(loadConfig(env).metricsAccess).toBe('open');
    expect(loadConfig({ ...env, NODE_ENV: 'production' }).metricsAccess).toBe('closed');
  });

  it('asks for the token everywhere when METRICS_TOKEN is set, with the spaces trimmed', () => {
    const env = { DATABASE_URL: url, METRICS_TOKEN: `  ${token}  ` };

    expect(loadConfig(env).metricsAccess).toEqual({ token });
    expect(loadConfig({ ...env, NODE_ENV: 'production' }).metricsAccess).toEqual({ token });
  });

  it('refuses a token shorter than 16 characters, and never prints it', () => {
    const load = () => loadConfig({ DATABASE_URL: url, METRICS_TOKEN: 'hunter2' });

    expect(load).toThrow(ConfigError);
    expect(load).toThrow(/^METRICS_TOKEN must have at least 16 characters\.$/);
  });
});

describe('loadConfig TURNSTILE_SECRET_KEY', () => {
  it('leaves the key undefined by default, so the API does not verify tokens', () => {
    expect(loadConfig({ DATABASE_URL: url }).turnstileSecretKey).toBeUndefined();
  });

  it.each(['', '   '])('treats %j as not set', (value) => {
    expect(loadConfig({ DATABASE_URL: url, TURNSTILE_SECRET_KEY: value }).turnstileSecretKey).toBe(
      undefined
    );
  });

  it('reads the key, trimmed', () => {
    const config = loadConfig({ DATABASE_URL: url, TURNSTILE_SECRET_KEY: '  0x4AAAA-secret  ' });

    expect(config.turnstileSecretKey).toBe('0x4AAAA-secret');
  });
});

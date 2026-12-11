// Supabase's free plan allows at most 15 connections through its pooler (issue #20).
export const MAX_DB_POOL_SIZE = 15;
export const DEFAULT_DB_POOL_SIZE = 10;

// How often the worker recalculates the status. The frontend flags a status older than 3 minutes
// (#26), so 30 s leaves room for several failed passes before the screen warns.
export const DEFAULT_STATUS_INTERVAL_MS = 30_000;
const MIN_STATUS_INTERVAL_MS = 1_000;
const MAX_STATUS_INTERVAL_MS = 3_600_000;

// The limits on POST /reports (#30). A person reports a pair once per window.
// The IP limit is a ceiling for a whole network (a school or a mobile carrier shares one address).
export const DEFAULT_RATE_LIMIT_IP_MAX = 60;
// The IP limit while Redis does not answer (#38). Each instance then counts alone, so it is lower.
// The same limit applies to a report that Turnstile could not check (#27).
export const DEFAULT_RATE_LIMIT_FALLBACK_IP_MAX = 10;
export const DEFAULT_RATE_LIMIT_WINDOW_SECONDS = 900;
// Render puts one proxy in front of the API, so the client address is the last hop.
export const DEFAULT_TRUST_PROXY_HOPS = 1;
const MAX_RATE_LIMIT_WINDOW_SECONDS = 86_400;
const MAX_RATE_LIMIT_IP_MAX = 10_000;
const MAX_TRUST_PROXY_HOPS = 5;

export const DEFAULT_PORT = 3000;
// Inside a container, 0.0.0.0 is required so traffic from outside the container reaches the server.
export const DEFAULT_HOST = '0.0.0.0';
// The levels of pino, the logger of Fastify.
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
export const DEFAULT_LOG_LEVEL: LogLevel = 'info';

// Who may read GET /metrics (docs/observabilidad.md). A token means a bearer header is required.
// 'open' answers anyone: it is the default outside production. 'closed' hides the route: it is the
// default in production, where the API address is public.
export type MetricsAccess = { token: string } | 'open' | 'closed';

export interface Config {
  databaseUrl: string;
  dbPoolMax: number;
  statusIntervalMs: number;
  port: number;
  host: string;
  logLevel: LogLevel;
  // The one origin the browser may call from. Undefined keeps CORS off.
  corsOrigin: string | undefined;
  // The commit Render deployed (RENDER_GIT_COMMIT). Undefined outside Render.
  commit: string | undefined;
  // The Redis that counts the report limits (#30). Undefined keeps the counters in memory only.
  redisUrl: string | undefined;
  // The DSN of the Sentry project api (#42). Undefined sends no error to Sentry.
  sentryDsn: string | undefined;
  // The secret key of Cloudflare Turnstile (#27). Undefined skips the CAPTCHA check.
  turnstileSecretKey: string | undefined;
  // How many reports one IP may send in each window (#30).
  rateLimitIpMax: number;
  // How many reports one IP may send in each window while Redis does not answer (#38).
  rateLimitFallbackIpMax: number;
  rateLimitIpWindowSeconds: number;
  // The window in which a device may report a pair once (#30).
  rateLimitDeviceWindowSeconds: number;
  // How many proxies sit in front of the API, so request.ip is the client address (#30).
  trustProxyHops: number;
  metricsAccess: MetricsAccess;
}

// Thrown when the environment is missing a value the API cannot start without.
export class ConfigError extends Error {
  override name = 'ConfigError';
}

// loadConfig is the only place that reads the environment (an ESLint rule enforces it). It runs once
// at startup, so a missing or invalid value stops the API before it listens.
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const databaseUrl = env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new ConfigError(
      'DATABASE_URL is not set. Copy .env.example to .env for local development, or set it in the Render service.'
    );
  }

  return {
    databaseUrl,
    dbPoolMax: parsePoolSize(env.DB_POOL_MAX),
    statusIntervalMs: parseStatusInterval(env.STATUS_INTERVAL_MS),
    port: parsePort(env.PORT),
    host: optional(env.HOST) ?? DEFAULT_HOST,
    logLevel: parseLogLevel(env.LOG_LEVEL),
    corsOrigin: optional(env.CORS_ORIGIN),
    commit: optional(env.RENDER_GIT_COMMIT),
    redisUrl: parseRedisUrl(env.REDIS_URL),
    sentryDsn: parseSentryDsn(env.SENTRY_DSN),
    metricsAccess: parseMetricsAccess(env),
    turnstileSecretKey: optional(env.TURNSTILE_SECRET_KEY),
    ...parseRateLimits(env)
  };
}

const MIN_METRICS_TOKEN_LENGTH = 16;

// The message never prints the value: the token is a secret.
function parseMetricsAccess(env: NodeJS.ProcessEnv): MetricsAccess {
  const token = optional(env.METRICS_TOKEN);
  if (token === undefined) return env.NODE_ENV === 'production' ? 'closed' : 'open';

  if (token.length < MIN_METRICS_TOKEN_LENGTH) {
    throw new ConfigError(
      `METRICS_TOKEN must have at least ${MIN_METRICS_TOKEN_LENGTH} characters.`
    );
  }
  return { token };
}

// An unset, empty or blank variable counts as not set.
function optional(raw: string | undefined): string | undefined {
  return raw?.trim() || undefined;
}

type RateLimitConfig = Pick<
  Config,
  | 'rateLimitIpMax'
  | 'rateLimitFallbackIpMax'
  | 'rateLimitIpWindowSeconds'
  | 'rateLimitDeviceWindowSeconds'
  | 'trustProxyHops'
>;

// The limits on POST /reports and the proxy depth that decides which address the IP limit counts (#30).
function parseRateLimits(env: NodeJS.ProcessEnv): RateLimitConfig {
  const read = (name: string, fallback: number, range: [number, number]) =>
    parseWholeNumber(name, env[name], fallback, range);
  const ipRange: [number, number] = [1, MAX_RATE_LIMIT_IP_MAX];
  const windowRange: [number, number] = [1, MAX_RATE_LIMIT_WINDOW_SECONDS];
  return {
    rateLimitIpMax: read('RATE_LIMIT_IP_MAX', DEFAULT_RATE_LIMIT_IP_MAX, ipRange),
    rateLimitFallbackIpMax: read(
      'RATE_LIMIT_FALLBACK_IP_MAX',
      DEFAULT_RATE_LIMIT_FALLBACK_IP_MAX,
      ipRange
    ),
    rateLimitIpWindowSeconds: read(
      'RATE_LIMIT_IP_WINDOW_SECONDS',
      DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
      windowRange
    ),
    rateLimitDeviceWindowSeconds: read(
      'RATE_LIMIT_DEVICE_WINDOW_SECONDS',
      DEFAULT_RATE_LIMIT_WINDOW_SECONDS,
      windowRange
    ),
    trustProxyHops: read('TRUST_PROXY_HOPS', DEFAULT_TRUST_PROXY_HOPS, [0, MAX_TRUST_PROXY_HOPS])
  };
}

// A whole number inside [min, max], or the default when the variable is unset or blank.
function parseWholeNumber(
  name: string,
  raw: string | undefined,
  fallback: number,
  [min, max]: [number, number]
): number {
  if (optional(raw) === undefined) return fallback;

  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} must be a whole number from ${min} to ${max}, got "${raw}".`);
  }
  return value;
}

function parseStatusInterval(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_STATUS_INTERVAL_MS;

  const ms = Number(raw);
  if (!Number.isInteger(ms) || ms < MIN_STATUS_INTERVAL_MS || ms > MAX_STATUS_INTERVAL_MS) {
    throw new ConfigError(
      `STATUS_INTERVAL_MS must be a whole number of milliseconds from ${MIN_STATUS_INTERVAL_MS} to ${MAX_STATUS_INTERVAL_MS}, got "${raw}".`
    );
  }
  return ms;
}

function parsePoolSize(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === '') return DEFAULT_DB_POOL_SIZE;

  const size = Number(raw);
  if (!Number.isInteger(size) || size < 1 || size > MAX_DB_POOL_SIZE) {
    throw new ConfigError(
      `DB_POOL_MAX must be a whole number from 1 to ${MAX_DB_POOL_SIZE} (Supabase limit), got "${raw}".`
    );
  }
  return size;
}

function parsePort(raw: string | undefined): number {
  if (optional(raw) === undefined) return DEFAULT_PORT;

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new ConfigError(`PORT must be a whole number from 0 to 65535, got "${raw}".`);
  }
  return port;
}

function parseLogLevel(raw: string | undefined): LogLevel {
  const level = optional(raw);
  if (level === undefined) return DEFAULT_LOG_LEVEL;

  const known = LOG_LEVELS.find((candidate) => candidate === level);
  if (!known) {
    throw new ConfigError(`LOG_LEVEL must be one of ${LOG_LEVELS.join(', ')}, got "${raw}".`);
  }
  return known;
}

// The message never prints the value: a Redis URL carries the password.
function parseRedisUrl(raw: string | undefined): string | undefined {
  const value = optional(raw);
  if (value === undefined) return undefined;

  const protocol = URL.canParse(value) ? new URL(value).protocol : undefined;
  if (protocol !== 'redis:' && protocol !== 'rediss:') {
    throw new ConfigError('REDIS_URL must be a redis:// or rediss:// URL.');
  }
  return value;
}

// The message never prints the value: the DSN is a secret of the Sentry project.
function parseSentryDsn(raw: string | undefined): string | undefined {
  const value = optional(raw);
  if (value === undefined) return undefined;

  if (!SENTRY_DSN_FORMAT.test(value)) {
    throw new ConfigError('SENTRY_DSN must be an https URL.');
  }
  return value;
}

// The format that the Sentry SDK accepts: https, a public key, an optional secret, a host with an
// optional port, and a path that ends in the numeric project id. The SDK prints a DSN that it
// rejects to the console, so the API refuses it here first.
const SENTRY_DSN_FORMAT = /^https:\/\/\w+(?::\w+)?@[\w.-]+(?::\d+)?\/(?:[\w.-]+\/)*\d+$/;

import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { MetricsAccess } from './config.js';
import type { PoolStats } from './db.js';
import { createRegistry, type Registry } from './prometheus.js';
import type { StatusStore } from './status-store.js';

// The panel (docs/observabilidad.md) reads these series. The names carry the prefix of the project.
// Every label takes a value from a small closed set: a method, a route pattern, a status code, a
// result or a pool state. No label ever holds a report, a device, an address or a raw URL.

export const METRICS_PATH = '/metrics';
const CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';
// Fastify has no route pattern for a request that matches no route, such as a scan of random URLs.
const UNMATCHED_ROUTE = 'unmatched';
// From 5 ms to 10 s: the p95 of the API sits in the first buckets, and a cold database in the last.
const LATENCY_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

export interface RequestSample {
  method: string;
  // The route pattern, such as /reports, or 'unmatched'.
  route: string;
  status: number;
  seconds: number;
}

export interface Metrics {
  recordRequest(sample: RequestSample): void;
  // A hit is a GET /status that the in-memory copy answered. A miss is one that found it empty.
  recordStatusLookup(hit: boolean): void;
  recordStatusPass(result: 'ok' | 'error'): void;
  render(): Promise<string>;
}

export interface MetricsSources {
  pool: () => PoolStats;
  store: StatusStore;
  // The clock that ages the status. Tests pass a fixed one.
  now?: () => Date;
}

function requestMetrics(registry: Registry) {
  const requests = registry.counter({
    name: 'mcb_http_requests_total',
    help: 'HTTP requests answered, by method, route pattern and status code.',
    labels: ['method', 'route', 'status']
  });
  const duration = registry.histogram({
    name: 'mcb_http_request_duration_seconds',
    help: 'Time to answer an HTTP request, by method and route pattern.',
    labels: ['method', 'route'],
    buckets: LATENCY_BUCKETS
  });
  return ({ method, route, status, seconds }: RequestSample) => {
    requests.inc({ method, route, status: String(status) });
    duration.observe(seconds, { method, route });
  };
}

function statusMetrics(registry: Registry, { store, now = () => new Date() }: MetricsSources) {
  const lookups = registry.counter({
    name: 'mcb_status_cache_lookups_total',
    help: 'GET /status requests that reached the API, by whether the in-memory copy answered.',
    labels: ['result']
  });
  const passes = registry.counter({
    name: 'mcb_status_passes_total',
    help: 'Passes of the status worker, by result.',
    labels: ['result']
  });
  registry.gauge({
    name: 'mcb_status_age_seconds',
    help: 'Seconds since the worker saved the status that GET /status serves. Absent before the first pass.',
    collect: async () => {
      const status = await store.get();
      if (!status) return [];
      return [{ value: Math.max(0, (now().getTime() - Date.parse(status.updatedAt)) / 1000) }];
    }
  });
  return {
    lookup: (hit: boolean) => lookups.inc({ result: hit ? 'hit' : 'miss' }),
    pass: (result: 'ok' | 'error') => passes.inc({ result })
  };
}

function poolMetrics(registry: Registry, pool: () => PoolStats) {
  registry.gauge({
    name: 'mcb_db_pool_connections',
    help: 'Connections of the database pool: open (total), free (idle) and requests waiting for one.',
    collect: () => {
      const { total, idle, waiting } = pool();
      return [
        { labels: { state: 'total' }, value: total },
        { labels: { state: 'idle' }, value: idle },
        { labels: { state: 'waiting' }, value: waiting }
      ];
    }
  });
  registry.gauge({
    name: 'mcb_db_pool_max_connections',
    help: 'The most connections the pool opens (DB_POOL_MAX).',
    collect: () => [{ value: pool().max }]
  });
}

// createMetrics counts what the API can observe about itself. The counters live in the memory of
// the process, so a restart sets them to zero, which Prometheus reads as a counter reset.
export function createMetrics(sources: MetricsSources): Metrics {
  const registry = createRegistry();
  const recordRequest = requestMetrics(registry);
  const status = statusMetrics(registry, sources);
  poolMetrics(registry, sources.pool);
  return {
    recordRequest,
    recordStatusLookup: status.lookup,
    recordStatusPass: status.pass,
    render: () => registry.render()
  };
}

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

// Compares the digests, so the time of the check does not depend on how much of the token matched.
function tokenMatches(header: string | undefined, token: string): boolean {
  const presented = /^Bearer (.+)$/i.exec(header ?? '')?.[1];
  return presented !== undefined && timingSafeEqual(digest(presented), digest(token));
}

// registerMetrics counts every answer except the scrape itself, and serves GET /metrics.
// With 'closed' access the route does not exist, so a scan finds nothing to attack.
export function registerMetrics(app: FastifyInstance, metrics: Metrics, access: MetricsAccess) {
  app.addHook('onResponse', (req, reply, done) => {
    const route = req.routeOptions.url;
    if (route !== METRICS_PATH) {
      metrics.recordRequest({
        method: req.method,
        route: route ?? UNMATCHED_ROUTE,
        status: reply.statusCode,
        seconds: reply.elapsedTime / 1000
      });
    }
    done();
  });
  if (access === 'closed') return;

  app.get(METRICS_PATH, async (req, reply) => {
    if (access !== 'open' && !tokenMatches(req.headers.authorization, access.token)) {
      return reply.code(401).header('www-authenticate', 'Bearer').send({
        statusCode: 401,
        error: 'Unauthorized',
        message: 'Missing or invalid token'
      });
    }
    return reply
      .header('content-type', CONTENT_TYPE)
      .header('cache-control', 'no-store')
      .send(await metrics.render());
  });
}

import type { FastifyRequest, onSendAsyncHookHandler, preHandlerAsyncHookHandler } from 'fastify';
import type { NewReport } from './reports-repository.js';
import type { RateLimiter } from './rate-limiter.js';

export interface RateLimitRules {
  limiter: RateLimiter;
  // Reports per IP in each window.
  ipMax: number;
  ipWindowSeconds: number;
  // One report per device and pair in each window.
  deviceWindowSeconds: number;
  // A request that the CAPTCHA could not check counts against a lower IP limit (#27).
  degraded: { when: (req: FastifyRequest) => boolean; ipMax: number };
}

export interface RateLimitHooks {
  preHandler: preHandlerAsyncHookHandler;
  onSend: onSendAsyncHookHandler;
}

// The identifier of the device (docs/api.md): a UUID v4 that the web app creates once and keeps.
const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IP_MESSAGE = 'Too many reports from this network. Try again later.';
const DEVICE_MESSAGE = 'You already reported this pair. Try again later.';

// A missing or malformed header means "no device": only the IP limit applies.
function deviceId(req: FastifyRequest): string | undefined {
  const header = req.headers['x-device-id'];
  return typeof header === 'string' && DEVICE_ID.test(header) ? header.toLowerCase() : undefined;
}

interface Limit {
  key: string;
  max: number;
  windowSeconds: number;
  message: string;
}

// The IP limit of this request. The lower one never raises the normal one.
function ipMaxOf(req: FastifyRequest, { ipMax, degraded }: RateLimitRules): number {
  return degraded.when(req) ? Math.min(ipMax, degraded.ipMax) : ipMax;
}

// The limits of this request, in the order they apply: the IP first, then the device and pair.
function limitsOf(req: FastifyRequest, rules: RateLimitRules): Limit[] {
  const limits = [
    {
      key: `ip:${req.ip}`,
      max: ipMaxOf(req, rules),
      windowSeconds: rules.ipWindowSeconds,
      message: IP_MESSAGE
    }
  ];
  const id = deviceId(req);
  if (id) {
    const { origin, destination } = req.body as NewReport;
    limits.push({
      key: `device:${id}:${origin}:${destination}`,
      max: 1,
      windowSeconds: rules.deviceWindowSeconds,
      message: DEVICE_MESSAGE
    });
  }
  return limits;
}

// The keys that a request took, until its answer goes out. A failed answer gives them back.
const taken = new WeakMap<FastifyRequest, string[]>();

// createRateLimitHooks builds the two hooks of POST /reports (#30). The preHandler takes the
// units and answers 429 when a limit is full. The onSend hook gives the units back when the
// report was not saved, so a failure of the API never costs the person a report.
// A limiter that fails never stops a report: the failure goes to the log and the request passes.
export function createRateLimitHooks(rules: RateLimitRules): RateLimitHooks {
  const { limiter } = rules;
  const preHandler: preHandlerAsyncHookHandler = async (req, reply) => {
    const keys: string[] = [];
    try {
      for (const limit of limitsOf(req, rules)) {
        const result = await limiter.consume(limit.key, limit.max, limit.windowSeconds);
        if (!result.allowed) {
          // The request saves no report, so it gives back the units that it took before this one.
          await releaseAll(limiter, req, keys);
          return reply
            .code(429)
            .header('retry-after', String(result.retryAfterSeconds))
            .send({ statusCode: 429, error: 'Too Many Requests', message: limit.message });
        }
        keys.push(limit.key);
      }
    } catch (err) {
      req.log.error({ err }, 'rate limiter failed');
    }
    taken.set(req, keys);
  };

  return { preHandler, onSend: releaseOnFailure(limiter) };
}

// Gives back one unit of each key. A release that fails goes to the log and never throws.
async function releaseAll(limiter: RateLimiter, req: FastifyRequest, keys: string[]) {
  const results = await Promise.allSettled(keys.map((key) => limiter.release(key)));
  for (const result of results) {
    if (result.status === 'rejected') req.log.error({ err: result.reason }, 'rate limiter failed');
  }
}

// A failed answer gives back the units of its request.
function releaseOnFailure(limiter: RateLimiter): onSendAsyncHookHandler {
  return async (req, reply, payload) => {
    const keys = taken.get(req) ?? [];
    taken.delete(req);
    if (reply.statusCode >= 400) await releaseAll(limiter, req, keys);
    return payload;
  };
}

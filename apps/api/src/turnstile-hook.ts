import type { FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import type { TurnstileVerifier } from './turnstile.js';

export interface TurnstileGuard {
  // Answers 403 when the token is missing or rejected. It runs before the rate limits.
  preHandler: preHandlerAsyncHookHandler;
  // True when Cloudflare gave no answer for this request, so the lower IP limit applies.
  degraded(req: FastifyRequest): boolean;
}

const MISSING_MESSAGE = 'The Turnstile token is missing.';
const REJECTED_MESSAGE = 'The Turnstile token was rejected.';

const forbidden = (message: string) => ({ statusCode: 403, error: 'Forbidden', message });

// The requests that went through because Cloudflare did not answer (docs/api.md).
const degradedRequests = new WeakSet<FastifyRequest>();

// createTurnstileGuard builds the hook of POST /reports for the CAPTCHA (#27). Without a verifier
// the API has no secret key: it checks nothing and the token, if any, is ignored.
// A Cloudflare that does not answer never stops a report: the error goes to the log and the
// request passes, marked as degraded for the rate limiter.
export function createTurnstileGuard(verifier: TurnstileVerifier | undefined): TurnstileGuard {
  const preHandler: preHandlerAsyncHookHandler = async (req, reply) => {
    if (!verifier) return;
    const { turnstileToken } = req.body as { turnstileToken?: string };
    if (!turnstileToken) return reply.code(403).send(forbidden(MISSING_MESSAGE));
    try {
      if (!(await verifier.verify(turnstileToken, req.ip))) {
        return reply.code(403).send(forbidden(REJECTED_MESSAGE));
      }
    } catch (err) {
      req.log.error({ err }, 'turnstile verification failed, using the lower limit');
      degradedRequests.add(req);
    }
  };

  return { preHandler, degraded: (req) => degradedRequests.has(req) };
}

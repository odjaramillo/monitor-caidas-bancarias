import type { FastifyInstance, onSendAsyncHookHandler, preHandlerAsyncHookHandler } from 'fastify';
import type { Db } from './db.js';
import { insertReport, REPORT_TYPES, type NewReport } from './reports-repository.js';

// The Turnstile check runs before the limits (docs/api.md), so the route takes the hooks in order.
export interface ReportHooks {
  preHandler: preHandlerAsyncHookHandler[];
  onSend: onSendAsyncHookHandler;
}

// The body of POST /reports: the report and the token of the CAPTCHA, which is never saved.
type ReportBody = NewReport & { turnstileToken?: string };

// The longest token that Cloudflare issues (docs/api.md).
const MAX_TURNSTILE_TOKEN_LENGTH = 2048;

const bankId = { type: 'string', minLength: 1, maxLength: 32 } as const;

const postReportSchema = {
  body: {
    type: 'object',
    required: ['origin', 'destination', 'type'],
    additionalProperties: false,
    properties: {
      origin: bankId,
      destination: bankId,
      type: { type: 'string', enum: REPORT_TYPES },
      turnstileToken: { type: 'string', maxLength: MAX_TURNSTILE_TOKEN_LENGTH }
    }
  },
  response: {
    201: {
      type: 'object',
      required: ['id', 'origin', 'destination', 'type', 'createdAt'],
      properties: {
        id: { type: 'integer' },
        origin: { type: 'string' },
        destination: { type: 'string' },
        type: { type: 'string' },
        createdAt: { type: 'string', format: 'date-time' }
      }
    }
  }
} as const;

// The route only saves. A database error goes up to the central error handler (errors.ts).
// The CAPTCHA (#27) and the limits (#30) run in the hooks, not here. The token stops at the hooks:
// the route saves only the three fields of the report.
export function reportRoutes(app: FastifyInstance, db: Db, hooks: ReportHooks) {
  app.post<{ Body: ReportBody }>(
    '/reports',
    { schema: postReportSchema, ...hooks },
    async (req, reply) => {
      const { origin, destination, type } = req.body;
      return reply.code(201).send(await insertReport(db, { origin, destination, type }));
    }
  );
}

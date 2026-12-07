import type { FastifyInstance } from 'fastify';
import type { Db } from './db.js';
import type { RateLimitHooks } from './rate-limit-hook.js';
import { insertReport, REPORT_TYPES, type NewReport } from './reports-repository.js';

const bankId = { type: 'string', minLength: 1, maxLength: 32 } as const;

const postReportSchema = {
  body: {
    type: 'object',
    required: ['origin', 'destination', 'type'],
    additionalProperties: false,
    properties: {
      origin: bankId,
      destination: bankId,
      type: { type: 'string', enum: REPORT_TYPES }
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
// The limits of #30 run in the hooks (rate-limit-hook.ts), not here.
export function reportRoutes(app: FastifyInstance, db: Db, limits: RateLimitHooks) {
  app.post<{ Body: NewReport }>(
    '/reports',
    { schema: postReportSchema, ...limits },
    async (req, reply) => reply.code(201).send(await insertReport(db, req.body))
  );
}

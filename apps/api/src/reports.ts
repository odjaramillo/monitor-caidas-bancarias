import type { FastifyInstance } from 'fastify';
import type { Db } from './db.js';

// The closed list of failure types in docs/api.md. The bank list lives in the database (#4).
export const REPORT_TYPES = ['no_sale', 'sale_no_llega', 'error_app', 'punto_de_venta'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export interface NewReport {
  origin: string;
  destination: string;
  type: ReportType;
}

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

export async function saveReport(db: Db, report: NewReport) {
  const { rows } = await db.query<{ id: string; created_at: Date }>(
    'insert into reports (origin, destination, type) values ($1, $2, $3) returning id, created_at',
    [report.origin, report.destination, report.type]
  );
  // pg returns bigint columns as text; report ids stay far below 2^53.
  return { id: Number(rows[0].id), ...report, createdAt: rows[0].created_at };
}

// The route only saves. A database error goes up to the central error handler (errors.ts).
export function reportRoutes(app: FastifyInstance, db: Db) {
  app.post<{ Body: NewReport }>('/reports', { schema: postReportSchema }, async (req, reply) =>
    reply.code(201).send(await saveReport(db, req.body))
  );
}

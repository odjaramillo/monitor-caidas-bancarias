import { BANKS, bankName, type BankId, type Level } from './banks.js';
import type { StatusResponse } from './status.js';

// Test data only: no production module imports this file.
// A GET /status answer with every pair of the bank list (10 × 10), like the seeded API.

const updatedAt = '2026-10-28T14:05:30.000Z';

// The text of pairs[].message, as docs/api.md defines it (R4: it only counts people).
function message(origin: string, destination: string, reports: number): string {
  if (reports === 0) return 'Sin reportes en los últimos 15 minutos';
  const who = reports === 1 ? '1 persona reporta' : `${reports} personas reportan`;
  return `${who} problemas con pagos de ${bankName(origin)} a ${bankName(destination)} en los últimos 15 minutos`;
}

// Every pair is normal without reports, except the ones in `changes`, keyed "origin-destination".
export function fullStatus(changes: Record<string, [Level, number]> = {}): StatusResponse {
  const ids = Object.keys(BANKS) as BankId[];
  const pairs = ids.flatMap((origin) =>
    ids.map((destination) => {
      const [level, reports] = changes[`${origin}-${destination}`] ?? ['normal', 0];
      return {
        origin,
        destination,
        level,
        reports,
        message: message(origin, destination, reports)
      };
    })
  );
  return { updatedAt, windowMinutes: 15, pairs };
}

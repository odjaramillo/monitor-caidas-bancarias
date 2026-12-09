import { BANK_CODES, BANKS, type BankId, type Level } from './banks.js';
import type { PairView } from './status.js';

// The 10 × 10 matrix: one row per origin, one column per destination.
export interface MatrixBank {
  id: BankId;
  code: string;
  name: string;
}

// label is the text for screen readers: the colour of a cell is never the only signal.
export type MatrixCell =
  | { kind: 'pair'; key: string; reports: number; level: Level; label: string }
  | { kind: 'empty'; key: string; label: string };

export interface MatrixRow {
  bank: MatrixBank;
  cells: MatrixCell[];
}

export interface Matrix {
  banks: MatrixBank[];
  rows: MatrixRow[];
}

const BANK_LIST: MatrixBank[] = (Object.keys(BANKS) as BankId[]).map((id) => ({
  id,
  code: BANK_CODES[id],
  name: BANKS[id]
}));

function reportsText(reports: number): string {
  return `${reports} ${reports === 1 ? 'reporte' : 'reportes'}`;
}

function toCell(
  origin: MatrixBank,
  destination: MatrixBank,
  pairs: Map<string, PairView>
): MatrixCell {
  const key = `${origin.id}-${destination.id}`;
  // The diagonal stays empty: a payment inside one bank does not cross the clearing house.
  if (origin.id === destination.id) return { kind: 'empty', key, label: 'Mismo banco' };
  const route = `${origin.name} → ${destination.name}`;
  const pair = pairs.get(key);
  if (!pair) return { kind: 'empty', key, label: `${route}: sin datos` };
  const label = `${route}: ${reportsText(pair.reports)}, ${pair.levelLabel}`;
  return { kind: 'pair', key, reports: pair.reports, level: pair.level, label };
}

// Banks that the API knows but the bank list does not stay out of the matrix.
export function buildMatrix(all: PairView[]): Matrix {
  const pairs = new Map(all.map((pair) => [pair.key, pair]));
  const rows = BANK_LIST.map((origin) => ({
    bank: origin,
    cells: BANK_LIST.map((destination) => toCell(origin, destination, pairs))
  }));
  return { banks: BANK_LIST, rows };
}

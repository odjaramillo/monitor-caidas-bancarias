import { bankName, LEVEL_LABELS, type BankId, type Level } from './banks.js';
import { bySeverity, type PairView } from './status.js';

// The pairs of one bank. Entrada: payments that arrive at the bank (the bank is the destination).
// Salida: payments that leave the bank (the bank is the origin). The pair stays the data unit.
export type Direction = 'entrada' | 'salida';

export interface BankGroup {
  direction: Direction;
  title: string;
  caption: string;
  summary: string;
  // The level of the worst pair in the group.
  level: Level;
  levelLabel: string;
  pairs: PairView[];
}

export interface BankView {
  bank: BankId;
  name: string;
  entrada: BankGroup;
  salida: BankGroup;
}

const DIRECTIONS = {
  entrada: {
    title: 'Entrada',
    caption: 'Pagos que llegan a',
    phrase: 'enviando a',
    side: 'destination'
  },
  salida: {
    title: 'Salida',
    caption: 'Pagos que salen de',
    phrase: 'recibiendo de',
    side: 'origin'
  }
} as const;

// Counts banks, never says that a bank is down (R4).
function summary(withReports: number, total: number, phrase: string): string {
  if (withReports === 0) return `Ninguno de los ${total} bancos tiene reportes ${phrase}`;
  const verb = withReports === 1 ? 'tiene' : 'tienen';
  return `${withReports} de ${total} bancos ${verb} reportes ${phrase}`;
}

function group(all: PairView[], bank: BankId, direction: Direction): BankGroup {
  const { title, caption, phrase, side } = DIRECTIONS[direction];
  const name = bankName(bank);
  // A payment from a bank to itself does not cross the clearing house, so it stays out.
  const pairs = all
    .filter((pair) => pair[side] === bank && pair.origin !== pair.destination)
    .sort(bySeverity);
  const level = pairs.find((pair) => pair.level !== 'normal')?.level ?? 'normal';
  const withReports = pairs.filter((pair) => pair.level !== 'normal').length;
  return {
    direction,
    title,
    caption: `${caption} ${name}`,
    summary: summary(withReports, pairs.length, `${phrase} ${name}`),
    level,
    levelLabel: LEVEL_LABELS[level],
    pairs
  };
}

export function buildBankView(all: PairView[], bank: BankId): BankView {
  return {
    bank,
    name: bankName(bank),
    entrada: group(all, bank, 'entrada'),
    salida: group(all, bank, 'salida')
  };
}

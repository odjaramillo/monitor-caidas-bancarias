// Closed lists from the API contract (docs/api.md). The API has no endpoint that returns them,
// so the frontend keeps this copy: change both together.

export const BANKS = {
  venezuela: 'Banco de Venezuela',
  banesco: 'Banesco',
  mercantil: 'Mercantil',
  provincial: 'BBVA Provincial',
  bnc: 'Banco Nacional de Crédito',
  bancamiga: 'Bancamiga',
  bdt: 'Banco Digital de los Trabajadores',
  bancaribe: 'Bancaribe',
  exterior: 'Banco Exterior',
  plaza: 'Banco Plaza'
} as const;

export type BankId = keyof typeof BANKS;

// Short codes for the 10 × 10 matrix, where a full name does not fit a phone screen.
export const BANK_CODES: Record<BankId, string> = {
  venezuela: 'BDV',
  banesco: 'BAN',
  mercantil: 'MER',
  provincial: 'PRO',
  bnc: 'BNC',
  bancamiga: 'AMI',
  bdt: 'BDT',
  bancaribe: 'CAR',
  exterior: 'EXT',
  plaza: 'PLA'
};

export const LEVEL_LABELS = {
  normal: 'Normal',
  posibles_problemas: 'Posibles problemas',
  muchos_reportes: 'Muchos reportes'
} as const;

export type Level = keyof typeof LEVEL_LABELS;

// The text of each button in the report form (docs/bocetos).
export const FAILURE_TYPES = {
  no_sale: 'El pago no sale',
  sale_no_llega: 'Sale pero no llega',
  error_app: 'La app da error',
  punto_de_venta: 'El punto de venta falla'
} as const;

export type FailureType = keyof typeof FAILURE_TYPES;

// Reads the bank of a shared link (?banco=<id>). An unknown id gives no bank, never an error.
export function parseBankId(value: string | null): BankId | undefined {
  return Object.hasOwn(BANKS, value ?? '') ? (value as BankId) : undefined;
}

// A bank the API knows but this copy does not still shows up, by its id.
export function bankName(id: string): string {
  return BANKS[id as BankId] ?? id;
}

// The short code of a bank for the round bubbles. An unknown bank shows the start of its id.
export function bankCode(id: string): string {
  return Object.hasOwn(BANK_CODES, id) ? BANK_CODES[id as BankId] : id.slice(0, 3).toUpperCase();
}

import { parseBankId, type BankId } from './banks.js';

// The status screen sends the person to the report form with the two banks of a pair chosen.
export function reportLink(origin: string, destination: string): string {
  return `/reportar?${new URLSearchParams({ de: origin, a: destination })}`;
}

// Reads those two banks back. A bank that is missing or unknown stays empty, never an error.
export function prefillOf(params: Pick<URLSearchParams, 'get'>): {
  origin: BankId | undefined;
  destination: BankId | undefined;
} {
  return { origin: parseBankId(params.get('de')), destination: parseBankId(params.get('a')) };
}

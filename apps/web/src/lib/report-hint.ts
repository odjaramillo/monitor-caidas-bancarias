import { bankCode, bankName, FAILURE_TYPES, type FailureType } from './banks.js';

// What the send button of the report form waits for, in the order of the questions.
export const REPORT_HINTS = {
  origin: 'Falta elegir el banco de origen.',
  destination: 'Falta elegir el banco de destino.',
  type: 'Falta elegir qué pasó.'
};

// The first answer that is missing, or an empty text when the three are chosen.
// A bank list is undefined until the page reads its answer, and '' until the person picks a bank.
// The same bank twice is a valid pair: the API counts a bank paying itself.
export function missingAnswer(
  origin: string | undefined,
  destination: string | undefined,
  type: string
): string {
  if (!origin) return REPORT_HINTS.origin;
  if (!destination) return REPORT_HINTS.destination;
  return type === '' ? REPORT_HINTS.type : '';
}

// The line of the thank-you screen: the pair and the problem that the person reported.
// An empty text until the three answers are chosen.
export function reportSummary(
  origin: string | undefined,
  destination: string | undefined,
  type: string
): string {
  if (!origin || !destination || !Object.hasOwn(FAILURE_TYPES, type)) return '';
  return `${bankName(origin)} → ${bankName(destination)} · ${FAILURE_TYPES[type as FailureType]}`;
}

// One end of the pair in the preview of the form: a bubble and a name. Until the person picks the
// bank, it is a question mark and the name of the question (Origen or Destino).
export interface PreviewEnd {
  code: string;
  name: string;
  empty: boolean;
}

export function previewEnd(bank: string | undefined, question: string): PreviewEnd {
  if (!bank) return { code: '?', name: question, empty: true };
  return { code: bankCode(bank), name: bankName(bank), empty: false };
}

// The pipe of the preview fills in when both banks are chosen.
export function pairReady(origin: string | undefined, destination: string | undefined): boolean {
  return Boolean(origin) && Boolean(destination);
}

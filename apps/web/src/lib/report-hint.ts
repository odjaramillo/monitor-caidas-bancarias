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

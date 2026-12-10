import { writable, type Readable } from 'svelte/store';
import type { BankId, FailureType } from './banks.js';
import { getDeviceId } from './device.js';

// The body of POST /reports, as docs/api.md defines it.
export interface Report {
  origin: BankId;
  destination: BankId;
  type: FailureType;
}

export type ReportFormState =
  | { state: 'idle' }
  | { state: 'sending' }
  | { state: 'sent' }
  | { state: 'error'; message: string };

export const REPORT_MESSAGES = {
  sent: 'Gracias, recibimos tu reporte.',
  // 503: the database does not answer. The contract asks to try again in a few seconds.
  busy: 'No pudimos guardar tu reporte ahora. Intenta de nuevo en unos segundos.',
  // 400: the form only offers valid options, so the lists here are older than the API's.
  // Reloading the page brings the new lists.
  rejected: 'No pudimos guardar tu reporte. Recarga la página e intenta de nuevo.',
  // 429: the device or the network sent too many reports. {time} is the wait, like "30 segundos".
  wait: 'Ya recibimos un reporte tuyo. Intenta de nuevo en {time}.',
  // 403: the API did not accept the invisible check, or the check could not run. A new load asks again.
  unverified:
    'No pudimos comprobar que el reporte viene de una persona. Recarga la página e intenta de nuevo.',
  // 429 without a usable Retry-After header.
  limited: 'Enviaste demasiados reportes. Intenta de nuevo más tarde.',
  // Network failure, timeout, CORS block or any other answer.
  error: 'No pudimos enviar tu reporte. Intenta de nuevo.'
};

// Same limit as the status screen: Render can take long to wake a sleeping API (R7).
const TIMEOUT_MS = 8000;

// The send button works only when the three answers are chosen and no report is on its way.
// A bank list is undefined until the page reads its answer, and '' until the person picks a bank.
// 'unchecked' means that the invisible check has no token yet (turnstile.ts).
export function canSend(
  origin: string | undefined,
  destination: string | undefined,
  type: string,
  state: ReportFormState['state'] | 'unchecked'
): boolean {
  const idle = state !== 'sending' && state !== 'unchecked';
  return Boolean(origin) && Boolean(destination) && type !== '' && idle;
}

// Turns the Retry-After header (whole seconds) into the 429 message.
// Under 60 seconds it counts seconds. From 60 seconds it counts minutes, rounded up.
function limitMessage(retryAfter: string | null): string {
  const header = retryAfter ?? '';
  if (!/^[1-9]\d*$/.test(header)) return REPORT_MESSAGES.limited;
  const seconds = Number(header);
  const time =
    seconds < 60
      ? `${seconds} ${seconds === 1 ? 'segundo' : 'segundos'}`
      : `${Math.ceil(seconds / 60)} ${seconds <= 60 ? 'minuto' : 'minutos'}`;
  return REPORT_MESSAGES.wait.replace('{time}', time);
}

interface SendOptions {
  signal?: AbortSignal;
  deviceId?: string;
  // The token of the invisible check. It goes in the body (docs/api.md).
  turnstileToken?: string;
}

// The message of an answer that is not 201.
function failureMessage(response: Response): string {
  switch (response.status) {
    case 503:
      return REPORT_MESSAGES.busy;
    case 400:
      return REPORT_MESSAGES.rejected;
    case 403:
      return REPORT_MESSAGES.unverified;
    case 429:
      return limitMessage(response.headers.get('Retry-After'));
    default:
      return REPORT_MESSAGES.error;
  }
}

// Never throws: the form always gets a state to show.
// The device id goes in the X-Device-Id header. Without it, only the limit per network applies.
export async function sendReport(
  fetchFn: typeof fetch,
  apiUrl: string,
  report: Report,
  { signal = AbortSignal.timeout(TIMEOUT_MS), deviceId, turnstileToken }: SendOptions = {}
): Promise<ReportFormState> {
  try {
    const response = await fetchFn(`${apiUrl}/reports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(deviceId && { 'X-Device-Id': deviceId }) },
      body: JSON.stringify({ ...report, ...(turnstileToken && { turnstileToken }) }),
      signal
    });
    if (response.status === 201) return { state: 'sent' };
    return { state: 'error', message: failureMessage(response) };
  } catch {
    return { state: 'error', message: REPORT_MESSAGES.error };
  }
}

export interface ReportForm extends Readable<ReportFormState> {
  submit(report: Report): Promise<void>;
  reset(): void;
}

// The device id only helps the API tell devices apart. If it cannot be read, the report still goes
// out without it, and the form never stays in 'sending'.
function deviceIdOrUndefined(deviceId: () => string): string | undefined {
  try {
    return deviceId();
  } catch {
    return undefined;
  }
}

// The state of the report form. The page shows it and calls submit() and reset().
// deviceId runs on each submit, never while the server renders: it reads localStorage.
// takeToken runs on each submit too: it hands over the token of the invisible check (#27).
export function createReportForm(
  apiUrl: string,
  fetchFn: typeof fetch = fetch,
  deviceId: () => string = getDeviceId,
  takeToken: () => string | undefined = () => undefined
): ReportForm {
  const state = writable<ReportFormState>({ state: 'idle' });
  let sending = false;

  async function submit(report: Report) {
    // A second tap while the first report travels must not send it twice.
    if (sending) return;
    sending = true;
    state.set({ state: 'sending' });
    state.set(
      await sendReport(fetchFn, apiUrl, report, {
        deviceId: deviceIdOrUndefined(deviceId),
        turnstileToken: takeToken()
      })
    );
    sending = false;
  }

  function reset() {
    state.set({ state: 'idle' });
  }

  return { subscribe: state.subscribe, submit, reset };
}

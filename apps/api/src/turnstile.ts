// Cloudflare Turnstile is the invisible CAPTCHA of POST /reports (R5, #27, docs/api.md).
// The browser gets a token without the person doing anything. The API checks it here.

export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// The longest wait for Cloudflare. A slower answer counts as no answer, so a report never waits long.
export const TURNSTILE_TIMEOUT_MS = 3000;

// What the API needs from Turnstile. Tests pass a fake, as they do for the rate limiter.
export interface TurnstileVerifier {
  // Resolves true when Cloudflare approves the token and false when it rejects it.
  // Rejects when Cloudflare gives no answer: the caller decides what to do (the API lets the
  // report pass with a lower limit). The error never carries the secret key or the token.
  verify(token: string, remoteIp: string): Promise<boolean>;
}

// These codes mean that Cloudflare or the key of the API failed, not that the token is wrong.
// Every other failure code rejects the token, so an unknown code never lets a bot through.
const FAULT_CODES = new Set(['missing-input-secret', 'invalid-input-secret', 'internal-error']);

export interface TurnstileVerifierOptions {
  secret: string;
  // Defaults to the global fetch, read at each call so a test can replace it.
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

// The part of the siteverify answer that this file reads.
interface SiteverifyAnswer {
  success?: unknown;
  'error-codes'?: unknown;
}

function failureCodes(answer: SiteverifyAnswer): string[] {
  const codes = answer['error-codes'];
  return Array.isArray(codes) ? codes.map(String) : [];
}

// Turns the JSON of siteverify into approved, rejected, or no answer (it throws).
function judge(answer: SiteverifyAnswer): boolean {
  if (answer.success === true) return true;
  if (answer.success !== false) throw new Error('Turnstile answered without a success field');
  const codes = failureCodes(answer);
  if (codes.some((code) => FAULT_CODES.has(code))) {
    throw new Error(`Turnstile reported ${codes.join(', ')}`);
  }
  return false;
}

export function createTurnstileVerifier({
  secret,
  fetchFn = (input, init) => fetch(input, init),
  timeoutMs = TURNSTILE_TIMEOUT_MS
}: TurnstileVerifierOptions): TurnstileVerifier {
  return {
    async verify(token, remoteIp) {
      const response = await fetchFn(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        // A URLSearchParams body goes out as a form, which is what siteverify reads.
        body: new URLSearchParams({ secret, response: token, remoteip: remoteIp }),
        // The timeout covers the wait for the answer and the read of its body.
        signal: AbortSignal.timeout(timeoutMs)
      });
      if (!response.ok) throw new Error(`Turnstile answered with status ${response.status}`);
      const answer: unknown = await response.json();
      return judge(typeof answer === 'object' && answer !== null ? answer : {});
    }
  };
}

import { describe, expect, it, vi } from 'vitest';
import {
  createTurnstileVerifier,
  TURNSTILE_TIMEOUT_MS,
  TURNSTILE_VERIFY_URL
} from './turnstile.js';

const SECRET = 'test-secret-value';
const TOKEN = 'test-token-value';

// A fake fetch that answers with one Response, or fails with one error.
function fakeFetch(answer: Response | Error) {
  return vi.fn<typeof fetch>(async () => {
    if (answer instanceof Error) throw answer;
    return answer;
  });
}

const verifier = (answer: Response | Error) => {
  const fetchFn = fakeFetch(answer);
  return { fetchFn, ...createTurnstileVerifier({ secret: SECRET, fetchFn }) };
};

const cloudflare = (body: unknown, status = 200) => Response.json(body, { status });

describe('createTurnstileVerifier', () => {
  it('posts the secret, the token and the IP to siteverify as a form', async () => {
    const { fetchFn, verify } = verifier(cloudflare({ success: true }));

    await verify(TOKEN, '203.0.113.7');

    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe(TURNSTILE_VERIFY_URL);
    expect(TURNSTILE_VERIFY_URL).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(new URLSearchParams(String(init?.body)))).toEqual({
      secret: SECRET,
      response: TOKEN,
      remoteip: '203.0.113.7'
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('accepts a token that Cloudflare approves', async () => {
    const { verify } = verifier(cloudflare({ success: true, 'error-codes': [] }));

    await expect(verify(TOKEN, '203.0.113.7')).resolves.toBe(true);
  });

  it.each([
    ['an invalid token', { success: false, 'error-codes': ['invalid-input-response'] }],
    ['a used or expired token', { success: false, 'error-codes': ['timeout-or-duplicate'] }],
    ['a missing token', { success: false, 'error-codes': ['missing-input-response'] }],
    ['a malformed request', { success: false, 'error-codes': ['bad-request'] }],
    ['an error code nobody knows', { success: false, 'error-codes': ['brand-new-code'] }],
    ['no error codes', { success: false }],
    ['error codes that are not a list', { success: false, 'error-codes': 'invalid-input-response' }]
  ])('rejects %s', async (_case, body) => {
    const { verify } = verifier(cloudflare(body));

    await expect(verify(TOKEN, '203.0.113.7')).resolves.toBe(false);
  });

  it.each([
    ['an internal error of Cloudflare', { success: false, 'error-codes': ['internal-error'] }],
    ['a secret key that is invalid', { success: false, 'error-codes': ['invalid-input-secret'] }],
    ['a secret key that is missing', { success: false, 'error-codes': ['missing-input-secret'] }],
    [
      'a rejection mixed with an internal error',
      { success: false, 'error-codes': ['invalid-input-response', 'internal-error'] }
    ],
    ['an answer without a success field', { 'error-codes': [] }],
    ['an answer that is not an object', 'ok']
  ])('says that Cloudflare did not answer on %s', async (_case, body) => {
    const { verify } = verifier(cloudflare(body));

    await expect(verify(TOKEN, '203.0.113.7')).rejects.toThrow(/Turnstile/);
  });

  it.each([
    ['a 500 answer', () => cloudflare({ success: true }, 500)],
    ['a 429 answer', () => cloudflare({ success: true }, 429)],
    ['an answer that is not JSON', () => new Response('<html>oops</html>', { status: 200 })],
    ['a network failure', () => new TypeError('fetch failed')]
  ])('says that Cloudflare did not answer on %s', async (_case, answer) => {
    const { verify } = verifier(answer());

    await expect(verify(TOKEN, '203.0.113.7')).rejects.toThrow();
  });

  it('never puts the secret or the token in the errors it raises', async () => {
    const cases = [
      cloudflare({ success: false, 'error-codes': ['invalid-input-secret'] }),
      cloudflare({ success: true }, 502)
    ];
    for (const answer of cases) {
      const { verify } = verifier(answer);
      const error = await verify(TOKEN, '203.0.113.7').catch((err: Error) => err);

      expect(String((error as Error).message)).not.toContain(SECRET);
      expect(String((error as Error).message)).not.toContain(TOKEN);
    }
  });

  it('gives up when Cloudflare is slower than the timeout', async () => {
    // The fake never answers: it only ends when the signal aborts.
    const fetchFn = vi.fn<typeof fetch>(
      (...[, init]) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        })
    );
    const { verify } = createTurnstileVerifier({ secret: SECRET, fetchFn, timeoutMs: 20 });

    await expect(verify(TOKEN, '203.0.113.7')).rejects.toThrow();
  });

  it('waits 3 seconds at most by default', () => {
    expect(TURNSTILE_TIMEOUT_MS).toBe(3000);
  });

  it('uses the global fetch when none is given', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(cloudflare({ success: true }));
    const { verify } = createTurnstileVerifier({ secret: SECRET });

    await expect(verify(TOKEN, '203.0.113.7')).resolves.toBe(true);
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});

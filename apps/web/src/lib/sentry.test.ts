import { describe, expect, it, vi } from 'vitest';
import {
  initSentry,
  optionalEnv,
  reportError,
  withoutSessions,
  PRIVATE_DATA_OFF
} from './sentry.js';

// A fake DSN. The tests never send a request.
const DSN = 'https://public@o0.ingest.example.invalid/1';

function fakeSdk() {
  return { init: vi.fn(), captureException: vi.fn() };
}

describe('optionalEnv', () => {
  it('returns undefined when the variable is unset', () => {
    expect(optionalEnv(undefined)).toBeUndefined();
  });

  it('returns undefined for an empty or blank value', () => {
    expect(optionalEnv('')).toBeUndefined();
    expect(optionalEnv('   ')).toBeUndefined();
  });

  it('returns the trimmed value', () => {
    expect(optionalEnv(` ${DSN} `)).toBe(DSN);
  });
});

describe('initSentry', () => {
  it('does nothing without a DSN', () => {
    const sdk = fakeSdk();

    initSentry({ dsn: undefined, release: 'abc123', sdk });

    expect(sdk.init).not.toHaveBeenCalled();
  });

  it('starts the SDK with no PII, no sessions, no tracing and the release', () => {
    const sdk = fakeSdk();

    initSentry({ dsn: DSN, release: 'abc123', sdk });

    expect(sdk.init).toHaveBeenCalledTimes(1);
    // The value 0 of tracesSampleRate turns tracing on, so the exact object leaves it out.
    expect(sdk.init).toHaveBeenCalledWith({
      dsn: DSN,
      release: 'abc123',
      dataCollection: PRIVATE_DATA_OFF,
      integrations: withoutSessions
    });
  });

  it('starts the SDK without a release when there is none', () => {
    const sdk = fakeSdk();

    initSentry({ dsn: DSN, release: undefined, sdk });

    expect(sdk.init).toHaveBeenCalledWith({
      dsn: DSN,
      release: undefined,
      dataCollection: PRIVATE_DATA_OFF,
      integrations: withoutSessions
    });
  });
});

describe('withoutSessions', () => {
  it('removes the session integration and keeps the others in order', () => {
    const defaults = ['Dedupe', 'BrowserSession', 'GlobalHandlers'].map((name) => ({ name }));

    expect(withoutSessions(defaults).map((integration) => integration.name)).toEqual([
      'Dedupe',
      'GlobalHandlers'
    ]);
  });
});

describe('reportError', () => {
  it('sends the error to the SDK', () => {
    const sdk = fakeSdk();
    const error = new Error('boom');

    reportError(error, sdk);

    expect(sdk.captureException).toHaveBeenCalledWith(error);
  });

  it('never throws when the SDK fails', () => {
    const sdk = fakeSdk();
    sdk.captureException.mockImplementation(() => {
      throw new Error('sdk down');
    });

    expect(() => reportError(new Error('boom'), sdk)).not.toThrow();
  });
});

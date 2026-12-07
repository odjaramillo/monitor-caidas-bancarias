import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The wiring file only calls these two functions, so the test replaces them.
vi.mock(import('#lib/sentry.js'), async (importOriginal) => ({
  ...(await importOriginal()),
  initSentry: vi.fn(),
  reportError: vi.fn()
}));

import { initSentry, reportError } from '#lib/sentry.js';
import { handleError } from './hooks.client.js';

const event = {} as Parameters<typeof handleError>[0]['event'];

describe('client hooks', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it('starts Sentry once, when the module loads, with the public variables', async () => {
    vi.mocked(initSentry).mockClear();
    vi.resetModules();

    await import('./hooks.client.js');

    expect(initSentry).toHaveBeenCalledTimes(1);
    expect(initSentry).toHaveBeenCalledWith({ dsn: undefined, release: undefined });
  });

  it('reports an unknown error and logs it', () => {
    const error = new Error('boom');

    const result = handleError({ kind: 'unknown', error, event });

    expect(reportError).toHaveBeenCalledWith(error);
    expect(console.error).toHaveBeenCalledWith(error);
    expect(result).toBeUndefined();
  });

  it('does not report an expected error such as a 404', () => {
    vi.mocked(reportError).mockClear();

    const result = handleError({
      kind: 'framework',
      error: { status: 404, message: 'Not Found' },
      event
    });

    expect(reportError).not.toHaveBeenCalled();
    expect(result).toBeUndefined();
  });
});

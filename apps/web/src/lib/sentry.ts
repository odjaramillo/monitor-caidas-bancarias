import * as Sentry from '@sentry/browser';
import type { BrowserOptions } from '@sentry/browser';

// The part of the Sentry SDK that the app uses. Tests pass a fake, so they never send a request.
export interface SentrySdk {
  init(options: {
    dsn: string;
    release: string | undefined;
    dataCollection: NonNullable<BrowserOptions['dataCollection']>;
    tracesSampleRate: number;
  }): unknown;
  captureException(error: unknown): unknown;
}

// An unset or blank variable means "not set".
export function optionalEnv(value: string | undefined): string | undefined {
  return value?.trim() || undefined;
}

// Sentry 11 has no sendDefaultPii. It collects every category of data unless dataCollection says
// otherwise. Each category is off here: a report holds the error and its stack, nothing about a person.
export const PRIVATE_DATA_OFF: NonNullable<BrowserOptions['dataCollection']> = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false
};

// Without a DSN, the SDK never starts, so nothing leaves the browser.
export function initSentry({
  dsn,
  release,
  sdk = Sentry
}: {
  dsn: string | undefined;
  release: string | undefined;
  sdk?: SentrySdk;
}): void {
  if (!dsn) return;
  // No personal data and no tracing: the app only needs the errors.
  sdk.init({ dsn, release, dataCollection: PRIVATE_DATA_OFF, tracesSampleRate: 0 });
}

// Reporting an error must never break the page.
export function reportError(error: unknown, sdk: SentrySdk = Sentry): void {
  try {
    sdk.captureException(error);
  } catch {
    // Nothing to do: the error is already on the console.
  }
}

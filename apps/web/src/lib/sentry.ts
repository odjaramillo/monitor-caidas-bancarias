import * as Sentry from '@sentry/browser';
import type { BrowserOptions } from '@sentry/browser';

// @sentry/browser does not export the Integration type, so the file reads it from addIntegration.
type Integration = Parameters<typeof Sentry.addIntegration>[0];

// The part of the Sentry SDK that the app uses. Tests pass a fake, so they never send a request.
export interface SentrySdk {
  init(options: {
    dsn: string;
    release: string | undefined;
    dataCollection: NonNullable<BrowserOptions['dataCollection']>;
    integrations: (defaults: Integration[]) => Integration[];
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

// The name that the installed SDK gives to its session integration. It sends a session on every
// page load. The app only needs the errors, so it removes it.
const SESSION_INTEGRATION = 'BrowserSession';

// Receives the default integrations of the SDK and returns all of them except the session one.
export function withoutSessions(defaults: Integration[]): Integration[] {
  return defaults.filter((integration) => integration.name !== SESSION_INTEGRATION);
}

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
  // No personal data, no sessions and no tracing: the app only needs the errors. Without
  // tracesSampleRate the SDK starts no tracing. The value 0 turns the tracing integrations on.
  sdk.init({ dsn, release, dataCollection: PRIVATE_DATA_OFF, integrations: withoutSessions });
}

// Reporting an error must never break the page.
export function reportError(error: unknown, sdk: SentrySdk = Sentry): void {
  try {
    sdk.captureException(error);
  } catch {
    // Nothing to do: the error is already on the console.
  }
}

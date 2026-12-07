import * as Sentry from '@sentry/node';
import type { ErrorEvent, NodeOptions, Scope } from '@sentry/node';
import { ConfigError, loadConfig } from './config.js';

// What the handler knows about a failed request. The reporter turns it into tags.
export interface ErrorContext {
  // The route pattern (for example /reports), never the raw URL, so one route groups its errors.
  route?: string;
  method?: string;
  statusCode?: number;
  requestId?: string;
}

// Sends an error to a service outside the API. Calling it must never throw or wait for the network.
export interface ErrorReporter {
  capture(err: unknown, context: ErrorContext): void;
  // Waits until the queued errors leave, or until the time ends. Only a real reporter has it.
  flush?(timeoutMs: number): Promise<void>;
}

// The part of the Sentry SDK that this file uses. Tests pass a fake with the same shape.
export type SentrySdk = Pick<typeof Sentry, 'init' | 'withScope' | 'captureException' | 'flush'>;

export interface SentryReporterOptions {
  dsn: string;
  // The commit that Render deployed, so Sentry links each error to its release.
  release?: string;
  sdk?: SentrySdk;
  // Replaces the network transport. Tests use it to read the event without sending it.
  transport?: NodeOptions['transport'];
}

// Used when SENTRY_DSN is not set: the API sends nothing.
export function createNoopErrorReporter(): ErrorReporter {
  return { capture: () => undefined };
}

// Removes what a request can carry about a person: headers, cookies and the body.
export function stripRequestData(event: ErrorEvent): ErrorEvent {
  if (!event.request) return event;
  const request = { ...event.request };
  delete request.headers;
  delete request.cookies;
  delete request.data;
  return { ...event, request };
}

// Sentry 11 has no sendDefaultPii. It collects every category of data unless dataCollection says otherwise.
// Each category is off here: a report holds the route, the status and the stack trace, nothing about a person.
export const PRIVATE_DATA_OFF: NonNullable<NodeOptions['dataCollection']> = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  stackFrameVariables: false,
  databaseQueryData: false,
  queues: false
};

const TAG_KEYS = ['route', 'method', 'statusCode'] as const;

function describeScope(scope: Scope, context: ErrorContext) {
  for (const key of TAG_KEYS) {
    const value = context[key];
    if (value !== undefined) scope.setTag(key, value);
  }
  if (context.requestId !== undefined) scope.setExtra('requestId', context.requestId);
}

// Starts the SDK. It sends no tracing and no personal data. Process crashes (uncaughtException and
// unhandledRejection) are covered by the integrations that the SDK enables by default.
export function createSentryErrorReporter(options: SentryReporterOptions): ErrorReporter {
  const { dsn, release, sdk = Sentry, transport } = options;
  sdk.init({
    dsn,
    release,
    dataCollection: PRIVATE_DATA_OFF,
    tracesSampleRate: 0,
    beforeSend: stripRequestData,
    ...(transport && { transport })
  });

  return {
    capture(err, context) {
      try {
        sdk.withScope((scope) => {
          describeScope(scope, context);
          sdk.captureException(err);
        });
      } catch {
        // A failed report must never change the answer of the API.
      }
    },
    async flush(timeoutMs) {
      try {
        await sdk.flush(timeoutMs);
      } catch {
        // Closing the API must not fail because Sentry did not answer.
      }
    }
  };
}

export const SENTRY_CHECK_ROUTE = '/sentry-check';
export const SENTRY_FLUSH_TIMEOUT_MS = 2000;

export interface SentryCheckIo {
  log: (message: string) => void;
  error: (message: string) => void;
  sdk?: SentrySdk;
  transport?: SentryReporterOptions['transport'];
}

// The logic of `pnpm --filter api sentry:check` (issue #42). It sends one deliberate error and
// returns the exit code. The error shows in Sentry with its route and its stack trace.
export async function sentryCheck(env: NodeJS.ProcessEnv, io: SentryCheckIo): Promise<number> {
  const config = readConfig(env, io);
  if (!config) return 1;
  if (!config.sentryDsn) {
    io.error('SENTRY_DSN is not set. Set it in .env or in the shell, then run this command again.');
    return 1;
  }

  const reporter = createSentryErrorReporter({
    dsn: config.sentryDsn,
    release: config.commit,
    sdk: io.sdk,
    transport: io.transport
  });
  reporter.capture(new Error('Deliberate error from sentry:check'), {
    route: SENTRY_CHECK_ROUTE,
    method: 'GET',
    statusCode: 500
  });
  await reporter.flush?.(SENTRY_FLUSH_TIMEOUT_MS);
  io.log(
    `Sent one error with the route ${SENTRY_CHECK_ROUTE}. Look for it in the Sentry project api.`
  );
  return 0;
}

function readConfig(env: NodeJS.ProcessEnv, io: SentryCheckIo) {
  try {
    return loadConfig(env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    io.error(`The check cannot start: ${err.message}`);
    return undefined;
  }
}

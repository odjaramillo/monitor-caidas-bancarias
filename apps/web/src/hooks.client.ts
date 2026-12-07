import { PUBLIC_SENTRY_DSN, PUBLIC_SENTRY_RELEASE } from '$app/env/public';
import { initSentry, reportError } from '#lib/sentry.js';
import type { HandleClientError } from '@sveltejs/kit/hooks';

initSentry({ dsn: PUBLIC_SENTRY_DSN, release: PUBLIC_SENTRY_RELEASE });

// Only an unknown error is a bug. Expected errors, such as a 404, stay out of Sentry.
export const handleError: HandleClientError = ({ kind, error }) => {
  if (kind !== 'unknown') return;
  reportError(error);
  // Keep the default of SvelteKit: log the error.
  console.error(error);
};

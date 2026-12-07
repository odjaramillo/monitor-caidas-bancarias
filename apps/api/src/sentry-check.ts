import { env } from 'node:process';
import { sentryCheck } from './error-reporter.js';

// Entry point of `pnpm --filter api sentry:check` (issue #42). The logic and its tests live in error-reporter.ts.
process.exitCode = await sentryCheck(env, { log: console.log, error: console.error });

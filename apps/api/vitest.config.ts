import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // A focused test in CI would hide the others (issue #118). This is also the Vitest default.
    allowOnly: !process.env.CI,
    // Applies the migrations to the test database once, before any test file runs (issue #20).
    globalSetup: ['src/testing/global-setup.ts'],
    coverage: {
      // pnpm test always measures coverage, so the floor below runs in CI.
      enabled: true,
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Test helpers are not shipped in the image (tsconfig.build.json), so they do not count.
      exclude: ['src/testing/**'],
      reporter: ['text-summary', 'json-summary'],
      // Floor = coverage measured on 2026-12-09 by pnpm coverage:ratchet (decision D16).
      // server.ts is the entry point. server.test.ts imports it; the docker job also boots it.
      // seed-demo.ts only wires demo-seed.ts to the terminal, so it has no unit test either.
      // The same holds for sentry-check.ts, which only wires sentryCheck (error-reporter.ts) to the terminal.
      // CI fails when coverage rises above these numbers, so run pnpm coverage:ratchet (issue #120).
      // Never lower them to make CI green.
      thresholds: {
        statements: 98.77,
        branches: 99.55,
        functions: 100,
        lines: 98.86
      }
    }
  }
});

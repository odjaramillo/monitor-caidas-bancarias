import { defineEnvVars } from '@sveltejs/kit/env';
import { optionalEnv } from '#lib/sentry.js';
import { apiBaseUrl } from '#lib/status.js';

// SvelteKit wraps a plain function into a Standard Schema, as it does for apiBaseUrl.
// The test in env.test.ts proves it through the ~standard validate call.
export const variables = defineEnvVars({
  PUBLIC_API_URL: {
    // The browser calls the API, so the value goes into the client bundle.
    public: true,
    // Fixed at build time: on Vercel it is a build variable (#22).
    static: true,
    description: 'URL of the API (apps/api). Defaults to the local API.',
    schema: apiBaseUrl
  },
  PUBLIC_STATUS_URL: {
    // On Vercel it is /api/status, a rewrite to the API that the CDN caches (apps/web/vercel.json).
    public: true,
    static: true,
    description:
      'Where the status screen asks for GET /status. Empty or unset asks PUBLIC_API_URL.',
    schema: optionalEnv
  },
  PUBLIC_SENTRY_DSN: {
    // The browser reports its own errors, so the value goes into the client bundle.
    public: true,
    // Fixed at build time: on Vercel it is a build variable. Without it, Sentry stays off.
    static: true,
    description: 'DSN of the Sentry project web. Empty or unset turns Sentry off.',
    schema: optionalEnv
  },
  PUBLIC_TURNSTILE_SITE_KEY: {
    // The widget runs in the browser, so the site key goes into the client bundle. It is public.
    public: true,
    // Fixed at build time: on Vercel it is a build variable. Without it, the form skips the CAPTCHA.
    static: true,
    description: 'Site key of Cloudflare Turnstile (#27). Empty or unset turns the CAPTCHA off.',
    schema: optionalEnv
  },
  PUBLIC_SENTRY_RELEASE: {
    public: true,
    static: true,
    description: 'Release name that Sentry shows for the web errors. Optional.',
    schema: optionalEnv
  }
});

import { describe, expect, it } from 'vitest';
import { variables } from './env.js';

describe('environment variables', () => {
  it('sends PUBLIC_API_URL to the browser, fixed at build time', () => {
    expect(variables.PUBLIC_API_URL.public).toBe(true);
    expect(variables.PUBLIC_API_URL.static).toBe(true);
  });

  it.each([
    'PUBLIC_STATUS_URL',
    'PUBLIC_SENTRY_DSN',
    'PUBLIC_SENTRY_RELEASE',
    'PUBLIC_TURNSTILE_SITE_KEY'
  ] as const)('sends %s to the browser, fixed at build time', (name) => {
    expect(variables[name].public).toBe(true);
    expect(variables[name].static).toBe(true);
  });

  it.each([
    'PUBLIC_STATUS_URL',
    'PUBLIC_SENTRY_DSN',
    'PUBLIC_SENTRY_RELEASE',
    'PUBLIC_TURNSTILE_SITE_KEY'
  ] as const)('treats an unset or empty %s as not set', (name) => {
    const validate = variables[name].schema['~standard'].validate;
    expect(validate(undefined)).toEqual({ value: undefined });
    expect(validate('')).toEqual({ value: undefined });
  });
});

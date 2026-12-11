// Pins the Vercel rewrite that the CDN caches (decision D26) and the security headers of the site (#32).
// The status screen asks /api/status on its own origin. Vercel sends it to GET /status of the API
// and keeps the answer for the s-maxage of the API. Only the status goes through the rewrite:
// POST /reports goes to the API directly, so the per-IP limits (#30) see the real address.
// The headers are the web side of docs/seguridad.md. Vercel itself sends Strict-Transport-Security,
// so the file does not set it. The file has no Content-Security-Policy: docs/seguridad.md says why.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const configPath = fileURLToPath(new URL('../../apps/web/vercel.json', import.meta.url));
const config = JSON.parse(readFileSync(configPath, 'utf8'));

describe('apps/web/vercel.json', () => {
  it('rewrites /api/status to GET /status of the API over HTTPS', () => {
    const rewrite = config.rewrites.find((rule) => rule.source === '/api/status');

    expect(rewrite?.destination).toMatch(/^https:\/\/[^/]+\/status$/);
  });

  it('sends nothing else to the API, so POST /reports keeps the client address', () => {
    expect(config.rewrites.map((rule) => rule.source)).toEqual(['/api/status']);
  });
});

describe('security headers of apps/web/vercel.json', () => {
  const rule = config.headers?.find((entry) => entry.source === '/(.*)');
  const sent = Object.fromEntries((rule?.headers ?? []).map(({ key, value }) => [key, value]));

  it('apply to every path of the site', () => {
    expect(rule).toBeDefined();
    expect(config.headers).toHaveLength(1);
  });

  it('stop the browser from guessing the type of a file', () => {
    expect(sent['X-Content-Type-Options']).toBe('nosniff');
  });

  it('stop other sites from showing the page inside a frame', () => {
    expect(sent['X-Frame-Options']).toBe('DENY');
  });

  it('send only the origin, not the path or the query, to another site', () => {
    expect(sent['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
  });

  it('turn off the camera, the microphone and the location, which the site never uses', () => {
    expect(sent['Permissions-Policy']).toBe('camera=(), microphone=(), geolocation=()');
  });

  it('send exactly these headers, so a new one comes with its line in docs/seguridad.md', () => {
    expect(Object.keys(sent).sort()).toEqual([
      'Permissions-Policy',
      'Referrer-Policy',
      'X-Content-Type-Options',
      'X-Frame-Options'
    ]);
  });
});

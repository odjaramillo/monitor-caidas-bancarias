// Pins the Vercel rewrite that the CDN caches (decision D26).
// The status screen asks /api/status on its own origin. Vercel sends it to GET /status of the API
// and keeps the answer for the s-maxage of the API. Only the status goes through the rewrite:
// POST /reports goes to the API directly, so the per-IP limits (#30) see the real address.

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

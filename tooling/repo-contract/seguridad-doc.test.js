// Checks docs/seguridad.md (issue #32).
// A row that names a renamed or deleted file still claims a control that does not exist.
// A header that the code sends and the page does not name is a control without a row.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));

function read(path) {
  return readFileSync(join(root, path), 'utf8');
}

const doc = read('docs/seguridad.md');

// A path in backticks that starts at a top-level folder, or a file of the repository root.
// A path with a wildcard never matches: the pattern stops at the first `*`.
const CITED_PATH =
  /`((?:apps|tooling|infra|docs|\.github)\/[\w./-]+|audit-allowlist\.json|eslint\.config\.js|\.gitignore)`/g;

function citedPaths() {
  return [...new Set([...doc.matchAll(CITED_PATH)].map((match) => match[1]))];
}

// The header names that apps/web/vercel.json sends.
function webHeaders() {
  const config = JSON.parse(read('apps/web/vercel.json'));
  return config.headers.flatMap((rule) => rule.headers.map((header) => header.key));
}

// The header names in SECURITY_HEADERS of apps/api/src/security-headers.ts: its quoted keys.
function apiHeaders() {
  const source = read('apps/api/src/security-headers.ts');
  const block = /SECURITY_HEADERS = \{([\s\S]*?)\} as const/.exec(source)?.[1] ?? '';
  return [...block.matchAll(/^\s*'([a-z-]+)':/gm)].map((match) => match[1]);
}

const namedInDoc = (header) => doc.toLowerCase().includes(header.toLowerCase());

describe('docs/seguridad.md', () => {
  it('cites only files that exist', () => {
    const missing = citedPaths().filter((path) => !existsSync(join(root, path)));

    expect(missing).toEqual([]);
  });

  it('cites the test of the headers of the API and of the site', () => {
    expect(citedPaths()).toEqual(
      expect.arrayContaining([
        'apps/api/src/security-headers.test.ts',
        'tooling/repo-contract/vercel-contract.test.js'
      ])
    );
  });

  it('names every header that the API sends', () => {
    const headers = apiHeaders();

    expect(headers.length).toBeGreaterThan(0);
    expect(headers.filter((header) => !namedInDoc(header))).toEqual([]);
  });

  it('names every header that apps/web/vercel.json sends', () => {
    const headers = webHeaders();

    expect(headers.length).toBeGreaterThan(0);
    expect(headers.filter((header) => !namedInDoc(header))).toEqual([]);
  });
});

// Pins the D2 diagrams and the command that builds their SVG files (issue #161).
// The tests never run the real d2. A fake d2 in a scratch directory writes the SVG.
// Each scratch directory lives in the system temp directory, and the teardown removes it.
// The last block reads the repository: the sources, the documents that show them and the CI step.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { check, d2Version, generate, listDiagrams, readPin, runCli } from './diagramas.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const script = fileURLToPath(new URL('./diagramas.js', import.meta.url));
const pin = readPin(join(root, 'tooling/repo-contract/d2.json'));

let scratch;

function makeScratch() {
  scratch = mkdtempSync(join(tmpdir(), 'diagramas-'));
  return scratch;
}

afterEach(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = undefined;
});

// Writes a fake d2. It prints its version, and it writes an SVG that holds the options and the source.
function writeFakeD2(dir, version) {
  const path = join(dir, 'fake-d2.mjs');
  writeFileSync(
    path,
    [
      '#!/usr/bin/env node',
      "import { readFileSync, writeFileSync } from 'node:fs';",
      'const args = process.argv.slice(2);',
      "if (args[0] === '--version') { console.log('v" + version + "'); process.exit(0); }",
      'const [source, out] = args.slice(-2);',
      "const text = readFileSync(source, 'utf8');",
      "if (text.includes('BROKEN')) { console.error('fake d2: syntax error'); process.exit(1); }",
      "writeFileSync(out, '<svg><!-- ' + args.slice(0, -2).join(' ') + ' -->' + text + '</svg>');"
    ].join('\n')
  );
  chmodSync(path, 0o755);
  return path;
}

// Returns a scratch with a diagrams directory, a fake d2 and a temp root for the check.
function setup({ version = pin.version, sources = { uno: 'a -> b\n', dos: 'c -> d\n' } } = {}) {
  const base = makeScratch();
  const dir = join(base, 'diagramas');
  const tmp = join(base, 'tmp');
  for (const sub of [dir, tmp]) mkdirSync(sub);
  for (const [name, text] of Object.entries(sources)) writeFileSync(join(dir, name + '.d2'), text);
  return { base, dir, tmp, d2: writeFakeD2(base, version) };
}

describe('d2 pin', () => {
  it('holds a version and the SHA-256 of the Linux amd64 archive, and nothing else', () => {
    expect(Object.keys(pin).sort()).toEqual(['linuxAmd64Sha256', 'version']);
    expect(pin.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pin.linuxAmd64Sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('fails on a pin without a version', () => {
    const dir = makeScratch();
    writeFileSync(join(dir, 'd2.json'), '{"linuxAmd64Sha256":"x"}');
    expect(() => readPin(join(dir, 'd2.json'))).toThrow(/version/);
  });
});

describe('diagram list', () => {
  it('lists the sources and the SVG files by name, sorted', () => {
    const { dir } = setup();
    writeFileSync(join(dir, 'uno.svg'), '');
    writeFileSync(join(dir, 'extra.svg'), '');
    writeFileSync(join(dir, 'notas.txt'), '');
    expect(listDiagrams(dir)).toEqual({ sources: ['dos', 'uno'], svgs: ['extra', 'uno'] });
  });
});

describe('d2 version', () => {
  it('reads the version that d2 prints', () => {
    const { d2 } = setup({ version: '9.8.7' });
    expect(d2Version(d2)).toBe('v9.8.7');
  });

  it('fails with a clear message when the executable does not exist', () => {
    const { base } = setup();
    expect(() => d2Version(join(base, 'missing'))).toThrow(/could not run .*missing/);
  });
});

describe('generate', () => {
  it('writes each SVG next to its source and returns the names', () => {
    const { dir, d2, tmp } = setup();
    expect(generate({ dir, d2, version: pin.version, tmp })).toEqual(['dos.svg', 'uno.svg']);
    expect(readFileSync(join(dir, 'uno.svg'), 'utf8')).toContain('a -> b');
    expect(readFileSync(join(dir, 'dos.svg'), 'utf8')).toContain('c -> d');
  });

  it('pins the render options so the environment cannot change the output', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    expect(readFileSync(join(dir, 'uno.svg'), 'utf8')).toContain(
      '--layout=tala --tala-seeds=1,2,3 --theme=0 --pad=50 --sketch=false'
    );
  });

  it('writes nothing and names both versions when d2 is not the pinned one', () => {
    const { dir, d2, tmp } = setup({ version: '1.2.3' });
    expect(() => generate({ dir, d2, version: pin.version, tmp })).toThrow(
      'd2 prints "v1.2.3", but tooling/repo-contract/d2.json pins "v' + pin.version + '"'
    );
    expect(existsSync(join(dir, 'uno.svg'))).toBe(false);
  });

  it('names the diagram and shows the d2 error when d2 fails', () => {
    const { dir, d2, tmp } = setup({ sources: { roto: 'BROKEN' } });
    expect(() => generate({ dir, d2, version: pin.version, tmp })).toThrow(
      /roto\.d2.*\n.*fake d2: syntax error/
    );
    expect(existsSync(join(dir, 'roto.svg'))).toBe(false);
  });

  it('leaves no temporary directory behind', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    expect(readdirSync(tmp)).toEqual([]);
  });
});

describe('check', () => {
  it('passes when every SVG equals the one that d2 writes', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    expect(check({ dir, d2, version: pin.version, tmp })).toEqual([]);
  });

  it('names the diagram whose SVG differs and keeps the other one out of the list', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    writeFileSync(join(dir, 'uno.svg'), '<svg>old</svg>');
    expect(check({ dir, d2, version: pin.version, tmp })).toEqual([
      'uno.svg differs from what d2 writes for uno.d2'
    ]);
  });

  it('lists every problem, not only the first', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    writeFileSync(join(dir, 'uno.svg'), 'old');
    writeFileSync(join(dir, 'dos.svg'), 'old');
    expect(check({ dir, d2, version: pin.version, tmp })).toHaveLength(2);
  });

  it('fails when a source has no SVG', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    rmSync(join(dir, 'dos.svg'));
    expect(check({ dir, d2, version: pin.version, tmp })).toEqual(['dos.d2 has no dos.svg']);
  });

  it('fails when an SVG has no source', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    writeFileSync(join(dir, 'sobra.svg'), '<svg/>');
    expect(check({ dir, d2, version: pin.version, tmp })).toEqual(['sobra.svg has no sobra.d2']);
  });

  it('fails with another d2 version and writes nothing', () => {
    const { dir, d2, tmp } = setup({ version: '1.2.3' });
    expect(() => check({ dir, d2, version: pin.version, tmp })).toThrow(/pins "v/);
    expect(readdirSync(dir).sort()).toEqual(['dos.d2', 'uno.d2']);
  });

  it('does not change the directory and leaves no temporary directory behind', () => {
    const { dir, d2, tmp } = setup();
    generate({ dir, d2, version: pin.version, tmp });
    const before = readFileSync(join(dir, 'uno.svg'), 'utf8');
    writeFileSync(join(dir, 'uno.svg'), 'old');
    check({ dir, d2, version: pin.version, tmp });
    expect(readFileSync(join(dir, 'uno.svg'), 'utf8')).toBe('old');
    expect(before).not.toBe('old');
    expect(readdirSync(tmp)).toEqual([]);
  });
});

describe('command line', () => {
  function env(setupResult) {
    return { D2_BIN: setupResult.d2, DIAGRAMAS_DIR: setupResult.dir, TMPDIR: setupResult.tmp };
  }

  it('writes the SVG files in the normal mode and says which', () => {
    const s = setup();
    const result = runCli({ argv: [], env: env(s), root });
    expect(result.status).toBe(0);
    expect(result.output).toContain('dos.svg');
    expect(result.output).toContain('uno.svg');
    expect(existsSync(join(s.dir, 'uno.svg'))).toBe(true);
  });

  it('exits 0 in check mode when the SVG files match', () => {
    const s = setup();
    runCli({ argv: [], env: env(s), root });
    expect(runCli({ argv: ['--check'], env: env(s), root }).status).toBe(0);
  });

  it('exits 1 in check mode, lists each problem and gives the exact command to regenerate', () => {
    const s = setup();
    runCli({ argv: [], env: env(s), root });
    writeFileSync(join(s.dir, 'uno.svg'), 'old');
    rmSync(join(s.dir, 'dos.svg'));
    writeFileSync(join(s.dir, 'sobra.svg'), '<svg/>');
    const result = runCli({ argv: ['--check'], env: env(s), root });
    expect(result.status).toBe(1);
    expect(result.output).toContain('uno.svg differs from what d2 writes for uno.d2');
    expect(result.output).toContain('dos.d2 has no dos.svg');
    expect(result.output).toContain('sobra.svg has no sobra.d2');
    expect(result.output).toContain('Run "pnpm diagramas" and commit the SVG files.');
  });

  it('exits 1 with the version message when d2 is another version', () => {
    const s = setup({ version: '1.2.3' });
    const result = runCli({ argv: ['--check'], env: env(s), root });
    expect(result.status).toBe(1);
    expect(result.output).toContain('pins "v' + pin.version + '"');
  });

  it('exits 1 on an unknown option', () => {
    const s = setup();
    const result = runCli({ argv: ['--fix'], env: env(s), root });
    expect(result.status).toBe(1);
    expect(result.output).toContain('Usage');
  });

  it('exits 1 when the directory has no source', () => {
    const s = setup({ sources: {} });
    const result = runCli({ argv: ['--check'], env: env(s), root });
    expect(result.status).toBe(1);
    expect(result.output).toContain('no .d2 file');
  });

  it('runs as a script and sets the exit code', () => {
    const s = setup();
    const result = spawnSync('node', [script, '--check'], {
      env: { PATH: process.env.PATH, ...env(s) },
      encoding: 'utf8'
    });
    expect(result.status).toBe(1);
    expect(result.stderr + result.stdout).toContain('uno.d2 has no uno.svg');
  });
});

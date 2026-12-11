// Builds the SVG of each D2 diagram in docs/diagramas and checks that the versioned SVG is current (issue #161).
// The pinned d2 version lives in d2.json. The script refuses any other version, because the SVG
// bytes depend on it. The directory and the executable are parameters, so the tests need no real d2.
//
// Usage:
//   pnpm diagramas          writes each .svg next to its .d2 source
//   pnpm diagramas:check    fails when an SVG differs from what d2 writes, or when a pair is incomplete
// Set D2_BIN to use a d2 outside the PATH. Set DIAGRAMAS_DIR to read another directory.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REGENERATE = 'pnpm diagramas';

// Each option is written out, so a D2_* variable of the environment cannot change the SVG.
const RENDER_OPTIONS = [
  '--layout=tala',
  '--tala-seeds=1,2,3',
  '--theme=0',
  '--pad=50',
  '--sketch=false'
];

/** Returns the pin of d2: its version and the SHA-256 of the Linux amd64 archive. */
export function readPin(path) {
  const pin = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof pin.version !== 'string' || pin.version === '') {
    throw new Error(`${path} has no "version"`);
  }
  return pin;
}

/** Returns the names (without extension) of the .d2 sources and of the .svg files, sorted. */
export function listDiagrams(dir) {
  const files = readdirSync(dir);
  const names = (extension) =>
    files
      .filter((file) => file.endsWith(extension))
      .map((file) => file.slice(0, -extension.length))
      .sort();
  return { sources: names('.d2'), svgs: names('.svg') };
}

/** Returns what `d2 --version` prints, for example "v0.11.0". */
export function d2Version(d2) {
  const result = spawnSync(d2, ['--version'], { encoding: 'utf8', timeout: 30_000 });
  if (result.error) throw new Error(`could not run ${d2}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`could not run ${d2}: ${result.stderr}`);
  return result.stdout.trim();
}

function assertPinnedVersion({ d2, version }) {
  const found = d2Version(d2);
  if (found === `v${version}`) return;
  throw new Error(
    `d2 prints "${found}", but tooling/repo-contract/d2.json pins "v${version}". ` +
      'Install the pinned version: see the README, section "Cómo regenerar los diagramas".'
  );
}

// The render options force the TALA layout engine, so d2 must have it.
function assertLayoutEngine({ d2 }) {
  const result = spawnSync(d2, ['layout', 'tala'], { encoding: 'utf8', timeout: 30_000 });
  if (result.status === 0 && /tala/i.test(result.stdout + result.stderr)) return;
  throw new Error(
    'd2 has no TALA layout engine, and the render options need it. ' +
      'Install the version pinned in tooling/repo-contract/d2.json: see the README, section "Cómo regenerar los diagramas".'
  );
}

function renderOne({ d2, dir, name, out }) {
  const result = spawnSync(
    d2,
    [...RENDER_OPTIONS, join(dir, `${name}.d2`), join(out, `${name}.svg`)],
    { cwd: dir, encoding: 'utf8', timeout: 120_000 }
  );
  if (result.error) throw new Error(`could not run ${d2}: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`d2 failed on ${name}.d2:\n${(result.stderr + result.stdout).trim()}`);
  }
}

// Renders every source into a new directory under `tmp`, runs `use` on it and removes it.
function withRendered({ dir, d2, version, tmp }, use) {
  assertPinnedVersion({ d2, version });
  assertLayoutEngine({ d2 });
  const { sources, svgs } = listDiagrams(dir);
  if (sources.length === 0) throw new Error(`There is no .d2 file in ${dir}`);
  const out = mkdtempSync(join(tmp, 'diagramas-'));
  try {
    for (const name of sources) renderOne({ d2, dir, name, out });
    return use({ out, sources, svgs });
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}

/** Writes the SVG of each source next to it and returns the file names. */
export function generate({ dir, d2, version, tmp = tmpdir() }) {
  return withRendered({ dir, d2, version, tmp }, ({ out, sources }) =>
    sources.map((name) => {
      writeFileSync(join(dir, `${name}.svg`), readFileSync(join(out, `${name}.svg`)));
      return `${name}.svg`;
    })
  );
}

/**
 * Returns one line for each problem: an SVG that differs from what d2 writes now,
 * a source without SVG and an SVG without source. It writes nothing in `dir`.
 */
export function check({ dir, d2, version, tmp = tmpdir() }) {
  return withRendered({ dir, d2, version, tmp }, ({ out, sources, svgs }) => {
    const problems = [];
    for (const name of sources) {
      const versioned = join(dir, `${name}.svg`);
      if (!existsSync(versioned)) problems.push(`${name}.d2 has no ${name}.svg`);
      else if (!readFileSync(versioned).equals(readFileSync(join(out, `${name}.svg`)))) {
        problems.push(`${name}.svg differs from what d2 writes for ${name}.d2`);
      }
    }
    for (const name of svgs.filter((svg) => !sources.includes(svg))) {
      problems.push(`${name}.svg has no ${name}.d2`);
    }
    return problems;
  });
}

function runCheck(options) {
  const problems = check(options);
  if (problems.length === 0)
    return { status: 0, output: 'The SVG diagrams match their D2 sources.' };
  const list = problems.map((problem) => `- ${problem}`).join('\n');
  return {
    status: 1,
    output: `The SVG diagrams do not match their D2 sources:\n${list}\nRun "${REGENERATE}" and commit the SVG files.`
  };
}

/**
 * Runs the command line and returns its exit status and its text. It never prints.
 * `root` is the repository directory.
 */
export function runCli({ argv, env, root }) {
  const usage = 'Usage: node tooling/repo-contract/diagramas.js [--check]';
  if (argv.some((arg) => arg !== '--check')) return { status: 1, output: usage };
  try {
    const { version } = readPin(join(root, 'tooling/repo-contract/d2.json'));
    const options = {
      dir: env.DIAGRAMAS_DIR || join(root, 'docs/diagramas'),
      d2: env.D2_BIN || 'd2',
      version,
      tmp: env.TMPDIR || tmpdir()
    };
    if (argv.includes('--check')) return runCheck(options);
    return {
      status: 0,
      output: generate(options)
        .map((name) => `Wrote ${name}`)
        .join('\n')
    };
  } catch (error) {
    return { status: 1, output: error.message };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { status, output } = runCli({
    argv: process.argv.slice(2),
    env: process.env,
    root: fileURLToPath(new URL('../../', import.meta.url))
  });
  (status === 0 ? console.log : console.error)(output);
  process.exitCode = status;
}

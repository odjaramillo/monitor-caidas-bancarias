// Builds the technical report PDF from the section files in docs/informe (issue #55).
// It checks that each of the 16 files exists and starts with its heading.
// It renders the markdown with marked, adds a cover and a table of contents, and writes dist/informe.html.
// Then a Chrome or Edge in headless mode prints that page to dist/informe.pdf.
// The browser runner is a parameter, so the tests need no browser.
//
// Usage: pnpm informe:pdf
// Set CHROME_PATH to use a browser outside the standard install paths.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Marked } from 'marked';

// The 16 sections of the statement (page 6), in order.
// Correct a title here and in the first line of its file. The slug gives the file name.
export const SECTIONS = [
  { slug: 'resumen-ejecutivo', title: 'Resumen ejecutivo' },
  { slug: 'alcance-funcional', title: 'Alcance funcional' },
  { slug: 'arquitectura', title: 'Arquitectura' },
  { slug: 'stack-tecnologico', title: 'Stack tecnológico' },
  { slug: 'modelos-cloud', title: 'Modelos cloud' },
  { slug: 'contenedores', title: 'Contenedores' },
  { slug: 'datos', title: 'Datos' },
  { slug: 'cache', title: 'Caché' },
  { slug: 'ci-cd', title: 'CI/CD' },
  { slug: 'configuracion-y-seguridad', title: 'Configuración y seguridad' },
  { slug: 'observabilidad', title: 'Observabilidad' },
  { slug: 'escalabilidad', title: 'Escalabilidad' },
  { slug: 'infraestructura-como-codigo', title: 'Infraestructura como código' },
  { slug: 'costos', title: 'Costos' },
  { slug: 'problemas-y-decisiones', title: 'Problemas y decisiones' },
  { slug: 'conclusiones', title: 'Conclusiones' }
];

const COVER = {
  project: 'Monitor de caídas bancarias',
  report: 'Informe técnico final',
  course: 'Computación en la Nube (INFO-02028)',
  university: 'Universidad Católica Andrés Bello (UCAB)',
  team: 'Integrantes: Oscar Jaramillo, Fernando Liendo, Luis Torres, Juan Brillembourg, Ivifer Pita'
};

// Chrome comes first, then Edge. Windows ships Edge, so a Windows machine always has one.
const BROWSER_PATHS = {
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/bin/microsoft-edge'
  ]
};

// A scheme like `https:` or `data:`, an absolute path or an anchor needs no change.
const KEPT_HREF = /^([a-z][a-z0-9+.-]*:|\/|#)/i;

const STYLE = `
@page { size: A4; margin: 2.5cm 2cm; }
body { font-family: 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; font-size: 11pt;
  line-height: 1.5; color: #1a1a1a; background: #fff; }
.portada { display: flex; flex-direction: column; justify-content: center; min-height: 24cm;
  text-align: center; }
.portada h1 { font-size: 28pt; margin: 0.5em 0; }
.portada p { margin: 0.3em 0; }
.seccion, .indice { break-before: page; }
.indice ul { list-style: none; padding: 0; }
.indice li { margin: 0.4em 0; }
a { color: inherit; }
h1 { font-size: 20pt; }
table { border-collapse: collapse; width: 100%; font-size: 9.5pt; }
th, td { border: 1px solid #999; padding: 4px 6px; text-align: left; vertical-align: top; }
pre { background: #f4f4f4; padding: 8px; white-space: pre-wrap; font-size: 9pt; }
code { font-family: Consolas, 'Courier New', monospace; }
img { max-width: 100%; }
`;

/** Returns each section with its number, its file name and its expected heading. */
export function describeSections(list) {
  return list.map(({ slug, title }, index) => {
    const number = index + 1;
    return {
      number,
      title,
      file: `${String(number).padStart(2, '0')}-${slug}.md`,
      heading: `# ${number}. ${title}`
    };
  });
}

/** Returns null when the first non-blank line of the text is the heading, or else the problem. */
export function headingProblem(section, text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const first = lines.find((line) => line.trim() !== '') ?? '';
  if (first.trim() === section.heading) return null;
  return `${section.file}: the first line is "${first.trim()}", expected "${section.heading}"`;
}

/**
 * Reads the 16 section files of the directory, in order.
 * It throws one error that names every missing file and every wrong heading.
 */
export function loadSections(dir) {
  const problems = [];
  const sections = describeSections(SECTIONS).map((section) => {
    const path = join(dir, section.file);
    if (!existsSync(path)) {
      problems.push(`${section.file}: the file is missing`);
      return section;
    }
    const markdown = readFileSync(path, 'utf8');
    const problem = headingProblem(section, markdown);
    if (problem) problems.push(problem);
    return { ...section, markdown };
  });
  if (problems.length > 0) {
    const list = problems.map((problem) => `- ${problem}`).join('\n');
    throw new Error(`The report sections in ${dir} have problems:\n${list}`);
  }
  return sections;
}

/** Returns the date in Spanish, for example "10 de diciembre de 2026", in the time zone of Caracas. */
export function formatDate(date) {
  const format = { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Caracas' };
  return new Intl.DateTimeFormat('es-VE', format).format(date);
}

/** Returns a file URL for a relative image path, resolved against the base directory. */
export function resolveImage(href, baseDir) {
  if (KEPT_HREF.test(href)) return href;
  return pathToFileURL(resolve(baseDir, decodeURI(href))).href;
}

function escapeHtml(text) {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function coverHtml(date) {
  const lines = [COVER.university, COVER.course, COVER.team, formatDate(date)];
  return [
    '<section class="portada">',
    `<h1>${escapeHtml(COVER.project)}</h1>`,
    `<p class="subtitulo">${escapeHtml(COVER.report)}</p>`,
    ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
    '</section>'
  ].join('\n');
}

function tocHtml(sections) {
  const items = sections.map(
    (s) => `<li><a href="#seccion-${s.number}">${s.number}. ${escapeHtml(s.title)}</a></li>`
  );
  return ['<nav class="indice">', '<h2>Índice</h2>', '<ul>', ...items, '</ul>', '</nav>'].join(
    '\n'
  );
}

/**
 * Returns the report as one HTML page: the cover, the table of contents and each section.
 * Relative image paths resolve against `baseDir`, the directory of the section files.
 */
export function renderReport({ sections, date, baseDir }) {
  const walkTokens = (token) => {
    if (token.type === 'image') token.href = resolveImage(token.href, baseDir);
  };
  const marked = new Marked({ walkTokens });
  const body = sections.map(
    (s) =>
      `<section class="seccion" id="seccion-${s.number}">\n${marked.parse(s.markdown)}</section>`
  );
  return [
    '<!doctype html>',
    '<html lang="es">',
    '<head>',
    '<meta charset="utf-8">',
    `<title>${escapeHtml(COVER.project)}: ${escapeHtml(COVER.report)}</title>`,
    `<style>${STYLE}</style>`,
    '</head>',
    '<body>',
    coverHtml(date),
    tocHtml(sections),
    ...body,
    '</body>',
    '</html>',
    ''
  ].join('\n');
}

/**
 * Returns the browser executable: CHROME_PATH first, then the standard install paths.
 * `exists` tells whether a path is a file. It throws when it finds no browser.
 */
export function findBrowser({ env, platform, exists }) {
  if (env.CHROME_PATH) {
    if (exists(env.CHROME_PATH)) return env.CHROME_PATH;
    throw new Error(`CHROME_PATH points to a file that does not exist: ${env.CHROME_PATH}`);
  }
  const candidates = BROWSER_PATHS[platform] ?? BROWSER_PATHS.linux;
  const found = candidates.find((path) => exists(path));
  if (found) return found;
  const tried = candidates.map((path) => `- ${path}`).join('\n');
  throw new Error(
    `No Chrome or Edge found. Install one, or set CHROME_PATH to its executable. Tried:\n${tried}`
  );
}

/** Returns the arguments that print the page at `url` to `pdfPath` without a header or footer. */
export function browserArgs({ url, pdfPath, profileDir }) {
  return [
    '--headless',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--user-data-dir=${profileDir}`,
    '--no-pdf-header-footer',
    `--print-to-pdf=${pdfPath}`,
    url
  ];
}

function runBrowser(browser, args) {
  const result = spawnSync(browser, args, { encoding: 'utf8', timeout: 120_000 });
  if (result.error)
    throw new Error(`The browser ${browser} did not start: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`The browser ${browser} failed with code ${result.status}: ${result.stderr}`);
  }
}

/**
 * Prints the HTML file to the PDF file with the browser.
 * A fresh profile keeps a running browser from taking the job. The profile is removed after the run.
 */
export function printPdf({ browser, htmlPath, pdfPath, run = runBrowser }) {
  rmSync(pdfPath, { force: true });
  const profileDir = mkdtempSync(join(tmpdir(), 'informe-profile-'));
  try {
    run(browser, browserArgs({ url: pathToFileURL(htmlPath).href, pdfPath, profileDir }));
  } finally {
    rmSync(profileDir, { recursive: true, force: true });
  }
  if (!existsSync(pdfPath)) throw new Error(`The browser ${browser} did not write ${pdfPath}`);
}

/**
 * Builds dist/informe.pdf from docs/informe under `root` and returns its path.
 * It checks the sections before it looks for a browser.
 */
export function buildReport({ root, now, env, platform, exists, run }) {
  const sourceDir = join(root, 'docs', 'informe');
  const sections = loadSections(sourceDir);
  const browser = findBrowser({ env, platform, exists });
  const outDir = join(root, 'dist');
  const htmlPath = join(outDir, 'informe.html');
  const pdfPath = join(outDir, 'informe.pdf');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(htmlPath, renderReport({ sections, date: now, baseDir: sourceDir }));
  printPdf({ browser, htmlPath, pdfPath, run });
  return pdfPath;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const pdfPath = buildReport({
      root: fileURLToPath(new URL('../../', import.meta.url)),
      now: new Date(),
      env: process.env,
      platform: process.platform,
      exists: existsSync
    });
    console.log(`Report written to ${pdfPath}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

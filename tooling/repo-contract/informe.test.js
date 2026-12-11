// Pins the technical report and the command that builds its PDF (issue #55).
// The tests never start a browser. A fake runner writes the PDF.
// Each scratch directory lives in the system temp directory, and the teardown removes it.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SECTIONS,
  browserArgs,
  buildReport,
  describeSections,
  findBrowser,
  formatDate,
  headingProblem,
  loadSections,
  printPdf,
  renderReport,
  resolveImage
} from './informe.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const NOW = new Date('2026-12-10T12:00:00Z');

let scratch;

function makeScratch() {
  scratch = mkdtempSync(join(tmpdir(), 'informe-'));
  return scratch;
}

afterEach(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
  scratch = undefined;
});

// Writes one valid file per section, so a test can break one of them.
function writeSections(dir) {
  mkdirSync(dir, { recursive: true });
  for (const section of describeSections(SECTIONS)) {
    writeFileSync(join(dir, section.file), `${section.heading}\n\nTexto de ${section.title}.\n`);
  }
}

describe('section list', () => {
  it('has the 16 sections of the statement, in order', () => {
    expect(SECTIONS.map((section) => section.title)).toEqual([
      'Resumen ejecutivo',
      'Alcance funcional',
      'Arquitectura',
      'Stack tecnológico',
      'Modelos cloud',
      'Contenedores',
      'Datos',
      'Caché',
      'CI/CD',
      'Configuración y seguridad',
      'Observabilidad',
      'Escalabilidad',
      'Infraestructura como código',
      'Costos',
      'Problemas y decisiones',
      'Conclusiones'
    ]);
  });

  it('gives each section its number, its file and its heading', () => {
    const sections = describeSections(SECTIONS);
    expect(sections[0]).toEqual({
      number: 1,
      title: 'Resumen ejecutivo',
      file: '01-resumen-ejecutivo.md',
      heading: '# 1. Resumen ejecutivo'
    });
    expect(sections[8].file).toBe('09-ci-cd.md');
    expect(sections[15]).toEqual({
      number: 16,
      title: 'Conclusiones',
      file: '16-conclusiones.md',
      heading: '# 16. Conclusiones'
    });
  });
});

describe('heading check', () => {
  const [section] = describeSections(SECTIONS);

  it('accepts a file whose first line is the heading', () => {
    expect(headingProblem(section, '# 1. Resumen ejecutivo\n\nTexto.\n')).toBeNull();
  });

  it('accepts a byte order mark, blank lines before the heading and CRLF line ends', () => {
    expect(
      headingProblem(section, '\uFEFF\r\n# 1. Resumen ejecutivo\r\n\r\nTexto.\r\n')
    ).toBeNull();
  });

  it('rejects another heading and names the expected one', () => {
    expect(headingProblem(section, '# 1. Resumen\n')).toBe(
      '01-resumen-ejecutivo.md: the first line is "# 1. Resumen", expected "# 1. Resumen ejecutivo"'
    );
  });

  it('rejects an empty file', () => {
    expect(headingProblem(section, '\n\n')).toBe(
      '01-resumen-ejecutivo.md: the first line is "", expected "# 1. Resumen ejecutivo"'
    );
  });
});

describe('section loader', () => {
  it('reads the 16 files in order', () => {
    const dir = join(makeScratch(), 'informe');
    writeSections(dir);
    const sections = loadSections(dir);
    expect(sections.map((section) => section.number)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1)
    );
    expect(sections[2].markdown).toBe('# 3. Arquitectura\n\nTexto de Arquitectura.\n');
  });

  it('names every missing file and every wrong heading in one error', () => {
    const dir = join(makeScratch(), 'informe');
    writeSections(dir);
    rmSync(join(dir, '07-datos.md'));
    writeFileSync(join(dir, '08-cache.md'), '# 8. Cache\n');
    expect(() => loadSections(dir)).toThrow(
      'The report sections in ' +
        dir +
        ' have problems:\n' +
        '- 07-datos.md: the file is missing\n' +
        '- 08-cache.md: the first line is "# 8. Cache", expected "# 8. Caché"'
    );
  });

  it('accepts the sections of the repository', () => {
    expect(loadSections(join(root, 'docs/informe'))).toHaveLength(16);
  });
});

describe('date', () => {
  it('writes the date in Spanish, in the time zone of Caracas', () => {
    expect(formatDate(NOW)).toBe('10 de diciembre de 2026');
    expect(formatDate(new Date('2026-12-11T03:00:00Z'))).toBe('10 de diciembre de 2026');
  });
});

describe('image paths', () => {
  const base = join(tmpdir(), 'informe-base');

  it('turns a relative path into a file URL under the base directory', () => {
    expect(resolveImage('img/arquitectura.png', base)).toBe(
      pathToFileURL(join(base, 'img/arquitectura.png')).href
    );
  });

  it('decodes an encoded space before it builds the URL', () => {
    expect(resolveImage('img/mi%20diagrama.png', base)).toBe(
      pathToFileURL(join(base, 'img/mi diagrama.png')).href
    );
  });

  it.each(['https://example.com/a.png', 'data:image/png;base64,AA==', '/abs/a.png', '#a'])(
    'keeps %s',
    (href) => {
      expect(resolveImage(href, base)).toBe(href);
    }
  );
});

describe('report HTML', () => {
  const sections = describeSections(SECTIONS).map((section) => ({
    ...section,
    markdown: `${section.heading}\n\nTexto con **énfasis** y <b>&</b>.\n`
  }));
  const base = join(tmpdir(), 'informe-base');
  const html = renderReport({ sections, date: NOW, baseDir: base });

  it('starts with a cover: project, course, university, team and date', () => {
    const cover = html.slice(html.indexOf('<section class="portada">'), html.indexOf('</section>'));
    expect(cover).toContain('<h1>Monitor de caídas bancarias</h1>');
    expect(cover).toContain('Informe técnico final');
    expect(cover).toContain('Computación en la Nube (INFO-02028)');
    expect(cover).toContain('Universidad Católica Andrés Bello (UCAB)');
    expect(cover).toContain(
      'Integrantes: Oscar Jaramillo, Fernando Liendo, Luis Torres, Juan Brillembourg, Ivifer Pita'
    );
    expect(cover).toContain('10 de diciembre de 2026');
  });

  it('lists every section in the table of contents, with a link to it', () => {
    const toc = html.slice(html.indexOf('<nav class="indice">'), html.indexOf('</nav>'));
    expect(toc).toContain('<h2>Índice</h2>');
    expect(toc).toContain('<a href="#seccion-1">1. Resumen ejecutivo</a>');
    expect(toc).toContain('<a href="#seccion-9">9. CI/CD</a>');
    expect(toc.match(/<a href="#seccion-\d+">/g)).toHaveLength(16);
  });

  it('puts the cover, then the table of contents, then the sections in order', () => {
    const positions = [
      html.indexOf('class="portada"'),
      html.indexOf('class="indice"'),
      ...sections.map((section) => html.indexOf(`id="seccion-${section.number}"`))
    ];
    expect(positions.every((position) => position >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
  });

  it('renders the markdown of each section', () => {
    expect(html).toContain('<h1>3. Arquitectura</h1>');
    expect(html).toContain('<strong>énfasis</strong>');
  });

  it('resolves a relative image against the base directory', () => {
    const page = renderReport({
      sections: [{ ...sections[0], markdown: '![Diagrama](img/a.png)\n' }],
      date: NOW,
      baseDir: base
    });
    expect(page).toContain(`<img src="${pathToFileURL(join(base, 'img/a.png')).href}"`);
  });

  it('escapes the titles in the table of contents', () => {
    const page = renderReport({
      sections: [{ ...sections[0], title: 'A <b> & C' }],
      date: NOW,
      baseDir: base
    });
    expect(page).toContain('1. A &lt;b&gt; &amp; C</a>');
  });

  it('is a Spanish document that starts each part on a new page', () => {
    expect(html.startsWith('<!doctype html>\n<html lang="es">')).toBe(true);
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toMatch(/\.seccion,\s*\.indice\s*\{[^}]*break-before: page/);
  });
});

describe('browser lookup', () => {
  const only = (path) => (candidate) => candidate === path;

  it('uses CHROME_PATH first', () => {
    const exists = () => true;
    expect(findBrowser({ env: { CHROME_PATH: '/opt/c/chrome' }, platform: 'linux', exists })).toBe(
      '/opt/c/chrome'
    );
  });

  it('rejects a CHROME_PATH that points to no file', () => {
    expect(() =>
      findBrowser({ env: { CHROME_PATH: '/nope' }, platform: 'linux', exists: () => false })
    ).toThrow('CHROME_PATH points to a file that does not exist: /nope');
  });

  it.each([
    ['win32', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'],
    ['win32', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'],
    ['darwin', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    ['darwin', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
    ['linux', '/usr/bin/google-chrome'],
    ['linux', '/usr/bin/chromium'],
    ['linux', '/usr/bin/microsoft-edge']
  ])('finds the standard install on %s at %s', (platform, path) => {
    expect(findBrowser({ env: {}, platform, exists: only(path) })).toBe(path);
  });

  it('prefers Chrome over Edge when both exist', () => {
    const found = findBrowser({ env: {}, platform: 'win32', exists: () => true });
    expect(found).toBe('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
  });

  it('names the paths it tried when it finds no browser', () => {
    expect(() => findBrowser({ env: {}, platform: 'linux', exists: () => false })).toThrow(
      /^No Chrome or Edge found\. Install one, or set CHROME_PATH to its executable\. Tried:\n- \/usr\/bin\/google-chrome\n/
    );
  });
});

describe('PDF printing', () => {
  it('passes headless print flags, the profile, the output and the page URL', () => {
    expect(
      browserArgs({ url: 'file:///a/informe.html', pdfPath: '/a/informe.pdf', profileDir: '/p' })
    ).toEqual([
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--user-data-dir=/p',
      '--no-pdf-header-footer',
      '--print-to-pdf=/a/informe.pdf',
      'file:///a/informe.html'
    ]);
  });

  it('runs the browser with a fresh profile and removes the profile after the run', () => {
    const dir = makeScratch();
    const pdfPath = join(dir, 'informe.pdf');
    const calls = [];
    const run = (browser, args) => {
      const profile = args.find((arg) => arg.startsWith('--user-data-dir=')).split('=')[1];
      calls.push({ browser, args, profile, profileExisted: existsSync(profile) });
      writeFileSync(pdfPath, '%PDF-1.4');
    };
    printPdf({ browser: '/b/chrome', htmlPath: join(dir, 'informe.html'), pdfPath, run });
    expect(calls).toHaveLength(1);
    expect(calls[0].browser).toBe('/b/chrome');
    expect(calls[0].args.at(-1)).toBe(pathToFileURL(join(dir, 'informe.html')).href);
    expect(calls[0].args).toContain(`--print-to-pdf=${pdfPath}`);
    expect(calls[0].profileExisted).toBe(true);
    expect(existsSync(calls[0].profile)).toBe(false);
  });

  it('fails when the browser writes no PDF, and does not keep an old PDF', () => {
    const dir = makeScratch();
    const pdfPath = join(dir, 'informe.pdf');
    writeFileSync(pdfPath, 'old');
    const run = () => {};
    expect(() =>
      printPdf({ browser: '/b/chrome', htmlPath: join(dir, 'informe.html'), pdfPath, run })
    ).toThrow(`The browser /b/chrome did not write ${pdfPath}`);
    expect(existsSync(pdfPath)).toBe(false);
  });

  it('removes the profile when the browser fails', () => {
    const dir = makeScratch();
    let profile;
    const run = (browser, args) => {
      profile = args.find((arg) => arg.startsWith('--user-data-dir=')).split('=')[1];
      throw new Error('browser crashed');
    };
    expect(() =>
      printPdf({ browser: '/b', htmlPath: join(dir, 'a.html'), pdfPath: join(dir, 'a.pdf'), run })
    ).toThrow('browser crashed');
    expect(existsSync(profile)).toBe(false);
  });
});

describe('report build', () => {
  it('writes dist/informe.html and prints dist/informe.pdf from docs/informe', () => {
    const dir = makeScratch();
    writeSections(join(dir, 'docs/informe'));
    let printed;
    const run = (browser, args) => {
      printed = { browser, args };
      writeFileSync(join(dir, 'dist/informe.pdf'), '%PDF-1.4');
    };
    const pdfPath = buildReport({
      root: dir,
      now: NOW,
      env: {},
      platform: 'linux',
      exists: (path) => path === '/usr/bin/chromium',
      run
    });
    expect(pdfPath).toBe(join(dir, 'dist/informe.pdf'));
    expect(printed.browser).toBe('/usr/bin/chromium');
    const html = readFileSync(join(dir, 'dist/informe.html'), 'utf8');
    expect(html).toContain('<h1>16. Conclusiones</h1>');
    expect(html).toContain('10 de diciembre de 2026');
    expect(printed.args.at(-1)).toBe(pathToFileURL(join(dir, 'dist/informe.html')).href);
  });

  it('checks the sections before it looks for a browser', () => {
    const dir = makeScratch();
    mkdirSync(join(dir, 'docs/informe'), { recursive: true });
    const run = () => {
      throw new Error('the browser must not run');
    };
    expect(() =>
      buildReport({ root: dir, now: NOW, env: {}, platform: 'linux', exists: () => false, run })
    ).toThrow('01-resumen-ejecutivo.md: the file is missing');
    expect(existsSync(join(dir, 'dist'))).toBe(false);
  });
});

describe('root script', () => {
  it('runs the report build in pnpm informe:pdf', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    expect(pkg.scripts['informe:pdf']).toBe('node tooling/repo-contract/informe.js');
  });
});

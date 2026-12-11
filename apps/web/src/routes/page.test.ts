import { render } from 'svelte/server';
import { writable } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankId } from '#lib/banks.js';
import { fullStatus } from '#lib/status-fixture.js';
import { buildStatusView, MESSAGES, type StatusPageData, type StatusScreen } from '#lib/status.js';
import Page from './+page.svelte';
import { load, ssr } from './+page.js';

const updatedAtMs = Date.parse('2026-10-28T14:05:30.000Z');

// Two pairs with reports into Mercantil, one out of it, and one busy pair that stays normal.
const withAlerts = buildStatusView(
  fullStatus({
    'banesco-mercantil': ['muchos_reportes', 12],
    'venezuela-mercantil': ['posibles_problemas', 1],
    'mercantil-bnc': ['posibles_problemas', 3],
    'plaza-bnc': ['normal', 1]
  })
);
const allNormal = buildStatusView(fullStatus());

// The server render has no DOM, so the screen comes from a fixed store.
// The tests of createStatusScreen in status.test.ts cover the fetch, the retry and the refresh.
function renderPage(state: StatusPageData, banco?: BankId) {
  const screen = { subscribe: writable(state).subscribe, refresh: vi.fn(async () => {}) };
  // A variable, not an object literal, so the test does not depend on every prop SvelteKit adds.
  const props = { data: { screen, banco }, params: {}, form: null };
  return render(Page, { props });
}

function loadAt(url: string) {
  return load({ url: new URL(url) } as Parameters<typeof load>[0]) as {
    screen: StatusScreen;
    banco: BankId | undefined;
  };
}

// The text of the page, without tags, comments and extra spaces.
function text(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ');
}

// The text of each list item inside the element that has this id.
function itemsOf(body: string, id: string): string[] {
  const start = body.indexOf(`id="${id}"`);
  const section = body.slice(start, body.indexOf('</section>', start));
  return [...section.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((match) => text(match[1]).trim());
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(updatedAtMs + 20_000);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('status page load', () => {
  it('renders without waiting for the API, and asks for the status from the component', () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const data = loadAt('http://localhost/');

    expect(ssr).toBe(false);
    expect(data).not.toBeInstanceOf(Promise);
    expect(fetch).not.toHaveBeenCalled();

    // The page subscribes to the screen when it renders.
    let shown: StatusPageData | undefined;
    const stop = data.screen.subscribe((state) => (shown = state));
    stop();

    expect(shown).toEqual({ state: 'loading' });
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/status$/), {
      signal: expect.any(AbortSignal)
    });
  });

  it('reads the bank from ?banco=, and ignores a missing or unknown id', () => {
    expect(loadAt('http://localhost/?banco=mercantil').banco).toBe('mercantil');
    expect(loadAt('http://localhost/').banco).toBeUndefined();
    expect(loadAt('http://localhost/?banco=nope').banco).toBeUndefined();
  });

  it('keeps one status screen for the visit, so a new bank keeps the status on screen', () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    const first = loadAt('http://localhost/?banco=mercantil');
    const second = loadAt('http://localhost/?banco=banesco');

    expect(second.screen).toBe(first.screen);
  });
});

describe('status page', () => {
  it('shows the loading state and the report button while the status loads', () => {
    const { body } = renderPage({ state: 'loading' });

    expect(body).toMatch(/<h1[^>]*>Monitor de caídas bancarias<\/h1>/);
    expect(body).toMatch(/<p[^>]*role="status"[^>]*>Cargando estado…<\/p>/);
    expect(body).toContain('href="/reportar"');
    expect(body).not.toContain('Reintentar');
    expect(body).not.toContain('Actualizado');
  });

  it('shows the error as an alert with a retry button and the report button', () => {
    const { body } = renderPage({ state: 'error' });

    expect(MESSAGES.error).toBe('No pudimos cargar el estado. Intenta de nuevo.');
    expect(body).toMatch(
      /<p[^>]*role="alert"[^>]*>No pudimos cargar el estado\. Intenta de nuevo\.<\/p>/
    );
    expect(body).toMatch(/<button[^>]*type="button"[^>]*>Reintentar<\/button>/);
    expect(body).not.toContain('<table');
    expect(body).toContain('href="/reportar"');
  });

  it('asks to wait, with a retry button, while the API computes the first status', () => {
    const { body } = renderPage({ state: 'computing' });

    expect(body).toMatch(new RegExp(`<p[^>]*role="status"[^>]*>${MESSAGES.computing}</p>`));
    expect(body).toMatch(/<button[^>]*>Reintentar<\/button>/);
    expect(body).toContain('href="/reportar"');
  });

  it('says how old the status is in the top bar', () => {
    const { body, head } = renderPage({ state: 'ok', view: withAlerts });

    expect(head).toContain('<title>Monitor de caídas bancarias</title>');
    expect(text(body)).toContain('Actualizado hace 20 s');
    expect(body).toContain('datetime="2026-10-28T14:05:30.000Z"');
  });

  it('lists the pairs with reports first, the most severe first, with the level as text', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts });

    expect(body).toMatch(/<h2[^>]*>Con reportes ahora<\/h2>/);
    const alerts = itemsOf(body, 'h-now');
    expect(alerts).toHaveLength(3);
    expect(alerts[0]).toContain('Banesco → Mercantil');
    expect(alerts[0]).toContain('Muchos reportes');
    expect(alerts[0]).toContain(
      '12 personas reportan problemas con pagos de Banesco a Mercantil en los últimos 15 minutos'
    );
    expect(alerts[1]).toContain('Banco de Venezuela → Mercantil');
    expect(alerts[1]).toContain('Posibles problemas');
    expect(alerts[2]).toContain('Mercantil → Banco Nacional de Crédito');
    expect(text(body)).toContain('Los otros 97 pares están en nivel normal');
    expect(body).not.toContain('role="alert"');
    expect(body).not.toContain(MESSAGES.stale);
  });

  it('says that no pair has reports when every pair is normal', () => {
    const { body } = renderPage({ state: 'ok', view: allNormal });

    expect(itemsOf(body, 'h-now')).toEqual([]);
    expect(text(body)).toContain(MESSAGES.noAlerts);
    expect(text(body)).toContain('Los 100 pares están en nivel normal');
  });

  it('asks for a bank, and offers the 10 banks in one list, none chosen yet', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts });

    expect(body).toMatch(/<h2[^>]*>Tu banco<\/h2>/);
    expect(body).toMatch(/<label[^>]*for="banco"[^>]*>/);
    expect(body.match(/<select/g)).toHaveLength(1);
    expect(body.match(/<option value="[a-z]+"/g)).toHaveLength(10);
    expect(body).not.toMatch(/<option value="[a-z]+"[^>]*selected/);
    expect(text(body)).toContain('Elige tu banco');
    expect(body).not.toMatch(/<h3[^>]*>Entrada/);
  });

  it('shows the bank of ?banco=, with its entrada and salida pairs and a summary of each', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts }, 'mercantil');
    const page = text(body);

    expect(body).toMatch(/<option value="mercantil"[^>]*selected/);
    expect(page).toContain('Pagos de los últimos 15 minutos');
    expect(page).toContain('2 de 9 bancos tienen reportes enviando a Mercantil');
    expect(page).toContain('1 de 9 bancos tiene reportes recibiendo de Mercantil');
    const entrada = itemsOf(body, 'h-entrada');
    const salida = itemsOf(body, 'h-salida');
    expect(entrada).toHaveLength(9);
    expect(salida).toHaveLength(9);
    expect(entrada[0]).toContain('Banesco → Mercantil');
    expect(entrada[0]).toContain('Muchos reportes');
    expect(entrada[1]).toContain('Banco de Venezuela → Mercantil');
    expect(entrada[2]).toContain('Normal');
    expect(entrada[2]).not.toContain('reportan problemas');
    expect(salida[0]).toContain('Mercantil → Banco Nacional de Crédito');
    expect(salida[0]).toContain('3 personas reportan problemas');
  });

  it('draws the 10 × 10 matrix as a table, with the level of each cell as text', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts }, 'mercantil');

    expect(body).toMatch(/<h2[^>]*id="h-all"[^>]*>/);
    expect(body.match(/<th[^>]*scope="col"/g)).toHaveLength(11);
    expect(body.match(/<th[^>]*scope="row"/g)).toHaveLength(10);
    expect(body.match(/<td/g)).toHaveLength(100);
    expect(text(body)).toContain('Banesco → Mercantil: 12 reportes, Muchos reportes');
    expect(text(body)).toContain('Banco Plaza → Banco Nacional de Crédito: 1 reporte, Normal');
    expect(body.match(/Mismo banco/g)).toHaveLength(10);
    // A tap on a row, a column or a cell chooses that bank.
    expect(body).toContain('href="?banco=banesco#tu-banco"');
    // The chosen bank is marked in its row and its column.
    expect(body.match(/<a[^>]*aria-current="true"[^>]*>/g)).toHaveLength(2);
  });

  it('marks a pair that the API did not send as without data', () => {
    const view = { ...withAlerts, all: withAlerts.all.filter((p) => p.key !== 'bnc-plaza') };

    const { body } = renderPage({ state: 'ok', view });

    expect(text(body)).toContain('Banco Nacional de Crédito → Banco Plaza: sin datos');
  });

  it('keeps the status on screen and only warns when it is 2 minutes old', () => {
    vi.setSystemTime(updatedAtMs + 120_000);
    expect(renderPage({ state: 'ok', view: withAlerts }).body).not.toContain(MESSAGES.stale);

    vi.setSystemTime(updatedAtMs + 121_000);
    const { body } = renderPage({ state: 'ok', view: withAlerts });

    expect(text(body)).toContain(MESSAGES.stale);
    expect(text(body)).toContain('Son de las 10:05');
    expect(text(body)).toContain('Actualizado hace 2 min');
    expect(body).toMatch(/<button[^>]*>Actualizar ahora<\/button>/);
    expect(itemsOf(body, 'h-now')).toHaveLength(3);
  });

  it('shows one plain message when the API sends no pairs', () => {
    const view = buildStatusView({ ...fullStatus(), pairs: [] });

    const { body } = renderPage({ state: 'ok', view });

    expect(body).toContain(MESSAGES.empty);
    expect(body).not.toContain('<table');
    expect(body).not.toContain('Tu banco');
    expect(text(body)).toContain('Actualizado hace 20 s');
    expect(body).toContain('href="/reportar"');
  });

  it('never says that a bank is down (R4)', () => {
    vi.setSystemTime(updatedAtMs + 600_000);
    const pages = [
      renderPage({ state: 'loading' }),
      renderPage({ state: 'error' }),
      renderPage({ state: 'computing' }),
      renderPage({ state: 'ok', view: withAlerts }),
      renderPage({ state: 'ok', view: withAlerts }, 'mercantil'),
      renderPage({ state: 'ok', view: allNormal }, 'plaza')
    ];

    for (const { body } of pages) {
      // The product name is the only place where the word may appear.
      const words = text(body).replaceAll('Monitor de caídas bancarias', '');
      expect(words).not.toMatch(/caíd/i);
    }
  });
});

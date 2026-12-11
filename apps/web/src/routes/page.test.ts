import { render } from 'svelte/server';
import { writable } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BankId } from '#lib/banks.js';
import { fullStatus } from '#lib/status-fixture.js';
import { textOf, withoutComments } from '#lib/test-html.js';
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
  const { body, head } = render(Page, { props });
  return { body: withoutComments(body), head };
}

function loadAt(url: string) {
  return load({ url: new URL(url) } as Parameters<typeof load>[0]) as {
    screen: StatusScreen;
    banco: BankId | undefined;
  };
}

// The text of each list item of the section that has this heading id.
function itemsOf(body: string, id: string): string[] {
  const start = body.indexOf(`id="${id}"`);
  const section = body.slice(start, body.indexOf('</section>', start));
  return [...section.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((match) => textOf(match[1]));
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
  it('shows the loading state, with a hint and the report button, while the status loads', () => {
    const { body } = renderPage({ state: 'loading' });

    expect(body).toMatch(/<h1[^>]*>Monitor de caídas bancarias<\/h1>/);
    expect(body).toMatch(/<p[^>]*role="status"[^>]*>Cargando estado…<\/p>/);
    expect(textOf(body)).toContain('La primera carga puede tardar unos segundos.');
    expect(body).toContain('href="/reportar"');
    expect(body).not.toContain('Reintentar');
    expect(body).not.toContain('Actualizado');
    // The two bubbles and the skeleton are only a drawing for a screen reader.
    expect(body).toMatch(/<div class="wait[^"]*" aria-hidden="true">/);
    expect(body).toMatch(/<div class="skel[^"]*" aria-hidden="true">/);
  });

  it('shows the error as an alert with a retry button and the report button', () => {
    const { body } = renderPage({ state: 'error' });

    expect(MESSAGES.error).toBe('No pudimos cargar el estado. Intenta de nuevo.');
    expect(body).toMatch(
      /<p[^>]*role="alert"[^>]*>No pudimos cargar el estado\. Intenta de nuevo\.<\/p>/
    );
    expect(body).toMatch(/<button[^>]*type="button"[^>]*>[\s\S]*Reintentar<\/button>/);
    expect(body).not.toContain('<table');
    expect(body).toContain('href="/reportar"');
  });

  it('asks to wait, with a retry button, while the API computes the first status', () => {
    const { body } = renderPage({ state: 'computing' });

    expect(body).toMatch(new RegExp(`<p[^>]*role="status"[^>]*>${MESSAGES.computing}</p>`));
    expect(body).toMatch(/<button[^>]*>[\s\S]*Reintentar<\/button>/);
    expect(body).toContain('href="/reportar"');
  });

  it('says how old the status is and the window of the count, in the header', () => {
    const { body, head } = renderPage({ state: 'ok', view: withAlerts });

    expect(head).toContain('<title>Monitor de caídas bancarias</title>');
    expect(textOf(body)).toContain('Actualizado hace 20 s');
    expect(textOf(body)).toContain('Datos de los últimos 15 minutos');
    expect(body).toContain('datetime="2026-10-28T14:05:30.000Z"');
    expect(body).not.toMatch(/class="fresh[^"]*\bold\b/);
    expect(body).not.toContain(MESSAGES.stale);
  });

  it('puts "Tu banco" first, then the pairs with reports, then the matrix', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts }, 'mercantil');

    const bank = body.indexOf('id="h-bank"');
    const now = body.indexOf('id="h-now"');
    const all = body.indexOf('id="h-all"');
    expect(bank).toBeGreaterThan(0);
    expect(now).toBeGreaterThan(bank);
    expect(all).toBeGreaterThan(now);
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
    expect(textOf(body)).toContain('Los otros 97 pares están en nivel normal');
    expect(body).not.toContain('role="alert"');
    expect(body).not.toContain(MESSAGES.stale);
  });

  it('says that no pair has reports when every pair is normal', () => {
    const { body } = renderPage({ state: 'ok', view: allNormal });

    expect(itemsOf(body, 'h-now')).toEqual([]);
    expect(textOf(body)).toContain(MESSAGES.noAlerts);
    expect(textOf(body)).toContain('Los 100 pares están en nivel normal');
  });

  it('says nothing about a quiet rest when there is no normal pair', () => {
    const only = buildStatusView({
      ...fullStatus({ 'banesco-mercantil': ['muchos_reportes', 12] }),
      pairs: fullStatus({ 'banesco-mercantil': ['muchos_reportes', 12] }).pairs.filter(
        (pair) => pair.level !== 'normal'
      )
    });

    const { body } = renderPage({ state: 'ok', view: only });

    expect(itemsOf(body, 'h-now')).toHaveLength(1);
    expect(body).not.toContain('class="quiet');
  });

  it('asks for a bank while the link names none, and offers the 10 banks in the sheet', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts });

    expect(body).toMatch(/<h2[^>]*>Tu banco<\/h2>/);
    expect(textOf(body)).toContain('Elige tu banco');
    expect(body.match(/<dialog /g)).toHaveLength(1);
    expect(body.match(/href="\?banco=[a-z]+"/g)).toHaveLength(10);
    expect(body).not.toContain('type="radio"');
  });

  it('shows the bank of ?banco= with its entrada, and the most severe pair open', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts }, 'mercantil');
    const page = textOf(body);

    expect(body).toMatch(/<h3[^>]*>Mercantil<\/h3>/);
    expect(page).toContain('Pagos de los últimos 15 minutos');
    expect(page).toContain('Pagos que llegan a Mercantil');
    expect(page).toContain('2 de 9 bancos tienen reportes enviando a Mercantil');
    expect(page).toContain('Entrada Muchos reportes');
    expect(page).toContain('Salida Posibles problemas');
    expect(body).toMatch(/<h4 class="rt[^"]*">Banesco → Mercantil<\/h4>/);
    expect(body).toContain('href="/reportar?de=banesco&amp;a=mercantil"');
    // The sheet to change bank, and the sheet for the customer.
    expect(body.match(/<dialog /g)).toHaveLength(2);
  });

  it('rings the open pair in the matrix and marks the bank, as the panel shows them', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts }, 'mercantil');

    expect(body.match(/<td[^>]*class="[^"]*\bpick\b/g)).toHaveLength(1);
    expect(body.match(/<tr[^>]*class="[^"]*\bsel\b/g)).toHaveLength(1);
    expect(body.match(/aria-current="true"/g)).toHaveLength(3);
  });

  it('draws the matrix with the level of each cell as text, and a link to each bank', () => {
    const { body } = renderPage({ state: 'ok', view: withAlerts }, 'mercantil');

    expect(body).toMatch(/<h2[^>]*id="h-all"[^>]*>/);
    expect(body.match(/<td/g)).toHaveLength(100);
    expect(textOf(body)).toContain('Banesco → Mercantil: 12 reportes, Muchos reportes');
    expect(textOf(body)).toContain('Banco Plaza → Banco Nacional de Crédito: 1 reporte, Normal');
    expect(body).toContain('href="?banco=banesco#tu-banco"');
  });

  it('keeps the status on screen and only warns when it is 3 minutes old', () => {
    vi.setSystemTime(updatedAtMs + 180_000);
    expect(renderPage({ state: 'ok', view: withAlerts }).body).not.toContain(MESSAGES.stale);

    vi.setSystemTime(updatedAtMs + 180_001);
    const { body } = renderPage({ state: 'ok', view: withAlerts });

    expect(textOf(body)).toContain(MESSAGES.stale);
    expect(textOf(body)).toContain('Son de las 10:05');
    expect(textOf(body)).toContain('Actualizado hace 3 min');
    expect(textOf(body)).toContain('Datos de las 10:05');
    expect(textOf(body)).not.toContain('Datos de los últimos 15 minutos');
    expect(body).toMatch(/class="fresh[^"]*\bold\b/);
    expect(body).toMatch(/class="dock[^"]*\bold\b/);
    expect(body).toMatch(/<button[^>]*>[\s\S]*Actualizar ahora<\/button>/);
    expect(itemsOf(body, 'h-now')).toHaveLength(3);
  });

  it('shows the same note in the sheet for the customer when the status is old', () => {
    vi.setSystemTime(updatedAtMs + 300_000);

    const { body } = renderPage({ state: 'ok', view: withAlerts }, 'mercantil');

    expect(body.match(new RegExp(MESSAGES.stale, 'g'))).toHaveLength(2);
  });

  it('shows one plain message when the API sends no pairs', () => {
    const view = buildStatusView({ ...fullStatus(), pairs: [] });

    const { body } = renderPage({ state: 'ok', view });

    expect(body).toContain(MESSAGES.empty);
    expect(body).not.toContain('<table');
    expect(body).not.toContain('Tu banco');
    expect(textOf(body)).toContain('Actualizado hace 20 s');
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
      const words = textOf(body).replaceAll('Monitor de caídas bancarias', '');
      expect(words).not.toMatch(/caíd/i);
    }
  });
});

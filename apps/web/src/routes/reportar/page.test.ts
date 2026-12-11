import { render } from 'svelte/server';
import { get, writable } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BANKS, FAILURE_TYPES } from '#lib/banks.js';
import { REPORT_MESSAGES, type ReportForm, type ReportFormState } from '#lib/report.js';
import type { CheckState, HumanCheck } from '#lib/turnstile.js';
import { textOf, withoutComments } from '#lib/test-html.js';
import Page from './+page.svelte';
import { load } from './+page.js';

// The server render has no DOM, so the form comes from a fixed store.
// The tests of createReportForm in report.test.ts cover the request and the states.
function renderPage(state: ReportFormState, checkState: CheckState = 'off') {
  const check = {
    subscribe: writable(checkState).subscribe,
    mount: vi.fn(() => () => {}),
    take: vi.fn()
  };
  const form = {
    subscribe: writable(state).subscribe,
    submit: vi.fn(async () => {}),
    reset: vi.fn()
  };
  // A variable, not an object literal, so the test does not depend on every prop SvelteKit adds.
  const props = { data: { form, check }, params: {}, form: null };
  const { body, head } = render(Page, { props });
  return { body: withoutComments(body), head };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('report page', () => {
  it('builds the form without calling the API', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');

    const data = load({} as Parameters<typeof load>[0]) as { form: ReportForm; check: HumanCheck };

    let shown: ReportFormState | undefined;
    data.form.subscribe((state) => (shown = state))();

    expect(shown).toEqual({ state: 'idle' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('builds the invisible check off when the build has no site key', () => {
    const data = load({} as Parameters<typeof load>[0]) as { check: HumanCheck };

    expect(get(data.check)).toBe('off');
  });

  it('has a place for the widget, hidden from the screen reader', () => {
    const { body } = renderPage({ state: 'idle' }, 'pending');

    expect(body).toMatch(/<div[^>]*class="human-check"[^>]*aria-hidden="true"[^>]*><\/div>/);
  });

  it.each(['pending', 'ready', 'off'] as const)(
    'shows no alert while the invisible check is %s',
    (check) => {
      const { body } = renderPage({ state: 'idle' }, check);

      expect(body).not.toContain('role="alert"');
    }
  );

  it('asks to reload when the invisible check fails, and keeps the button off', () => {
    const { body } = renderPage({ state: 'idle' }, 'failed');

    expect(body).toMatch(/<p[^>]*role="alert"[^>]*>/);
    expect(textOf(body)).toContain(REPORT_MESSAGES.unverified);
    expect(body).toMatch(/<button[^>]*type="submit"[^>]*disabled/);
  });

  it('shows the error of the report before the failure of the check', () => {
    const { body } = renderPage({ state: 'error', message: REPORT_MESSAGES.busy }, 'failed');

    expect(body).toContain(REPORT_MESSAGES.busy);
    expect(body).not.toContain(REPORT_MESSAGES.unverified);
  });

  it('has a title, one h1, a main to skip to, and a way back to the status', () => {
    const { body, head } = renderPage({ state: 'idle' });

    expect(head).toContain('<title>Reportar un problema · Monitor de caídas bancarias</title>');
    expect(body.match(/<h1[^>]*>Reportar un problema<\/h1>/g)).toHaveLength(1);
    expect(body).toMatch(/<main id="main"/);
    expect(body).toMatch(/<a [^>]*class="back[^"]*" href="\/"[^>]*>[\s\S]*?Ver el estado<\/a>/);
  });

  it('asks the three questions with the closed lists of the contract', () => {
    const { body } = renderPage({ state: 'idle' });

    expect(textOf(body)).toContain('¿De qué banco sale el pago?');
    expect(textOf(body)).toContain('¿A qué banco llega el pago?');
    expect(textOf(body)).toContain('¿Qué pasó?');
    expect(body).toMatch(/<label [^>]*for="origin"/);
    expect(body).toMatch(/<label [^>]*for="destination"/);

    // Each select offers the 10 banks, once for origin and once for destination.
    for (const [id, name] of Object.entries(BANKS)) {
      expect(
        body.match(new RegExp(`<option value="${id}"[^>]*>${name}</option>`, 'g'))
      ).toHaveLength(2);
    }
    for (const [id, label] of Object.entries(FAILURE_TYPES)) {
      expect(body).toMatch(
        new RegExp(`<input type="radio" name="type" value="${id}"[^>]*>[\\s\\S]*?${label}`)
      );
    }
    expect(body).not.toMatch(/<textarea|type="text"/);
  });

  it('gives each failure type its own icon, and a check that shows the chosen one', () => {
    const { body } = renderPage({ state: 'idle' });

    const tiles = body.slice(body.indexOf('class="kinds'));
    for (const icon of ['payout', 'lost', 'app', 'pos']) {
      expect(tiles).toContain(`data-icon="${icon}"`);
    }
    expect(tiles.match(/data-icon="check"/g)).toHaveLength(4);
  });

  it('selects the placeholder of both bank lists in the saved page, and no bank', () => {
    const { body } = renderPage({ state: 'idle' });

    // Without it the browser selects the first bank. With it, the page that hydrates reads
    // "no bank yet", or the bank the person picked before the JavaScript arrived.
    const placeholders = body.match(/<option value=""[^>]*selected[^>]*>Elige un banco<\/option>/g);
    expect(placeholders).toHaveLength(2);
    expect(body).not.toMatch(/<option value="[^"]+"[^>]*selected/);
  });

  it('previews the pair: two empty bubbles, an idle pipe and a button to swap the banks', () => {
    const { body } = renderPage({ state: 'idle' });

    const preview = body.slice(body.indexOf('class="preview'), body.indexOf('<form'));
    expect(textOf(preview)).toContain('Origen');
    expect(textOf(preview)).toContain('Destino');
    expect(preview.match(/class="bk[^"]*\bempty\b/g)).toHaveLength(2);
    expect(preview).toMatch(/class="pipe[^"]*pipe-normal/);
    expect(preview).toMatch(
      /<button [^>]*type="button"[^>]*aria-label="Invertir origen y destino"/
    );
  });

  it('keeps the send button off until the three answers are chosen, and says what is missing', () => {
    const { body } = renderPage({ state: 'idle' });

    expect(body).toMatch(
      /<button[^>]*type="submit"[^>]*disabled[^>]*>\s*Enviar reporte\s*<\/button>/
    );
    // No answers at all: the first thing to choose is the origin.
    expect(body).toMatch(
      /<p [^>]*class="why[^"]*"[^>]*aria-live="polite"[^>]*>Falta elegir el banco de origen\.<\/p>/
    );
    expect(textOf(body)).toContain(
      'No necesitas cuenta. Se admite un reporte por dispositivo, par y 15 minutos.'
    );
  });

  it('shows that the report is on its way', () => {
    const { body } = renderPage({ state: 'sending' });

    expect(body).toMatch(
      /<button[^>]*disabled[^>]*aria-busy="true"[^>]*>[\s\S]*Enviando…\s*<\/button>/
    );
    expect(body).toMatch(/class="spin/);
  });

  it('shows the reason as an alert when the report fails, and lets the person send again', () => {
    const { body } = renderPage({ state: 'error', message: REPORT_MESSAGES.busy });

    expect(body).toMatch(
      new RegExp(`<p[^>]*role="alert"[^>]*>[\\s\\S]*?${REPORT_MESSAGES.busy}</p>`)
    );
    expect(textOf(body)).toContain('Enviar reporte');
    expect(body).toContain('<form');
  });

  it('thanks the person and offers to see the status or send another report', () => {
    const { body } = renderPage({ state: 'sent' });

    expect(body).toMatch(/<p[^>]*role="status"[^>]*>Gracias, recibimos tu reporte\.<\/p>/);
    expect(body).toMatch(/<a[^>]*class="btn[^"]*"[^>]*href="\/"[^>]*>Ver el estado<\/a>/);
    expect(body).toMatch(/<button[^>]*>Enviar otro reporte<\/button>/);
    expect(body).not.toContain('<form');
    expect(body).not.toContain('class="preview');
  });

  it('never says that a bank is down (R4)', () => {
    const states: ReportFormState[] = [
      { state: 'idle' },
      { state: 'sending' },
      { state: 'sent' },
      { state: 'error', message: REPORT_MESSAGES.error }
    ];

    for (const state of states) {
      expect(textOf(renderPage(state).body)).not.toMatch(/caíd/i);
    }
  });
});

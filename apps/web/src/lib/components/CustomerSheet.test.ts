import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { NO_REPORTS_NOTE } from '../bank-view.js';
import { createSheet } from '../sheet.js';
import { MESSAGES } from '../status.js';
import { pairOf, textOf, withoutComments } from '../test-html.js';
import CustomerSheet from './CustomerSheet.svelte';

function html(pair = pairOf('banesco', 'mercantil', 'muchos_reportes', 23), stale = false) {
  const props = { sheet: createSheet(), pair, ago: 'hace 40 s', stale, windowMinutes: 15 };
  return withoutComments(render(CustomerSheet, { props }).body);
}

describe('CustomerSheet', () => {
  it('is a closed dialog that the payer can read: pair, level, count and the exact sentence', () => {
    const body = html();

    expect(body).toMatch(/<dialog [^>]*class="[^"]*\bshow\b[^"]*\blv-muchos_reportes\b/);
    expect(body).toMatch(/<dialog [^>]*aria-labelledby="show-title"/);
    expect(body).not.toMatch(/<dialog [^>]*\bopen\b/);
    expect(body).toMatch(/<h2 id="show-title"[^>]*>Banesco → Mercantil<\/h2>/);
    expect(textOf(body)).toContain('Muchos reportes');
    expect(textOf(body)).toContain('23 personas');
    expect(textOf(body)).toContain(
      '23 personas reportan problemas con pagos de Banesco a Mercantil en los últimos 15 minutos'
    );
  });

  it('says how fresh the data is, and offers a close button', () => {
    const body = html();

    expect(textOf(body)).toContain('Actualizado hace 40 s · últimos 15 minutos');
    expect(body).toMatch(/<button [^>]*aria-label="Cerrar"/);
  });

  it('adds the reminder, not a promise, when the pair has no reports', () => {
    const quiet = html(pairOf('banesco', 'plaza', 'normal', 0));

    expect(textOf(quiet)).toContain('Sin reportes en los últimos 15 minutos');
    expect(textOf(quiet)).toContain(NO_REPORTS_NOTE);
    expect(textOf(html())).not.toContain(NO_REPORTS_NOTE);
  });

  it('says "persona" for one report', () => {
    const body = html(pairOf('banesco', 'plaza', 'posibles_problemas', 1));

    expect(textOf(body)).toContain('1 persona');
    expect(textOf(body)).not.toContain('1 personas');
  });

  it('says that the data may be old, with the text of the status screen, only when it is', () => {
    expect(textOf(html(undefined, true))).toContain(MESSAGES.stale);
    expect(html(undefined, true)).toMatch(/<dialog [^>]*class="[^"]*\bstale\b/);
    expect(textOf(html())).not.toContain(MESSAGES.stale);
  });

  it('never says that a bank is down (R4)', () => {
    for (const body of [
      html(),
      html(undefined, true),
      html(pairOf('banesco', 'plaza', 'normal', 0))
    ]) {
      expect(textOf(body)).not.toMatch(/caíd/i);
    }
  });
});

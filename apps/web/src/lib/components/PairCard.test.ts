import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { NO_REPORTS_NOTE } from '../bank-view.js';
import { pairOf, textOf, withoutComments } from '../test-html.js';
import PairCard from './PairCard.svelte';

const html = (props: Parameters<typeof render<typeof PairCard>>[1]) =>
  withoutComments(render(PairCard, props).body);

describe('PairCard', () => {
  it('says the pair, its level, the count and the sentence of the API, all as text', () => {
    const pair = pairOf('banesco', 'mercantil', 'muchos_reportes', 23);

    const body = html({ props: { pair } });

    expect(body).toMatch(/<article class="[^"]*lv-muchos_reportes[^"]*"/);
    expect(body).toMatch(/<h3 class="rt[^"]*">Banesco → Mercantil<\/h3>/);
    expect(textOf(body)).toContain('Muchos reportes');
    expect(textOf(body.match(/<p class="num[^"]*"[^>]*>[\s\S]*?<\/p>/)![0])).toBe('23 personas');
    expect(body).toContain(
      '23 personas reportan problemas con pagos de Banesco a Mercantil en los últimos 15 minutos'
    );
  });

  it('draws the pair as two bubbles and a pipe, and hides the drawing from a screen reader', () => {
    const pair = pairOf('venezuela', 'provincial', 'posibles_problemas', 3);

    const body = html({ props: { pair } });

    expect(body).toMatch(/<div class="route[^"]*" aria-hidden="true">/);
    expect(body).toMatch(/>BDV<\/span>[\s\S]*pipe-posibles_problemas[\s\S]*>PRO<\/span>/);
    // The count is in the sentence, so the big number is not read twice.
    expect(body).toMatch(/<p class="num[^"]*" aria-hidden="true">/);
  });

  it('says "persona" for one report', () => {
    const body = html({ props: { pair: pairOf('plaza', 'bnc', 'posibles_problemas', 1) } });

    expect(textOf(body.match(/<p class="num[^"]*"[^>]*>[\s\S]*?<\/p>/)![0])).toBe('1 persona');
    expect(body).toContain('1 persona reporta problemas con pagos de Banco Plaza a Banco Nacional');
  });

  it('adds the reminder that no reports is not a guarantee, only to a pair without reports', () => {
    const quiet = html({ props: { pair: pairOf('plaza', 'bnc', 'normal', 0) } });
    const busy = html({ props: { pair: pairOf('plaza', 'bnc', 'normal', 2) } });

    expect(textOf(quiet)).toContain('Sin reportes en los últimos 15 minutos');
    expect(textOf(quiet)).toContain(NO_REPORTS_NOTE);
    expect(textOf(busy)).not.toContain(NO_REPORTS_NOTE);
  });

  it('is a heading of level 3 in a list, and of level 4 when it is the open pair of a panel', () => {
    const pair = pairOf('banesco', 'mercantil', 'muchos_reportes', 5);

    expect(html({ props: { pair } })).toMatch(/<h3 class="rt/);
    const open = html({ props: { pair, open: true } });
    expect(open).toMatch(/<h4 class="rt[^"]*">Banesco → Mercantil<\/h4>/);
    expect(open).toMatch(/<article class="[^"]*\bopen\b/);
  });

  it('shows the actions that the panel gives it, and none otherwise', () => {
    const pair = pairOf('banesco', 'mercantil', 'muchos_reportes', 5);
    const children = createRawSnippet(() => ({ render: () => '<a href="/reportar">Reportar</a>' }));

    expect(html({ props: { pair } })).not.toContain('class="acts');
    const body = html({ props: { pair, open: true, children } });
    expect(body).toMatch(/<div class="acts[^"]*"><a href="\/reportar">Reportar<\/a><\/div>/);
  });
});

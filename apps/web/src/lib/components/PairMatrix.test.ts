import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { BankId } from '../banks.js';
import { buildStatusView, type PairView } from '../status.js';
import { fullStatus } from '../status-fixture.js';
import { textOf, withoutComments } from '../test-html.js';
import PairMatrix from './PairMatrix.svelte';

const view = buildStatusView(
  fullStatus({
    'banesco-mercantil': ['muchos_reportes', 12],
    'venezuela-mercantil': ['posibles_problemas', 3],
    'plaza-bnc': ['normal', 1]
  })
);

function html(banco?: BankId, open?: PairView, pairs = view) {
  return withoutComments(render(PairMatrix, { props: { view: pairs, banco, open } }).body);
}

// The cell of one pair: the link that holds its number and its text for a screen reader.
function cellOf(body: string, label: string): string {
  const at = body.indexOf(label);
  return body.slice(body.lastIndexOf('<td', at), body.indexOf('</td>', at));
}

describe('PairMatrix', () => {
  it('draws the 10 × 10 pairs as a table: a row per origin, a column per destination', () => {
    const body = html();

    expect(body).toMatch(/<h2[^>]*id="h-all"[^>]*>Todos los pares<\/h2>/);
    expect(body).toMatch(/<table[^>]*aria-labelledby="h-all"/);
    expect(body.match(/<th[^>]*scope="col"/g)).toHaveLength(11);
    expect(body.match(/<th[^>]*scope="row"/g)).toHaveLength(10);
    expect(body.match(/<td/g)).toHaveLength(100);
    expect(textOf(body)).toContain(
      'Filas: banco de origen. Columnas: banco de destino. Toca un banco para ver su entrada y su salida.'
    );
  });

  it('gives each cell its level as text, and a bank paying itself as the same bank', () => {
    const text = textOf(html());

    expect(text).toContain('Banesco → Mercantil: 12 reportes, Muchos reportes');
    expect(text).toContain('Banco de Venezuela → Mercantil: 3 reportes, Posibles problemas');
    expect(text).toContain('Banco Plaza → Banco Nacional de Crédito: 1 reporte, Normal');
    expect(text.match(/Mismo banco/g)).toHaveLength(10);
  });

  it('shows a dot for Normal, a number in a dashed outline, and a number on a solid fill', () => {
    const body = html();

    // Normal without reports: only the dot, which a screen reader skips.
    expect(cellOf(body, 'Banesco → Banco Plaza')).toMatch(
      /c-normal[^>]*>\s*<span class="sr-only[^"]*">/
    );
    expect(cellOf(body, 'Banesco → Banco Plaza')).not.toMatch(/aria-hidden="true"[^>]*>0</);
    // Normal with reports: its number, with no outline and no fill.
    expect(cellOf(body, 'Banco Plaza → Banco Nacional')).toMatch(
      /aria-hidden="true"[^>]*>1<\/span>/
    );
    expect(cellOf(body, 'Banco Plaza → Banco Nacional')).toMatch(/c-normal/);
    expect(cellOf(body, 'Banco de Venezuela → Mercantil')).toMatch(/c-posibles_problemas/);
    expect(cellOf(body, 'Banco de Venezuela → Mercantil')).toMatch(
      /aria-hidden="true"[^>]*>3<\/span>/
    );
    expect(cellOf(body, 'Banesco → Mercantil')).toMatch(/c-muchos_reportes/);
    expect(cellOf(body, 'Banesco → Mercantil')).toMatch(/aria-hidden="true"[^>]*>12<\/span>/);
  });

  it('marks a pair that the API did not send as without data, with no link', () => {
    const pairs = { ...view, all: view.all.filter((p) => p.key !== 'bnc-plaza') };

    const cell = cellOf(
      html(undefined, undefined, pairs),
      'Banco Nacional de Crédito → Banco Plaza'
    );

    expect(textOf(cell)).toContain('sin datos');
    expect(cell).not.toContain('<a ');
  });

  it('links each bank code, row and column, to that bank in "Tu banco"', () => {
    const body = html();

    expect(body.match(/<th[^>]*scope="row"[^>]*><a href="\?banco=[a-z]+#tu-banco"/g)).toHaveLength(
      10
    );
    expect(body.match(/<th[^>]*scope="col"[^>]*><a href="\?banco=[a-z]+#tu-banco"/g)).toHaveLength(
      10
    );
    expect(body).toContain('href="?banco=banesco#tu-banco"');
    // A cell with a pair links to its origin bank, out of the tab order: the headers are the keys.
    expect(cellOf(body, 'Banesco → Mercantil')).toMatch(
      /<a [^>]*href="\?banco=banesco#tu-banco"[^>]*tabindex="-1"/
    );
  });

  it('marks the chosen bank in its row and its column, as a state and as a band', () => {
    const body = html('mercantil');

    expect(body.match(/aria-current="true"/g)).toHaveLength(2);
    expect(body.match(/<tr[^>]*class="[^"]*\bsel\b/g)).toHaveLength(1);
    // Ten cells in the column: the nine pairs and the empty one of the bank with itself.
    expect(body.match(/<td[^>]*class="[^"]*\bsel\b/g)).toHaveLength(10);
  });

  it('rings the open pair of "Tu banco"', () => {
    const open = view.all.find((p) => p.key === 'banesco-mercantil')!;

    const body = html('mercantil', open);

    expect(body.match(/<td[^>]*class="[^"]*\bpick\b/g)).toHaveLength(1);
    expect(cellOf(body, 'Banesco → Mercantil')).toMatch(/class="[^"]*\bpick\b/);
  });

  it('marks no bank and rings no pair when none is chosen', () => {
    const body = html();

    expect(body).not.toContain('aria-current');
    expect(body).not.toMatch(/class="[^"]*\b(sel|pick)\b/);
  });

  it('explains the levels in a legend that shows the three marks and their names', () => {
    const body = html();

    expect(body).toMatch(/<ul class="legend[^"]*" aria-label="Leyenda de niveles">/);
    const legend = body.slice(body.indexOf('class="legend'));
    expect(textOf(legend)).toContain('Normal');
    expect(textOf(legend)).toContain('Posibles problemas');
    expect(textOf(legend)).toContain('Muchos reportes');
    expect(legend).toContain('data-icon="ok"');
    expect(legend).toContain('data-icon="some"');
    expect(legend).toContain('data-icon="many"');
  });
});

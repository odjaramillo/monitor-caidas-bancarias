import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { buildBankView, NO_REPORTS_NOTE, type Direction } from '../bank-view.js';
import type { BankId } from '../banks.js';
import { buildStatusView } from '../status.js';
import { fullStatus } from '../status-fixture.js';
import { textOf, withoutComments } from '../test-html.js';
import BankPanel from './BankPanel.svelte';

// Two pairs with reports into Mercantil, one out of it, and a quiet pair.
const view = buildStatusView(
  fullStatus({
    'banesco-mercantil': ['muchos_reportes', 12],
    'venezuela-mercantil': ['posibles_problemas', 1],
    'mercantil-bnc': ['posibles_problemas', 3],
    // Normal with reports: the hourly baseline of a busy pair (#33).
    'plaza-mercantil': ['normal', 2]
  })
);

function html(
  options: { banco?: BankId; direction?: Direction; picked?: string; stale?: boolean } = {}
) {
  const { banco, direction = 'entrada', picked, stale = false } = options;
  const bank = banco && buildBankView(view.all, banco);
  const props = { view, bank, direction, picked, ago: 'hace 20 s', stale };
  return withoutComments(render(BankPanel, { props }).body);
}

// The text of each row of the list of the panel.
function rows(body: string): string[] {
  const start = body.indexOf('class="cps');
  const list = body.slice(start, body.indexOf('</ul>', start));
  return [...list.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) => textOf(match[1]));
}

describe('BankPanel without a bank', () => {
  it('asks the person to choose, and offers the 10 banks in the sheet', () => {
    const body = html();

    expect(body).toMatch(/<section [^>]*id="tu-banco"[^>]*aria-labelledby="h-bank"/);
    expect(body).toMatch(/<h2 id="h-bank"[^>]*>Tu banco<\/h2>/);
    expect(textOf(body)).toContain('Elige tu banco');
    expect(textOf(body)).toContain('Verás los pagos que llegan a tu banco y los que salen de él.');
    expect(body).toMatch(/<button [^>]*aria-haspopup="dialog"[^>]*>\s*Elige un banco\s*<\/button>/);
    expect(body).not.toContain('type="radio"');
    expect(body.match(/href="\?banco=[a-z]+"/g)).toHaveLength(10);
  });
});

describe('BankPanel with a bank', () => {
  it('names the bank, the window of the count and the button to change it', () => {
    const body = html({ banco: 'mercantil' });

    expect(body).toMatch(/<h3[^>]*>Mercantil<\/h3>/);
    expect(textOf(body)).toContain('Pagos de los últimos 15 minutos');
    expect(body).toMatch(/<button [^>]*aria-haspopup="dialog"[^>]*>\s*Cambiar/);
    expect(textOf(body)).not.toContain('Elige tu banco');
  });

  it('offers entrada and salida, each with the level of its worst pair as text and shape', () => {
    const body = html({ banco: 'mercantil' });

    expect(body).toMatch(/role="radiogroup"[^>]*aria-label="Entrada o salida de pagos"/);
    expect(body.match(/<input[^>]*type="radio"/g)).toHaveLength(2);
    expect(body).toMatch(/<input[^>]*value="entrada"[^>]*checked/);
    expect(body).not.toMatch(/<input[^>]*value="salida"[^>]*checked/);
    const entrada = body.slice(body.indexOf('value="entrada"'), body.indexOf('value="salida"'));
    const salida = body.slice(body.indexOf('value="salida"'), body.indexOf('class="dir-t'));
    expect(textOf(entrada)).toContain('Entrada Muchos reportes');
    expect(entrada).toContain('data-icon="many"');
    expect(textOf(salida)).toContain('Salida Posibles problemas');
    expect(salida).toContain('data-icon="some"');
  });

  it('says in words what the direction is and how many banks have reports, with a hint to tap', () => {
    const body = html({ banco: 'mercantil' });

    expect(textOf(body)).toContain('Pagos que llegan a Mercantil');
    expect(body).toMatch(
      /aria-live="polite"[^>]*>2 de 9 bancos tienen reportes enviando a Mercantil</
    );
    expect(textOf(body)).toContain('Toca un banco para ver ese par.');
  });

  it('opens the most severe pair in place of its row, and lists the 8 others as rows', () => {
    const body = html({ banco: 'mercantil' });
    const list = rows(body);

    expect(list).toHaveLength(9);
    expect(body).toMatch(/<h4 class="rt[^"]*">Banesco → Mercantil<\/h4>/);
    expect(list[0]).toContain('Muchos reportes');
    expect(list[0]).toContain(
      '12 personas reportan problemas con pagos de Banesco a Mercantil en los últimos 15 minutos'
    );
    // The next row: a button with the bank, its level and its count for a screen reader.
    expect(list[1]).toContain('Banco de Venezuela');
    expect(list[1]).toContain('Posibles problemas');
    expect(list[1]).toContain('1 persona');
    expect(list[1]).not.toContain('1 personas');
    // A busy bank that stays Normal keeps its count, and says Normal under its name.
    const busy = list.find((row) => row.includes('Banco Plaza'));
    expect(busy).toContain('Normal');
    expect(busy).toContain('2 personas');
    // A quiet bank is one line: its name and Normal, with no count.
    const quiet = list.find((row) => row.includes('BBVA Provincial'));
    expect(quiet).toContain('Normal');
    expect(quiet).not.toContain('persona');
    expect(body.match(/<button [^>]*class="cp /g)).toHaveLength(8);
  });

  it('gives the open pair a group name and a place to receive the focus', () => {
    const body = html({ banco: 'mercantil' });

    expect(body).toMatch(
      /<div [^>]*tabindex="-1"[^>]*role="group"[^>]*aria-label="Pago de Banesco a Mercantil"/
    );
  });

  it('opens the pair that the person chose, and the other pairs go back to rows', () => {
    const body = html({ banco: 'mercantil', picked: 'venezuela-mercantil' });
    const list = rows(body);

    expect(body).toMatch(/<h4 class="rt[^"]*">Banco de Venezuela → Mercantil<\/h4>/);
    expect(list[0]).toContain('Banesco');
    expect(list[0]).not.toContain('reportan problemas');
    expect(list[1]).toContain(
      '1 persona reporta problemas con pagos de Banco de Venezuela a Mercantil'
    );
  });

  it('lists the salida of the bank when that direction is chosen', () => {
    const body = html({ banco: 'mercantil', direction: 'salida' });

    expect(body).toMatch(/<input[^>]*value="salida"[^>]*checked/);
    expect(textOf(body)).toContain('Pagos que salen de Mercantil');
    expect(textOf(body)).toContain('1 de 9 bancos tiene reportes recibiendo de Mercantil');
    expect(body).toMatch(/<h4 class="rt[^"]*">Mercantil → Banco Nacional de Crédito<\/h4>/);
    expect(rows(body)).toHaveLength(9);
  });

  it('offers to report the open pair with both banks chosen, and to show it to the customer', () => {
    const body = html({ banco: 'mercantil' });

    expect(body).toMatch(
      /<a [^>]*href="\/reportar\?de=banesco&amp;a=mercantil"[^>]*>[\s\S]*?Reportar este par<\/a>/
    );
    expect(body).toMatch(/<button [^>]*type="button"[^>]*>[\s\S]*?Mostrar al cliente\s*<\/button>/);
  });

  it('adds the reminder to an open pair without reports', () => {
    const body = html({ banco: 'plaza' });

    expect(textOf(body)).toContain('Sin reportes en los últimos 15 minutos');
    expect(textOf(body)).toContain(NO_REPORTS_NOTE);
  });

  it('holds the sheet to change bank and the sheet for the customer', () => {
    const body = html({ banco: 'mercantil' });

    expect(body.match(/<dialog /g)).toHaveLength(2);
    expect(body).toMatch(/<dialog [^>]*aria-labelledby="sheet-title"/);
    expect(body).toMatch(/<dialog [^>]*aria-labelledby="show-title"/);
    expect(textOf(body)).toContain('Actualizado hace 20 s · últimos 15 minutos');
  });

  it('never says that a bank is down (R4)', () => {
    for (const body of [
      html(),
      html({ banco: 'mercantil' }),
      html({ banco: 'plaza', direction: 'salida' })
    ]) {
      expect(textOf(body)).not.toMatch(/caíd/i);
    }
  });
});

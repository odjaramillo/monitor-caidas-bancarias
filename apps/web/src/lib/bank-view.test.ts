import { describe, expect, it } from 'vitest';
import { buildBankView, counterpart, NO_REPORTS_NOTE, openPair, pairNote } from './bank-view.js';
import { fullStatus } from './status-fixture.js';
import { buildStatusView } from './status.js';

// Mercantil receives reports from three banks and sends with reports to one.
const view = buildStatusView(
  fullStatus({
    'banesco-mercantil': ['muchos_reportes', 12],
    'venezuela-mercantil': ['posibles_problemas', 1],
    'plaza-mercantil': ['posibles_problemas', 3],
    'mercantil-bnc': ['posibles_problemas', 2],
    // Normal with reports: the hourly baseline of a busy pair (#33).
    'mercantil-plaza': ['normal', 1],
    // The pair of a bank with itself stays out of the bank view.
    'mercantil-mercantil': ['muchos_reportes', 7],
    'banesco-bnc': ['muchos_reportes', 9]
  })
);

describe('buildBankView', () => {
  it('splits the pairs of a bank into entrada (paid to it) and salida (paid from it)', () => {
    const bank = buildBankView(view.all, 'mercantil');

    expect(bank.bank).toBe('mercantil');
    expect(bank.name).toBe('Mercantil');
    expect(bank.entrada.title).toBe('Entrada');
    expect(bank.entrada.caption).toBe('Pagos que llegan a Mercantil');
    expect(bank.salida.title).toBe('Salida');
    expect(bank.salida.caption).toBe('Pagos que salen de Mercantil');
    expect(bank.entrada.pairs).toHaveLength(9);
    expect(bank.salida.pairs).toHaveLength(9);
    for (const pair of bank.entrada.pairs) {
      expect(pair.destination).toBe('mercantil');
      expect(pair.origin).not.toBe('mercantil');
    }
    for (const pair of bank.salida.pairs) {
      expect(pair.origin).toBe('mercantil');
      expect(pair.destination).not.toBe('mercantil');
    }
  });

  it('lists the pairs with reports first, the most severe first, then the API order', () => {
    const bank = buildBankView(view.all, 'mercantil');

    expect(bank.entrada.pairs.slice(0, 4).map((p) => p.key)).toEqual([
      'banesco-mercantil',
      'venezuela-mercantil',
      'plaza-mercantil',
      'provincial-mercantil'
    ]);
    expect(bank.salida.pairs.slice(0, 3).map((p) => p.key)).toEqual([
      'mercantil-bnc',
      'mercantil-venezuela',
      'mercantil-banesco'
    ]);
  });

  it('says how many banks have reports in each direction', () => {
    const bank = buildBankView(view.all, 'mercantil');

    expect(bank.entrada.summary).toBe('3 de 9 bancos tienen reportes enviando a Mercantil');
    expect(bank.salida.summary).toBe('1 de 9 bancos tiene reportes recibiendo de Mercantil');
    expect(buildBankView(view.all, 'exterior').entrada.summary).toBe(
      'Ninguno de los 9 bancos tiene reportes enviando a Banco Exterior'
    );
  });

  it('gives each direction the level of its worst pair, as text too', () => {
    const bank = buildBankView(view.all, 'mercantil');

    expect(bank.entrada).toMatchObject({ level: 'muchos_reportes', levelLabel: 'Muchos reportes' });
    expect(bank.salida).toMatchObject({
      level: 'posibles_problemas',
      levelLabel: 'Posibles problemas'
    });
    expect(buildBankView(view.all, 'exterior').salida).toMatchObject({
      level: 'normal',
      levelLabel: 'Normal'
    });
  });
});

describe('counterpart', () => {
  const pair = view.all.find((p) => p.key === 'banesco-mercantil')!;

  it('is the origin of a payment that arrives, and the destination of one that leaves', () => {
    expect(counterpart(pair, 'entrada')).toBe('banesco');
    expect(counterpart(pair, 'salida')).toBe('mercantil');
  });
});

describe('openPair', () => {
  const group = buildBankView(view.all, 'mercantil').entrada;

  it('opens the pair that the person chose', () => {
    expect(openPair(group, 'plaza-mercantil')?.key).toBe('plaza-mercantil');
  });

  it('opens the most severe pair while nothing is chosen', () => {
    expect(openPair(group, undefined)?.key).toBe('banesco-mercantil');
  });

  it('opens the most severe pair when the chosen pair is not in the group', () => {
    // A pair of another bank, or of the other direction, after the person changes bank.
    expect(openPair(group, 'mercantil-bnc')?.key).toBe('banesco-mercantil');
  });

  it('opens nothing for a group without pairs', () => {
    expect(openPair({ ...group, pairs: [] }, 'plaza-mercantil')).toBeUndefined();
  });
});

describe('pairNote', () => {
  const quiet = view.all.find((p) => p.key === 'exterior-plaza')!;
  const busy = view.all.find((p) => p.key === 'banesco-mercantil')!;
  // Normal with reports: the hourly baseline of a busy pair (#33).
  const normalWithReports = view.all.find((p) => p.key === 'mercantil-plaza')!;

  it('reminds that no reports is not a guarantee, only for a pair without reports', () => {
    expect(pairNote(quiet)).toBe(NO_REPORTS_NOTE);
    expect(pairNote(busy)).toBe('');
    expect(pairNote(normalWithReports)).toBe('');
  });

  it('counts nothing and blames no bank (R4)', () => {
    expect(NO_REPORTS_NOTE).toBe('Sin reportes no significa que el pago haya llegado.');
    expect(NO_REPORTS_NOTE).not.toMatch(/caíd/i);
  });
});

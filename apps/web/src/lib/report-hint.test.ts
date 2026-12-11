import { describe, expect, it } from 'vitest';
import { canSend } from './report.js';
import {
  missingAnswer,
  pairReady,
  previewEnd,
  REPORT_HINTS,
  reportSummary
} from './report-hint.js';

describe('missingAnswer', () => {
  it('names the first answer that is missing, in the order of the form', () => {
    expect(missingAnswer(undefined, undefined, '')).toBe('Falta elegir el banco de origen.');
    expect(missingAnswer('', 'plaza', 'no_sale')).toBe('Falta elegir el banco de origen.');
    expect(missingAnswer('banesco', undefined, '')).toBe('Falta elegir el banco de destino.');
    expect(missingAnswer('banesco', '', 'no_sale')).toBe('Falta elegir el banco de destino.');
    expect(missingAnswer('banesco', 'plaza', '')).toBe('Falta elegir qué pasó.');
  });

  it('says nothing when the three answers are chosen, also for the same bank twice', () => {
    expect(missingAnswer('banesco', 'plaza', 'no_sale')).toBe('');
    expect(missingAnswer('plaza', 'plaza', 'error_app')).toBe('');
  });

  it('agrees with the send button: a hint always means that the button is off', () => {
    const answers: [string | undefined, string | undefined, string][] = [
      [undefined, undefined, ''],
      ['banesco', undefined, ''],
      ['banesco', 'plaza', ''],
      ['banesco', 'plaza', 'no_sale']
    ];
    for (const [origin, destination, type] of answers) {
      expect(missingAnswer(origin, destination, type) === '').toBe(
        canSend(origin, destination, type, 'idle')
      );
    }
    expect(Object.values(REPORT_HINTS)).toHaveLength(3);
  });
});

describe('reportSummary', () => {
  it('repeats the pair and the problem, with the names that the person saw', () => {
    expect(reportSummary('banesco', 'mercantil', 'no_sale')).toBe(
      'Banesco → Mercantil · El pago no sale'
    );
    expect(reportSummary('plaza', 'venezuela', 'punto_de_venta')).toBe(
      'Banco Plaza → Banco de Venezuela · El punto de venta falla'
    );
  });

  it('keeps a bank that pays itself', () => {
    expect(reportSummary('plaza', 'plaza', 'error_app')).toBe(
      'Banco Plaza → Banco Plaza · La app da error'
    );
  });

  it('says nothing until the three answers are chosen', () => {
    expect(reportSummary(undefined, 'mercantil', 'no_sale')).toBe('');
    expect(reportSummary('banesco', '', 'no_sale')).toBe('');
    expect(reportSummary('banesco', 'mercantil', '')).toBe('');
    // A type that the list does not know gives nothing, not "undefined".
    expect(reportSummary('banesco', 'mercantil', 'robo')).toBe('');
  });
});

describe('previewEnd', () => {
  it('shows the code and the name of a chosen bank', () => {
    expect(previewEnd('banesco', 'Origen')).toEqual({ code: 'BAN', name: 'Banesco', empty: false });
    expect(previewEnd('venezuela', 'Destino')).toEqual({
      code: 'BDV',
      name: 'Banco de Venezuela',
      empty: false
    });
  });

  it('shows a question mark and the name of the question while no bank is chosen', () => {
    expect(previewEnd(undefined, 'Origen')).toEqual({ code: '?', name: 'Origen', empty: true });
    expect(previewEnd('', 'Destino')).toEqual({ code: '?', name: 'Destino', empty: true });
  });
});

describe('pairReady', () => {
  it('is true when both banks are chosen, also the same bank twice', () => {
    expect(pairReady('banesco', 'mercantil')).toBe(true);
    expect(pairReady('plaza', 'plaza')).toBe(true);
  });

  it('is false while a bank is missing', () => {
    expect(pairReady(undefined, 'mercantil')).toBe(false);
    expect(pairReady('banesco', '')).toBe(false);
    expect(pairReady(undefined, undefined)).toBe(false);
  });
});

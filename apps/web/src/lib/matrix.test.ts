import { describe, expect, it } from 'vitest';
import { buildMatrix } from './matrix.js';
import { fullStatus } from './status-fixture.js';
import { buildStatusView } from './status.js';

const view = buildStatusView(
  fullStatus({ 'banesco-mercantil': ['muchos_reportes', 12], 'plaza-bnc': ['normal', 1] })
);

describe('buildMatrix', () => {
  it('puts the origins in rows and the destinations in columns, in the order of the bank list', () => {
    const matrix = buildMatrix(view.all);

    expect(matrix.banks.map((bank) => bank.code)).toEqual([
      'BDV',
      'BAN',
      'MER',
      'PRO',
      'BNC',
      'AMI',
      'BDT',
      'CAR',
      'EXT',
      'PLA'
    ]);
    expect(matrix.banks[1]).toEqual({ id: 'banesco', code: 'BAN', name: 'Banesco' });
    expect(matrix.rows.map((row) => row.bank.id)).toEqual(matrix.banks.map((bank) => bank.id));
    for (const row of matrix.rows) expect(row.cells).toHaveLength(10);
    expect(matrix.rows[1].cells[2]).toEqual({
      kind: 'pair',
      key: 'banesco-mercantil',
      reports: 12,
      level: 'muchos_reportes',
      label: 'Banesco → Mercantil: 12 reportes, Muchos reportes'
    });
  });

  it('writes the count and the level of each cell as text, in the singular too', () => {
    const matrix = buildMatrix(view.all);

    expect(matrix.rows[9].cells[4]).toMatchObject({
      reports: 1,
      level: 'normal',
      label: 'Banco Plaza → Banco Nacional de Crédito: 1 reporte, Normal'
    });
    expect(matrix.rows[0].cells[1]).toMatchObject({
      reports: 0,
      label: 'Banco de Venezuela → Banesco: 0 reportes, Normal'
    });
  });

  it('leaves the diagonal empty: a bank does not pay itself through the clearing house', () => {
    const matrix = buildMatrix(view.all);

    matrix.rows.forEach((row, index) => {
      expect(row.cells[index]).toEqual({
        kind: 'empty',
        key: `${row.bank.id}-${row.bank.id}`,
        label: 'Mismo banco'
      });
    });
  });

  it('marks a pair that the API did not send as without data', () => {
    const matrix = buildMatrix(view.all.filter((pair) => pair.key !== 'banesco-mercantil'));

    expect(matrix.rows[1].cells[2]).toEqual({
      kind: 'empty',
      key: 'banesco-mercantil',
      label: 'Banesco → Mercantil: sin datos'
    });
  });
});

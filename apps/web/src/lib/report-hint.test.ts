import { describe, expect, it } from 'vitest';
import { canSend } from './report.js';
import { missingAnswer, REPORT_HINTS } from './report-hint.js';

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

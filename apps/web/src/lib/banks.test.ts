import { describe, expect, it } from 'vitest';
import { BANK_CODES, BANKS, parseBankId } from './banks.js';

describe('BANK_CODES', () => {
  it('gives each bank of the list the short code of the sketch', () => {
    expect(BANK_CODES).toEqual({
      venezuela: 'BDV',
      banesco: 'BAN',
      mercantil: 'MER',
      provincial: 'PRO',
      bnc: 'BNC',
      bancamiga: 'AMI',
      bdt: 'BDT',
      bancaribe: 'CAR',
      exterior: 'EXT',
      plaza: 'PLA'
    });
    expect(Object.keys(BANK_CODES)).toEqual(Object.keys(BANKS));
  });
});

describe('parseBankId', () => {
  it('accepts the id of a bank in the list', () => {
    expect(parseBankId('mercantil')).toBe('mercantil');
  });

  it('ignores a missing, empty or unknown id, such as a shared link with a typo', () => {
    expect(parseBankId(null)).toBeUndefined();
    expect(parseBankId('')).toBeUndefined();
    expect(parseBankId('mercantill')).toBeUndefined();
    expect(parseBankId('Mercantil')).toBeUndefined();
    // Names that every object inherits are not banks.
    expect(parseBankId('toString')).toBeUndefined();
    expect(parseBankId('__proto__')).toBeUndefined();
  });
});

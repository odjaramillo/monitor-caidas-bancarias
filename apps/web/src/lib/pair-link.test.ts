import { describe, expect, it } from 'vitest';
import { prefillOf, reportLink } from './pair-link.js';

describe('reportLink', () => {
  it('links to the report form with the origin and the destination chosen', () => {
    expect(reportLink('banesco', 'mercantil')).toBe('/reportar?de=banesco&a=mercantil');
  });
});

describe('prefillOf', () => {
  it('reads the two banks of a link from the status screen', () => {
    const link = new URL(reportLink('bancamiga', 'plaza'), 'http://localhost');

    expect(prefillOf(link.searchParams)).toEqual({ origin: 'bancamiga', destination: 'plaza' });
  });

  it('accepts the same bank twice: the API counts a bank paying itself', () => {
    expect(prefillOf(new URLSearchParams('de=plaza&a=plaza'))).toEqual({
      origin: 'plaza',
      destination: 'plaza'
    });
  });

  it('ignores each unknown or missing bank, such as a link with a typo', () => {
    expect(prefillOf(new URLSearchParams('de=nope&a=plaza'))).toEqual({
      origin: undefined,
      destination: 'plaza'
    });
    expect(prefillOf(new URLSearchParams('de=banesco'))).toEqual({
      origin: 'banesco',
      destination: undefined
    });
    expect(prefillOf(new URLSearchParams(''))).toEqual({
      origin: undefined,
      destination: undefined
    });
  });
});

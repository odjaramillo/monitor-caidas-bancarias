import { afterEach, describe, expect, it, vi } from 'vitest';
import { MY_BANK_KEY, readMyBank, saveMyBank } from './my-bank.js';

function fakeStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(MY_BANK_KEY, initial);
  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void data.set(key, value))
  };
}

const broken = {
  getItem: () => {
    throw new Error('denied');
  },
  setItem: () => {
    throw new Error('denied');
  }
};

afterEach(() => vi.unstubAllGlobals());

describe('my bank', () => {
  it('remembers the bank under mcb-my-bank, and reads it back', () => {
    const storage = fakeStorage();

    saveMyBank('mercantil', storage);

    expect(MY_BANK_KEY).toBe('mcb-my-bank');
    expect(storage.setItem).toHaveBeenCalledWith('mcb-my-bank', 'mercantil');
    expect(readMyBank(storage)).toBe('mercantil');
  });

  it('reads nothing when no bank is saved, or the saved value is not a bank of the list', () => {
    expect(readMyBank(fakeStorage())).toBeUndefined();
    expect(readMyBank(fakeStorage('nope'))).toBeUndefined();
    expect(readMyBank(fakeStorage('toString'))).toBeUndefined();
  });

  it('never throws when the storage is denied: it forgets the bank', () => {
    expect(() => saveMyBank('banesco', broken)).not.toThrow();
    expect(readMyBank(broken)).toBeUndefined();
  });

  it('uses localStorage of the browser when no storage is given', () => {
    const storage = fakeStorage('plaza');
    vi.stubGlobal('localStorage', storage);

    expect(readMyBank()).toBe('plaza');
    saveMyBank('bnc');
    expect(storage.setItem).toHaveBeenCalledWith('mcb-my-bank', 'bnc');
  });

  it('forgets the bank when the browser has no localStorage (server rendering)', () => {
    vi.stubGlobal('localStorage', undefined);

    expect(readMyBank()).toBeUndefined();
    expect(() => saveMyBank('plaza')).not.toThrow();
  });
});

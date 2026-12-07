import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_ID_KEY, getDeviceId } from './device.js';

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAVED = '3f1c2b7e-9a4d-4e0b-8c55-1d2e3f4a5b6c';

function fakeStorage(initial?: string) {
  const data = new Map<string, string>();
  if (initial !== undefined) data.set(DEVICE_ID_KEY, initial);
  return {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => void data.set(key, value))
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('getDeviceId', () => {
  it('creates a UUID v4 and stores it under mcb-device-id', () => {
    const storage = fakeStorage();

    const id = getDeviceId(storage);

    expect(id).toMatch(UUID_V4);
    expect(storage.setItem).toHaveBeenCalledWith('mcb-device-id', id);
  });

  it('returns the same id on the next calls', () => {
    const storage = fakeStorage();

    const first = getDeviceId(storage);

    expect(getDeviceId(storage)).toBe(first);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
  });

  it('reuses a stored UUID v4 without writing', () => {
    const storage = fakeStorage(SAVED);

    expect(getDeviceId(storage)).toBe(SAVED);
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it.each(['not-a-uuid', '', '3f1c2b7e-9a4d-1e0b-8c55-1d2e3f4a5b6c'])(
    'replaces the stored value %j that is not a UUID v4',
    (bad) => {
      const storage = fakeStorage(bad);

      const id = getDeviceId(storage);

      expect(id).toMatch(UUID_V4);
      expect(storage.setItem).toHaveBeenCalledWith('mcb-device-id', id);
      expect(getDeviceId(storage)).toBe(id);
    }
  );

  it('keeps one id in memory when the storage throws, and never throws', () => {
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      }
    };

    const first = getDeviceId(broken);

    expect(first).toMatch(UUID_V4);
    expect(getDeviceId(broken)).toBe(first);
  });

  it('uses localStorage of the browser when no storage is given', () => {
    const storage = fakeStorage(SAVED);
    vi.stubGlobal('localStorage', storage);

    expect(getDeviceId()).toBe(SAVED);
  });

  it('keeps one id in memory when the browser has no localStorage (server rendering)', () => {
    vi.stubGlobal('localStorage', undefined);

    expect(getDeviceId()).toMatch(UUID_V4);
    expect(getDeviceId()).toBe(getDeviceId());
  });

  it('keeps one id in memory when reading localStorage throws (private mode)', () => {
    vi.stubGlobal('localStorage', undefined);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('denied', 'SecurityError');
      }
    });

    expect(getDeviceId()).toMatch(UUID_V4);
    expect(getDeviceId()).toBe(getDeviceId());
  });

  it.each([
    ['crypto exists without randomUUID', {}],
    ['crypto does not exist', undefined]
  ])('still returns a valid UUID v4 when %s', (_case, crypto) => {
    vi.stubGlobal('crypto', crypto);
    const storage = fakeStorage();

    const id = getDeviceId(storage);

    expect(id).toMatch(UUID_V4);
    expect(storage.setItem).toHaveBeenCalledWith('mcb-device-id', id);
  });
});

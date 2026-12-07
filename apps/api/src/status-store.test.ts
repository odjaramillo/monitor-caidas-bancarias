import { describe, expect, it } from 'vitest';
import type { Status } from './levels.js';
import { createMemoryStatusStore } from './status-store.js';

const status: Status = { updatedAt: '2026-10-28T14:05:30.000Z', windowMinutes: 15, pairs: [] };

describe('createMemoryStatusStore', () => {
  it('has no status before the first set', async () => {
    expect(await createMemoryStatusStore().get()).toBeUndefined();
  });

  it('returns the last status that was set', async () => {
    const store = createMemoryStatusStore();
    const newer: Status = { ...status, updatedAt: '2026-10-28T14:06:00.000Z' };

    await store.set(status);
    await store.set(newer);

    expect(await store.get()).toBe(newer);
  });

  it('keeps one status per store', async () => {
    const first = createMemoryStatusStore();
    const second = createMemoryStatusStore();

    await first.set(status);

    expect(await second.get()).toBeUndefined();
  });
});

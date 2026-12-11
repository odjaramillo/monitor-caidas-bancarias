import { get } from 'svelte/store';
import { describe, expect, it, vi } from 'vitest';
import { createSheet } from './sheet.js';

describe('createSheet', () => {
  it('starts closed', () => {
    expect(get(createSheet())).toBe(false);
  });

  it('opens and closes, and tells whoever listens', () => {
    const sheet = createSheet();
    const seen = vi.fn();
    const stop = sheet.subscribe(seen);

    sheet.open();
    sheet.close();
    stop();

    expect(seen.mock.calls.map(([open]) => open)).toEqual([false, true, false]);
  });

  it('keeps one state for each sheet, so two sheets never open together by mistake', () => {
    const first = createSheet();
    const second = createSheet();

    first.open();

    expect(get(first)).toBe(true);
    expect(get(second)).toBe(false);
  });
});

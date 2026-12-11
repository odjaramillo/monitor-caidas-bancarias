import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClock, isStale, STALE_AFTER_MS, updatedAgo } from './freshness.js';

const at = Date.parse('2026-10-28T14:05:30.000Z');

describe('isStale', () => {
  it('waits 3 minutes before it calls the status old', () => {
    expect(STALE_AFTER_MS).toBe(180_000);
    expect(isStale(at, at)).toBe(false);
    expect(isStale(at, at + 180_000)).toBe(false);
  });

  it('calls the status old after 3 minutes', () => {
    expect(isStale(at, at + 180_001)).toBe(true);
    expect(isStale(at, at + 3_600_000)).toBe(true);
  });
});

describe('updatedAgo', () => {
  it('says "unos segundos" under 10 seconds, also when the device clock is behind', () => {
    expect(updatedAgo(at, at)).toBe('hace unos segundos');
    expect(updatedAgo(at, at + 9_999)).toBe('hace unos segundos');
    expect(updatedAgo(at, at - 5_000)).toBe('hace unos segundos');
  });

  it('counts whole seconds under one minute', () => {
    expect(updatedAgo(at, at + 10_000)).toBe('hace 10 s');
    expect(updatedAgo(at, at + 59_999)).toBe('hace 59 s');
  });

  it('counts whole minutes under one hour', () => {
    expect(updatedAgo(at, at + 60_000)).toBe('hace 1 min');
    expect(updatedAgo(at, at + 3_599_999)).toBe('hace 59 min');
  });

  it('counts whole hours from one hour', () => {
    expect(updatedAgo(at, at + 3_600_000)).toBe('hace 1 h');
    expect(updatedAgo(at, at + 26 * 3_600_000)).toBe('hace 26 h');
  });
});

describe('createClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the time when the page subscribes, and the new time every second', () => {
    const clock = createClock();
    vi.setSystemTime(at + 5_000);
    let now = 0;
    const stop = clock.subscribe((value) => (now = value));

    expect(now).toBe(at + 5_000);
    vi.advanceTimersByTime(1_000);
    expect(now).toBe(at + 6_000);
    expect(get(clock)).toBe(at + 6_000);
    stop();
  });

  it('stops its timer when the page leaves', () => {
    const stop = createClock().subscribe(() => {});
    expect(vi.getTimerCount()).toBe(1);

    stop();

    expect(vi.getTimerCount()).toBe(0);
  });
});

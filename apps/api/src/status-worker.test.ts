import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Status } from './levels.js';
import { createMemoryStatusStore, type StatusStore } from './status-store.js';
import { createStatusWorker, type WorkerLog } from './status-worker.js';

const NOW = new Date('2026-10-28T14:05:30.000Z');

// The status carries the time it was read at, so a test sees which pass produced it.
function statusAt(now: Date): Status {
  return { updatedAt: now.toISOString(), windowMinutes: 15, pairs: [] };
}

function fakeReadStatus() {
  return vi.fn(async (now: Date) => statusAt(now));
}

function silentLog() {
  return { error: vi.fn<WorkerLog['error']>() };
}

// Each test starts with an empty store, as the server does at boot.
let store: StatusStore;
beforeEach(() => {
  store = createMemoryStatusStore();
  vi.useFakeTimers({ now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
});

describe('createStatusWorker', () => {
  it('has no status before the first pass', async () => {
    const readStatus = fakeReadStatus();
    createStatusWorker({ readStatus, intervalMs: 1000, log: silentLog(), store });

    expect(await store.get()).toBeUndefined();
    expect(readStatus).not.toHaveBeenCalled();
  });

  it('saves what readStatus returns, read at the current time', async () => {
    const readStatus = fakeReadStatus();
    const worker = createStatusWorker({ readStatus, intervalMs: 1000, log: silentLog(), store });

    await worker.runOnce();

    expect(readStatus).toHaveBeenCalledTimes(1);
    expect(readStatus).toHaveBeenCalledWith(NOW);
    expect(await store.get()).toEqual(statusAt(NOW));
  });

  it('runs a pass at start and then once per interval', async () => {
    const readStatus = fakeReadStatus();
    const worker = createStatusWorker({ readStatus, intervalMs: 1000, log: silentLog(), store });

    worker.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(readStatus).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(readStatus).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1000);
    expect(readStatus).toHaveBeenCalledTimes(3);

    await worker.stop();
  });

  it('logs a failed pass, keeps the last status and keeps the interval running', async () => {
    const readStatus = fakeReadStatus();
    const log = silentLog();
    const worker = createStatusWorker({ readStatus, intervalMs: 1000, log, store });
    await worker.runOnce();
    const before = await store.get();

    readStatus.mockRejectedValueOnce(new Error('connection refused'));
    vi.setSystemTime(new Date(NOW.getTime() + 1000));
    await worker.runOnce();

    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'status pass failed'
    );
    expect(await store.get()).toBe(before);

    readStatus.mockRejectedValue(new Error('still down'));
    worker.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(readStatus).toHaveBeenCalledTimes(4);
    expect(await store.get()).toBe(before);

    readStatus.mockImplementation(async (now: Date) => statusAt(now));
    await vi.advanceTimersByTimeAsync(1000);
    expect((await store.get())?.updatedAt).toBe(new Date(NOW.getTime() + 3000).toISOString());
    await worker.stop();
  });

  it('logs a failed save, keeps the last status and does not throw', async () => {
    const log = silentLog();
    const worker = createStatusWorker({
      readStatus: fakeReadStatus(),
      intervalMs: 1000,
      log,
      store
    });
    await worker.runOnce();
    const before = await store.get();

    vi.spyOn(store, 'set').mockRejectedValueOnce(new Error('store unavailable'));
    vi.setSystemTime(new Date(NOW.getTime() + 1000));
    await expect(worker.runOnce()).resolves.toBeUndefined();

    expect(log.error).toHaveBeenCalledWith(
      expect.objectContaining({ err: expect.any(Error) }),
      'status pass failed'
    );
    expect(await store.get()).toBe(before);
  });

  it('does not start a pass while the previous one is still running', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const readStatus = vi.fn(async (now: Date) => {
      await gate;
      return statusAt(now);
    });
    const worker = createStatusWorker({ readStatus, intervalMs: 1000, log: silentLog(), store });

    worker.start();
    await vi.advanceTimersByTimeAsync(3500);
    expect(readStatus).toHaveBeenCalledTimes(1);

    release();
    await worker.stop();
  });

  it('stops the interval and waits for a pass in flight', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const readStatus = vi.fn(async (now: Date) => {
      await gate;
      return statusAt(now);
    });
    const worker = createStatusWorker({ readStatus, intervalMs: 1000, log: silentLog(), store });
    worker.start();
    await vi.advanceTimersByTimeAsync(0);

    let stopped = false;
    const stopping = worker.stop().then(() => (stopped = true));
    await vi.advanceTimersByTimeAsync(5000);
    expect(stopped).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    release();
    await stopping;
    expect(await store.get()).toEqual(statusAt(NOW));
    expect(readStatus).toHaveBeenCalledTimes(1);
  });

  it('ignores a second start', async () => {
    const readStatus = fakeReadStatus();
    const worker = createStatusWorker({ readStatus, intervalMs: 1000, log: silentLog(), store });

    worker.start();
    worker.start();
    await vi.advanceTimersByTimeAsync(0);

    expect(readStatus).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    await worker.stop();
  });
});

describe('createStatusWorker onPass', () => {
  it('reports ok after a pass that saved a status', async () => {
    const onPass = vi.fn();
    const worker = createStatusWorker({
      readStatus: fakeReadStatus(),
      intervalMs: 1000,
      log: silentLog(),
      store,
      onPass
    });

    await worker.runOnce();

    expect(onPass).toHaveBeenCalledExactlyOnceWith('ok');
  });

  it('reports error after a pass that failed, and keeps the last status', async () => {
    const onPass = vi.fn();
    const readStatus = vi
      .fn<(now: Date) => Promise<Status>>()
      .mockResolvedValueOnce(statusAt(NOW))
      .mockRejectedValueOnce(new Error('database down'));
    const worker = createStatusWorker({
      readStatus,
      intervalMs: 1000,
      log: silentLog(),
      store,
      onPass
    });

    await worker.runOnce();
    await worker.runOnce();

    expect(onPass.mock.calls).toEqual([['ok'], ['error']]);
    expect(await store.get()).toEqual(statusAt(NOW));
  });

  it('reports one result per pass, not per skipped tick', async () => {
    const onPass = vi.fn();
    let release: () => void = () => {};
    const readStatus = vi.fn(
      (now: Date) => new Promise<Status>((resolve) => (release = () => resolve(statusAt(now))))
    );
    const worker = createStatusWorker({
      readStatus,
      intervalMs: 1000,
      log: silentLog(),
      store,
      onPass
    });

    const first = worker.runOnce();
    const second = worker.runOnce();
    release();
    await Promise.all([first, second]);

    expect(onPass).toHaveBeenCalledOnce();
  });
});

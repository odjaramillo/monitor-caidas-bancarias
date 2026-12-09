import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRedisClient, connectInBackground, REDIS_TIMEOUT_MS, withTimeout } from './redis.js';

describe('createRedisClient', () => {
  it('fails a command at once and logs the error while Redis is down', async () => {
    // Nothing listens on port 1, so every connection attempt is refused.
    const log = { error: vi.fn() };
    const client = createRedisClient('redis://127.0.0.1:1', log);
    client.connect().catch(() => undefined);

    await expect(client.get('x')).rejects.toThrow();

    await vi.waitFor(() => {
      expect(log.error).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.anything() }),
        'redis connection failed'
      );
    });
    await expect(client.close()).resolves.toBeUndefined();
  });
});

describe('connectInBackground', () => {
  it('logs a connection that rejects instead of leaving the rejection unhandled', async () => {
    const log = { error: vi.fn() };
    const failure = new Error('login rejected');

    connectInBackground({ connect: () => Promise.reject(failure) } as never, log);

    await vi.waitFor(() =>
      expect(log.error).toHaveBeenCalledWith({ err: failure }, 'redis connect failed')
    );
  });

  it('logs nothing when the connection succeeds', async () => {
    const log = { error: vi.fn() };
    const connect = vi.fn(() => Promise.resolve());

    connectInBackground({ connect } as never, log);
    await Promise.resolve();

    expect(connect).toHaveBeenCalledOnce();
    expect(log.error).not.toHaveBeenCalled();
  });
});

describe('withTimeout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits at most 500 ms by default', () => {
    expect(REDIS_TIMEOUT_MS).toBe(500);
  });

  it('rejects when the call does not answer in time, and leaves no timer', async () => {
    vi.useFakeTimers();

    const call = withTimeout(() => new Promise(() => undefined), 50);
    const checked = expect(call).rejects.toThrow('Redis timed out after 50 ms');
    await vi.advanceTimersByTimeAsync(50);

    await checked;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('returns the answer and leaves no timer when the call answers at once', async () => {
    vi.useFakeTimers();

    expect(await withTimeout(() => Promise.resolve('ok'), 50)).toBe('ok');
    expect(vi.getTimerCount()).toBe(0);
  });
});

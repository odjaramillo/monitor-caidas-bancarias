import { describe, expect, it, vi } from 'vitest';
import { createRedisClient, connectInBackground } from './redis.js';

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

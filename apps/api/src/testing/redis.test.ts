import { describe, expect, it } from 'vitest';
import { testRedisUrl } from './redis.js';

const COMPOSE_URL = 'redis://localhost:6379';

describe('testRedisUrl', () => {
  it('uses the compose.yaml Redis when REDIS_URL is not set', () => {
    expect(testRedisUrl({})).toBe(COMPOSE_URL);
  });

  it('uses a local REDIS_URL, like the service container in CI', () => {
    const url = 'redis://127.0.0.1:56379';
    expect(testRedisUrl({ REDIS_URL: url })).toBe(url);
  });

  it('refuses a remote Redis without printing it', () => {
    const env = { REDIS_URL: 'rediss://default:secret@x.upstash.io:6379' };

    expect(() => testRedisUrl(env)).toThrow(/only run against a local Redis/);
    expect(() => testRedisUrl(env)).not.toThrow(/secret/);
  });
});

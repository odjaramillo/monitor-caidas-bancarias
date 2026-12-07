import { isLocalDatabaseUrl } from '../database-url.js';

const COMPOSE_REDIS_URL = 'redis://localhost:6379';

// The tests write keys to Redis, so a REDIS_URL exported for Upstash must not reach them.
// The error never prints the URL, because it can carry the password.
export function testRedisUrl(env: NodeJS.ProcessEnv): string {
  const redisUrl = env.REDIS_URL ?? COMPOSE_REDIS_URL;
  if (!isLocalDatabaseUrl(redisUrl)) {
    throw new Error(
      'The tests only run against a local Redis. Unset REDIS_URL to use the one in ' +
        'compose.yaml, or point it at localhost.'
    );
  }
  return redisUrl;
}

// Tests run against a real Redis: the one in compose.yaml locally, a service container in CI.
export const TEST_REDIS_URL = testRedisUrl(process.env);

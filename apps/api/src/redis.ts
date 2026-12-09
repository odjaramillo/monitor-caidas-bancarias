import { createClient } from 'redis';

// The client only needs error(), so tests pass a spy and the server passes app.log.
export interface RedisLog {
  error(obj: object, msg: string): void;
}

const CONNECT_TIMEOUT_MS = 5_000;
const MAX_RECONNECT_DELAY_MS = 5_000;

// createRedisClient builds the client but does not connect: the caller calls connect().
// While Redis is down, a command fails at once. The offline queue would hold it until Redis
// returns, and a request would wait for that. The client reconnects in the background.
export function createRedisClient(url: string, log: RedisLog) {
  const client = createClient({
    url,
    disableOfflineQueue: true,
    socket: {
      connectTimeout: CONNECT_TIMEOUT_MS,
      reconnectStrategy: (retries) => Math.min(retries * 200, MAX_RECONNECT_DELAY_MS)
    }
  });
  // Without a listener, an error event of the client would stop the process.
  client.on('error', (err) => log.error({ err }, 'redis connection failed'));
  return client;
}

export type RedisClient = ReturnType<typeof createRedisClient>;

// connectInBackground starts the connection and does not wait for it. A Redis that is down never
// stops the start: the client reconnects, and a command fails at once until it does. If connect()
// ever rejects, the error goes to the log, because an unhandled rejection stops the process.
export function connectInBackground(client: Pick<RedisClient, 'connect'>, log: RedisLog): void {
  client.connect().catch((err) => log.error({ err }, 'redis connect failed'));
}

// A Redis socket can stay connected and stop answering. A call to Redis never waits longer.
export const REDIS_TIMEOUT_MS = 500;

// withTimeout races the call against a timer. The timer always ends, so no timer outlives the call.
// The rate limiter of #30 uses it, so a Redis that stops answering never holds a request.
export async function withTimeout<T>(call: () => Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Redis timed out after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([call(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

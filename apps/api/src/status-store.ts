import type { Status } from './levels.js';

// Where the last computed status lives. The methods are async so a store backed by the network, like
// the Redis cache of #37, replaces the in-memory one without changing the worker or the routes.
export interface StatusStore {
  // The last status that was saved, or undefined before the first pass finishes.
  get(): Promise<Status | undefined>;
  set(status: Status): Promise<void>;
}

// The process keeps the snapshot in a variable. It is the only store until Redis arrives.
export function createMemoryStatusStore(): StatusStore {
  let current: Status | undefined;
  return {
    get: () => Promise.resolve(current),
    set: (status) => {
      current = status;
      return Promise.resolve();
    }
  };
}

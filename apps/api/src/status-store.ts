import type { Status } from './levels.js';

// Where the last computed status lives. The methods are async so a store backed by the network can
// replace the in-memory one without changing the worker or the routes. The Redis store of #37 was
// removed: each instance computes its own status, and the Vercel CDN caches GET /status.
export interface StatusStore {
  // The last status that was saved, or undefined before the first pass finishes.
  get(): Promise<Status | undefined>;
  set(status: Status): Promise<void>;
}

// The process keeps the snapshot in a variable.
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

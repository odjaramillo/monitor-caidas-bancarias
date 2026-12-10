import { readable, type Readable } from 'svelte/store';

// The worker counts every 30 seconds, so a fresh status is up to about 50 seconds old (D26).
// After 3 minutes the worker missed at least three passes, so the screen says the status is old.
export const STALE_AFTER_MS = 3 * 60_000;

export function isStale(updatedAtMs: number, nowMs: number): boolean {
  return nowMs - updatedAtMs > STALE_AFTER_MS;
}

// The age of the status for the top bar, such as "hace 20 s".
// A device clock that is behind the server gives a negative age: it reads as "unos segundos".
export function updatedAgo(updatedAtMs: number, nowMs: number): string {
  const seconds = Math.floor((nowMs - updatedAtMs) / 1000);
  if (seconds < 10) return 'hace unos segundos';
  if (seconds < 60) return `hace ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  return `hace ${Math.floor(minutes / 60)} h`;
}

// The current time, again every second while a page shows it.
export function createClock(everyMs = 1000): Readable<number> {
  return readable(Date.now(), (set) => {
    set(Date.now());
    const timer = setInterval(() => set(Date.now()), everyMs);
    return () => clearInterval(timer);
  });
}

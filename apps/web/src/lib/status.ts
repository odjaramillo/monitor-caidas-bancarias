import { get, writable, type Readable } from 'svelte/store';
import { bankName, LEVEL_LABELS, type Level } from './banks.js';

// GET /status, as docs/api.md defines it.
export interface StatusPair {
  origin: string;
  destination: string;
  level: Level;
  reports: number;
  message: string;
}

export interface StatusResponse {
  updatedAt: string;
  windowMinutes: number;
  pairs: StatusPair[];
}

// What the status screen shows, already in the order of the sketch (docs/bocetos).
export interface PairView {
  key: string;
  origin: string;
  destination: string;
  route: string;
  reports: number;
  level: Level;
  levelLabel: string;
  message: string;
}

export interface StatusView {
  alerts: PairView[];
  normalCount: number;
  normalSummary: string;
  all: PairView[];
  // The time of the count in Venezuela, such as "10:05".
  updatedAt: string;
  // The same instant in milliseconds, to tell how old the status is.
  updatedAtMs: number;
  windowMinutes: number;
}

export type StatusPageData =
  | { state: 'loading' }
  | { state: 'computing' }
  | { state: 'error' }
  | { state: 'ok'; view: StatusView };

export const MESSAGES = {
  loading: 'Cargando estado…',
  computing: 'Estamos calculando el estado. Intenta de nuevo en unos segundos.',
  // The same text for a network failure, a timeout, an HTTP error and a CORS block.
  error: 'No pudimos cargar el estado. Intenta de nuevo.',
  empty: 'Todavía no hay pares de bancos para mostrar.',
  noAlerts: 'Ningún par de bancos tiene reportes ahora.',
  // S5: the worker missed at least two counts, or the device cannot reach the API.
  stale: 'Estos datos pueden estar desactualizados.'
};

// The screen asks for the status again after this time, while the tab is visible (S5).
export const REFRESH_MS = 30_000;

// Render can take tens of seconds to wake a sleeping API.
// After this time the screen stops waiting and offers to try again (R7).
const TIMEOUT_MS = 8000;

const DEFAULT_API_URL = 'http://localhost:3000';

// Red cards go before yellow ones. Inside a level, the API order (most reports first) stays.
const SEVERITY: Record<Level, number> = { muchos_reportes: 0, posibles_problemas: 1, normal: 2 };

// Sorts the most severe pairs first. Array sort is stable, so the API order stays inside a level.
export function bySeverity(a: PairView, b: PairView): number {
  return SEVERITY[a.level] - SEVERITY[b.level];
}

// The API sends UTC. People read the time of Venezuela.
const timeFormat = new Intl.DateTimeFormat('es-VE', {
  timeZone: 'America/Caracas',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

export function apiBaseUrl(value: string | undefined): string {
  return (value || DEFAULT_API_URL).replace(/\/+$/, '');
}

// Where the screen asks for the status. On Vercel, PUBLIC_STATUS_URL is /api/status: a rewrite on
// the same origin that the CDN caches (apps/web/vercel.json). Without it, the screen asks the API.
export function statusUrl(apiUrl: string, override: string | undefined): string {
  return override || `${apiUrl}/status`;
}

function toView(pair: StatusPair): PairView {
  return {
    key: `${pair.origin}-${pair.destination}`,
    origin: pair.origin,
    destination: pair.destination,
    route: `${bankName(pair.origin)} → ${bankName(pair.destination)}`,
    reports: pair.reports,
    level: pair.level,
    levelLabel: LEVEL_LABELS[pair.level],
    message: pair.message
  };
}

// The text of the single green card. It counts pairs and never says a bank is down (R4).
function normalSummary(normalCount: number, hasAlerts: boolean): string {
  if (normalCount === 0) return '';
  if (!hasAlerts && normalCount === 1) return 'El único par está en nivel normal';
  if (!hasAlerts) return `Los ${normalCount} pares están en nivel normal`;
  if (normalCount === 1) return 'El otro par está en nivel normal';
  return `Los otros ${normalCount} pares están en nivel normal`;
}

export function buildStatusView(status: StatusResponse): StatusView {
  const all = status.pairs.map(toView);
  const alerts = all.filter((pair) => pair.level !== 'normal').sort(bySeverity);
  const normalCount = all.length - alerts.length;

  return {
    alerts,
    normalCount,
    normalSummary: normalSummary(normalCount, alerts.length > 0),
    all,
    updatedAt: timeFormat.format(new Date(status.updatedAt)),
    updatedAtMs: Date.parse(status.updatedAt),
    windowMinutes: status.windowMinutes
  };
}

// Never throws: the screen always gets something to show, even when the API is down.
export async function loadStatus(
  fetchFn: typeof fetch,
  url: string,
  signal: AbortSignal = AbortSignal.timeout(TIMEOUT_MS)
): Promise<StatusPageData> {
  try {
    const response = await fetchFn(url, { signal });
    // 503 only happens right after the API starts, before the first count (docs/api.md).
    if (response.status === 503) return { state: 'computing' };
    if (!response.ok) return { state: 'error' };
    const status: StatusResponse = await response.json();
    return { state: 'ok', view: buildStatusView(status) };
  } catch {
    return { state: 'error' };
  }
}

export interface StatusScreen extends Readable<StatusPageData> {
  refresh(): Promise<void>;
}

// The part of the document that tells whether the tab is visible.
export interface PageVisibility {
  readonly hidden: boolean;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

// Calls refresh every REFRESH_MS while the tab is visible. A hidden tab asks nothing.
// When the tab shows again, it asks at once. Returns the function that stops it.
function autoRefresh(refresh: () => unknown, page: PageVisibility | undefined): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const pause = () => {
    clearInterval(timer);
    timer = undefined;
  };
  const resume = () => (timer ??= setInterval(refresh, REFRESH_MS));
  const onVisibilityChange = () => {
    if (page?.hidden) return pause();
    refresh();
    resume();
  };
  if (!page?.hidden) resume();
  page?.addEventListener('visibilitychange', onVisibilityChange);
  return () => {
    pause();
    page?.removeEventListener('visibilitychange', onVisibilityChange);
  };
}

// The state of the status screen. It starts in the loading state, so the page shows at once.
// The first subscriber (the page) starts the request and the refresh every 30 seconds.
// The retry button calls refresh(). A status on screen stays there while the screen asks again,
// and when asking again fails: then it ages, and the stale notice tells it (S5).
export function createStatusScreen(
  url: string,
  fetchFn: typeof fetch = fetch,
  page: PageVisibility | undefined = globalThis.document
): StatusScreen {
  let pending: Promise<void> | undefined;
  const state = writable<StatusPageData>({ state: 'loading' }, () => {
    refresh();
    return autoRefresh(refresh, page);
  });

  async function ask() {
    if (get(state).state !== 'ok') state.set({ state: 'loading' });
    const next = await loadStatus(fetchFn, url);
    if (next.state === 'ok' || get(state).state !== 'ok') state.set(next);
  }

  // One request at a time: a refresh during a request waits for that request.
  function refresh() {
    pending ??= ask().finally(() => (pending = undefined));
    return pending;
  }

  return { subscribe: state.subscribe, refresh };
}

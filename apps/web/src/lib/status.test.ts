import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildBankView } from './bank-view.js';
import { bankName } from './banks.js';
import { updatedAgo } from './freshness.js';
import { buildMatrix } from './matrix.js';
import { fullStatus } from './status-fixture.js';
import {
  apiBaseUrl,
  buildStatusView,
  createStatusScreen,
  loadStatus,
  MESSAGES,
  REFRESH_MS,
  statusUrl,
  type PageVisibility,
  type StatusPageData,
  type StatusPair,
  type StatusResponse
} from './status.js';

function pair(
  origin: string,
  destination: string,
  level: StatusPair['level'],
  reports: number
): StatusPair {
  return { origin, destination, level, reports, message: `${reports} reportes` };
}

// The example response of GET /status in docs/api.md.
const example: StatusResponse = {
  updatedAt: '2026-10-28T14:05:30.000Z',
  windowMinutes: 15,
  pairs: [
    {
      origin: 'banesco',
      destination: 'mercantil',
      level: 'muchos_reportes',
      reports: 12,
      message:
        '12 personas reportan problemas con pagos de Banesco a Mercantil en los últimos 15 minutos'
    },
    {
      origin: 'venezuela',
      destination: 'banesco',
      level: 'posibles_problemas',
      reports: 1,
      message:
        '1 persona reporta problemas con pagos de Banco de Venezuela a Banesco en los últimos 15 minutos'
    },
    {
      origin: 'mercantil',
      destination: 'provincial',
      level: 'normal',
      reports: 0,
      message: 'Sin reportes en los últimos 15 minutos'
    }
  ]
};

function fakeFetch(response: Response | Error) {
  return vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  }) as unknown as typeof fetch;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('bankName', () => {
  it('uses the name from the contract list', () => {
    expect(bankName('provincial')).toBe('BBVA Provincial');
  });

  it('falls back to the id for a bank this copy does not have yet', () => {
    expect(bankName('nuevo')).toBe('nuevo');
  });
});

describe('apiBaseUrl', () => {
  it('uses PUBLIC_API_URL without a trailing slash', () => {
    expect(apiBaseUrl('https://api.example.com/')).toBe('https://api.example.com');
  });

  it('falls back to the local API when the variable is missing or empty', () => {
    expect(apiBaseUrl(undefined)).toBe('http://localhost:3000');
    expect(apiBaseUrl('')).toBe('http://localhost:3000');
  });
});

describe('buildStatusView', () => {
  it('keeps the pairs with problems as cards and counts the normal ones', () => {
    const view = buildStatusView(example);

    expect(view.alerts.map((p) => p.key)).toEqual(['banesco-mercantil', 'venezuela-banesco']);
    expect(view.alerts[0]).toEqual({
      key: 'banesco-mercantil',
      origin: 'banesco',
      destination: 'mercantil',
      route: 'Banesco → Mercantil',
      reports: 12,
      level: 'muchos_reportes',
      levelLabel: 'Muchos reportes',
      message: example.pairs[0].message
    });
    expect(view.normalCount).toBe(1);
    expect(view.normalSummary).toBe('El otro par está en nivel normal');
    expect(view.all).toHaveLength(3);
  });

  it('puts red cards before yellow ones, and keeps the API order inside a level', () => {
    const view = buildStatusView({
      ...example,
      pairs: [
        pair('bnc', 'plaza', 'posibles_problemas', 9),
        pair('bdt', 'bnc', 'muchos_reportes', 5),
        pair('plaza', 'bdt', 'posibles_problemas', 2),
        pair('bnc', 'bdt', 'muchos_reportes', 3)
      ]
    });

    expect(view.alerts.map((p) => p.key)).toEqual(['bdt-bnc', 'bnc-bdt', 'bnc-plaza', 'plaza-bdt']);
  });

  it('says how many other pairs are normal', () => {
    const view = buildStatusView({
      ...example,
      pairs: [...example.pairs, pair('plaza', 'bnc', 'normal', 0)]
    });

    expect(view.normalSummary).toBe('Los otros 2 pares están en nivel normal');
  });

  it('says that every pair is normal when none has problems', () => {
    const view = buildStatusView({
      ...example,
      pairs: [pair('bnc', 'plaza', 'normal', 0), pair('plaza', 'bnc', 'normal', 1)]
    });

    expect(view.alerts).toEqual([]);
    expect(view.normalSummary).toBe('Los 2 pares están en nivel normal');
  });

  it('uses the singular when the only pair is normal', () => {
    const view = buildStatusView({ ...example, pairs: [pair('bnc', 'plaza', 'normal', 0)] });

    expect(view.normalSummary).toBe('El único par está en nivel normal');
  });

  it('gives no cards and no summary when the API sends no pairs', () => {
    const view = buildStatusView({ ...example, pairs: [] });

    expect(view).toMatchObject({ alerts: [], normalCount: 0, normalSummary: '', all: [] });
  });

  it('shows the update time in Venezuela, not in UTC', () => {
    expect(buildStatusView(example).updatedAt).toBe('10:05');
  });

  it('keeps the update instant and the window, to tell how old the status is', () => {
    const view = buildStatusView(example);

    expect(view.updatedAtMs).toBe(Date.parse(example.updatedAt));
    expect(view.windowMinutes).toBe(15);
  });

  it('never says that a bank is down (R4)', () => {
    const view = buildStatusView(example);
    const full = buildStatusView(
      fullStatus({ 'banesco-mercantil': ['muchos_reportes', 12], 'bnc-plaza': ['normal', 1] })
    );
    const banks = ['banesco', 'mercantil', 'plaza'] as const;
    const groups = banks.flatMap((id) => {
      const bank = buildBankView(full.all, id);
      return [bank.entrada, bank.salida];
    });
    const texts = [
      view.normalSummary,
      ...view.all.flatMap((p) => [p.levelLabel, p.message]),
      ...Object.values(MESSAGES),
      ...groups.flatMap((g) => [g.title, g.caption, g.summary, g.levelLabel]),
      ...buildMatrix(full.all).rows.flatMap((row) => row.cells.map((cell) => cell.label)),
      ...[0, 5_000, 30_000, 600_000, 7_200_000].map((age) => updatedAgo(0, age))
    ];

    for (const text of texts) expect(text).not.toMatch(/caíd/i);
  });
});

describe('statusUrl', () => {
  it('asks the API directly when no status URL is set', () => {
    expect(statusUrl('https://api.example.com', undefined)).toBe('https://api.example.com/status');
  });

  it('uses the status URL when one is set, such as the cached Vercel rewrite', () => {
    expect(statusUrl('https://api.example.com', '/api/status')).toBe('/api/status');
  });
});

describe('loadStatus', () => {
  it('asks GET /status and builds the view', async () => {
    const fetch = fakeFetch(Response.json(example));

    const data = await loadStatus(fetch, 'https://api.example.com/status');

    expect(fetch).toHaveBeenCalledWith('https://api.example.com/status', {
      signal: expect.any(AbortSignal)
    });
    expect(data).toEqual({ state: 'ok', view: buildStatusView(example) });
  });

  it('stops waiting after 8 seconds', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');

    await loadStatus(fakeFetch(Response.json(example)), '');

    expect(timeout).toHaveBeenCalledWith(8000);
  });

  it('shows an error when the wait ends before the API answers', async () => {
    const controller = new AbortController();
    // Like the browser fetch: it rejects only when the signal aborts.
    const fetch = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        })
    ) as unknown as typeof globalThis.fetch;

    const pending = loadStatus(fetch, '', controller.signal);
    controller.abort(new DOMException('The operation timed out.', 'TimeoutError'));

    expect(await pending).toEqual({ state: 'error' });
  });

  it('asks to wait when the status is not computed yet (503)', async () => {
    const data = await loadStatus(fakeFetch(new Response(null, { status: 503 })), '');

    expect(data).toEqual({ state: 'computing' });
  });

  it('shows an error for any other failed answer', async () => {
    const data = await loadStatus(fakeFetch(new Response(null, { status: 500 })), '');

    expect(data).toEqual({ state: 'error' });
  });

  it('shows an error when the network fails', async () => {
    const data = await loadStatus(fakeFetch(new TypeError('Failed to fetch')), '');

    expect(data).toEqual({ state: 'error' });
  });
});

describe('createStatusScreen', () => {
  // Keeps one subscriber, like the page, and returns the last state it saw.
  function watch(screen: ReturnType<typeof createStatusScreen>) {
    let current: StatusPageData | undefined;
    screen.subscribe((state) => (current = state));
    return () => current;
  }

  // A fetch that answers each call with a new status, one minute newer than the one before.
  function statusFetch() {
    let minute = 0;
    return vi.fn(async () => {
      minute += 1;
      const updatedAt = new Date(Date.parse(example.updatedAt) + minute * 60_000).toISOString();
      return Response.json({ ...example, updatedAt });
    }) as unknown as typeof fetch;
  }

  // Stands in for the document: the test hides and shows the tab.
  function fakePage(hidden = false) {
    const target = new EventTarget();
    const page = Object.assign(target, {
      hidden,
      set(value: boolean) {
        page.hidden = value;
        target.dispatchEvent(new Event('visibilitychange'));
      }
    });
    return page satisfies PageVisibility;
  }

  function shownMinute(state: StatusPageData | undefined) {
    return state?.state === 'ok' ? state.view.updatedAt : state?.state;
  }

  it('asks again every 30 seconds while the page is visible', async () => {
    vi.useFakeTimers();
    const fetch = statusFetch();
    const shown = watch(createStatusScreen('', fetch, fakePage()));
    await vi.advanceTimersByTimeAsync(0);
    expect(shownMinute(shown())).toBe('10:06');

    await vi.advanceTimersByTimeAsync(REFRESH_MS);

    expect(REFRESH_MS).toBe(30_000);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shownMinute(shown())).toBe('10:07');
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(fetch).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('keeps the status on screen while it asks again, never the loading state', async () => {
    vi.useFakeTimers();
    let answer: (response: Response) => void = () => {};
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(example))
      .mockReturnValueOnce(new Promise<Response>((resolve) => (answer = resolve)));
    const screen = createStatusScreen('', fetch as unknown as typeof globalThis.fetch);
    const states: string[] = [];
    screen.subscribe((state) => states.push(state.state));
    await vi.advanceTimersByTimeAsync(0);

    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(fetch).toHaveBeenCalledTimes(2);
    answer(Response.json({ ...example, updatedAt: '2026-10-28T14:06:30.000Z' }));
    await vi.advanceTimersByTimeAsync(0);

    expect(states).toEqual(['loading', 'ok', 'ok']);
    vi.useRealTimers();
  });

  it('keeps the last status on screen when asking again fails', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json(example))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    const screen = createStatusScreen('', fetch as unknown as typeof globalThis.fetch);
    const shown = watch(screen);
    await vi.waitFor(() => expect(shown()?.state).toBe('ok'));

    await screen.refresh();
    await screen.refresh();

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(shown()).toEqual({ state: 'ok', view: buildStatusView(example) });
  });

  it('sends one request at a time: a second refresh waits for the first one', async () => {
    const fetch = statusFetch();
    const screen = createStatusScreen('', fetch);
    watch(screen);

    const first = screen.refresh();
    const second = screen.refresh();

    expect(second).toBe(first);
    await first;
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('pauses while the tab is hidden and asks at once when it shows again', async () => {
    vi.useFakeTimers();
    const fetch = statusFetch();
    const page = fakePage();
    const shown = watch(createStatusScreen('', fetch, page));
    await vi.advanceTimersByTimeAsync(0);

    page.set(true);
    await vi.advanceTimersByTimeAsync(5 * REFRESH_MS);
    expect(fetch).toHaveBeenCalledTimes(1);

    page.set(false);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shownMinute(shown())).toBe('10:07');
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(fetch).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it('does not ask every 30 seconds when the tab opens hidden', async () => {
    vi.useFakeTimers();
    const fetch = statusFetch();
    watch(createStatusScreen('', fetch, fakePage(true)));
    await vi.advanceTimersByTimeAsync(3 * REFRESH_MS);

    // The first request still runs, so the status is ready when the tab shows.
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it('stops asking when the page leaves the screen', async () => {
    vi.useFakeTimers();
    const fetch = statusFetch();
    const page = fakePage();
    const stop = createStatusScreen('', fetch, page).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);

    stop();
    await vi.advanceTimersByTimeAsync(3 * REFRESH_MS);
    page.set(false);
    await vi.advanceTimersByTimeAsync(0);

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('starts in the loading state and asks the API when the page subscribes', async () => {
    const fetch = fakeFetch(Response.json(example));
    const screen = createStatusScreen('https://api.example.com/status', fetch);

    expect(fetch).not.toHaveBeenCalled();
    const shown = watch(screen);

    expect(shown()).toEqual({ state: 'loading' });
    expect(fetch).toHaveBeenCalledWith('https://api.example.com/status', {
      signal: expect.any(AbortSignal)
    });
    await vi.waitFor(() =>
      expect(shown()).toEqual({ state: 'ok', view: buildStatusView(example) })
    );
  });

  it('asks again on retry after a failure and shows the status', async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(Response.json(example)) as unknown as typeof globalThis.fetch;
    const screen = createStatusScreen('https://api.example.com/status', fetch);
    const shown = watch(screen);
    await vi.waitFor(() => expect(shown()).toEqual({ state: 'error' }));

    const retry = screen.refresh();

    expect(shown()).toEqual({ state: 'loading' });
    await retry;
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(shown()).toEqual({ state: 'ok', view: buildStatusView(example) });
  });
});

import { get } from 'svelte/store';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createHumanCheck,
  formGate,
  loadTurnstileApi,
  TURNSTILE_SCRIPT_URL,
  type TurnstileApi,
  type WidgetOptions
} from './turnstile.js';

const SITE_KEY = '1x00000000000000000000AA';
const container = {} as HTMLElement;

// A fake of the Cloudflare API. It keeps the options of each widget, so a test can call its callbacks.
function fakeApi() {
  const widgets: WidgetOptions[] = [];
  const api = {
    render: vi.fn<TurnstileApi['render']>((...[, options]) => {
      widgets.push(options);
      return 'widget-1';
    }),
    reset: vi.fn(),
    remove: vi.fn()
  } satisfies TurnstileApi;
  return { api, widgets };
}

// The loader is a promise, so a test waits for the render that follows it.
async function mounted() {
  const { api, widgets } = fakeApi();
  const check = createHumanCheck(SITE_KEY, async () => api);
  const stop = check.mount(container);
  await vi.waitFor(() => expect(widgets).toHaveLength(1));
  return { api, widgets, check, stop };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createHumanCheck without a site key', () => {
  it('is off: it loads nothing, gives no token and never gates the form', () => {
    const loadApi = vi.fn<() => Promise<TurnstileApi>>(async () => fakeApi().api);
    const check = createHumanCheck(undefined, loadApi);

    const stop = check.mount(container);
    stop();

    expect(get(check)).toBe('off');
    expect(check.take()).toBeUndefined();
    expect(loadApi).not.toHaveBeenCalled();
  });
});

describe('createHumanCheck with a site key', () => {
  it('starts pending, and renders the widget that asks nothing of the person', async () => {
    const { api, check, widgets } = await mounted();

    expect(get(check)).toBe('pending');
    expect(api.render).toHaveBeenCalledWith(container, expect.any(Object));
    expect(widgets[0]).toMatchObject({
      sitekey: SITE_KEY,
      appearance: 'interaction-only',
      'refresh-expired': 'auto'
    });
  });

  it('is ready when Cloudflare gives a token, and take() hands it over once', async () => {
    const { api, check, widgets } = await mounted();

    widgets[0].callback('token-1');
    expect(get(check)).toBe('ready');

    expect(check.take()).toBe('token-1');
    expect(get(check)).toBe('pending');
    expect(api.reset).toHaveBeenCalledExactlyOnceWith('widget-1');
    // A token works once, so a second take() has nothing to give.
    expect(check.take()).toBeUndefined();
    expect(api.reset).toHaveBeenCalledTimes(1);

    widgets[0].callback('token-2');
    expect(get(check)).toBe('ready');
    expect(check.take()).toBe('token-2');
  });

  it('gives no token while the first one is not ready', async () => {
    const { api, check } = await mounted();

    expect(check.take()).toBeUndefined();
    expect(api.reset).not.toHaveBeenCalled();
  });

  it('drops an expired token and waits for the refresh', async () => {
    const { check, widgets } = await mounted();
    widgets[0].callback('token-1');

    widgets[0]['expired-callback']();

    expect(get(check)).toBe('pending');
    expect(check.take()).toBeUndefined();
  });

  it('fails when the widget reports an error, and recovers when a token arrives later', async () => {
    const { check, widgets } = await mounted();
    widgets[0].callback('token-1');

    widgets[0]['error-callback']();
    expect(get(check)).toBe('failed');
    expect(check.take()).toBeUndefined();

    widgets[0].callback('token-2');
    expect(get(check)).toBe('ready');
  });

  it('fails when the script of Cloudflare does not load', async () => {
    const check = createHumanCheck(SITE_KEY, () => Promise.reject(new Error('blocked')));

    check.mount(container);

    await vi.waitFor(() => expect(get(check)).toBe('failed'));
  });

  it('fails when the widget cannot render', async () => {
    const { api } = fakeApi();
    api.render.mockImplementation(() => {
      throw new Error('bad site key');
    });
    const check = createHumanCheck(SITE_KEY, async () => api);

    check.mount(container);

    await vi.waitFor(() => expect(get(check)).toBe('failed'));
  });

  it('removes the widget when the page closes', async () => {
    const { api, check, widgets, stop } = await mounted();
    widgets[0].callback('token-1');

    stop();

    expect(api.remove).toHaveBeenCalledExactlyOnceWith('widget-1');
    expect(check.take()).toBeUndefined();
  });

  it('renders nothing when the page closes before the script loads', async () => {
    const { api } = fakeApi();
    let loaded: (api: TurnstileApi) => void = () => {};
    const check = createHumanCheck(SITE_KEY, () => new Promise((resolve) => (loaded = resolve)));

    const stop = check.mount(container);
    stop();
    loaded(api);
    await Promise.resolve();

    expect(api.render).not.toHaveBeenCalled();
    expect(api.remove).not.toHaveBeenCalled();
  });

  it('loads the script of the page when no loader is given', async () => {
    const { api } = fakeApi();
    const script: Record<string, unknown> = {};
    vi.stubGlobal('window', { turnstile: undefined });
    vi.stubGlobal('document', {
      createElement: () => script,
      head: {
        append: () => {
          (globalThis.window as { turnstile?: TurnstileApi }).turnstile = api;
          (script.onload as () => void)();
        }
      }
    });
    const check = createHumanCheck(SITE_KEY);

    check.mount(container);

    await vi.waitFor(() => expect(api.render).toHaveBeenCalledTimes(1));
  });
});

describe('loadTurnstileApi', () => {
  function fakePage(existing?: TurnstileApi) {
    const script: Record<string, unknown> = {};
    const append = vi.fn();
    const doc = { createElement: vi.fn(() => script), head: { append } } as unknown as Document;
    const win = { turnstile: existing } as unknown as Window & { turnstile?: TurnstileApi };
    return { script, append, doc, win };
  }

  it('adds the script of Cloudflare, async, and resolves with its API when it loads', async () => {
    const { api } = fakeApi();
    const { script, append, doc, win } = fakePage();

    const loading = loadTurnstileApi(doc, win);
    expect(script).toMatchObject({ src: TURNSTILE_SCRIPT_URL, async: true, defer: true });
    expect(append).toHaveBeenCalledWith(script);
    win.turnstile = api;
    (script.onload as () => void)();

    await expect(loading).resolves.toBe(api);
    expect(TURNSTILE_SCRIPT_URL).toBe(
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    );
  });

  it('adds no second script when the API is already there', async () => {
    const { api } = fakeApi();
    const { append, doc, win } = fakePage(api);

    await expect(loadTurnstileApi(doc, win)).resolves.toBe(api);
    expect(append).not.toHaveBeenCalled();
  });

  it('rejects when the script fails to load', async () => {
    const { script, doc, win } = fakePage();

    const loading = loadTurnstileApi(doc, win);
    (script.onerror as () => void)();

    await expect(loading).rejects.toThrow(/Turnstile/);
  });

  it('rejects when the script loads but leaves no API', async () => {
    const { script, doc, win } = fakePage();

    const loading = loadTurnstileApi(doc, win);
    (script.onload as () => void)();

    await expect(loading).rejects.toThrow(/Turnstile/);
  });
});

describe('formGate', () => {
  it.each(['off', 'ready'] as const)(
    'leaves the state of the form when the check is %s',
    (check) => {
      expect(formGate('idle', check)).toBe('idle');
      expect(formGate('error', check)).toBe('error');
      expect(formGate('sending', check)).toBe('sending');
    }
  );

  it.each(['pending', 'failed'] as const)('holds the form back while the check is %s', (check) => {
    expect(formGate('idle', check)).toBe('unchecked');
    expect(formGate('error', check)).toBe('unchecked');
  });
});

import { writable, type Readable } from 'svelte/store';
import type { ReportFormState } from './report.js';

// The invisible CAPTCHA of the report form (R5, #27, docs/api.md). Cloudflare Turnstile gives the
// browser a token without the person doing anything. The form sends it with the report, and the
// API checks it with Cloudflare.

// render=explicit: the page decides when to draw the widget, so the script draws nothing alone.
export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

// The options of the widget that this file sets. Cloudflare reads more, and the defaults hold.
export interface WidgetOptions {
  sitekey: string;
  // The widget shows itself only if Cloudflare must ask the person something. It almost never does.
  appearance: 'interaction-only';
  // A token lives 5 minutes. The widget asks for a new one before the old one expires.
  'refresh-expired': 'auto';
  callback(token: string): void;
  'error-callback'(): void;
  'expired-callback'(): void;
}

// The part of window.turnstile that the app uses. Tests pass a fake.
export interface TurnstileApi {
  render(container: HTMLElement, options: WidgetOptions): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

// off: the build has no site key, so there is no check. pending: waiting for a token.
// ready: a token waits for the next report. failed: the widget or its script gave an error.
export type CheckState = 'off' | 'pending' | 'ready' | 'failed';

export interface HumanCheck extends Readable<CheckState> {
  // Draws the invisible widget in the container and returns the function that removes it.
  mount(container: HTMLElement): () => void;
  // Hands over the token for one report and asks Cloudflare for a new one: a token works once.
  take(): string | undefined;
}

// Adds the script of Cloudflare to the page, or reuses the API that is already there.
// It rejects when the script does not load, for example when a content blocker stops it.
export function loadTurnstileApi(
  doc: Document,
  win: Window & { turnstile?: TurnstileApi }
): Promise<TurnstileApi> {
  return new Promise((resolve, reject) => {
    if (win.turnstile) return resolve(win.turnstile);
    const script = doc.createElement('script');
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () =>
      win.turnstile ? resolve(win.turnstile) : reject(new Error('Turnstile did not start'));
    script.onerror = () => reject(new Error('The Turnstile script did not load'));
    doc.head.append(script);
  });
}

// The page only touches document and window in the browser, when the form mounts.
const loadFromPage = () => loadTurnstileApi(document, window);

type Widget = { api: TurnstileApi; id: string };

// Loads the script and draws the widget, unless the page closed while the script loaded.
async function drawWidget(
  loadApi: () => Promise<TurnstileApi>,
  container: HTMLElement,
  options: WidgetOptions,
  isClosed: () => boolean
): Promise<Widget | undefined> {
  const api = await loadApi();
  return isClosed() ? undefined : { api, id: api.render(container, options) };
}

// The state of the check and the token that it holds, if any.
function createCheckState(initial: CheckState) {
  const state = writable<CheckState>(initial);
  let token: string | undefined;
  return {
    subscribe: state.subscribe,
    set(next: CheckState, value?: string) {
      token = value;
      state.set(next);
    },
    // Gives the token once. The check then waits for the next one.
    take(): string | undefined {
      const taken = token;
      if (taken !== undefined) this.set('pending');
      return taken;
    }
  };
}

type CheckStateStore = ReturnType<typeof createCheckState>;

// The widget tells the check what happened: a token, an error or an expired token.
function widgetOptions(sitekey: string, check: CheckStateStore): WidgetOptions {
  return {
    sitekey,
    appearance: 'interaction-only',
    'refresh-expired': 'auto',
    callback: (token) => check.set('ready', token),
    'error-callback': () => check.set('failed'),
    'expired-callback': () => check.set('pending')
  };
}

// The check of the report form. With no site key it is off and never holds the form back, like
// the API without a secret key. Call mount() in the browser only.
export function createHumanCheck(
  siteKey: string | undefined,
  loadApi: () => Promise<TurnstileApi> = loadFromPage
): HumanCheck {
  const check = createCheckState(siteKey ? 'pending' : 'off');
  let widget: Widget | undefined;

  function mount(container: HTMLElement) {
    if (!siteKey) return () => {};
    let closed = false;
    drawWidget(loadApi, container, widgetOptions(siteKey, check), () => closed)
      .then((drawn) => (widget = drawn))
      .catch(() => check.set('failed'));
    return () => {
      closed = true;
      check.set('pending');
      widget?.api.remove(widget.id);
      widget = undefined;
    };
  }

  function take() {
    const token = check.take();
    if (token !== undefined && widget) widget.api.reset(widget.id);
    return token;
  }

  return { subscribe: check.subscribe, mount, take };
}

// What the send button reads: the state of the form, unless the check has no token yet.
export function formGate(
  form: ReportFormState['state'],
  check: CheckState
): ReportFormState['state'] | 'unchecked' {
  return check === 'pending' || check === 'failed' ? 'unchecked' : form;
}

// Pure helpers of the k6 payday script (issue #45). They use no k6 module, so Node tests them too.
// This file must stay valid for k6 (ES modules, no Node imports) and for Node.

// The 10 banks of the MVP and the 4 failure types: the closed lists of docs/api.md.
export const BANKS = [
  'venezuela',
  'banesco',
  'mercantil',
  'provincial',
  'bnc',
  'bancamiga',
  'bdt',
  'bancaribe',
  'exterior',
  'plaza'
];
export const FAILURE_TYPES = ['no_sale', 'sale_no_llega', 'error_app', 'punto_de_venta'];

// The script drives only these hosts without a confirmation.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', 'host.docker.internal']);
// A host that ends like this, or that carries the project name, is the deployed system.
const PRODUCTION_SUFFIXES = ['.onrender.com', '.vercel.app', '.betteruptime.com'];
const PRODUCTION_NAME = 'monitor-caidas-bancarias';

// The exact value of CONFIRM_PRODUCTION that lets the script run against production.
export const PRODUCTION_CONFIRMATION = 'I_ACCEPT_THE_UPSTASH_COST';

// The host of a URL, in lower case. The userinfo before the last @ is skipped, so
// http://localhost@host.example is the host "host.example". Undefined means "not an http(s) URL".
function hostOf(baseUrl) {
  if (typeof baseUrl !== 'string') return undefined;
  const match = /^https?:\/\/(?:[^/?#]*@)?(\[[^\]]+\]|[^/?#:]+)/i.exec(baseUrl.trim());
  return match ? match[1].toLowerCase() : undefined;
}

function isProductionHost(host) {
  return (
    host.includes(PRODUCTION_NAME) || PRODUCTION_SUFFIXES.some((suffix) => host.endsWith(suffix))
  );
}

// assertSafeTarget stops the run before the first request when the target is not a local stack.
// Production writes real reports and spends the monthly quota of Upstash (500,000 commands).
// A host that is neither local nor known production still needs CONFIRM_REMOTE_HOST=<that host>.
// It returns 'local', 'remote' or 'production', and throws an Error with the reason otherwise.
export function assertSafeTarget(baseUrl, env) {
  const host = hostOf(baseUrl);
  if (host === undefined) {
    throw new Error(
      'BASE_URL must be an http:// or https:// URL, for example http://127.0.0.1:56300.'
    );
  }
  if (LOCAL_HOSTS.has(host)) return 'local';
  if (isProductionHost(host)) {
    if (env.CONFIRM_PRODUCTION === PRODUCTION_CONFIRMATION) return 'production';
    throw new Error(
      `Refusing to load test ${host}: it is production. The test writes real reports and spends the ` +
        `monthly quota of Upstash. Use the local stack of docs/carga.md. To run anyway, set ` +
        `CONFIRM_PRODUCTION=${PRODUCTION_CONFIRMATION}.`
    );
  }
  if (env.CONFIRM_REMOTE_HOST === host) return 'remote';
  throw new Error(
    `Refusing to load test ${host}: it is not a local host. If this is a staging copy that you own, ` +
      `set CONFIRM_REMOTE_HOST=${host}.`
  );
}

// The load profiles. "full" is the payday of R8: 10 minutes, from 5 to 500 reads per second and
// to 50 reports per second. "smoke" proves that the script works in 30 seconds.
const PROFILES = {
  full: { seconds: 600, readPeak: 500, reportPeak: 50 },
  smoke: { seconds: 30, readPeak: 50, reportPeak: 5 }
};

export function profileOf(env) {
  const name = (env.PROFILE || 'full').trim();
  if (!Object.hasOwn(PROFILES, name)) {
    throw new Error(`PROFILE must be one of ${Object.keys(PROFILES).join(', ')}, got "${name}".`);
  }
  return { name, ...PROFILES[name] };
}

// The stages of a ramping-arrival-rate scenario: 10 % at the start rate, 70 % climbing to the peak,
// and the rest holding the peak. The three durations always add up to the whole run.
export function rampStages(seconds, start, peak) {
  const warmUp = Math.round(seconds * 0.1);
  const climb = Math.round(seconds * 0.7);
  return [
    { duration: `${warmUp}s`, target: start },
    { duration: `${climb}s`, target: peak },
    { duration: `${seconds - warmUp - climb}s`, target: peak }
  ];
}

function pick(list, random) {
  return list[Math.floor(random() * list.length)];
}

// A report body. All but `noise` of the reports name the failed bank as origin, and the noise
// spreads over every bank. So one bank looks in trouble on the status screen and the others stay
// quiet: at 50 reports per second, 0.5 % of noise is about 2 reports per pair in 15 minutes.
export function reportBody(random, failedBank, noise = 0.005) {
  if (!BANKS.includes(failedBank)) {
    throw new Error(`FAILED_BANK must be one of ${BANKS.join(', ')}, got "${failedBank}".`);
  }
  if (!(noise >= 0 && noise <= 1)) {
    throw new Error(`NOISE_SHARE must be a number from 0 to 1, got "${noise}".`);
  }
  const concentrated = random() >= noise;
  return {
    origin: concentrated ? failedBank : pick(BANKS, random),
    destination: pick(BANKS, random),
    type: pick(FAILURE_TYPES, random)
  };
}

// A UUID version 4, the format of the X-Device-Id header (docs/api.md).
export function uuidv4(random = Math.random) {
  const hex = (digits) =>
    Array.from({ length: digits }, () => Math.floor(random() * 16).toString(16)).join('');
  const variant = '89ab'[Math.floor(random() * 4)];
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${variant}${hex(3)}-${hex(12)}`;
}

// An address of a pool of simulated networks. The API reads the last X-Forwarded-For entry as the
// client address, as behind the proxy of Render, so each pool address has its own IP limit.
export function fakeIp(random, poolSize) {
  const n = Math.floor(random() * poolSize);
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

// The headers of one report. The Turnstile token is optional: docs/api.md does not fix where the
// token goes yet (#27), so the header name is a variable too. Without a token nothing is sent.
export function reportHeaders(env, { device, ip }) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Device-Id': device,
    'X-Forwarded-For': ip
  };
  const token = (env.TURNSTILE_TOKEN || '').trim();
  if (token) headers[(env.TURNSTILE_HEADER || 'X-Turnstile-Token').trim()] = token;
  return headers;
}

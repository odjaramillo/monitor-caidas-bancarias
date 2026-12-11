// Tests of the pure helpers of the k6 payday script (issue #45).
// Run them with: node --test tooling/k6/support.test.js
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BANKS,
  FAILURE_TYPES,
  PRODUCTION_CONFIRMATION,
  assertSafeTarget,
  fakeIp,
  profileOf,
  rampStages,
  reportBody,
  reportHeaders,
  uuidv4
} from './support.js';

// A small deterministic generator, so no test depends on luck.
function seeded(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const PRODUCTION_URLS = [
  'https://monitor-caidas-bancarias.onrender.com',
  'https://monitor-caidas-bancarias.vercel.app/api/status',
  'HTTPS://Monitor-Caidas-Bancarias.OnRender.com:443/health',
  'https://anything.onrender.com',
  'https://preview-abc.vercel.app',
  'https://monitor-caidas-bancarias.betteruptime.com',
  'https://monitor-caidas-bancarias.example.org',
  // The host is what follows the @, so this is production and not local.
  'http://localhost@monitor-caidas-bancarias.onrender.com',
  // A name that starts like a local host but ends in a production domain.
  'http://localhost.onrender.com'
];

describe('assertSafeTarget: local targets', () => {
  for (const url of [
    'http://127.0.0.1:3100',
    'http://localhost:3100/',
    'http://LOCALHOST:3100',
    'http://[::1]:3100',
    'http://host.docker.internal:3100'
  ]) {
    it(`accepts ${url} with no confirmation`, () => {
      assert.equal(assertSafeTarget(url, {}), 'local');
    });
  }
});

describe('assertSafeTarget: production targets', () => {
  for (const url of PRODUCTION_URLS) {
    it(`refuses ${url} without a confirmation`, () => {
      assert.throws(() => assertSafeTarget(url, {}), /production/i);
    });

    it(`refuses ${url} with the remote confirmation only`, () => {
      const host = new URL(url).hostname;
      assert.throws(() => assertSafeTarget(url, { CONFIRM_REMOTE_HOST: host }), /production/i);
    });

    it(`refuses ${url} with a wrong CONFIRM_PRODUCTION`, () => {
      assert.throws(() => assertSafeTarget(url, { CONFIRM_PRODUCTION: 'yes' }), /production/i);
    });
  }

  it('accepts production only with the exact CONFIRM_PRODUCTION phrase', () => {
    const url = 'https://monitor-caidas-bancarias.onrender.com';
    const env = { CONFIRM_PRODUCTION: PRODUCTION_CONFIRMATION };
    assert.equal(assertSafeTarget(url, env), 'production');
  });

  it('names the Upstash quota in the refusal', () => {
    assert.throws(
      () => assertSafeTarget('https://monitor-caidas-bancarias.onrender.com', {}),
      /Upstash/
    );
  });
});

describe('assertSafeTarget: other remote targets', () => {
  const url = 'https://staging.example.com:8443/base';

  it('refuses a remote host with no confirmation', () => {
    assert.throws(() => assertSafeTarget(url, {}), /CONFIRM_REMOTE_HOST/);
  });

  it('refuses a remote host when the confirmation names another host', () => {
    assert.throws(
      () => assertSafeTarget(url, { CONFIRM_REMOTE_HOST: 'other.example.com' }),
      /CONFIRM_REMOTE_HOST/
    );
  });

  it('accepts a remote host when the confirmation names it', () => {
    assert.equal(assertSafeTarget(url, { CONFIRM_REMOTE_HOST: 'staging.example.com' }), 'remote');
  });

  it('treats a numeric host that is not 127.0.0.1 as remote', () => {
    assert.throws(() => assertSafeTarget('http://127.1:3100', {}), /CONFIRM_REMOTE_HOST/);
    assert.throws(() => assertSafeTarget('http://10.0.0.5:3100', {}), /CONFIRM_REMOTE_HOST/);
  });
});

describe('assertSafeTarget: bad input', () => {
  for (const url of [undefined, '', '   ', 'localhost:3100', 'ftp://localhost', 'not a url']) {
    it(`refuses ${JSON.stringify(url)}`, () => {
      assert.throws(() => assertSafeTarget(url, {}), /BASE_URL/);
    });
  }
});

describe('uuidv4', () => {
  const DEVICE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  it('matches the device id format of docs/api.md', () => {
    const random = seeded(1);
    for (let i = 0; i < 500; i += 1) assert.match(uuidv4(random), DEVICE_ID);
  });

  it('gives a different id on each call', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => uuidv4()));
    assert.equal(ids.size, 2000);
  });
});

describe('reportBody', () => {
  it('keeps every bank and type inside the closed lists of docs/api.md', () => {
    const random = seeded(2);
    for (let i = 0; i < 2000; i += 1) {
      const body = reportBody(random, 'banesco');
      assert.deepEqual(Object.keys(body).sort(), ['destination', 'origin', 'type']);
      assert.ok(BANKS.includes(body.origin));
      assert.ok(BANKS.includes(body.destination));
      assert.ok(FAILURE_TYPES.includes(body.type));
    }
  });

  function failedShare(noise, seed) {
    const random = seeded(seed);
    const total = 20_000;
    let onFailed = 0;
    for (let i = 0; i < total; i += 1) {
      if (reportBody(random, 'banesco', noise).origin === 'banesco') onFailed += 1;
    }
    return onFailed / total;
  }

  it('puts 99.5 % of the reports on the failed bank as origin by default', () => {
    const share = failedShare(undefined, 3);
    assert.ok(share > 0.993 && share < 0.998, `share was ${share}`);
  });

  it('spreads the reports over every bank when the noise is 1', () => {
    const share = failedShare(1, 6);
    assert.ok(share > 0.08 && share < 0.12, `share was ${share}`);
  });

  it('refuses a noise outside 0 to 1', () => {
    for (const noise of [-0.1, 1.1, Number.NaN]) {
      assert.throws(() => reportBody(seeded(7), 'banesco', noise), /NOISE_SHARE/);
    }
  });

  it('refuses a failed bank that is not in the list', () => {
    assert.throws(() => reportBody(seeded(4), 'nowhere'), /FAILED_BANK/);
  });
});

describe('fakeIp', () => {
  it('stays inside a pool of the requested size', () => {
    const random = seeded(5);
    const ips = new Set(Array.from({ length: 5000 }, () => fakeIp(random, 100)));
    assert.ok(ips.size <= 100);
    assert.ok(ips.size > 90);
    for (const ip of ips) assert.match(ip, /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/);
  });
});

describe('reportHeaders', () => {
  const base = { device: 'd', ip: '10.0.0.1' };

  it('sends the device, the forwarded address and the JSON type', () => {
    assert.deepEqual(reportHeaders({}, base), {
      'Content-Type': 'application/json',
      'X-Device-Id': 'd',
      'X-Forwarded-For': '10.0.0.1'
    });
  });

  it('adds the Turnstile token under the default header when TURNSTILE_TOKEN is set', () => {
    const headers = reportHeaders({ TURNSTILE_TOKEN: 'tok' }, base);
    assert.equal(headers['X-Turnstile-Token'], 'tok');
  });

  it('uses the header named by TURNSTILE_HEADER', () => {
    const env = { TURNSTILE_TOKEN: 'tok', TURNSTILE_HEADER: 'CF-Turnstile-Response' };
    assert.equal(reportHeaders(env, base)['CF-Turnstile-Response'], 'tok');
  });

  it('adds nothing for a blank token', () => {
    assert.equal(Object.keys(reportHeaders({ TURNSTILE_TOKEN: '  ' }, base)).length, 3);
  });
});

describe('profileOf and rampStages', () => {
  it('defaults to the full payday: 10 minutes, 500 reads and 50 reports per second', () => {
    assert.deepEqual(profileOf({}), { name: 'full', seconds: 600, readPeak: 500, reportPeak: 50 });
  });

  it('has a short smoke profile', () => {
    assert.deepEqual(profileOf({ PROFILE: 'smoke' }), {
      name: 'smoke',
      seconds: 30,
      readPeak: 50,
      reportPeak: 5
    });
  });

  it('refuses an unknown profile', () => {
    assert.throws(() => profileOf({ PROFILE: 'huge' }), /PROFILE/);
  });

  it('holds the start rate, ramps to the peak and holds the peak', () => {
    assert.deepEqual(rampStages(600, 5, 500), [
      { duration: '60s', target: 5 },
      { duration: '420s', target: 500 },
      { duration: '120s', target: 500 }
    ]);
  });

  it('always adds up to the whole duration', () => {
    for (const seconds of [30, 45, 99, 600]) {
      const total = rampStages(seconds, 1, 10)
        .map((stage) => Number.parseInt(stage.duration, 10))
        .reduce((sum, value) => sum + value, 0);
      assert.equal(total, seconds);
    }
  });
});

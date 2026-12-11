/* global __ENV */
// Simulates a payday (quincena) against the API: R8 and E14, issue #45. See docs/carga.md.
// Two scenarios run at the same time: reads of GET /status and reports of POST /reports.
// The reports pile up on one failed bank, so the status screen shows that bank in trouble.
import http from 'k6/http';
import { check, fail } from 'k6';
import { Counter } from 'k6/metrics';
import {
  assertSafeTarget,
  fakeIp,
  profileOf,
  rampStages,
  reportBody,
  reportHeaders,
  uuidv4
} from './support.js';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:56300').replace(/\/+$/, '');
// The guard runs while the script loads, before any request. A refusal stops the whole run.
const TARGET = assertSafeTarget(BASE_URL, __ENV);

const PROFILE = profileOf(__ENV);
const FAILED_BANK = (__ENV.FAILED_BANK || 'banesco').trim();
// The share of reports that name any bank as origin instead of the failed one.
const NOISE_SHARE = Number(__ENV.NOISE_SHARE || 0.005);
// How many simulated networks send reports. Each one has its own IP limit (60 per 15 minutes).
const IP_POOL = Number(__ENV.IP_POOL || 2000);
// The share of reports that repeat the last one of the same virtual user: the device limit answers 429.
const REPEAT_SHARE = Number(__ENV.REPEAT_SHARE || 0.02);

const reportsCreated = new Counter('reports_created');
const reportsLimitedIp = new Counter('reports_limited_ip');
const reportsLimitedDevice = new Counter('reports_limited_device');

export const options = {
  scenarios: {
    reads: {
      executor: 'ramping-arrival-rate',
      exec: 'readStatus',
      startRate: 5,
      timeUnit: '1s',
      preAllocatedVUs: 50,
      maxVUs: 1000,
      stages: rampStages(PROFILE.seconds, 5, PROFILE.readPeak)
    },
    reports: {
      executor: 'ramping-arrival-rate',
      exec: 'sendReport',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: 20,
      maxVUs: 500,
      stages: rampStages(PROFILE.seconds, 1, PROFILE.reportPeak)
    }
  },
  // A 429 is an expected answer of POST /reports, so it never counts as a failed request.
  thresholds: {
    'http_req_duration{scenario:reads}': ['p(95)<500', 'p(99)<1500'],
    'http_req_duration{scenario:reports}': ['p(95)<1000', 'p(99)<2000'],
    'http_req_failed{scenario:reads}': ['rate<0.01'],
    'http_req_failed{scenario:reports}': ['rate<0.01'],
    checks: ['rate>0.99'],
    // k6 drops an iteration when it has no free virtual user: the generator, not the API, fell behind.
    dropped_iterations: ['count<1']
  },
  summaryTrendStats: ['avg', 'med', 'p(90)', 'p(95)', 'p(99)', 'max']
};

// Stops the run when the API does not answer, so a wrong BASE_URL never looks like a result.
export function setup() {
  for (const path of ['/health', '/status']) {
    const res = http.get(`${BASE_URL}${path}`);
    if (res.status !== 200) fail(`GET ${path} answered ${res.status} at ${BASE_URL}`);
  }
  console.log(
    `target ${BASE_URL} (${TARGET}), profile ${PROFILE.name}, failed bank ${FAILED_BANK}`
  );
}

export function readStatus() {
  const res = http.get(`${BASE_URL}/status`, { responseCallback: http.expectedStatuses(200) });
  check(res, {
    'status answers 200 with the 100 pairs': (r) =>
      r.status === 200 && r.json('pairs').length === 100
  });
}

// The last report of this virtual user. Each virtual user has its own copy of this variable.
let previous;

function newReport() {
  return {
    device: uuidv4(),
    ip: fakeIp(Math.random, IP_POOL),
    body: reportBody(Math.random, FAILED_BANK, NOISE_SHARE)
  };
}

// Each counter gets a sample on every report, so the summary lists all of them even at zero.
function countAnswer(res) {
  const message = res.status === 429 ? res.json('message') : '';
  reportsCreated.add(res.status === 201 ? 1 : 0);
  reportsLimitedDevice.add(message.startsWith('You already reported') ? 1 : 0);
  reportsLimitedIp.add(message.startsWith('Too many reports') ? 1 : 0);
}

export function sendReport() {
  // Most reports come from a new device, as on a payday. A few repeat the last one on purpose.
  const report = previous && Math.random() < REPEAT_SHARE ? previous : newReport();
  previous = report;
  const res = http.post(`${BASE_URL}/reports`, JSON.stringify(report.body), {
    headers: reportHeaders(__ENV, report),
    responseCallback: http.expectedStatuses(201, 429)
  });
  countAnswer(res);
  check(res, { 'report answers 201 or 429': (r) => r.status === 201 || r.status === 429 });
}

// After the load, the failed bank must show up on the status screen. The worker needs up to
// STATUS_INTERVAL_MS to recalculate, so this reads what the last pass saw. The log also says how
// many other pairs reached muchos_reportes: with the default noise it should be few.
export function teardown() {
  const res = http.get(`${BASE_URL}/status`);
  const pairs = res.status === 200 ? res.json('pairs') : [];
  const flagged = pairs.filter((p) => p.level === 'muchos_reportes');
  const fromFailed = flagged.filter((p) => p.origin === FAILED_BANK);
  console.log(
    `status after the load: ${flagged.length} pairs at muchos_reportes, ` +
      `${fromFailed.length} of them from ${FAILED_BANK}`
  );
  check(res, { 'the failed bank shows muchos_reportes': () => fromFailed.length > 0 });
}

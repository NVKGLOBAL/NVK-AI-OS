/**
 * NVK OS System Monitor probe test (Dec 8, 2026 — Phase 2).
 *
 * The monitor hardcoded Filesystem / Terminal / Proxy Fetch as
 * CONNECTED — on the static GitHub Pages deploy there is no backend
 * at all, so three live connections were claimed that did not exist
 * (spatial benchmark §7.8 / trap 5.7). These probes measure what is
 * actually measurable and report UNAVAILABLE where nothing exists:
 *   Filesystem  — IndexedDB document store reachable (dexie) vs
 *     session-only memory fallback vs probe failure;
 *   Terminal    — the /api/health JSON answer (Node backend present)
 *     vs the static deploy's HTML SPA fallback (no backend) vs
 *     timeout / network error;
 *   Proxy Fetch — GET /ai/status, 200 + JSON { ok: true }, vs 5xx
 *     vs non-JSON/ok:false vs timeout / network error. Round 5:
 *     the old GET /ai/generate probe answered 405 with no CORS
 *     header, so a real browser rejected the read ("Failed to
 *     fetch") and the live monitor said UNAVAILABLE on a healthy
 *     worker. /ai/status carries CORS *, so it is the probe now.
 * Every state is asserted with stubbed fetch/store — no network —
 * and the panel must contain no hardcoded CONNECTED row anymore.
 *
 * Run: npx tsx services/os_system_monitor_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';
import {
  probeFilesystem,
  probeTerminal,
  probeGateway,
  probeSystemHealth,
} from './systemHealth';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

/** Minimal Response stub: only what the probes read (status, headers.get, json). */
function stubResponse(status: number, contentType: string, jsonBody: unknown = { ok: true }) {
  return {
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    json: async () => jsonBody,
  } as unknown as Response;
}
function stubFetch(res: Response | Error) {
  return (async () => {
    if (res instanceof Error) throw res;
    return res;
  }) as unknown as typeof fetch;
}

// 1 — Filesystem probe: dexie / memory / failure.
check(
  'filesystem CONNECTED when IndexedDB store is reachable',
  (await probeFilesystem({ storageMode: async () => 'dexie', listDocuments: async () => [{ id: 'x' }] as never })).status === 'CONNECTED',
);
const fsMemory = await probeFilesystem({ storageMode: async () => 'memory', listDocuments: async () => [] });
check('filesystem DEGRADED on the memory fallback (no IndexedDB)', fsMemory.status === 'DEGRADED', fsMemory.detail);
check(
  'filesystem UNAVAILABLE when the store probe throws',
  (await probeFilesystem({ storageMode: async () => { throw new Error('boom'); }, listDocuments: async () => [] })).status === 'UNAVAILABLE',
);

// 2 — Terminal probe: JSON backend / HTML SPA fallback / 5xx / timeout.
const termOk = await probeTerminal(stubFetch(stubResponse(200, 'application/json')), 1000);
check('terminal CONNECTED when /api/health answers JSON', termOk.status === 'CONNECTED', termOk.detail);
const termHtml = await probeTerminal(stubFetch(stubResponse(200, 'text/html')), 1000);
check(
  'terminal UNAVAILABLE when /api/* serves the HTML app shell (static deploy)',
  termHtml.status === 'UNAVAILABLE' && termHtml.detail.includes('no shell backend'),
  termHtml.detail,
);
const term500 = await probeTerminal(stubFetch(stubResponse(500, 'application/json')), 1000);
check('terminal DEGRADED on HTTP 5xx', term500.status === 'DEGRADED', term500.detail);
const termDown = await probeTerminal(stubFetch(new Error('fetch failed')), 1000);
check('terminal UNAVAILABLE on network error', termDown.status === 'UNAVAILABLE', termDown.detail);
const abortErr = new Error('aborted');
abortErr.name = 'TimeoutError';
const termTimeout = await probeTerminal(stubFetch(abortErr), 1000);
check('terminal UNAVAILABLE (not a crash) on timeout', termTimeout.status === 'UNAVAILABLE' && termTimeout.detail.includes('timed out'), termTimeout.detail);

// 3 — Gateway probe: GET /ai/status, 200 + JSON { ok: true }.
// Round 5 (Dec 8, 2026): the old probe did GET /ai/generate, which
// answers 405 with NO CORS header — a real browser blocks reading
// that response and fetch rejects with "Failed to fetch", so the live
// monitor read UNAVAILABLE while the worker was healthy. /ai/status
// answers JSON with Access-Control-Allow-Origin: *, so a cross-origin
// browser fetch can read it. A GET must never trigger a generation —
// the probe uses method GET with no body.
let gatewayMethod = '';
let gatewayBody: unknown = 'unset';
let gatewayUrl = '';
const gwFetch = (async (url: string, init?: RequestInit) => {
  gatewayUrl = url;
  gatewayMethod = init?.method ?? 'GET';
  gatewayBody = (init as { body?: unknown })?.body;
  return stubResponse(200, 'application/json', { ok: true });
}) as unknown as typeof fetch;
const gwOk = await probeGateway(gwFetch, 1000);
check('gateway CONNECTED on /ai/status 200 + JSON { ok: true }', gwOk.status === 'CONNECTED', gwOk.detail);
check('gateway probe hits /ai/status (CORS-enabled), not /ai/generate', gatewayUrl.endsWith('/ai/status'), gatewayUrl);
check('gateway probe uses GET with no body (never triggers a generation)', gatewayMethod === 'GET' && gatewayBody === undefined, `method ${gatewayMethod}`);
const gwNotOk = await probeGateway(stubFetch(stubResponse(200, 'application/json', { ok: false })), 1000);
check('gateway DEGRADED when /ai/status answers ok:false', gwNotOk.status === 'DEGRADED', gwNotOk.detail);
const gwHtml = await probeGateway(stubFetch(stubResponse(200, 'text/html')), 1000);
check('gateway DEGRADED when /ai/status is not JSON', gwHtml.status === 'DEGRADED', gwHtml.detail);
const gw500 = await probeGateway(stubFetch(stubResponse(500, 'application/json')), 1000);
check('gateway DEGRADED on HTTP 5xx', gw500.status === 'DEGRADED', gw500.detail);
const gwDown = await probeGateway(stubFetch(new Error('fetch failed')), 1000);
check('gateway UNAVAILABLE on network error', gwDown.status === 'UNAVAILABLE', gwDown.detail);

// 4 — Combined probe aggregates all three, in parallel.
const all = await probeSystemHealth({
  fetchImpl: stubFetch(stubResponse(200, 'application/json')),
  store: { storageMode: async () => 'dexie', listDocuments: async () => [] },
});
check(
  'combined probe reports all three rows',
  all.filesystem.status === 'CONNECTED' && all.terminal.status === 'CONNECTED' && all.proxyFetch.status === 'CONNECTED',
  JSON.stringify(all),
);
const allDown = await probeSystemHealth({
  fetchImpl: stubFetch(stubResponse(200, 'text/html')),
  store: { storageMode: async () => 'memory', listDocuments: async () => [] },
});
check(
  'combined probe on the static deploy: filesystem DEGRADED, terminal UNAVAILABLE, gateway DEGRADED (status not JSON)',
  allDown.filesystem.status === 'DEGRADED' && allDown.terminal.status === 'UNAVAILABLE' && allDown.proxyFetch.status === 'DEGRADED',
  JSON.stringify(allDown),
);

// 5 — The panel must not hardcode CONNECTED anymore.
const panel = readFileSync('components/panels/SystemMonitorPanel.tsx', 'utf8');
check('panel imports the real probes', panel.includes('probeSystemHealth') && panel.includes("from '../../services/systemHealth'"));
check(
  'panel has no hardcoded CONNECTED row for Filesystem/Terminal/Proxy Fetch',
  !panel.includes('>CONNECTED</span>') && !panel.includes('text-emerald-400">CONNECTED'),
  'a hardcoded CONNECTED row is still rendered in the panel',
);
check('panel renders probe states (not a constant)', panel.includes('fs.status') && panel.includes('term.status') && panel.includes('gw.status'));
check('panel re-probes on an interval', panel.includes('setInterval(run, 30_000)'));
check('panel shows the probe detail (why a row is down)', panel.includes('title={fs.detail}') && panel.includes('title={term.detail}') && panel.includes('title={gw.detail}'));
const service = readFileSync('services/systemHealth.ts', 'utf8');
check(
  'probe service defines all three probes and the UNAVAILABLE state',
  service.includes('export async function probeFilesystem') &&
    service.includes('export async function probeTerminal') &&
    service.includes('export async function probeGateway') &&
    service.includes("'UNAVAILABLE'"),
);
check(
  'terminal probe distinguishes the HTML SPA fallback from a JSON backend',
  service.includes('isJsonResponse(res)') && service.includes('serves the app shell'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll system-monitor probe checks passed.');

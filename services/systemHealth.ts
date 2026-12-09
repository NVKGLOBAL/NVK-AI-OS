/**
 * NVK OS real runtime health probes (Dec 8, 2026 — Phase 2).
 *
 * The System Monitor hardcoded three rows as CONNECTED (Filesystem,
 * Terminal, Proxy Fetch) — on a static GitHub Pages deploy there is
 * no backend at all, so the monitor claimed three live connections
 * that did not exist (spatial benchmark §7.8 / trap 5.7). These probes
 * measure what is actually measurable and report UNAVAILABLE where
 * nothing exists. Nothing here ever returns CONNECTED without a
 * successful probe.
 *
 * What each probe measures:
 *   Filesystem — the DocumentStore that backs File System + Document
 *     Workspace on this deploy: IndexedDB (Dexie) reachable and
 *     listable = CONNECTED; IndexedDB unavailable so the store fell
 *     back to session-only process memory = DEGRADED; the probe
 *     itself throws = UNAVAILABLE. The Node /api/fs backend is NOT
 *     probed here — it does not exist on the static deploy and the
 *     panel's files do not come from it.
 *   Terminal — the shell-execution backend: GET /api/health (the
 *     server's read-only health endpoint, no command runs). A JSON
 *     answer = the Node backend is present = CONNECTED. An HTML
 *     answer = the static deploy's SPA fallback serving the app shell
 *     for /api/* = no backend = UNAVAILABLE (local help/status/ping
 *     commands still answer in-panel; shell execution does not).
 *     HTTP 5xx = DEGRADED. Timeout / network error = UNAVAILABLE.
 *   Proxy Fetch (free cloud gateway) — GET the CODEXA /ai/generate
 *     endpoint with no body: a GET can never trigger a generation,
 *     and any HTTP answer (even 405, the endpoint wants POST)
 *     proves the worker is up = CONNECTED. HTTP 5xx = DEGRADED.
 *     Timeout / network error = UNAVAILABLE.
 *
 * All probes take an injected fetch/store so tests can stub every
 * state without a network. Pure module — no React, no DOM.
 */
import { documentStore, type DocumentStore } from './DocumentStore';
import { CODEXA_GENERATE_ENDPOINT } from './appBuilder';

export type HealthStatus = 'CONNECTED' | 'DEGRADED' | 'UNAVAILABLE' | 'CHECKING';

export interface HealthProbeResult {
  status: HealthStatus;
  /** One line a human can act on — what was measured, and what it means. */
  detail: string;
  latencyMs?: number;
}

export interface SystemHealth {
  filesystem: HealthProbeResult;
  terminal: HealthProbeResult;
  proxyFetch: HealthProbeResult;
}

export interface ProbeOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Injected for tests — defaults to the shared documentStore. */
  store?: Pick<DocumentStore, 'storageMode' | 'listDocuments'>;
}

const DEFAULT_TIMEOUT_MS = 5_000;

function isJsonResponse(res: Response): boolean {
  const ct = res.headers?.get?.('content-type') ?? '';
  return ct.includes('application/json');
}

async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; latencyMs: number }> {
  const started = Date.now();
  const value = await fn();
  return { value, latencyMs: Date.now() - started };
}

/** Filesystem: is the local document store actually reachable? */
export async function probeFilesystem(
  store: Pick<DocumentStore, 'storageMode' | 'listDocuments'> = documentStore,
): Promise<HealthProbeResult> {
  try {
    const { value: mode } = await timed(() => store.storageMode());
    const docs = await store.listDocuments();
    if (mode === 'dexie') {
      return {
        status: 'CONNECTED',
        detail: `IndexedDB document store reachable (${docs.length} document(s) stored)`,
      };
    }
    return {
      status: 'DEGRADED',
      detail: 'IndexedDB unavailable — session-only memory store (documents do not survive a reload)',
    };
  } catch (e) {
    return {
      status: 'UNAVAILABLE',
      detail: `document store probe failed: ${String((e as Error)?.message || e)}`,
    };
  }
}

/** Terminal: is the shell-execution backend present? */
export async function probeTerminal(
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<HealthProbeResult> {
  try {
    const { value: res, latencyMs } = await timed(() =>
      fetchImpl('/api/health', { signal: AbortSignal.timeout(timeoutMs) }),
    );
    if (res.status >= 500) {
      return { status: 'DEGRADED', detail: `backend answered /api/health with HTTP ${res.status}`, latencyMs };
    }
    if (isJsonResponse(res)) {
      return { status: 'CONNECTED', detail: `Node backend answered /api/health (HTTP ${res.status})`, latencyMs };
    }
    // The static deploy answers every /api/* path with the SPA shell
    // (HTTP 200, text/html) — that is NOT a backend.
    return {
      status: 'UNAVAILABLE',
      detail: 'no shell backend on this deploy (/api/* serves the app shell) — local help/status/ping still answer in-panel',
      latencyMs,
    };
  } catch (e) {
    const aborted = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
    return {
      status: 'UNAVAILABLE',
      detail: aborted ? `backend probe timed out after ${timeoutMs}ms` : `backend unreachable: ${String((e as Error)?.message || e)}`,
    };
  }
}

/** Proxy Fetch: is the free CODEXA cloud gateway reachable? */
export async function probeGateway(
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<HealthProbeResult> {
  try {
    const { value: res, latencyMs } = await timed(() =>
      fetchImpl(CODEXA_GENERATE_ENDPOINT, { method: 'GET', signal: AbortSignal.timeout(timeoutMs) }),
    );
    if (res.status >= 500) {
      return { status: 'DEGRADED', detail: `gateway answered HTTP ${res.status}`, latencyMs };
    }
    // Any other HTTP answer (200, 404, 405 — the endpoint wants POST)
    // proves the worker is up. A GET carries no body and triggers no
    // generation, so this probe costs nothing.
    return { status: 'CONNECTED', detail: `gateway reachable (HTTP ${res.status})`, latencyMs };
  } catch (e) {
    const aborted = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
    return {
      status: 'UNAVAILABLE',
      detail: aborted ? `gateway probe timed out after ${timeoutMs}ms` : `gateway unreachable: ${String((e as Error)?.message || e)}`,
    };
  }
}

/** All three probes in parallel. */
export async function probeSystemHealth(opts: ProbeOptions = {}): Promise<SystemHealth> {
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const store = opts.store ?? documentStore;
  const [filesystem, terminal, proxyFetch] = await Promise.all([
    probeFilesystem(store),
    probeTerminal(fetchImpl, timeoutMs),
    probeGateway(fetchImpl, timeoutMs),
  ]);
  return { filesystem, terminal, proxyFetch };
}

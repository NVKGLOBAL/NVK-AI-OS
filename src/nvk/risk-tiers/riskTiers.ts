/**
 * NVK OS — Risk-Tiered Approval Engine: classifier (Observability &
 * Autonomy Workstream, approved 2026-12-02).
 *
 * Fixes the approval fatigue NvK hit Dec 1–2 (GitHub pushes timing out
 * on approval cards, "try again" twice): most OS actions no longer
 * interrupt the owner at all, and the ones that do show WHAT changes.
 *
 *   Tier 0 — Auto-Execute + Visual Trace: read-only operations and
 *     sandboxed local creation. Zero friction; every action is logged
 *     to the live visual timeline (orb event bus: intent + action +
 *     state) alongside the existing ACTION_STARTED / ACTION_COMPLETED
 *     events — no parallel surface is invented.
 *   Tier 1 — Soft-Flag / Async Notify: non-destructive external network
 *     calls. Executes immediately while a dismissible toast surfaces
 *     in the observer HUD.
 *   Tier 2 — Hard Gate / Human Sign-Off: destructive writes outside the
 *     sandbox, shell execution, external communications, and anything
 *     unclassified. Pauses execution and shows the exact pending diff
 *     for approval — WHAT changes, not just "approve?".
 *
 * Rules (fail closed, no silent downgrades):
 *   - An action that cannot be classified confidently is Tier 2.
 *   - No tier may ever auto-execute a Tier 2 action. The existing
 *     HITL guard in executeWithAudit stays the Tier 2 enforcer; the
 *     tier never weakens it.
 *   - Approving a Tier 2 action never executes it: approval is recorded
 *     on the pending request; the blocked caller re-issues with
 *     confirmedByUser.
 *   - The classifier is pure (no DOM, no network, no side effects).
 *
 * Classification table (OS, matrix v2.3.0, main 978d0be0):
 *   Tier 0 — calculation.math, reasoning.analysis, capability.discovery,
 *     system.diagnostics (local compute / measurement), filesystem.read
 *     (read-only), documents.create, software.generate (sandboxed local
 *     creation: IndexedDB / artifact registry, no server, no network).
 *   Tier 1 — web.search, web.fetch (non-destructive external network,
 *     read-only), image.generation (external CODEXA worker / Pollinations
 *     call, non-destructive, verified bytes into a local artifact).
 *   Tier 2 — filesystem.write (server-side write outside the browser
 *     sandbox), terminal.execute (shell), email.send, messaging.send
 *     (external communications; both unavailable today), application.launch
 *     (outside the sandbox; unavailable), unknown capability ids.
 */
export type RiskTier = 0 | 1 | 2;

export interface RiskTierClassification {
  capabilityId: string;
  tier: RiskTier;
  /** Why this tier — shown in the HUD and the classification table. */
  rationale: string;
  /** True when the tier was assigned by the fail-closed default. */
  defaultedToTier2: boolean;
}

export interface PendingDiffLine {
  label: string;
  before: string;
  after: string;
}

/** Keys that must never appear in a diff, log, or toast. */
const SECRET_KEY_PATTERN = /key|token|secret|password|passwd|pwd|credential|auth|private|session|cookie|pin|mpin/i;
/** Values shaped like a bearer/API key (sk-… or Bearer …), whatever the key. */
const SECRET_VALUE_PATTERN = /^(sk-[A-Za-z0-9_-]{8,}|Bearer\s+\S+)$/;

export function redactSecrets(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string' && SECRET_VALUE_PATTERN.test(value)) return '[redacted]';
    return typeof value === 'string' && SECRET_KEY_PATTERN.test(value) ? '[redacted]' : value;
  }
  if (Array.isArray(value)) return value.map(redactSecrets);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = SECRET_KEY_PATTERN.test(k) ? '[redacted]' : redactSecrets(v);
  }
  return out;
}

function short(value: unknown, max = 300): string {
  const s = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

function asRecord(input: unknown): Record<string, unknown> {
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return {};
}

export function classifyOsCapability(capabilityId: string, _input?: unknown): RiskTierClassification {
  const base = (tier: RiskTier, rationale: string, defaulted = false): RiskTierClassification => ({
    capabilityId,
    tier,
    rationale,
    defaultedToTier2: defaulted,
  });
  switch (capabilityId) {
    case 'calculation.math':
    case 'reasoning.analysis':
    case 'capability.discovery':
    case 'system.diagnostics':
      return base(0, 'Local compute / measurement — no state changes, nothing leaves the device.');
    case 'filesystem.read':
      return base(0, 'Read-only local file read — no state changes.');
    case 'documents.create':
    case 'software.generate':
      return base(0, 'Sandboxed local creation (IndexedDB / artifact registry) — no server write, no network, no external effect.');
    case 'web.search':
    case 'web.fetch':
      return base(1, 'Non-destructive external network call (read-only; only the query/URL leaves the device). Executes immediately; surfaced as a dismissible toast.');
    case 'research.report':
      return base(1, 'Non-destructive external calls (web search + CODEXA gateway synthesis) with the result written to a sandboxed local document (IndexedDB). Executes immediately; surfaced as a dismissible toast.');
    case 'image.generation':
      return base(1, 'Non-destructive external call (CODEXA worker / Pollinations) producing verified bytes into a local artifact. Executes immediately; surfaced as a dismissible toast.');
    case 'filesystem.write':
      return base(2, 'Server-side write outside the browser sandbox — destructive / persistent outside local state. Requires sign-off.');
    case 'terminal.execute':
      return base(2, 'Shell execution on the host — arbitrary commands. Requires sign-off.');
    case 'email.send':
    case 'messaging.send':
      return base(2, 'External communication to a third party. Requires sign-off (and no provider is connected today).');
    case 'application.launch':
      return base(2, 'Native application launch outside the browser sandbox. Requires sign-off (and the sandbox cannot do it today).');
    default:
      return base(2, `Unknown or unclassified capability '${capabilityId}' — fail closed to Tier 2 until it is classified.`, true);
  }
}

/**
 * Human-readable before/after diff for a Tier 2 capability call. This is
 * what the approval card shows. It never includes secret values and never
 * claims a change it cannot describe.
 */
export function buildOsDiff(capabilityId: string, input: unknown): PendingDiffLine[] {
  const args = redactSecrets(asRecord(input)) as Record<string, unknown>;
  switch (capabilityId) {
    case 'filesystem.write': {
      const filename = typeof args.filename === 'string' ? args.filename : '(no filename)';
      const content = typeof args.content === 'string' ? args.content : '';
      return [
        {
          label: `File ${filename}`,
          before: '(current contents on the server — overwritten)',
          after: `${content.length} bytes — ${short(content, 200) || '(empty)'}`,
        },
      ];
    }
    case 'terminal.execute': {
      const command = typeof args.command === 'string' ? args.command : short(args);
      return [{ label: 'Shell command', before: '(not yet run)', after: command }];
    }
    case 'email.send':
    case 'messaging.send':
      return [
        {
          label: capabilityId === 'email.send' ? 'Email' : 'Message',
          before: '(not yet sent)',
          after: short(args),
        },
      ];
    default:
      return [{ label: `Capability ${capabilityId} — input`, before: '(not yet executed)', after: short(args) }];
  }
}

/** Every shipped capability must have a classification. */
export function assertAllOsCapabilitiesClassified(ids: string[]): { ok: boolean; unclassified: string[] } {
  const unclassified = ids.filter((id) => classifyOsCapability(id).defaultedToTier2);
  return { ok: unclassified.length === 0, unclassified };
}

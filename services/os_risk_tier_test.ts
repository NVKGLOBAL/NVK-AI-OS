/**
 * Risk-Tiered Approval Engine test (2026-12-02, Observability &
 * Autonomy Workstream).
 *
 * Pure + local: the classifier and gate are exercised directly, and the
 * audited execution path (executeWithAudit) is exercised on paths that
 * need no server — the Tier 2 block for filesystem.write (refused before
 * any fetch) and the Tier 0 run of system.diagnostics (local measurement).
 * No server required: `npx tsx services/os_risk_tier_test.ts`.
 *
 * Invariants pinned here:
 *   - every shipped capability classifies to a tier (none defaults silently);
 *   - Tier 0 auto-executes with a trace on the orb event bus;
 *   - Tier 1 executes with a dismissible toast;
 *   - Tier 2 refuses without confirmation AND files a pending diff
 *     showing WHAT changes;
 *   - approving a Tier 2 request never executes it;
 *   - diffs never carry secret values.
 */
import { nvkEventBus } from '../src/nvk/events/NVKEventBus';
import { unifiedCapabilityRegistry } from '../src/nvk/capabilities/CanonicalCapabilityRegistry';
import {
  classifyOsCapability,
  buildOsDiff,
  redactSecrets,
  assertAllOsCapabilitiesClassified,
} from '../src/nvk/risk-tiers/riskTiers';
import {
  publishRiskTierTrace,
  notifyRiskTierToast,
  dismissRiskTierToast,
  recordOsTier2Pending,
  resolveOsTier2Pending,
  listRiskTierTraces,
  listRiskTierToasts,
  listOsTier2Pending,
  __resetOsRiskTierGateForTests,
} from '../src/nvk/risk-tiers/riskTierGate';

function fail(message: string): never {
  throw new Error(message);
}

function check(cond: unknown, message: string): void {
  if (!cond) fail(message);
}

async function runTests() {
  // ------------------------------------------------------------------
  // 1. Classification table — every shipped capability, exact tiers.
  // ------------------------------------------------------------------
  console.log('Tier 1: classification table over the shipped registry...');
  const shippedIds = unifiedCapabilityRegistry.getShipped().map((c) => c.id);
  check(shippedIds.length === 16, `expected 16 shipped capabilities, got ${shippedIds.length}: ${shippedIds.join(', ')}`);
  const all = assertAllOsCapabilitiesClassified(shippedIds);
  check(all.ok, `unclassified capabilities default to Tier 2: ${all.unclassified.join(', ')}`);

  const tier0 = ['calculation.math', 'reasoning.analysis', 'capability.discovery', 'system.diagnostics', 'filesystem.read', 'documents.create', 'software.generate'];
  for (const id of tier0) {
    const c = classifyOsCapability(id);
    check(c.tier === 0, `${id} must be Tier 0, got Tier ${c.tier}`);
    check(!c.defaultedToTier2, `${id} must not be a silent default`);
  }
  const tier1 = ['web.search', 'web.fetch', 'image.generation'];
  for (const id of tier1) {
    const c = classifyOsCapability(id);
    check(c.tier === 1, `${id} must be Tier 1, got Tier ${c.tier}`);
  }
  const tier2 = ['filesystem.write', 'terminal.execute', 'email.send', 'messaging.send', 'application.launch'];
  for (const id of tier2) {
    const c = classifyOsCapability(id);
    check(c.tier === 2, `${id} must be Tier 2, got Tier ${c.tier}`);
  }
  console.log('Tier 1 OK: 7 Tier 0, 3 Tier 1, 5 Tier 2, 0 unclassified.');

  // ------------------------------------------------------------------
  // 2. Fail closed — unknown capabilities are Tier 2.
  // ------------------------------------------------------------------
  console.log('Tier 2: unknown capability fails closed...');
  const unknown = classifyOsCapability('does-not-exist');
  check(unknown.tier === 2, 'unknown capability must be Tier 2');
  check(unknown.defaultedToTier2, 'unknown capability must be marked as defaulted');
  console.log('Tier 2 OK: unknown → Tier 2, defaulted flag set.');

  // ------------------------------------------------------------------
  // 3. Diffs — WHAT changes, with secrets redacted.
  // ------------------------------------------------------------------
  console.log('Tier 3: pending diffs show what changes, secrets redacted...');
  const writeDiff = buildOsDiff('filesystem.write', { filename: 'notes.txt', content: 'hello world' });
  check(writeDiff.length === 1, 'filesystem.write diff must have one line');
  check(writeDiff[0].label.includes('notes.txt'), `diff label must name the file, got: ${writeDiff[0].label}`);
  check(writeDiff[0].after.includes('11 bytes'), `diff must show the byte count, got: ${writeDiff[0].after}`);
  const cmdDiff = buildOsDiff('terminal.execute', { command: 'rm -rf /tmp/x' });
  check(cmdDiff[0].after === 'rm -rf /tmp/x', `terminal diff must show the exact command, got: ${cmdDiff[0].after}`);
  const redacted = redactSecrets({ apiKey: 'sk-live-1234567890', nested: { token: 'abc' }, safe: 'hello' }) as Record<string, unknown>;
  check(redacted.apiKey === '[redacted]', 'apiKey value must be redacted');
  check((redacted.nested as Record<string, unknown>).token === '[redacted]', 'nested token must be redacted');
  check(redacted.safe === 'hello', 'safe values must survive redaction');
  const secretContent = buildOsDiff('filesystem.write', { filename: 'k.txt', content: 'sk-live-1234567890' });
  check(!JSON.stringify(secretContent).includes('sk-live-1234567890'), 'a bare secret value must not appear in a diff');
  console.log('Tier 3 OK: diffs name the change; secrets redacted.');

  // ------------------------------------------------------------------
  // 4. Gate — trace on the orb bus, toast + dismiss, pending + resolve.
  // ------------------------------------------------------------------
  console.log('Tier 4: gate trace/toast/pending behaviour...');
  __resetOsRiskTierGateForTests();
  const busEvents: unknown[] = [];
  const unsub = nvkEventBus.subscribe((e) => busEvents.push(e));
  try {
    const before = listRiskTierTraces().length;
    publishRiskTierTrace({
      capabilityId: 'system.diagnostics',
      tier: 0,
      intent: 'test',
      action: 'Ran diagnostics',
      state: 'auto-executed with a visual trace',
    });
    check(listRiskTierTraces().length === before + 1, 'trace must be recorded');
    check(listRiskTierTraces()[0].tier === 0, 'trace must carry Tier 0');
    check(
      busEvents.some((e) => (e as { type?: string }).type === 'risk-tier.trace'),
      'trace must be published on the orb event bus',
    );

    const toast = notifyRiskTierToast({ capabilityId: 'web.search', message: 'Ran Web Search now (Tier 1).' });
    check(listRiskTierToasts().length === 1, 'toast must be listed');
    check(dismissRiskTierToast(toast.id), 'toast must dismiss');
    check(listRiskTierToasts().length === 0, 'dismissed toast must leave the list');

    const pendingRec = recordOsTier2Pending({
      capabilityId: 'filesystem.write',
      name: 'Write Local File',
      diff: buildOsDiff('filesystem.write', { filename: 'a.txt', content: 'x' }),
      rationale: 'Server-side write outside the browser sandbox.',
    });
    check(listOsTier2Pending().length === 1, 'pending Tier 2 must be listed');
    check(resolveOsTier2Pending(pendingRec.id, 'approved'), 'pending must resolve');
    check(pendingRec.status === 'approved', 'approval must be recorded');
    check(typeof pendingRec.approvedAt === 'number', 'approval must carry approvedAt');
    check(listOsTier2Pending().length === 0, 'resolved pending must leave the list');
    check(!resolveOsTier2Pending(pendingRec.id, 'approved'), 'a resolved request must not resolve twice');
  } finally {
    unsub();
  }
  console.log('Tier 4 OK: trace on the bus, toast dismisses, pending resolves once.');

  // ------------------------------------------------------------------
  // 5. Audited path — Tier 2 blocked with a pending diff, Tier 0 runs.
  //    No server needed: the block happens before any fetch, and
  //    system.diagnostics is a local measurement.
  // ------------------------------------------------------------------
  console.log('Tier 5: executeWithAudit — Tier 2 refused + diff filed, Tier 0 runs...');
  __resetOsRiskTierGateForTests();
  const blocked = await unifiedCapabilityRegistry.executeWithAudit('filesystem.write', {
    filename: '__risk-tier-test.txt',
    content: 'must never be written',
  });
  check(!blocked.success, 'unconfirmed filesystem.write must fail');
  check(/Human-in-the-Loop|HITL|confirmation/i.test(blocked.error || ''), `refusal must name the confirmation requirement, got: ${blocked.error}`);
  const pendingAfterBlock = listOsTier2Pending();
  check(pendingAfterBlock.length === 1, `blocked Tier 2 must file exactly one pending diff, got ${pendingAfterBlock.length}`);
  check(pendingAfterBlock[0].capabilityId === 'filesystem.write', 'pending diff must be for filesystem.write');
  check(pendingAfterBlock[0].diff[0].label.includes('__risk-tier-test.txt'), 'pending diff must name the file');
  check(
    listRiskTierTraces().some((t) => t.capabilityId === 'filesystem.write' && t.tier === 2 && /held for sign-off/.test(t.state)),
    'blocked Tier 2 must leave a trace saying it was held',
  );

  const diag = await unifiedCapabilityRegistry.executeWithAudit('system.diagnostics', {});
  check(diag.success, `Tier 0 system.diagnostics must run, got error: ${diag.error}`);
  check(
    listRiskTierTraces().some((t) => t.capabilityId === 'system.diagnostics' && t.tier === 0),
    'Tier 0 run must leave a trace',
  );
  console.log('Tier 5 OK: Tier 2 refused with a pending diff; Tier 0 ran with a trace.');

  console.log('All risk-tier tests passed (classification + diffs + gate + audited path).');
}

runTests().catch((err) => {
  console.error('Risk-tier test FAILED:', err instanceof Error ? err.message : err);
  process.exit(1);
});

/**
 * Round 13 — Settings crash regression test (live round-12 fault
 * EXC_RECAP_0XFF1A, Dec 9, 2026).
 *
 * What happened: opening Settings crashed the app reproducibly with
 * "ReferenceError: Cannot access 'mr' before initialization" at
 * dist/assets/index-DMwmTWfx.js:1147. The sourcemap maps that bundle
 * position to App.tsx:1827 — `relayRunning={relayRunning}` in
 * getPanelContent's `case 'SettingsPanel'` branch — and `mr` is the
 * minified name of `relayRunning`, whose `const [relayRunning, ...] =
 * useState(false)` lived at App.tsx:2090, AFTER the `activeGlyphs`
 * useMemo that CALLS getPanelContent(nodeId) during render. The
 * Settings branch read a `const` still in its temporal dead zone.
 * Only Settings crashed because it was the only getPanelContent branch
 * reading state declared after that memo.
 *
 * The fix: the whole Sprint 8 relay block (state, client, effects,
 * handlers) moved above getPanelContent in App.tsx. This test pins
 * that ordering so a future move cannot reintroduce the crash:
 *
 * 1. Every identifier the SettingsPanel branch reads is declared
 *    BEFORE the first render-time invocation of getPanelContent
 *    (the activeGlyphs useMemo).
 * 2. Stronger: the relay declarations sit above the getPanelContent
 *    definition itself.
 * 3. General: NO identifier used anywhere in getPanelContent is
 *    declared after that first invocation — the whole TDZ class,
 *    not just the relay names.
 * 4. The Settings wiring itself is intact (relay props still passed).
 *
 * Run: npx tsx services/os_round13_settings_crash_test.ts
 * Fails on the pre-fix App.tsx (pass an explicit path to check a copy:
 * npx tsx services/os_round13_settings_crash_test.ts /path/to/App.tsx).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const appPath =
  process.argv[2] ?? new URL('../App.tsx', import.meta.url).pathname;
const src = fs.readFileSync(appPath, 'utf8');
const lines = src.split('\n');
const lineNo = (i: number) => i + 1; // 0-based index -> 1-based line

// --- Locate the moving parts ---------------------------------------------
const gpcIdx = lines.findIndex((l) => l.includes('const getPanelContent = useCallback'));
const settingsCaseIdx = lines.findIndex(
  (l, i) => i > gpcIdx && l.trim().startsWith("case 'SettingsPanel':"),
);
const memoCallIdx = lines.findIndex(
  (l, i) => i > gpcIdx && l.includes('content: getPanelContent(nodeId)'),
);

check('getPanelContent definition found', gpcIdx >= 0);
check("SettingsPanel case found inside getPanelContent", settingsCaseIdx > gpcIdx);
check('activeGlyphs memo calls getPanelContent during render', memoCallIdx > gpcIdx);

// --- Component-scope declarations ----------------------------------------
// `const x = ...`, `const [a, b] = ...`, `const { a, b } = ...`,
// `let x`, `function f` at the App body indent.
const decl = new Map<string, number>();
lines.forEach((l, i) => {
  const m =
    l.match(/^\s{2}(?:const|let|var)\s+([A-Za-z_$][\w$]*)/) ||
    l.match(/^\s{2}function\s+([A-Za-z_$][\w$]*)/);
  if (m && !decl.has(m[1])) decl.set(m[1], lineNo(i));
  const dm = l.match(/^\s{2}const\s+\{\s*([^}]+)\}/);
  if (dm) {
    dm[1].split(',').forEach((p) => {
      const n = p.trim().split(/\s+as\s+|\s*:\s*/)[0];
      if (n && !decl.has(n)) decl.set(n, lineNo(i));
    });
  }
  const da = l.match(/^\s{2}const\s+\[\s*([^\]]+)\]/);
  if (da) {
    da[1].split(',').forEach((p) => {
      const n = p.trim();
      if (n && !decl.has(n)) decl.set(n, lineNo(i));
    });
  }
});

// --- 1. Settings branch identifiers declared before first invocation -----
const settingsBranch = lines.slice(settingsCaseIdx, settingsCaseIdx + 30).join('\n');
const RELAY_IDS = [
  'relayRunning',
  'relayError',
  'relayLastContact',
  'relayToken',
  'handleRelayTokenSave',
  'handleRelayTokenClear',
  'handleRelayRegisterPairing',
  'handleRelayDisconnectAll',
  'handleRelayToggleRunning',
];
for (const id of RELAY_IDS) {
  check(
    `Settings branch reads ${id} — declared before first getPanelContent call`,
    settingsBranch.includes(id) &&
      (decl.get(id) ?? Infinity) < lineNo(memoCallIdx),
    `declared@${decl.get(id) ?? '?'} vs first call@${lineNo(memoCallIdx)}`,
  );
}

// --- 2. Relay block sits above the getPanelContent definition -------------
for (const id of RELAY_IDS) {
  check(
    `relay ${id} declared above getPanelContent definition`,
    (decl.get(id) ?? Infinity) < lineNo(gpcIdx),
    `declared@${decl.get(id) ?? '?'} vs getPanelContent@${lineNo(gpcIdx)}`,
  );
}

// --- 3. General TDZ sweep: nothing in getPanelContent is declared --------
/// --- after its first render-time invocation ------------------------------
const gpcBody = lines.slice(gpcIdx, memoCallIdx).join('\n');
const used = new Set(gpcBody.match(/[A-Za-z_$][\w$]*/g) ?? []);
const late: string[] = [];
for (const id of used) {
  const d = decl.get(id);
  if (d !== undefined && d > lineNo(memoCallIdx)) late.push(`${id}@${d}`);
}
check(
  'no identifier used in getPanelContent is declared after its first invocation (TDZ class)',
  late.length === 0,
  late.length ? `late: ${late.join(', ')}` : '',
);

// --- 4. Settings wiring intact --------------------------------------------
check('SettingsPanel still receives relayRunning', settingsBranch.includes('relayRunning={relayRunning}'));
check('SettingsPanel still receives relayError', settingsBranch.includes('relayError={relayError}'));
check(
  'SettingsPanel still receives relayTokenSet from relayToken',
  settingsBranch.includes('relayTokenSet={relayToken.length > 0}'),
);
check(
  'SettingsPanel still receives the relay handlers',
  ['onRelayTokenSave={handleRelayTokenSave}', 'onRelayToggleRunning={handleRelayToggleRunning}'].every((s) =>
    settingsBranch.includes(s),
  ),
);

console.log(
  failures === 0
    ? 'All round-13 Settings-crash checks passed.'
    : `${failures} check(s) failed.`,
);
if (failures > 0) process.exit(1);

/**
 * Round-7 failure tests (Dec 8, 2026 — live round-6 test, 4 PASS /
 * 5 FAIL, browser-task:91580512-c46b-5d1d-8933-5552bd7652d7).
 *
 * Each FAIL gets checks here so the fix is pinned, not re-broken by
 * the next round. Live-browser confirmation is still required —
 * these tests prove the code does what the fix says, not that the
 * live site glows (AGENTS.md rule 11).
 *
 * Run: npx tsx services/os_round7_fail_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// Minimal localStorage stub, installed before any module loads.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
} as Storage;
(globalThis as unknown as { window: undefined }).window = undefined;

const { effectiveWorkspaceMode, loadConsoleHistory, saveConsoleHistory, loadConsoleLiveEvents, saveConsoleLiveEvents, CONSOLE_HISTORY_KEY, CONSOLE_EVENTS_KEY } = await import('../lib/mobileWorkspace');
const { repairDuplicateDeclarations, repairModuleScript, repairAppHtml, validateAppHtml, assembleSplitParts, buildPart2Prompt } = await import('./appBuilder');
const { preparePreviewHtml, assessRendered, MOUNT_REPORTER_SCRIPT } = await import('./appPreview');
const { TaskEngine } = await import('./TaskEngine');

// ---------------------------------------------------------------- 4 — mode switch
check(
  'phone forces immersive on first load (no explicit choice)',
  effectiveWorkspaceMode(true, 'split') === 'immersive' &&
    effectiveWorkspaceMode(true, 'grid') === 'immersive' &&
    effectiveWorkspaceMode(true, '2d') === '2d',
);
check(
  'phone honours an explicit user choice (the live bug: Split taps did nothing)',
  effectiveWorkspaceMode(true, 'split', true) === 'split' &&
    effectiveWorkspaceMode(true, 'grid', true) === 'grid' &&
    effectiveWorkspaceMode(true, 'immersive', true) === 'immersive',
);
check(
  'desktop is unaffected either way',
  effectiveWorkspaceMode(false, 'split') === 'split' && effectiveWorkspaceMode(false, 'split', true) === 'split',
);
const appTsx = readFileSync('App.tsx', 'utf8');
check(
  'App wires user-initiated mode paths through chooseWorkspaceMode (Header, SettingsPanel, OmniSearch, dispatcher, Workspace2D)',
  appTsx.includes('chooseWorkspaceMode') &&
    appTsx.includes('onWorkspaceModeChange={chooseWorkspaceMode}') &&
    appTsx.includes('setMode: (mode: WorkspaceMode) => chooseWorkspaceMode(mode)') &&
    appTsx.includes('setWorkspaceMode={chooseWorkspaceMode}'),
);
check(
  'crash-cascade paths keep the raw setter (WebGL fallback must still reach the desk)',
  appTsx.includes('WebGL crash captured in Split Mode') && appTsx.includes("setWorkspaceMode('2d')"),
);
const orbSystem = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
check(
  'panel sheets cap to the viewport width (850px sheets cut toolbars off at 640px)',
  orbSystem.includes('panelSheetWidth') && orbSystem.includes('Math.min(850, window.innerWidth - 16)'),
);
// Round 9 (Dec 8, 2026, live failure #1): the old max-md:scale-[0.62]
// shrank the 220px face to ~136px — still a dark disc the size of the
// green core, which read as "a black disc" live. Phones now get the
// 44px mini face (as in Split), so the glowing green core stays
// visible around it and the face covers less of the orbiting panel
// labels; the scale wrapper is gone.
check(
  'narrow face shrinks so it covers less of the orbiting panel labels',
  orbSystem.includes("size={isMobile ? 'mini' : 'stage'}") && !orbSystem.includes('max-md:scale-[0.62]'),
);

// ---------------------------------------------------------------- 5 — console history
check(
  'console history round-trips through localStorage',
  (() => {
    saveConsoleHistory([
      { role: 'user', text: 'Build me a chess game' },
      { role: 'nvk', text: 'Built "chess game" — CODEXA cloud gateway.' },
    ]);
    const loaded = loadConsoleHistory();
    return loaded.length === 2 && loaded[0]!.text === 'Build me a chess game' && loaded[1]!.role === 'nvk';
  })(),
);
check(
  'console live events round-trip through localStorage',
  (() => {
    saveConsoleLiveEvents([{ time: '19:10:00', text: 'Building: split part 1' }]);
    const loaded = loadConsoleLiveEvents();
    return loaded.length === 1 && loaded[0]!.text === 'Building: split part 1';
  })(),
);
check(
  'corrupt stored console values fall back to empty (fresh console), never throw',
  (() => {
    localStorage.setItem(CONSOLE_HISTORY_KEY, '{not json');
    localStorage.setItem(CONSOLE_EVENTS_KEY, '["ok", 42]');
    return loadConsoleHistory().length === 0 && loadConsoleLiveEvents().length === 0;
  })(),
);
check(
  'persisted console entries cap at 50 (newest kept)',
  (() => {
    saveConsoleHistory(Array.from({ length: 80 }, (_, i) => ({ role: 'user' as const, text: `msg ${i}` })));
    const loaded = loadConsoleHistory();
    return loaded.length === 50 && loaded[0]!.text === 'msg 30' && loaded[49]!.text === 'msg 79';
  })(),
);
const commandLayer = readFileSync('components/spatial/NVKCommandLayer.tsx', 'utf8');
check(
  'console hydrates history + live events from storage on mount and persists on change',
  commandLayer.includes('loadConsoleHistory()') &&
    commandLayer.includes('loadConsoleLiveEvents()') &&
    commandLayer.includes('saveConsoleHistory(history)') &&
    commandLayer.includes('saveConsoleLiveEvents(liveEvents)'),
);
check(
  'task engine exposes a hydration flag and a shared startHydration promise',
  (await (async () => {
    const engine = new TaskEngine();
    if (engine.isHydrated()) return false;
    const a = engine.startHydration();
    const b = engine.startHydration();
    if (a !== b) return false;
    await a;
    return engine.isHydrated();
  })()),
);
const monitor = readFileSync('components/panels/SystemMonitorPanel.tsx', 'utf8');
check(
  'System Monitor inits its task list from the engine (no false empty flash) and shows Loading while unhydrated',
  monitor.includes('useState<NVKTask[]>(() => [...taskEngine.getAllTasks()]') &&
    monitor.includes("Loading tasks…") &&
    monitor.includes('tasksHydrated'),
);

// ---------------------------------------------------------------- 2 — builder reliability
const splitHtml = `<!DOCTYPE html><html><head></head><body><script type="module">
let board = new THREE.Mesh(new THREE.BoxGeometry(1,1,1));
board.position.set(0,0,0);
let board = [[1,2],[3,4]];
board[0][0] = 5;
</script></body></html>`;
const fixedDup = repairDuplicateDeclarations(splitHtml);
check(
  'duplicate-declaration repair renames the second declaration and its later uses, leaves part 1 alone',
  fixedDup.includes('let boardPart2 = [[1,2],[3,4]];') &&
    fixedDup.includes('boardPart2[0][0] = 5;') &&
    fixedDup.includes('let board = new THREE.Mesh') &&
    fixedDup.includes('board.position.set(0,0,0);'),
);
check(
  'the repaired duplicate file passes validation',
  validateAppHtml(fixedDup).ok,
  validateAppHtml(fixedDup).errors.join('; '),
);
check(
  'repairAppHtml fixes only when the error names a duplicate',
  (() => {
    const r = repairAppHtml(splitHtml);
    const clean = repairAppHtml(`<!DOCTYPE html><html><head></head><body><script>let x = 1; console.log(x);</script></body></html>`);
    return r.repaired.includes('duplicate-declaration') && validateAppHtml(r.html).ok && clean.repaired.length === 0;
  })(),
);
const classicImport = `<!DOCTYPE html><html><head></head><body><script>
import * as THREE from './three-sandbox/three.module.min.js';
console.log(THREE);
</script></body></html>`;
check(
  'classic-to-module repair promotes an importing classic script and passes validation',
  (() => {
    const fixed = repairModuleScript(classicImport);
    return fixed.includes('<script type="module">') && validateAppHtml(fixed).ok;
  })(),
  validateAppHtml(repairModuleScript(classicImport)).errors.join('; '),
);
check(
  'classic-to-module repair leaves plain classic scripts alone',
  repairModuleScript(`<!DOCTYPE html><html><head></head><body><script>let x = 1;</script></body></html>`) ===
    `<!DOCTYPE html><html><head></head><body><script>let x = 1;</script></body></html>`,
);
check(
  'part-2 prompt lists part-1 declarations so the model need not re-declare',
  buildPart2Prompt('chess', '...tail...', { names: ['board', 'scene'], elementIds: ['turn'] }).includes('do NOT re-declare') &&
    buildPart2Prompt('chess', '...tail...', { names: ['board'], elementIds: [] }).includes('board'),
);
check(
  'split assembly + repair makes a re-declared split valid',
  (() => {
    const part1 = `<!DOCTYPE html><html><head></head><body><script type="module">let board = 1; console.log(board); <!--NVK_PART_SPLIT-->`;
    const part2 = `let board = 2; console.log(board); </script></body></html>`;
    const assembled = assembleSplitParts(part1, part2);
    if (!assembled) return false;
    const r = repairAppHtml(assembled);
    return r.repaired.includes('duplicate-declaration') && validateAppHtml(r.html).ok;
  })(),
);
const appBuilder = readFileSync('services/appBuilder.ts', 'utf8');
check(
  'buildApp retries the whole pipeline (3 attempts, backoff) with real progress reporting',
  appBuilder.includes('maxAttempts ?? 3') &&
    appBuilder.includes("opts.onProgress?.('generate', attempt") &&
    appBuilder.includes('1500 * attempt') &&
    appBuilder.includes('after ${maxAttempts} pipeline attempts'),
);
const registry = readFileSync('src/nvk/capabilities/CanonicalCapabilityRegistry.ts', 'utf8');
check(
  'software.generate publishes build progress to the live feed',
  registry.includes('APP_BUILD_PROGRESS') && registry.includes('onProgress:'),
);

// ---------------------------------------------------------------- 3 — mount reporter honesty
check(
  'reporter is injected at the TOP of <head>, before any app script (was </body>, after app scripts)',
  (() => {
    const app = `<!DOCTYPE html><html><head><style>body{margin:0}</style></head><body><h1>Hi</h1><script>let x = 1;</script></body></html>`;
    const { html, errors } = preparePreviewHtml(app);
    if (errors.length > 0) return false;
    const reporterAt = html.indexOf('nvk-app-mounted');
    return reporterAt > -1 && reporterAt < html.indexOf('let x = 1;') && reporterAt < html.indexOf('</head>');
  })(),
);
check(
  'reporter listens for unhandledrejection and runs the rendered check on load',
  MOUNT_REPORTER_SCRIPT.includes('unhandledrejection') && MOUNT_REPORTER_SCRIPT.includes('assessRendered(document)'),
);
check(
  'assessRendered: visible text counts as rendered',
  assessRendered({ body: { innerText: '  Hello world  ', querySelectorAll: () => [] } }).rendered === true,
);
check(
  'assessRendered: empty body with no canvas is not rendered',
  (() => {
    const a = assessRendered({ body: { innerText: '   ', querySelectorAll: () => [] } });
    return a.rendered === false && a.detail.includes('no visible text');
  })(),
);
check(
  'assessRendered: a 2D canvas that painted distinct pixels is rendered',
  (() => {
    const canvas = {
      width: 4, height: 4,
      getContext: (kind: string) => kind === '2d'
        ? { getImageData: () => ({ data: new Uint8ClampedArray([0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255]) }) }
        : null,
    };
    return assessRendered({ body: { innerText: '', querySelectorAll: () => [canvas] } }).rendered === true;
  })(),
);
check(
  'assessRendered: a 2D canvas that never drew (all transparent) is not rendered',
  (() => {
    const canvas = {
      width: 4, height: 4,
      getContext: (kind: string) => kind === '2d'
        ? { getImageData: () => ({ data: new Uint8ClampedArray(4 * 4 * 4) }) }
        : null,
    };
    return assessRendered({ body: { innerText: '', querySelectorAll: () => [canvas] } }).rendered === false;
  })(),
);
check(
  'assessRendered: a WebGL canvas is unverifiable (null), not a false pass or fail',
  (() => {
    const canvas = { width: 4, height: 4, getContext: (kind: string) => (kind === 'webgl' ? {} : null) };
    const a = assessRendered({ body: { innerText: '', querySelectorAll: () => [canvas] } });
    return a.rendered === null && a.detail.includes('WebGL');
  })(),
);
const previewPanel = readFileSync('components/panels/AppPreviewPanel.tsx', 'utf8');
check(
  'panel treats rendered:false as a mount failure (never "App started ✓" for a blank iframe)',
  previewPanel.includes('rendered === false') && previewPanel.includes('App loaded but rendered nothing'),
);
check(
  'panel uses a dark iframe background and reports a blocked popup for Open in new tab',
  previewPanel.includes('bg-slate-950 rounded-lg') && previewPanel.includes('Popup blocked'),
);

// ---------------------------------------------------------------- 1 — core glow
check(
  // Round 10 (Dec 8, 2026, live failure #1): the composer moved out
  // of the component into services/orbComposer.ts (explicit
  // UnsignedByteType target). The bloom values 0.9/0.4 are pinned
  // there as ORB_BLOOM_THRESHOLD / ORB_BLOOM_STRENGTH; the component
  // must use the helper.
  'immersive bloom only blooms the brightest peaks (threshold 0.9, strength 0.4 — was 0.5/0.7, bloomed the whole core white)',
  readFileSync('services/orbComposer.ts', 'utf8').includes('bloomPass.threshold = ORB_BLOOM_THRESHOLD;') &&
    readFileSync('services/orbComposer.ts', 'utf8').includes('bloomPass.strength = ORB_BLOOM_STRENGTH;') &&
    readFileSync('services/orbComposer.ts', 'utf8').includes('export const ORB_BLOOM_THRESHOLD = 0.9;') &&
    readFileSync('services/orbComposer.ts', 'utf8').includes('export const ORB_BLOOM_STRENGTH = 0.4;') &&
    orbSystem.includes('createImmersiveComposer'),
);
check(
  // Round 8 (Dec 8, 2026, live failure #1 — fourth straight live
  // fail): the round-7 pin checked for the per-channel cap
  // `lighting = min(lighting, vec3(1.1));` — that cap IS the
  // blowout: it clips green and blue INDEPENDENTLY, so at the cap
  // both sit at 1.1 and the disc reads cyan-white through ACES +
  // bloom. The cap was removed and replaced by a hue-preserving
  // pair: blue capped RELATIVE to green (never above 55% of green),
  // and the whole vector scales down when its max channel exceeds
  // 1.1, so the hue survives the clamp. A bright orb is now bright
  // GREEN; it cannot go white. (Same pin updated in
  // os_orb_core_glow_test.ts.)
  'immersive shader lighting is hue-preserving capped at 1.1 (blue relative to green, vector scale — not a per-channel clip)',
  orbSystem.includes('lighting.b = min(lighting.b, lighting.g * 0.55);')
    && orbSystem.includes('if (maxChannel > 1.1) lighting *= 1.1 / maxChannel;')
    && !orbSystem.includes('lighting = min(lighting, vec3(1.1));'),
);
check(
  'immersive rim multiplier lowered to 1.8 and ultraviolet stream mix to 0.2 (was 3.0 / 0.45)',
  orbSystem.includes('rimIntensity * 1.8') && orbSystem.includes('flowLine * 0.2'),
);
check(
  'deterministic CSS glow underlay is wired in both modes and in the black fallback',
  orbSystem.includes('CssOrbGlow') &&
    readFileSync('components/three/JarvisDesktop3D.tsx', 'utf8').includes('<CssOrbGlow />') &&
    readFileSync('components/visuals/CssOrbGlow.tsx', 'utf8').includes('radial-gradient(circle, rgba(0,255,136,0.92)'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll round-7 checks passed.');

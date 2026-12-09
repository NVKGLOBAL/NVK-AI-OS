/**
 * NVK OS round-6 P0 test (Dec 8, 2026).
 *
 * The live browser test (Dec 8, 2026 18:07-18:18 PT, entry
 * index-CdOu4_Zt.js) passed 3 of 9 and failed 6. Each section below
 * pins one fail's fix at the level Node can verify; the React-side
 * seams (console gating, undock, face hiding, OutputPass wiring) are
 * asserted against the shipped source, and the live browser test
 * remains the arbiter for all six (AGENTS.md rule 11).
 *
 *   1. Core glow, both modes — Split: the uniform additive
 *      atmosphere (opacity 0.45) washed the stream bands into a flat
 *      pale disc, particles were sub-pixel (0.035 world units), and a
 *      76px face covered ~88% of the ~86px core. Immersive: the
 *      composer had no OutputPass, so HDR core values clipped to a
 *      flat white disc. FPS windows swung 9/60/6/8/0/7 (stall windows
 *      reported as 0 FPS, no smoothing).
 *   2. Chess generated but does not render — split assembly corrupted
 *      output when part 2 repeated the document or led with prose,
 *      and validation let bare-'three' imports (no import map) and
 *      unbalanced script tags through; the preview served blob: URLs
 *      with no base, so relative imports could never resolve, and a
 *      broken app showed a black page with no signal.
 *   3. Aether Drift never routed — IntentEngine rule 8 used \bgame\b
 *      (never matches "games") and had no visualization noun, so
 *      "make games people would play" classified `unknown`.
 *   4. 3D viz false claim — the brain fallback was fed history
 *      containing Evidence blocks and mimicked a save claim; and
 *      software.generate claimed a save without verifying it.
 *   5. Dock/overlay covers controls — the console auto-expanded over
 *      the panel bed, could not be dragged away in Desk mode, and the
 *      immersive face (z-20) sat over open node panels.
 *   6. Tasks do not persist (regression) — localStorage was the only
 *      store and persist() swallowed every error; a task whose
 *      result could not be stringified broke all later persists.
 *      The Document panel also reverted to a blank template on
 *      reload (the open-doc id lived only in React state).
 *
 * Pure-module test — no server, no DOM, no model. localStorage is
 * stubbed BEFORE any import (dynamic imports, top-level await).
 *
 * Run: npx tsx services/os_round6_fail_test.ts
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

const { extractHtml, assembleSplitParts, validateAppHtml, validateChessApp, stripLeadingProse, isGameRequest } = await import('./appBuilder');
const { preparePreviewHtml } = await import('./appPreview');
const { intentEngine } = await import('../src/nvk/intent/IntentEngine');
const { stripEvidenceFromBrainText, BRAIN_NO_CLAIMS_INSTRUCTION } = await import('./osNoModelAnswers');
const { AGENT_CORE_FRAGMENT_SHADER, AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER, AGENT_CORE_PARTICLE_SIZE } = await import('../components/three/AgentCore');
const { TaskEngine, TASK_STORAGE_KEY, toPersistedTask } = await import('./TaskEngine');
const { readLastDocumentId, storeLastDocumentId, LAST_DOCUMENT_KEY } = await import('./DocumentStore');
const { registerOsPanelBridge, resetOsPanelBusStore } = await import('../lib/stores/osPanelBusStore');
const { dispatchPanelCommand } = await import('./OsPanelCommandDispatcher');

// ---------------------------------------------------------------- 1 — core glow
check(
  'atmosphere shader is rim-only (alpha = rim * intensity, no constant wash)',
  AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER.includes('pow(1.0 - facing') &&
    AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER.includes('rim * uIntensity') &&
    !/gl_FragColor\s*=\s*vec4\(uColor,\s*[0-9.]+\)/.test(AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER),
  AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER.slice(0, 200),
);
check(
  // Round 8 (Dec 8, 2026, live failure #1 — split core was a dark
  // disc): the round-6 pin held the deep band at 0.30 green so
  // streams would read against it — but live, 0.30 read as a dark
  // disc with a thin green ring, not a glowing orb. The band is now
  // 0.55 green: the centre is luminous (G >= 0.45, pinned in
  // os_agent_core_test.ts) and the streams still read because they
  // sit ABOVE the band (wider stream thresholds 0.40/0.45). The
  // behavioural proof is the shader math in os_agent_core_test.ts,
  // not this literal.
  'core deep band is luminous green so the split core glows (was 0.30 — read as a dark disc live)',
  AGENT_CORE_FRAGMENT_SHADER.includes('vec3(0.03, 0.55, 0.22)'),
);
check(
  'particle size is visible at Split camera distance (0.16 world units ≈ 2.7px, was 0.035 ≈ 0.6px)',
  AGENT_CORE_PARTICLE_SIZE === 0.16,
  String(AGENT_CORE_PARTICLE_SIZE),
);
const orbSystem = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
check(
  // Round 10 (Dec 8, 2026, live failure #1): the composer moved out
  // of the component into services/orbComposer.ts (explicit
  // UnsignedByteType target — the default HalfFloat target died when
  // a pass sampled the read buffer). The OutputPass still ends the
  // chain, now in the helper; the component must use the helper.
  'immersive composer ends with an OutputPass (sRGB + tone mapping after bloom)',
  readFileSync('services/orbComposer.ts', 'utf8').includes("import { OutputPass }") &&
    readFileSync('services/orbComposer.ts', 'utf8').includes('composer.addPass(new OutputPass())') &&
    orbSystem.includes('createImmersiveComposer'),
);
check(
  'immersive renderer tone-maps HDR core values instead of clipping white',
  orbSystem.includes('THREE.ACESFilmicToneMapping'),
);
check(
  'immersive reports FPS into the orb guard (was Split-only, so mobile had no guard)',
  orbSystem.includes('reportOrbFps(') && orbSystem.includes("window.addEventListener('nvk-orb-perf'"),
);
const jarvis = readFileSync('components/three/JarvisDesktop3D.tsx', 'utf8');
check(
  'Split FPS meter smooths windows (EMA) and skips stalled windows instead of reporting 0',
  jarvis.includes('fpsEmaRef') && jarvis.includes('accumulatedTime.current <= 3000'),
);
const avatarFace = readFileSync('components/visuals/NvkAvatarFace.tsx', 'utf8');
check(
  'split-stage face has a 44px mini size (was 76px over an ~86px core)',
  avatarFace.includes("'mini'") && avatarFace.includes('w-[44px]'),
);
const appTsx = readFileSync('App.tsx', 'utf8');
check('split stage uses the mini face', appTsx.includes('size="mini"'));

// ---------------------------------------------------------------- 2 — chess builder
const CHESS_HEAD = `<!DOCTYPE html>
<html><head><style>body{background:#000;color:#fff}</style>
<script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script>
</head><body><div id="turn">Turn: White</div><button>New Game</button>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
function legalMoves(piece){return [];}
function minimax(depth){return 0;}
function status(){ if (false) return 'stalemate'; return 'checkmate'; }
window.NVKChess = { move: () => {}, getState: () => ({}) };
// Round 11 (Dec 9, 2026): a chess file without a render loop is not
// a valid generated app any more — the live round-10 chess app built
// a scene and never drew it, and validateChessApp now requires the
// loop + a renderer.render call. This mock of model output carries
// the loop the new part-1 prompt demands (renderer + animate).
var renderer = new THREE.WebGLRenderer();
function animate(){ requestAnimationFrame(animate); renderer.render(scene, camera); }
animate();
`;
const CHESS_TAIL = `
</script>
</body>
</html>`;
const fullChess = `${CHESS_HEAD}${CHESS_TAIL}`;

// extractHtml: the fenced block holding the document wins, not the first fence.
const multiFence = 'Here is a snippet:\n```js\nconst x = 1;\n```\nAnd the file:\n```html\n' + fullChess + '\n```\nDone.';
const extracted = extractHtml(multiFence);
check(
  'extractHtml picks the fenced block containing the document, not the first fence',
  extracted !== null && extracted.startsWith('<!DOCTYPE html>') && extracted.includes('legalMoves'),
  (extracted ?? '').slice(0, 80),
);
check(
  'extractHtml strips leftover fence markers from the file',
  extracted !== null && !extracted.includes('```'),
);

// assembleSplitParts: part 2 repeats the whole document.
const part1 = fullChess.slice(0, fullChess.indexOf('function minimax'));
const part2Repeat = '```html\n' + fullChess + '\n```';
const assembledRepeat = assembleSplitParts(part1, part2Repeat);
check(
  'split assembly survives part 2 repeating the whole document (no body HTML inside the script)',
  assembledRepeat !== null && validateAppHtml(assembledRepeat).ok && validateChessApp(assembledRepeat).ok &&
    (assembledRepeat.match(/<!doctype html>/gi) ?? []).length === 1 &&
    (assembledRepeat.match(/<script[^>]*type="importmap"/gi) ?? []).length === 1,
  assembledRepeat === null
    ? 'null'
    : `${validateAppHtml(assembledRepeat).errors.join('; ')} | ${validateChessApp(assembledRepeat).errors.join('; ')}`,
);
check(
  'repeated-document assembly dedupes the re-declared import (a duplicate import is a runtime SyntaxError)',
  assembledRepeat !== null && (assembledRepeat.match(/import \* as THREE from 'three';/g) ?? []).length === 1,
  assembledRepeat === null ? 'null' : String((assembledRepeat.match(/import \* as THREE from 'three';/g) ?? []).length),
);
// assembleSplitParts: part 2 starts with unfenced prose.
const part2Prose = "Sure, here is the rest of the code:\nfunction minimax(depth){return 0;}\nfunction status(){ if (false) return 'stalemate'; return 'checkmate'; }\nwindow.NVKChess = { move: () => {}, getState: () => ({}) };\nvar renderer = new THREE.WebGLRenderer();\nfunction animate(){ requestAnimationFrame(animate); renderer.render(scene, camera); }\nanimate();\n</script>\n</body>\n</html>";
const assembledProse = assembleSplitParts(part1, part2Prose);
check(
  'split assembly survives leading prose in part 2',
  assembledProse !== null && validateAppHtml(assembledProse).ok && validateChessApp(assembledProse).ok &&
    !assembledProse.includes('Sure, here is'),
  assembledProse === null
    ? 'null'
    : `${validateAppHtml(assembledProse).errors.join('; ')} | ${validateChessApp(assembledProse).errors.join('; ')}`,
);
check(
  'stripLeadingProse drops prose lines and keeps code lines',
  stripLeadingProse("Sure, here is the rest:\nfunction foo(){}").startsWith('function foo'),
  stripLeadingProse("Sure, here is the rest:\nfunction foo(){}"),
);

// validateAppHtml gaps: bare 'three' import, CDN import, unbalanced script tags.
const bareThree = `<!DOCTYPE html><html><head></head><body><script type="module">
import * as THREE from 'three';
const x = 1;
</script></body></html>`;
check(
  "validateAppHtml rejects a bare 'three' import with no import map (dies at runtime)",
  !validateAppHtml(bareThree).ok && validateAppHtml(bareThree).errors.some((e) => e.includes('import map')),
  validateAppHtml(bareThree).errors.join('; '),
);
const cdnImport = `<!DOCTYPE html><html><head></head><body><script type="module">
import * as THREE from 'https://cdn.example.com/three.js';
const x = 1;
</script></body></html>`;
check(
  'validateAppHtml rejects CDN module imports (apps must be self-contained)',
  !validateAppHtml(cdnImport).ok && validateAppHtml(cdnImport).errors.some((e) => e.includes('CDN')),
  validateAppHtml(cdnImport).errors.join('; '),
);
const earlyClose = `<!DOCTYPE html><html><head></head><body><script type="module">
const s = "</scr" + "ipt>";
const x = 1;
</script></body></html>`;
const literalClose = `<!DOCTYPE html><html><head></head><body><script type="module">
const s = "</script>";
const x = 1;
</script></body></html>`;
check(
  'validateAppHtml rejects a literal </script> inside the code (closes the script early, rest shows as page text)',
  !validateAppHtml(literalClose).ok && validateAppHtml(literalClose).errors.some((e) => e.includes('unbalanced')),
  validateAppHtml(literalClose).errors.join('; '),
);
check('validateAppHtml still accepts the valid chess file', validateAppHtml(fullChess).ok, validateAppHtml(fullChess).errors.join('; '));
check('a split string-concatenated </scr"+"ipt> is not a false positive', validateAppHtml(earlyClose).ok);

// preparePreviewHtml: base href + mount reporter + honest refusal.
const prepared = preparePreviewHtml(fullChess);
check(
  'preview copy injects a <base href> so relative imports resolve in srcDoc AND blob tabs',
  prepared.errors.length === 0 && prepared.html.includes('<base href='),
  prepared.errors.join('; '),
);
check(
  'preview copy injects the mount reporter (no more silent black pages)',
  prepared.html.includes('nvk-app-mounted') && prepared.html.includes('nvk-app-error'),
);
const badPrepared = preparePreviewHtml(bareThree);
check(
  'preview refuses invalid apps with real errors instead of a black iframe',
  badPrepared.html === '' && badPrepared.errors.length > 0,
  badPrepared.errors.join('; '),
);

// ---------------------------------------------------------------- 3 — routing
check(
  'Aether Drift prompt routes to generation (plural "games")',
  intentEngine.classify('Tailored to test to see if an ai can make games people would play.').intent === 'software_generation',
  intentEngine.classify('Tailored to test to see if an ai can make games people would play.').intent,
);
check(
  '"Build an Orbiting Particles 3D visualization" routes to generation',
  intentEngine.classify('Build an Orbiting Particles 3D visualization').intent === 'software_generation',
);
check(
  'ordinary build requests still route ("Build an app that tracks my daily todos")',
  intentEngine.classify('Build an app that tracks my daily todos').intent === 'software_generation',
);
check(
  'a plain question does not route to generation',
  intentEngine.classify('What is the weather today?').intent !== 'software_generation',
);
check('isGameRequest covers "games people would play"', isGameRequest('Tailored to test to see if an ai can make games people would play.'));

// ---------------------------------------------------------------- 4 — no false claims
const claimedHistory =
  'Built "3D holographic chess" — CODEXA cloud gateway. Saved in File System as "3D holographic chess (app)".\n\nEvidence:\n- [artifact_created] art-app-1796782201084';
const stripped = stripEvidenceFromBrainText(claimedHistory);
check(
  'brain history strip removes Evidence blocks and artifact ids the model would mimic',
  !stripped.includes('Evidence:') && !stripped.includes('art-app-1796782201084') && !stripped.includes('[artifact_created]'),
  stripped,
);
check(
  'brain history strip removes save claims but keeps the message body',
  !stripped.includes('Saved in File System') && stripped.includes('Built "3D holographic chess"'),
  stripped,
);
check(
  'brain system prompt forbids save/create claims',
  BRAIN_NO_CLAIMS_INSTRUCTION.includes('never claim') && BRAIN_NO_CLAIMS_INSTRUCTION.includes('NOT built'),
);
const registrySrc = readFileSync('src/nvk/capabilities/CanonicalCapabilityRegistry.ts', 'utf8');
check(
  'software.generate verifies the save by reading the artifact and the document back before claiming it',
  registrySrc.includes('artifactRegistry.getArtifact(artifactId)') && registrySrc.includes('documentStore.getDocument(saved.id)') &&
    registrySrc.includes('could not be verified'),
);
resetOsPanelBusStore();
const bridgeCalls: string[] = [];
registerOsPanelBridge({
  openPanel: (id: string) => { bridgeCalls.push(`open:${id}`); return true; },
  closePanel: (id: string) => { bridgeCalls.push(`close:${id}`); return true; },
  focusPanel: (id: string) => { bridgeCalls.push(`focus:${id}`); return true; },
});
const unknownApp = dispatchPanelCommand('open the Orbiting Particles visualization in App Preview');
check(
  'opening an unbuilt app says so plainly and opens App Preview (no "couldn\'t find a panel" lie)',
  unknownApp.handled === true && unknownApp.ok === false &&
    (unknownApp.reason ?? '').includes('No built app matches') &&
    bridgeCalls.includes('open:AppPreviewPanel'),
  JSON.stringify(unknownApp),
);

// ---------------------------------------------------------------- 5 — dock / overlay
const consoleSrc = readFileSync('components/spatial/NVKCommandLayer.tsx', 'utf8');
check(
  'console takes a panel-in-front signal',
  consoleSrc.includes('isPanelInFront'),
);
check(
  'console never auto-expands over a panel in front',
  consoleSrc.includes('!isPanelInFront') && consoleSrc.includes('never auto-expand over a panel'),
);
check(
  'a panel opening in front collapses an expanded console (manual re-expand respected)',
  consoleSrc.includes('panelInFrontRef') && consoleSrc.includes('Only the false→true transition'),
);
check(
  'Desk-mode console undocks by dragging its header (was undraggable)',
  consoleSrc.includes('setIsUndocked(true)') && consoleSrc.includes('undocks it'),
);
check(
  'Reset Position re-docks an undocked Desk console',
  consoleSrc.includes('setIsUndocked(false)'),
);
check(
  // Round 8: the signal now also covers open split-bed panels
  // (openNodeIds) — a panel open in the split bed is just as much
  // "in front" as a focused or pinned one, and the console must not
  // auto-expand over it either.
  'App passes the panel-in-front signal (focused panel or pinned / split-bed panels)',
  appTsx.includes('isPanelInFront={focusedPanelId !== null || activeCluster.pinnedPanelIds.length > 0 || activeCluster.openNodeIds.length > 0}'),
);
check(
  'immersive face hides while any panel is open (was z-20 over panel content)',
  orbSystem.includes('openNodeIds.length === 0') && orbSystem.includes('the face hides; it returns when the last panel'),
);

// ---------------------------------------------------------------- 6 — tasks + last document
const circular: Record<string, unknown> = { a: 1 };
circular.self = circular;
const persistedCircular = toPersistedTask({
  id: 'task-circ', objective: 'circular result', status: 'COMPLETED', progress: 100,
  startTime: 1, lastUpdate: 1, result: circular,
} as never);
check(
  'an unserializable (circular) task result is dropped, never fatal to the persist',
  persistedCircular.result === undefined && persistedCircular.objective === 'circular result',
  JSON.stringify(persistedCircular).slice(0, 120),
);
const engine1 = new TaskEngine();
const circTask = engine1.createTask('task with circular result');
engine1.completeTask(circTask.id, 'COMPLETED', circular);
let storedJson = '';
try {
  storedJson = store.get(TASK_STORAGE_KEY) ?? '';
  JSON.parse(storedJson);
  check('persist with a circular result still writes parseable JSON (was the silent wipe)', true);
} catch (e) {
  check('persist with a circular result still writes parseable JSON (was the silent wipe)', false, String(e));
}
const engine2 = new TaskEngine();
const reloadedCirc = engine2.getTask(circTask.id);
check(
  'task with an unserializable result still reloads after a reload (objective + status kept, result dropped)',
  !!reloadedCirc && reloadedCirc.status === 'COMPLETED' && reloadedCirc.objective === 'task with circular result',
  JSON.stringify(reloadedCirc),
);
const health = engine2.getStorageHealth();
check('persist health reports localStorage OK after a good write', health.localStorageOk === true, JSON.stringify(health));
const hydrated = await engine2.hydrateFromIndexedDb();
check('IndexedDB hydration is a no-op without IndexedDB (Node) and never throws', hydrated === 0, String(hydrated));
check('last-document pointer round-trips through localStorage', (() => {
  storeLastDocumentId('doc-123');
  return readLastDocumentId() === 'doc-123' && LAST_DOCUMENT_KEY === 'nvk-last-document-id';
})(), readLastDocumentId() ?? '(null)');
const docWorkspace = readFileSync('components/panels/DocumentWorkspace.tsx', 'utf8');
check(
  'Document Workspace falls back to the last-opened document on mount (no more blank template on reload)',
  docWorkspace.includes('readLastDocumentId()') && docWorkspace.includes('storeLastDocumentId(stored.id)'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll round-6 P0 checks passed.');

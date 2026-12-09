/**
 * NVK OS round-5 fail-5 test (Dec 8, 2026).
 *
 * Live failure: "Build a 3D visualization with orbiting particles"
 * reported success but never appeared in App Preview (only "Chess"
 * listed) and was not in File System; asking to open it failed with
 * "I couldn't find a panel called 'the Orbiting Particles
 * visualization in App Preview'".
 *
 * Root causes, all three:
 *   (a) ArtifactRegistry was in-memory only — a reload wiped every
 *       built app, so App Preview only ever listed what was built
 *       since the last reload;
 *   (b) software.generate never saved the built app anywhere the
 *       File System could see;
 *   (c) the dispatcher only resolved panel ids, never built apps.
 * Fixes: registry persists to localStorage (byte-budgeted,
 * newest-first); software.generate also saves the app as a real
 * .html document in the store; the dispatcher resolves a built app
 * and opens it selected in App Preview.
 *
 * Pure-module test — no server, no DOM, no model. localStorage is
 * stubbed BEFORE any registry import (dynamic imports, top-level
 * await) so the persistence path runs in Node.
 *
 * Run: npx tsx services/os_round5_fail5_test.ts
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

// Minimal localStorage stub, installed before the registry loads.
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => { store.clear(); },
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
} as Storage;
// window does not exist in Node — the selection helper guards it.
(globalThis as unknown as { window: undefined }).window = undefined;

const { ArtifactRegistry, artifactRegistry } = await import('../src/nvk/artifacts/ArtifactRegistry');
const { registerOsPanelBridge, resetOsPanelBusStore } = await import('../lib/stores/osPanelBusStore');
const { dispatchPanelCommand, resolveBuiltApp } = await import('./OsPanelCommandDispatcher');
const { readSelectedAppPreviewArtifact } = await import('./appPreviewSelection');

// 1 — persistence: a fresh registry instance loads what an earlier
// one saved; createArtifact writes JSON under the artifacts key.
const reg1 = new ArtifactRegistry();
reg1.createArtifact({
  id: 'art-app-1', title: 'Orbiting Particles', type: 'app',
  createdAt: new Date().toISOString(), taskId: 't', status: 'created',
  content: '<!DOCTYPE html><html><body>x</body></html>',
});
const persisted = store.get('nvk-artifacts-v1') ?? '';
check('registry persists created artifacts to localStorage', persisted.includes('art-app-1') && persisted.includes('Orbiting Particles'), persisted.slice(0, 80));
const reg2 = new ArtifactRegistry();
check('a fresh registry instance loads persisted artifacts (reload-safe)', reg2.getArtifact('art-app-1')?.title === 'Orbiting Particles');
const reg3 = new ArtifactRegistry();
reg3.createArtifact({
  id: 'art-app-2', title: 'Chess 3D', type: 'app',
  createdAt: new Date().toISOString(), taskId: 't', status: 'created',
  content: '<!DOCTYPE html><html><body>y</body></html>',
});
check(
  'newest-first persistence keeps both apps under the budget',
  new ArtifactRegistry().getAllArtifacts().length >= 2,
  `got ${new ArtifactRegistry().getAllArtifacts().length}`,
);
// A corrupt persisted value never breaks the registry.
store.set('nvk-artifacts-v1', '{not json');
check('corrupt persisted artifacts fall back to an empty registry', new ArtifactRegistry().getAllArtifacts().length === 0);
store.delete('nvk-artifacts-v1');

// 2 — dispatcher resolves built apps, not just panels.
artifactRegistry.createArtifact({
  id: 'art-app-viz', title: 'Orbiting Particles Visualization', type: 'app',
  createdAt: new Date().toISOString(), taskId: 't', status: 'created',
  content: '<!DOCTYPE html><html><body>viz</body></html>',
});
artifactRegistry.createArtifact({
  id: 'art-app-chess', title: '3D Holographic Chess', type: 'app',
  createdAt: new Date().toISOString(), taskId: 't', status: 'created',
  content: '<!DOCTYPE html><html><body>chess</body></html>',
});
const resolved = resolveBuiltApp('the Orbiting Particles visualization in App Preview');
check('resolveBuiltApp strips "in App Preview" and finds the app', resolved.artifact?.id === 'art-app-viz', JSON.stringify(resolved));
check('resolveBuiltApp returns null for an unbuilt app', resolveBuiltApp('the Moon Base simulator in App Preview').artifact === null);
artifactRegistry.createArtifact({
  id: 'art-app-viz2', title: 'Orbiting Particles Deluxe', type: 'app',
  createdAt: new Date().toISOString(), taskId: 't', status: 'created',
  content: '<!DOCTYPE html><html><body>viz2</body></html>',
});
const ambiguous = resolveBuiltApp('Orbiting Particles');
check('resolveBuiltApp reports ambiguity instead of guessing', ambiguous.artifact === null && (ambiguous.ambiguous?.length ?? 0) === 2, JSON.stringify(ambiguous.ambiguous));

resetOsPanelBusStore();
const bridgeCalls: string[] = [];
registerOsPanelBridge({
  openPanel: (id: string) => { bridgeCalls.push(`open:${id}`); return true; },
  closePanel: (id: string) => { bridgeCalls.push(`close:${id}`); return true; },
  focusPanel: (id: string) => { bridgeCalls.push(`focus:${id}`); return true; },
});
const opened = dispatchPanelCommand('open the 3D Holographic Chess in App Preview');
check(
  '"open the 3D Holographic Chess in App Preview" opens App Preview with the app selected',
  opened.handled === true && opened.ok === true && bridgeCalls.includes('open:AppPreviewPanel') &&
    (opened.confirmation ?? '').includes('3D Holographic Chess') &&
    readSelectedAppPreviewArtifact() === 'art-app-chess',
  JSON.stringify(opened),
);
const unknownApp = dispatchPanelCommand('open the Moon Base simulator in App Preview');
check(
  // Dec 8, 2026 (round-6 live failure #4): the old wording ("couldn't
  // find a panel") was itself the lie — the user named an APP, not a
  // panel. The honest refusal names the missing app, lists what IS
  // built, and opens App Preview so the user sees the real list.
  'opening an unbuilt app names the missing app and opens App Preview (no fake open, no panel lie)',
  unknownApp.handled === true && unknownApp.ok === false &&
    (unknownApp.reason ?? '').includes('No built app matches') &&
    bridgeCalls.includes('open:AppPreviewPanel'),
  JSON.stringify(unknownApp),
);

// 3 — the seams exist in the shipped code.
const registry = readFileSync('src/nvk/capabilities/CanonicalCapabilityRegistry.ts', 'utf8');
check(
  'software.generate saves the built app to File System as a real document',
  registry.includes("documentStore.createDocument") && registry.includes('(app)'),
  'no DocumentStore save in software.generate',
);
const panel = readFileSync('components/panels/AppPreviewPanel.tsx', 'utf8');
check(
  'App Preview picks up a dispatcher-selected app (event + stored id)',
  panel.includes('APP_PREVIEW_SELECT_EVENT') && panel.includes('readSelectedAppPreviewArtifact'),
  'no selection handoff in AppPreviewPanel',
);
check(
  'App Preview refreshes on window focus (never a stale list)',
  panel.includes("window.addEventListener('focus'"),
  'no focus refresh in AppPreviewPanel',
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll round-5 fail-5 checks passed.');

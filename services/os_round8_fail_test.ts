/**
 * NVK OS round-8 fail test (Dec 8, 2026 — live round-7 test, 3 PASS / 6 FAIL).
 *
 * The round-7 live test (browser-task c1270b2e, entry index-D45OKTWk.js,
 * ~640px phone viewport) failed six things. Each section pins the fix
 * so the next round cannot regress it silently:
 *
 *  1. CORE GLOW — split showed a dark disc, immersive a blown-out white
 *     wireframe sphere. Root causes, proven from the live bundle:
 *     (a) Split: the round-7 deep band (0.30 green) overshot the pale-disc
 *     fix — the disc read dark. (b) Immersive: capping the OUTPUT
 *     (min(lighting, 1.1)) did not stop the blowout — with flowFactor
 *     4.0 and gridFactor 2.2 the glow SUM hit ~3.9 face-on, so the whole
 *     disc sat AT the 1.1 cap, a uniform max-bright cyan that reads as
 *     a blown-out white wireframe sphere through ACES + bloom. Fixed by
 *     rebalancing (coreGlow stays 0.65, flow/grid 1.5/1.2, sum bounded
 *     at 1.6) and brightening the Split deep band to 0.55 with wider
 *     stream bands. The shader-math pins live in os_agent_core_test.ts
 *     and os_orb_core_glow_test.ts; this file pins the source markers.
 *  2. CHESS / AETHER DRIFT / 3D VIZ — all three showed "No start signal
 *     from the app after 5s". ROOT CAUSE, proven by extracting the
 *     reporter from the LIVE bundle: the minifier renamed
 *     assessRendered -> yx, but the load handler inside the reporter
 *     template literal still called assessRendered(document) — a
 *     ReferenceError swallowed by the try/catch, so postMessage never
 *     ran for ANY app. In dev/tsx the names matched, so the Node tests
 *     passed while the production bundle was broken. Fixed by binding
 *     the serialized function to a const named assessRendered. This
 *     file runs the reporter in a VM with the function renamed the way
 *     esbuild renames it and asserts the mount message still posts.
 *     The panel also moved its mount listener to useLayoutEffect
 *     (a passive effect runs after paint; a small inline-only app can
 *     post its mount message before the listener exists).
 *     Generation reliability: a failed game split no longer falls
 *     through to the single attempt + repair retry (a single call
 *     cannot fit a full game) — pinned in appBuilder_test.ts.
 *  4. RESEARCH (REGRESSION) — bare "Research the Texas solar market"
 *     was answered inline in ~1s from raw unfiltered Wikipedia hits,
 *     ZERO .md documents. The round-6 pin ("bare research stays
 *     web_research") IS the regression: the relevance filter and the
 *     document seam live only in the research.report pipeline. Bare
 *     research now routes to research_report. Pinned in
 *     research_report_test.ts and os_chat_intercepts_test.ts; asserted
 *     again here as the round-8 regression pin.
 *  6. MODE SWITCH + NARROW — the mode switch itself works, but at
 *     ~640px: the Lattice Manager capsule (fixed, top 64px, right-3)
 *     sat directly on the stage badge ("3D STAGE" + "Voice: Off") and
 *     its dropdown covered the System Monitor title; the fixed console
 *     bar covered the App Preview iframe (sliders / Start Game
 *     unclickable); the console sheet overflowed the viewport and the
 *     Send button was cut off with the placeholder truncated to
 *     "Ask NVI". Fixed: capsule docks bottom-right above the console
 *     and opens upward; the content area ends 136px above the viewport
 *     bottom on phones; the console sheet cannot overflow horizontally
 *     and Send is icon-only below 420px.
 *
 * Run: npx tsx services/os_round8_fail_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';
import * as vm from 'node:vm';
import { MOUNT_REPORTER_SCRIPT, APP_MOUNTED_MESSAGE } from './appPreview';
import { intentEngine } from '../src/nvk/intent/IntentEngine';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const appTsx = readFileSync('App.tsx', 'utf8');
const panelManager = readFileSync('components/PanelManager.tsx', 'utf8');
const consoleLayer = readFileSync('components/spatial/NVKCommandLayer.tsx', 'utf8');
const previewPanel = readFileSync('components/panels/AppPreviewPanel.tsx', 'utf8');
const agentCore = readFileSync('components/three/AgentCore.tsx', 'utf8');
const orbSystem = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
const fileSystem = readFileSync('components/panels/FileSystemPanel.tsx', 'utf8');
const registry = readFileSync('src/nvk/capabilities/CanonicalCapabilityRegistry.ts', 'utf8');

// ---------------------------------------------------------------- 2 — mount reporter: the minification trap
// Run the reporter in a VM with stubs, exactly as the iframe runs it.
// Then rename the function the way esbuild renames it in the production
// bundle (assessRendered -> yx) and run it again. BOTH must post
// nvk-app-mounted with rendered:true. The old code posted nothing for
// the renamed case (ReferenceError swallowed by the try/catch) — that
// is the round-7 "No start signal" for every app.
function runReporter(reporterHtml: string, docBody: any): Promise<any[]> {
  const code = reporterHtml.replace(/^<script>\n?/, '').replace(/\n?<\/script>\s*$/, '');
  const listeners: Record<string, Function> = {};
  const posted: any[] = [];
  const sandbox: any = {
    window: {
      addEventListener: (t: string, f: Function) => {
        listeners[t] = f;
      },
      NVKChess: undefined,
      NVKGame: undefined,
    },
    document: { body: docBody },
    parent: { postMessage: (m: any) => posted.push(m) },
  };
  sandbox.window.window = sandbox.window;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(code, ctx);
  listeners['load']();
  // Round 11 (Dec 9, 2026): the load handler posts through
  // assessRenderedAsync (.then), so the mount message lands a
  // microtask after load — a synchronous read misses it even though
  // the reporter posted. Flush microtasks (and a macrotask, for the
  // WebGL fallback path) before reading what posted.
  return (async () => {
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    return posted;
  })();
}
const docBody = { innerText: 'Turn: White\nNew Game', querySelectorAll: () => [] };
const postedDev = await runReporter(MOUNT_REPORTER_SCRIPT, docBody);
check(
  'reporter posts nvk-app-mounted with rendered:true (dev name)',
  postedDev.length === 1 && postedDev[0].type === APP_MOUNTED_MESSAGE && postedDev[0].rendered === true,
  JSON.stringify(postedDev),
);
const renamed = MOUNT_REPORTER_SCRIPT.replace('function assessRendered', 'function yx');
const postedMin = await runReporter(renamed, docBody);
check(
  'reporter STILL posts after the minifier renames assessRendered -> yx (round-7 live root cause)',
  postedMin.length === 1 && postedMin[0].type === APP_MOUNTED_MESSAGE && postedMin[0].rendered === true,
  JSON.stringify(postedMin),
);
check(
  'reporter binds the serialized check to the name the load handler calls',
  MOUNT_REPORTER_SCRIPT.includes('const assessRendered = '),
);

// ---------------------------------------------------------------- 2 — panel listener timing
check(
  'panel registers the mount listener in useLayoutEffect (not a passive effect — an inline-only app can post before a post-paint listener exists)',
  previewPanel.includes('useLayoutEffect') && previewPanel.includes("import React, { useState, useEffect, useLayoutEffect,"),
);

// ---------------------------------------------------------------- 4 — research routing (regression pin)
check(
  'bare "Research the Texas solar market" (round-7 live prompt) routes to research_report, not web_research',
  intentEngine.classify('Research the Texas solar market').intent === 'research_report',
);
check(
  'bare "research electric bikes" routes to research_report (the old "stays web_research" pin was the regression)',
  intentEngine.classify('research electric bikes').intent === 'research_report',
);
check(
  'quick lookups still go to web_research ("find the nearest charger")',
  intentEngine.classify('find the nearest charger').intent === 'web_research',
);

// ---------------------------------------------------------------- 1 — core glow source markers
check(
  'Split deep band is luminous (0.55 green — was 0.30, the round-7 dark disc)',
  agentCore.includes('vec3 deepGreen = vec3(0.03, 0.55, 0.22);'),
);
check(
  'Split stream bands are wider (0.40/0.45 — was 0.55/0.60, thin streams on a dark disc)',
  agentCore.includes('smoothstep(0.40, 0.95, stream1)') && agentCore.includes('smoothstep(0.45, 0.95, stream2)'),
);
check(
  'immersive glowFactor sum is bounded (round-8 blowout fix — output cap alone did not stop it)',
  orbSystem.includes('glowFactor = min(glowFactor, 1.6);'),
);
check(
  'immersive flow/grid factors are rebalanced (1.5/1.2 — was 4.0/2.2, the terms that saturated the disc)',
  orbSystem.includes('flowFactor = 1.5,') && orbSystem.includes('gridFactor = 1.2,'),
);

// ---------------------------------------------------------------- 6 — narrow layout source markers
check(
  'content area ends above the fixed console on phones (max-md:pb-[136px] — collapsed bar + live-feed pill)',
  appTsx.includes('max-md:pb-[136px]'),
);
check(
  'Lattice Manager capsule docks bottom-right above the console on mobile (was fixed top 64px over the 3D STAGE badge)',
  panelManager.includes("bottom: 'calc(140px + env(safe-area-inset-bottom, 0px))'") && !panelManager.includes("top: 'calc(64px + env(safe-area-inset-top, 0px))'"),
);
check(
  'Lattice Manager dropdown opens upward on mobile (flex-col — was flex-col-reverse, downward over the System Monitor title)',
  panelManager.includes("isMobile ? 'right-3 z-[1090] flex-col'") && panelManager.includes('max-h-[45dvh]'),
);
check(
  'Lattice Manager capsule sits below the console sheet on mobile (z-1090 < 1095 — was z-1150 over the sheet)',
  panelManager.includes('z-[1090]'),
);
check(
  'console sheet cannot overflow horizontally (overflow-x-hidden)',
  consoleLayer.includes('overflow-x-hidden'),
);
check(
  'Send button is icon-only below 420px (was "Send" text + icon squeezing the input to "Ask NVI")',
  consoleLayer.includes('hidden min-[420px]:inline') && consoleLayer.includes('aria-label="Send"'),
);

// ---------------------------------------------------------------- 1 — immersive glow: hue-preserving clamp (round-8 completion)
// The rebalance alone (flow/grid 1.5/1.2, sum cap 1.6) was not enough:
// the per-channel min(lighting, 1.1) still clipped green AND blue to
// 1.1 at the cap, so a bright disc read cyan-white. Blue is now
// capped RELATIVE to green, and the clamp scales the whole vector.
check(
  'immersive blue is capped relative to green (green-dominant — a bright orb cannot go white)',
  orbSystem.includes('lighting.b = min(lighting.b, lighting.g * 0.55);'),
);
check(
  'immersive clamp is hue-preserving (scales the vector, never clips channels independently)',
  orbSystem.includes('if (maxChannel > 1.1) lighting *= 1.1 / maxChannel;'),
);
check(
  'immersive initial DPR is capped at 1.25 (16 FPS at DPR 2 — the fullscreen bloom scales with DPR squared)',
  orbSystem.includes('Math.min(window.devicePixelRatio || 1, 1.25)'),
);

// ---------------------------------------------------------------- 2b — Aether Drift routing + selection
check(
  '"Build Aether Drift" routes to software_generation (live: fell through to chat, brain answered with a JSON description)',
  intentEngine.classify('Build Aether Drift').intent === 'software_generation',
);
check(
  '"Make Aether Drift" routes to software_generation',
  intentEngine.classify('Make Aether Drift').intent === 'software_generation',
);
check(
  'a build verb + capitalized name routes, but a pitch deck still goes to documents',
  intentEngine.classify('Build the Texas Solar Pitch Deck').intent === 'document_generation',
);
check(
  'a built app selects itself in App Preview (live: the panel kept showing the previous app)',
  registry.includes('selectAppPreviewArtifact(artifactId)'),
);

// ---------------------------------------------------------------- 4 — console close / Escape / split-bed panel-in-front
check(
  'console has a close button (live: no way out except dragging it away)',
  consoleLayer.includes('aria-label="Close console"'),
);
check(
  'Escape dismisses the console (expanded → minimize, minimized → close)',
  consoleLayer.includes("e.key !== 'Escape'") && consoleLayer.includes('setDismissed(true)'),
);
check(
  'a dismissed console leaves a reopen pill',
  consoleLayer.includes('aria-label="Open NVK console"'),
);
check(
  'Desk/Split expanded console caps at 45dvh so the tab bar stays visible (was 72dvh over the tabs)',
  consoleLayer.includes('max-h-[45dvh]'),
);
check(
  'split tab-bed panels count as "panel in front" (live: the bed set no focused id, so the console auto-expanded over APP PREVIEW / FILE SYSTEM tabs on every reply)',
  appTsx.includes('activeCluster.openNodeIds.length > 0'),
);

// ---------------------------------------------------------------- 5 — File System grid labels
check(
  'grid tops out at 5 columns in a narrow desk panel (was 8 — cells ~45px, long .md names collided)',
  fileSystem.includes('lg:grid-cols-5') && !fileSystem.includes('lg:grid-cols-8'),
);
check(
  'grid cells can shrink below content width (min-w-0) so a long name truncates inside its own cell',
  fileSystem.includes('min-w-0 overflow-hidden'),
);
check(
  'long file names truncate to one line with ellipsis instead of wrapping mid-word (round 12 supersedes the round-8 line-clamp-2 + break-all rule — the live round-11 test proved two-line wrapping still clipped/mangled names)',
  fileSystem.includes('truncate') && !fileSystem.includes('line-clamp-2') && !fileSystem.includes('break-all'),
);

// ---------------------------------------------------------------- 6 — NEW FILE via the store, not the missing /api
check(
  'NEW FILE creates in DocumentStore (live: /api/fs/write returned index.html and res.json() threw)',
  fileSystem.includes('documentStore.createDocument') && !fileSystem.includes("fetch('/api/fs/write'"),
);
check(
  'saving a stored document updates the store (same missing-endpoint defect)',
  fileSystem.includes('documentStore.updateDocument'),
);
check(
  'downloading a stored document comes from the store, not /api/fs/download',
  fileSystem.includes('documentDownload(stored)'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll OS round-8 checks passed.');

/**
 * NVK OS round-12 layout test (Dec 9, 2026 — live round-11 test).
 *
 * The round-11 live test (real device browser, 640px, Dec 9
 * 09:51–10:20 PT) passed entry, core glow, research refresh and
 * persistence, but failed phone layout in five ways. Each section
 * below pins one failure's fix; every check fails on the round-11
 * code and passes after the round-12 fix (the "old geometry" checks
 * prove the test would have caught the before-state).
 *
 *  (a) FLOATING PILL vs LATTICE MANAGER. The dismissed-console pill
 *      sat at right-3 bottom 132px — the Lattice Manager capsule's
 *      exact band (PanelManager: right-3, bottom 140px, ~30px tall),
 *      so they overlapped in every view. The pill docks LEFT on
 *      phones now (max-md:left-3); desktop keeps right-3, where the
 *      capsule sits lower (bottom 96px) and the pill clears it.
 *  (b) CONSOLE DRIFT. clampConsolePosition assumed a 320px-wide /
 *      100px-tall sheet, but the real floating sheet is 480px wide
 *      and up to 45dvh tall — a "clamped" stale desktop position
 *      could still hang ~160px off-screen at 640px, and nothing
 *      re-clamped it on open (only drag/reset did). The sheet-aware
 *      clamp keeps the whole sheet in bounds, runs on open, and the
 *      mobile sheet's inner horizontal overflow is killed
 *      (overflow-x-hidden, min-w-0, break-words, scrollLeft reset).
 *  (c) TALL CONSOLE COVERS PANEL TABS. A 45dvh bottom sheet's top
 *      edge lands inside the Split bed's tab row at phone heights
 *      (stage + carousel push the tab row to 490px at 800px height,
 *      measured in the headless render — overhead 234px, not the
 *      206px first estimated). Mobile Split caps at
 *      max(120px, min(30dvh, 100dvh-510px)), keeping >=15px clear
 *      at zero insets for heights 600-1000px, and Workspace2D
 *      reserves that height as bottom padding while the sheet is open.
 *      The reservation MUST use the spaced INLINE twin of the cap:
 *      the class constant's unspaced `calc(100dvh-510px)` is INVALID
 *      in a style prop — the CSS parser drops the whole declaration
 *      (headless-proven: unspaced assigns to an empty cssText), so
 *      the bed measured 136px with correct React state. The class
 *      constant stays unspaced (Tailwind arbitrary values cannot
 *      contain literal spaces).
 *  (d) CLIPPED TITLES. The workspace title read "NVK 3D O…" — the
 *      // SAFE WORKSPACE suffix plus sm-breakpoint buttons (theme
 *      circles, Activate 3D Matrix) crowded it to ~60px at exactly
 *      640px, where sm: already applies. Suffix hides below md,
 *      buttons move to md:, full text in title. The floating
 *      Document Workspace header clipped "Document & Pitch Deck" to
 *      "ment & Pitch" the same way; it truncates with an ellipsis
 *      now and its actions go icon-only below sm.
 *  (e) FILE LABELS WRAP MID-WORD. The grid label used break-words +
 *      a two-line clamp — break-words still breaks any token longer
 *      than the line, so long filenames read as broken pieces.
 *      Labels are single-line ellipsis (truncate) now; the list
 *      label's fixed 320px cap is viewport-relative (40vw).
 *      NOTE: this supersedes the round-8 two-line-clamp check in
 *      os_round8_fail_test.ts — that pin encodes the approach the
 *      round-11 live test proved still broken, and it needs
 *      updating to this rule (coordinator's call).
 *
 * Pure-module test + source pins — no DOM, no React. Run:
 * npx tsx services/os_round12_layout_test.ts (also wired into `npm test`).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
// The layout helpers live in NVKCommandLayer.tsx, but a static ESM
// import of that file pulls the @mlc-ai/web-llm chain, whose
// web-xgrammar bundle calls require() at module top level and
// crashes under tsx ESM ("require is not defined in ES module
// scope"). Loading the component through CJS require gives it a
// working require — the helpers are pure functions, so this loads
// the real code, not a copy.
const require = createRequire(import.meta.url);
const {
  clampConsolePositionToSheet,
  consoleSheetWidthPx,
  mobileSplitConsoleCapPx,
  splitTabRowBottomPx,
  consolePillRect,
  latticeCapsuleRect,
  dockRectsOverlap,
  MOBILE_SPLIT_CONSOLE_MAX_H_CSS,
  MOBILE_SPLIT_CONSOLE_MAX_H_INLINE,
} = require('../components/spatial/NVKCommandLayer.tsx') as typeof import('../components/spatial/NVKCommandLayer');
import { clampConsolePosition, HEADER_CLEARANCE_PX } from '../lib/mobileWorkspace';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};
const read = (p: string) => readFileSync(p, 'utf8');
const layer = read('components/spatial/NVKCommandLayer.tsx');
const workspace2d = read('components/spatial/Workspace2D.tsx');
const docWorkspace = read('components/panels/DocumentWorkspace.tsx');
const fileSystem = read('components/panels/FileSystemPanel.tsx');
const panelManager = read('components/PanelManager.tsx');

// ------------------------------------------------------- (a) pill vs capsule
console.log('(a) — dismissed pill vs Lattice Manager capsule:');
check('pill docks left on phones (max-md:left-3)',
  layer.includes('max-md:left-3') && layer.includes('max-md:right-auto'));
check('pill rect at 640px is left-anchored (x=12)',
  consolePillRect(640).x === 12);
check('capsule rect at 640px is right-anchored (PanelManager: right-3, bottom 140px)',
  panelManager.includes("bottom: 'calc(140px + env(safe-area-inset-bottom, 0px))'") &&
    latticeCapsuleRect(640).x === 640 - 12 - 150 &&
    latticeCapsuleRect(640).yFromBottom === 140);
for (const w of [390, 640, 768, 1024, 1920]) {
  check(`pill and capsule do not overlap at ${w}px`,
    !dockRectsOverlap(consolePillRect(w), latticeCapsuleRect(w)),
    JSON.stringify({ pill: consolePillRect(w), capsule: latticeCapsuleRect(w) }));
}
check('the OLD pill geometry (right-3, bottom 132px) WOULD overlap the capsule at 640px',
  dockRectsOverlap(
    { x: 640 - 12 - 44, yFromBottom: 132, width: 44, height: 44 },
    latticeCapsuleRect(640),
  ));

// ------------------------------------------------------- (b) sheet-aware clamp
console.log('(b) — console position stays in bounds (sheet-aware clamp):');
check('sheet width is 480px at/above 640px', consoleSheetWidthPx(640) === 480 && consoleSheetWidthPx(1920) === 480);
check('sheet width is 92vw below 640px', consoleSheetWidthPx(639) === 588 && consoleSheetWidthPx(375) === 345);
{
  // A position persisted from a desktop session, re-opened at 640px.
  const p = clampConsolePositionToSheet({ x: 1200, y: 200 }, { width: 640, height: 800 }, 360);
  check('stale desktop position at 640x800 keeps the whole 480px sheet on screen',
    p.x + 480 <= 640 - 8 && p.x >= 8 && p.y >= HEADER_CLEARANCE_PX && p.y + 360 <= 800 - 8,
    JSON.stringify(p));
  const old = clampConsolePosition({ x: 1200, y: 200 }, { width: 640, height: 800 });
  check('the OLD clamp would have allowed x=320 at 640px (sheet to 800px, 160px off-screen)',
    old.x === 320 && old.x + 480 > 640, JSON.stringify(old));
}
{
  const p = clampConsolePositionToSheet({ x: 1800, y: 900 }, { width: 1920, height: 1080 }, 486);
  check('stale position at 1920x1080 keeps the sheet in bounds',
    p.x + 480 <= 1920 - 8 && p.y + 486 <= 1080 - 8, JSON.stringify(p));
}
check('header clearance is preserved by the sheet clamp',
  clampConsolePositionToSheet({ x: 24, y: 10 }, { width: 1920, height: 1000 }, 450).y === HEADER_CLEARANCE_PX);
check('non-finite values fall back to the top-left default',
  (() => {
    const p = clampConsolePositionToSheet({ x: NaN, y: Infinity }, { width: 640, height: 800 }, 360);
    return p.x === 24 && p.y === HEADER_CLEARANCE_PX;
  })());
check('a tiny viewport never produces a negative bound',
  (() => {
    const p = clampConsolePositionToSheet({ x: 24, y: 24 }, { width: 300, height: 200 }, 90);
    return p.x === 10 && p.y === HEADER_CLEARANCE_PX;
  })());
check('the sheet clamp is used on load, drag, reset, mode switch, resize and open',
  (layer.match(/clampConsolePositionToSheet\(/g) || []).length >= 7,
  `occurrences=${(layer.match(/clampConsolePositionToSheet\(/g) || []).length}`);
check('clamp runs on open (isMinimized effect re-clamps in floating modes)',
  layer.includes('}, [isMinimized, isMobile, isDeskMode, isUndocked]);'));
check('chat column can never pan sideways (overflow-x-hidden + scrollLeft reset)',
  layer.includes('scrollLeft = 0') && layer.includes('max-h-[46dvh] overflow-x-hidden'));
check('message bubbles can shrink and long tokens wrap (min-w-0 + break-words)',
  layer.includes('max-w-[85%] min-w-0') && layer.includes('whitespace-pre-wrap break-words'));
check('live-feed truncate span can shrink inside its flex row',
  layer.includes('truncate min-w-0'));

// ------------------------------------------------------- (c) mobile-Split cap
console.log('(c) — mobile-Split sheet clears the panel tab row:');
check('Split cap formula is max(120px, min(30dvh, 100dvh-510px))',
  MOBILE_SPLIT_CONSOLE_MAX_H_CSS === 'max(120px,min(30dvh,calc(100dvh-510px)))');
for (const h of [600, 650, 700, 800, 900, 1000]) {
  const top = h - 8 - mobileSplitConsoleCapPx(h);
  check(`sheet top clears the tab row by >=16px at ${h}px viewport height`,
    top >= splitTabRowBottomPx(h) + 16,
    `top=${top} tabBottom=${splitTabRowBottomPx(h)} cap=${mobileSplitConsoleCapPx(h)}`);
}
{
  const h = 800;
  const oldTop = h - 8 - Math.round(h * 0.45);
  check('the OLD 45dvh cap WOULD cover the tab row at 800px height',
    oldTop < splitTabRowBottomPx(h), `oldTop=${oldTop} tabBottom=${splitTabRowBottomPx(h)}`);
}
check('mobile-Split cap is a class on the sheet (motion drops it from inline style — headless-proven)',
  layer.includes("max-h-[max(120px,min(30dvh,calc(100dvh-510px)))] overflow-y-auto"));
check('mobile-Split chat column caps at 20dvh (input stays reachable)',
  layer.includes('max-h-[20dvh]'));
check('Workspace2D reserves the sheet height while it is open (spaced INLINE twin, not the class constant)',
  workspace2d.includes('nvk-console-state') &&
    workspace2d.includes('MOBILE_SPLIT_CONSOLE_MAX_H_INLINE') &&
    !workspace2d.includes('MOBILE_SPLIT_CONSOLE_MAX_H_CSS') &&
    workspace2d.includes('paddingBottom'));
check('inline twin has the spaced minus the CSS parser requires; class constant stays spaceless for Tailwind',
  MOBILE_SPLIT_CONSOLE_MAX_H_INLINE.includes('100dvh - 510px') &&
    !MOBILE_SPLIT_CONSOLE_MAX_H_CSS.includes(' '));

// ------------------------------------------------------- (d) titles
console.log('(d) — titles truncate with an ellipsis, full text available:');
check('workspace title carries the full text in title',
  workspace2d.includes('title={`${config.customTitle} // SAFE WORKSPACE v${PACKAGE_VERSION}`}'));
check('workspace // SAFE WORKSPACE suffix hides below md',
  workspace2d.includes('hidden md:inline">// SAFE WORKSPACE'));
check('theme circles and Activate 3D Matrix move from sm: to md:',
  workspace2d.includes('hidden md:flex') && workspace2d.includes('hidden md:inline-block') &&
    !workspace2d.includes('hidden sm:flex') && !workspace2d.includes('hidden sm:inline-block'));
check('single-view panel label truncates with full text in title',
  workspace2d.includes('title={node.label}'));
check('document title truncates with an ellipsis and full text in title',
  docWorkspace.includes('<span className="truncate" title={docTitle}>{docTitle}</span>'));
check('document header badge/subtitle hide below sm',
  docWorkspace.includes('hidden sm:inline-block') && docWorkspace.includes('hidden sm:block'));
check('document actions go icon-only below sm (labels hidden)',
  (docWorkspace.match(/hidden sm:inline/g) || []).length >= 5);

// ------------------------------------------------------- (e) file labels
console.log('(e) — file labels truncate with an ellipsis, no mid-word wrap:');
{
  const m = fileSystem.match(/<span className="([^"]*)" title=\{file\.name\}>/);
  check('grid label span exists', m !== null);
  if (m) {
    check('grid label truncates (single-line ellipsis)',
      m[1].includes('truncate'), m[1]);
    check('grid label has no wrapping rule (no break-words, no two-line clamp)',
      !m[1].includes('break-words') && !m[1].includes('line-clamp-2') && !m[1].includes('break-all'),
      m[1]);
  }
}
check('list label cap is viewport-relative (40vw), not a fixed 320px',
  fileSystem.includes('max-w-[40vw]') && !fileSystem.includes('max-w-xs'));
check('file-creation naming logic is untouched (shared rule still used)',
  fileSystem.includes('resolveNewFileName('));

if (failures > 0) {
  console.error(`\nROUND-12 LAYOUT TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-12 LAYOUT TEST: all checks passed');
}

/**
 * NVK OS Split-mode panel layering test (Dec 8, 2026 — Phase 2).
 *
 * Live round 4 found, twice: the APP PREVIEW button covered by other
 * panels, and the panel-header tabs not switching panels (the tester
 * had to use the bottom node-strip APP PREVIEW button instead).
 *
 * Root cause, proven from the code:
 *   (a) every node-strip / dock / axiom tap ran handleAppClick, which
 *       ALWAYS pinned a floating PinnedPanel overlay — 850px x 750px
 *       at top 80px, z-1050 — on top of the Split layout. The overlay
 *       geometrically covers the node strip AND the Workspace2D tab
 *       bar beneath it, so the APP PREVIEW button and the tabs were
 *       unreachable while any panel was open: taps landed on the
 *       overlay, not the buttons.
 *   (b) the tab switch itself (setActive2dNodeId -> selectedNodeId ->
 *       getPanelContent) is sound when the tabs are reachable — but
 *       the SELECTED tab had no highlight: its background was built
 *       at runtime (`bg-${accent}-500/10`), a class Tailwind never
 *       generates, so a tap that DID switch looked like nothing
 *       happened.
 * Fix: in Split mode an open selects the node in the bottom tab bed
 * instead of pinning an overlay (the overlay is reserved for explicit
 * Pin actions and the other modes; URL windows keep the pin path);
 * the selected tab uses the static themeClasses.bgActive tint.
 *
 * Run: npx tsx services/os_split_panel_layer_test.ts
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

const app = readFileSync('App.tsx', 'utf8');
const workspace2d = readFileSync('components/spatial/Workspace2D.tsx', 'utf8');
const pinned = readFileSync('components/PinnedPanel.tsx', 'utf8');

// The covering geometry, documented so the fix stays motivated.
check(
  'floating overlay geometry covers the Split strip + tab bar (top 80px, 750px tall, z-1050)',
  pinned.includes("top: isFocused ? '70px'") && pinned.includes("height: tileTarget ? `${tileTarget.height}px`") && pinned.includes('zIndex = 1050'),
);

// (a) Split-mode opens go inline, not to the overlay.
const splitBranch = app.indexOf("effectiveWorkspaceMode === 'split'");
check('handleAppClick has a Split-mode inline-open branch', splitBranch >= 0);
{
  // The condition reads `!initialUrl && effectiveWorkspaceMode ===
  // 'split'`, so the slice starts just before the split token.
  const branch = splitBranch >= 0 ? app.slice(splitBranch - 40, splitBranch + 1200) : '';
  check(
    'Split branch selects the node in the tab bed (no overlay)',
    branch.includes('setActive2dNodeId(node.id)') && branch.includes('openNodeIds'),
    'setActive2dNodeId(node.id) missing from the split branch',
  );
  check(
    'Split branch does not pin an overlay',
    !branch.slice(0, branch.indexOf('return;')).includes('pinnedPanelIds'),
    'the split branch still appends to pinnedPanelIds',
  );
  check('Split branch keeps URL windows on the pin path', branch.includes('!initialUrl'));
}
check(
  'other modes still pin (the pin path survives for immersive/grid/2d)',
  app.includes('pinnedPanelIds: [...new Set([...activeCluster.pinnedPanelIds, instanceId])]'),
);
check(
  'already-pinned panels still focus instead of duplicating',
  app.includes('if (activeCluster.pinnedPanelIds.includes(instanceId))'),
);

// (b) The tab switch path is intact and the selected tab is visibly highlighted.
check('tab bar switches via setActive2dNodeId', workspace2d.includes('onClick={() => setActive2dNodeId(nodeId)}'));
{
  // Scope to the Tab Selector bar (other decorative dots elsewhere in
  // the file still use the runtime-built pattern — out of scope here).
  const tabStart = workspace2d.indexOf('Tab Selector bar');
  const tabEnd = workspace2d.indexOf('Selected panel container', tabStart);
  const tabBar = tabStart >= 0 && tabEnd > tabStart ? workspace2d.slice(tabStart, tabEnd) : '';
  check(
    'selected tab uses the static theme tint (no runtime-built Tailwind class)',
    tabBar.includes('themeClasses.bgActive') && !tabBar.includes('bg-${themeClasses.accent}'),
    'the selected-tab background is still built at runtime and never generates',
  );
}
check(
  'tab bed is the default Split layout (layoutType tab)',
  app.includes("layoutType: 'tab'"),
);

// Round 5 (Dec 8, 2026): the round-4 fix stopped NEW pins in Split
// mode, but pinnedPanelIds PERSIST in localStorage — a cluster saved
// before round 4 still renders its stale floating overlays over the
// tab bed in Split mode, and the live test's tab clicks hit the
// overlay, not the tabs. The render must suppress them, not just
// the pin path.
check(
  'round 5: Split mode suppresses floating overlays for panels already in the tab bed',
  app.includes("effectiveWorkspaceMode === 'split' && !isUrlWindow") && app.includes('isUrlWindow'),
  'no split-mode overlay suppression in the PinnedPanel render',
);
check(
  'round 5: URL windows keep their overlay in Split mode (their only surface)',
  app.includes('instanceId.split(\'::\').length >= 3'),
);
const commandLayer = readFileSync('components/spatial/NVKCommandLayer.tsx', 'utf8');
check(
  'round 5: console docks (not floats) in Split mode — it covered the NODES strip',
  commandLayer.includes("workspaceMode === 'split'") && commandLayer.includes('isDeskMode'),
  'isDeskMode still excludes split',
);
check(
  'round 5: Split panel bed clears the dock (188px) so no content sits under it',
  workspace2d.includes("workspaceMode !== 'immersive' ? (isMobile ? 'pb-[136px]' : 'pb-[188px]') : ''"),
  'the pb condition still excludes split mode',
);
check(
  'round 9: the phone panel bed clears the console bar (136px) — the absolute bed ignores the content area padding',
  workspace2d.includes("'pb-[136px]'") && workspace2d.includes('absolute inset-0'),
  'no mobile bottom padding on the panel bed',
);
check(
  'round 5: grid card headers are clickable to focus the panel',
  workspace2d.includes("updateConfig({ layoutType: 'single' })") && workspace2d.includes('Click to focus this panel'),
  'grid headers still have no focus click target',
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll split-panel layering checks passed.');

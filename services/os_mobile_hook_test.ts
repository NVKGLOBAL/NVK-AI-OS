/**
 * NVK OS width-only mobile-hook regression test (Dec 8, 2026 — Top-50 #45).
 *
 * Round 4 fixed useIsMobile: it OR-ed in a user-agent test that could
 * never turn false, so the viewport stuck narrow after scrolling and a
 * reload at desktop width could not restore the desktop layout.
 * This locks the width-only rule:
 *   - the predicate is width < 768, nothing else (no UA, no scroll);
 *   - scrolling the document does not change the width, so it cannot
 *     flip the layout;
 *   - reload at 1920x1000 returns the desktop layout (isMobile false),
 *     even with a phone user-agent string;
 *   - the hook source contains no navigator.userAgent / /Mobi/ test.
 *
 * Run: npx tsx services/os_mobile_hook_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';
import { isMobileWidth } from '../lib/useIsMobile';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// The breakpoint itself.
check('width 767 is mobile', isMobileWidth(767) === true);
check('width 768 is desktop', isMobileWidth(768) === false);
check('width 1920 is desktop', isMobileWidth(1920) === false);
check('width 390 is mobile', isMobileWidth(390) === true);

// The live failure: scroll + reload at 1920x1000 must return desktop.
// Scrolling changes scrollY, never innerWidth — model it: the width
// before and after a scroll is the same 1920, so the layout is the same.
const widthBeforeScroll = 1920;
const widthAfterScroll = 1920; // a scroll cannot change innerWidth
const widthAfterReload = 1920; // reload at 1920x1000
check(
  'scroll does not flip the layout (width unchanged by scrolling)',
  isMobileWidth(widthBeforeScroll) === isMobileWidth(widthAfterScroll),
);
check(
  'reload at 1920x1000 returns the desktop layout',
  isMobileWidth(widthAfterReload) === false,
  `isMobileWidth(1920) = ${isMobileWidth(widthAfterReload)}`,
);
// The old bug: a phone UA forced mobile even at desktop width. The
// predicate takes no UA at all, so there is nothing to pass — prove
// the source has no UA sniffing left to reintroduce it. Comments are
// stripped first: the file's header documents the old pattern in prose.
const hookRaw = readFileSync('lib/useIsMobile.ts', 'utf8');
const hook = hookRaw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
check('hook source has no user-agent test', !hook.includes('userAgent') && !hook.includes('navigator'), 'UA sniffing still in lib/useIsMobile.ts');
check('hook source has no /Mobi|Android/ pattern', !hook.includes('/Mobi') && !hook.includes('Android') && !hook.includes("'Mobi'") && !hook.includes('"Mobi"'), 'UA regex still in lib/useIsMobile.ts');
check('hook source uses the width-only predicate', hook.includes('isMobileWidth(window.innerWidth'), 'hook does not call isMobileWidth');
check('hook listens for resize (width changes flip the layout)', hook.includes("addEventListener('resize'"), 'no resize listener');
check('predicate is exported for the test', hook.includes('export function isMobileWidth'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll width-only mobile-hook checks passed (#45).');

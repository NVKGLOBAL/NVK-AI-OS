/**
 * LIVE habit-tracker split-output count (Dec 8, 2026 — Top-50 #40).
 * NOT part of `npm test` — needs the live CODEXA gateway (free tier,
 * $0). Runs "build me a habit tracker app" 10 times through the real
 * buildApp (template first is bypassed: habit tracker matches no
 * template, so every run goes through the gateway + split path on
 * truncation), validates each result and jsdom-mounts it. Prints the
 * actual count — 10/10 is the #40 done-bar; anything less is PARTIAL
 * and is reported as such.
 * Run: npx tsx services/habit_split_live.ts
 */
import { JSDOM, VirtualConsole } from 'jsdom';
import { buildApp, validateAppHtml } from './appBuilder';

const RUNS = 10;
let ok = 0;
let splitUsed = 0;
for (let i = 1; i <= RUNS; i++) {
  const started = Date.now();
  try {
    const app = await buildApp('build me a habit tracker app');
    const valid = validateAppHtml(app.html).ok;
    let mounts = false;
    let mountErr = '';
    try {
      // A mount counts only if the app's own script runs clean: a
      // jsdomError (e.g. null.addEventListener at load) is a failed
      // mount even when the DOM has inputs and buttons.
      const vc = new VirtualConsole();
      const jsdomErrors: string[] = [];
      vc.on('jsdomError', (e: Error) => jsdomErrors.push(String(e?.message || e)));
      const dom = new JSDOM(app.html, { url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc });
      const doc = dom.window.document as Document;
      mounts = jsdomErrors.length === 0 && !!doc.querySelector('input, button') && doc.body.textContent!.length > 20;
      if (jsdomErrors.length > 0) mountErr = `script error: ${jsdomErrors[0]}`;
    } catch (e) {
      mountErr = String((e as Error)?.message || e);
    }
    const usedSplit = app.features.some((f) => f.includes('split output'));
    if (usedSplit) splitUsed++;
    const pass = valid && mounts;
    if (pass) ok++;
    console.log(`run ${i}/${RUNS}: ${pass ? 'PASS' : 'FAIL'} engine=${app.engine} split=${usedSplit} valid=${valid} mounts=${mounts} ${mountErr} (${Math.round((Date.now() - started) / 1000)}s, ${app.html.length} bytes)`);
  } catch (e) {
    console.log(`run ${i}/${RUNS}: FAIL error=${String((e as Error)?.message || e)} (${Math.round((Date.now() - started) / 1000)}s)`);
  }
}
console.log(`\nHABIT TRACKER LIVE: ${ok}/${RUNS} builds succeeded (split output used in ${splitUsed}).`);
if (ok !== RUNS) {
  console.log('#40 is PARTIAL — the live count is below 10/10.');
  process.exit(1);
}
console.log('#40 DONE — habit tracker builds 10/10 live.');

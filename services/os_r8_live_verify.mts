/**
 * Round-8 LIVE gateway verification (Dec 8, 2026) — NOT part of npm test.
 * Runs the three exact live-test prompts through the REAL CODEXA gateway
 * with the real buildApp, and validates + load-checks the results.
 * Usage: npx tsx /tmp/os_r8_live_verify.mts
 * Writes: /tmp/os-r8-live/*.html + /tmp/os-r8-live/RESULTS.md
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { buildApp, validateAppHtml, validateChessApp, validateGameApp } from '/home/hatch/workspace/nvk-ai-os-catchup/services/appBuilder.ts';
import { JSDOM } from 'jsdom';

const OUT = '/tmp/os-r8-live';
mkdirSync(OUT, { recursive: true });
const log: string[] = [];
const say = (s: string) => { log.push(s); console.log(s); };

const PROMPTS: { key: string; prompt: string; game: 'chess' | 'arcade' | 'none' }[] = [
  { key: 'chess', prompt: '3D holographic chess game where I can play the AI in a game of chess.', game: 'chess' },
  { key: 'aether', prompt: 'Tailored to test to see if an ai can make games people would play', game: 'arcade' },
  { key: 'viz', prompt: 'Build an Orbiting Particles 3D visualization', game: 'none' },
];

/** Load-test a generated app in jsdom: classic scripts run, load-time
 * throws are caught, and every literal getElementById target must
 * exist in the markup (the blank-viz failure mode). Module scripts
 * (three.js) cannot run in jsdom — reported, not faked. */
function loadCheck(key: string, html: string): string[] {
  const notes: string[] = [];
  const errors: string[] = [];
  const dom = new JSDOM(html, {
    url: 'https://nvkglobal.github.io/NVK-AI-OS/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(window: any) {
      window.addEventListener('error', (e: any) => errors.push(String(e.message || e.error?.message || e)));
      // Stub canvas 2D so a 2D app can draw without node-canvas.
      const origGet = window.HTMLCanvasElement.prototype.getContext;
      window.HTMLCanvasElement.prototype.getContext = function (kind: string) {
        if (kind === '2d') {
          return new Proxy({}, { get: (_t: any, prop: string) => (prop === 'canvas' ? this : () => ({})) });
        }
        return null;
      };
    },
  });
  const doc = dom.window.document;
  // Static DOM-ref check: literal getElementById/querySelector('#id')
  // targets that exist nowhere in the markup would throw on load.
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const code = scripts.join('\n');
  const ids = new Set([...html.matchAll(/id\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]));
  for (const m of code.matchAll(/getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (!ids.has(m[1]) && !new RegExp(`\\.id\\s*=\\s*['"]${m[1]}['"]`).test(code)) {
      notes.push(`MISSING-ELEMENT getElementById('${m[1]}') has no matching id in the markup`);
    }
  }
  for (const m of code.matchAll(/querySelector\(\s*['"]#([A-Za-z][\w-]*)['"]\s*\)/g)) {
    if (!ids.has(m[1])) notes.push(`MISSING-ELEMENT querySelector('#${m[1]}') has no matching id in the markup`);
  }
  const isModule = /<script[^>]*type\s*=\s*["']module["']/i.test(html);
  notes.push(isModule ? 'module script present — jsdom cannot execute modules; load-throw check is classic-scripts-only' : 'classic script(s) only');
  notes.push(`load errors: ${errors.length === 0 ? 'none' : errors.join(' | ')}`);
  notes.push(`canvases in DOM: ${doc.querySelectorAll('canvas').length}, sliders/inputs: ${doc.querySelectorAll('input').length}`);
  return notes;
}

for (const p of PROMPTS) {
  const t0 = Date.now();
  say(`\n=== ${p.key}: ${p.prompt}`);
  try {
    const app = await buildApp(p.prompt, {
      onProgress: (stage, attempt, detail) => say(`  [${((Date.now() - t0) / 1000).toFixed(0)}s] ${stage} #${attempt} — ${detail}`),
    });
    const secs = ((Date.now() - t0) / 1000).toFixed(0);
    writeFileSync(`${OUT}/${p.key}.html`, app.html);
    const htmlCheck = validateAppHtml(app.html);
    const gameCheck = p.game === 'chess' ? validateChessApp(app.html) : p.game === 'arcade' ? validateGameApp(app.html) : { ok: true, errors: [] as string[] };
    say(`  BUILT in ${secs}s — engine=${app.engine} bytes=${app.html.length} htmlValid=${htmlCheck.ok} gameValid=${gameCheck.ok}`);
    if (!htmlCheck.ok) say(`  html errors: ${htmlCheck.errors.join('; ')}`);
    if (!gameCheck.ok) say(`  game errors: ${gameCheck.errors.join('; ')}`);
    for (const n of loadCheck(p.key, app.html)) say(`  load: ${n}`);
  } catch (e) {
    say(`  FAILED after ${((Date.now() - t0) / 1000).toFixed(0)}s: ${String((e as Error)?.message || e)}`);
  }
}

writeFileSync(`${OUT}/RESULTS.md`, log.join('\n') + '\n');
say('\nDone. Results in /tmp/os-r8-live/RESULTS.md');

/**
 * Round-5 LIVE gateway validation (Dec 8, 2026) — NOT part of `npm test`.
 * Needs real network: builds the two generation smoke tests through
 * the REAL CODEXA gateway and plays them in jsdom with stubbed 3D /
 * canvas / audio:
 *  1. "3D holographic chess game where I can play the AI in a game of
 *     chess" — split-first generation, then e2-e4 + AI reply.
 *  2. "Tailored to test to see if an ai can make games people would
 *     play" (Aether Drift reference) — split-first generation, then
 *     mount + start + input + mute.
 * Generated HTML is saved to /tmp/round5-*-generated.html for inspection.
 * A failure here is a REAL failure: report it, never restore a template.
 *
 * Run: npx tsx services/round5_live_gateway_validate.mts
 */
import { writeFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { buildApp, validateAppHtml, validateChessApp, validateGameApp } from './appBuilder';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(ok ? `  PASS ${name}` : `  FAIL ${name} ${detail}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- 1. 3D holographic chess ------------------------------------------------
console.log('LIVE CHESS — gateway split-first generation');
const chessPrompt = '3D holographic chess game where I can play the AI in a game of chess';
let chessHtml = '';
try {
  const built = await buildApp(chessPrompt);
  console.log(`  engine=${built.engine} templateId=${built.templateId} tier=${built.tier} model=${built.model} bytes=${built.html.length}`);
  check('chess generates via the gateway (never a template)', built.engine === 'codexa-gateway' && built.templateId === null);
  chessHtml = built.html;
  const htmlCheck = validateAppHtml(chessHtml);
  check('chess html validates', htmlCheck.ok, htmlCheck.errors.join('; '));
  const gameCheck = validateChessApp(chessHtml);
  check('chess html passes game validation (3D + AI + rules)', gameCheck.ok, gameCheck.errors.join('; '));
  writeFileSync('/tmp/round5-chess-generated.html', chessHtml);
} catch (e) {
  check('chess generates via the gateway (never a template)', false, String((e as Error)?.message || e));
}

if (chessHtml) {
  console.log('LIVE CHESS — jsdom mount + play');
  try {
    const dom = new JSDOM(chessHtml, { url: 'http://localhost/', pretendToBeVisual: true });
    const w = dom.window as unknown as Record<string, unknown>;
    const doc = w.document as Document;
    const mod = chessHtml.match(/<script type="module">([\s\S]*?)<\/script>/);
    if (!mod) throw new Error('no module script in generated chess');
    const code = mod[1].replace(/\bimport\s+[\s\S]*?from\s*['"][^'"]+['"];?/g, '').replace(/\bimport\s+['"][^'"]+['"];?/g, '');
    const canvas = doc.createElement('canvas');
    const proxy: unknown = new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === 'domElement') return canvas;
        if (prop === Symbol.toPrimitive) return () => 0;
        if (prop === 'then') return undefined;
        return proxy;
      },
      apply() { return proxy; },
      construct() { return proxy; },
      set() { return true; },
    });
    const fn = new Function('window', 'document', 'THREE', 'OrbitControls', 'requestAnimationFrame', code);
    fn(w, doc, proxy, proxy, (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16));
    const C = w.NVKChess as {
      move(a: string, b: string, p?: string): boolean;
      legalMoves(): unknown[];
      status(): string;
      board(): string[];
      turn(): string;
    };
    check('generated chess mounts: window.NVKChess exists', !!C, 'no NVKChess hook — the generated game is not testable');
    if (C) {
      check('generated chess: 20 legal moves at start', C.legalMoves().length === 20, `got ${C.legalMoves().length}`);
      const moved = C.move('e2', 'e4');
      check('generated chess: e2-e4 plays', moved === true, `move returned ${moved}`);
      // The AI (Black) moves a short moment after White. Wait, then
      // the turn must be White's again and the board must have changed.
      await sleep(4000);
      check('generated chess: AI replies (turn returns to White)', C.turn() === 'w', `turn is ${C.turn()}`);
      const status = C.status();
      check('generated chess: status names the position', /black to move|white to move|check|move/i.test(status), status);
      const moves = (doc.querySelector('#moves') as HTMLElement)?.textContent ?? '';
      check('generated chess: move list records the game', moves.includes('e4'), `move list: "${moves.slice(0, 80)}"`);
    }
    dom.window.close();
  } catch (e) {
    check('generated chess mounts and plays in jsdom', false, String((e as Error)?.message || e));
  }
}

// --- 2. Aether Drift arcade game --------------------------------------------
console.log('LIVE ARCADE — gateway split-first generation');
const driftPrompt = 'Tailored to test to see if an ai can make games people would play';
let driftHtml = '';
try {
  const built = await buildApp(driftPrompt);
  console.log(`  engine=${built.engine} templateId=${built.templateId} tier=${built.tier} model=${built.model} bytes=${built.html.length}`);
  check('arcade game generates via the gateway (never a template)', built.engine === 'codexa-gateway' && built.templateId === null);
  driftHtml = built.html;
  const htmlCheck = validateAppHtml(driftHtml);
  check('arcade html validates', htmlCheck.ok, htmlCheck.errors.join('; '));
  const gameCheck = validateGameApp(driftHtml);
  check('arcade html passes game validation (loop + audio + end state)', gameCheck.ok, gameCheck.errors.join('; '));
  writeFileSync('/tmp/round5-drift-generated.html', driftHtml);
} catch (e) {
  check('arcade game generates via the gateway (never a template)', false, String((e as Error)?.message || e));
}

if (driftHtml) {
  console.log('LIVE ARCADE — jsdom mount + play');
  try {
    // jsdom does NOT run <script type="module">, and the generated
    // game may use one — so mount like the 3D-template test does:
    // parse the DOM without scripts, then run each inline script by
    // hand (imports stripped) in the window's context.
    const dom = new JSDOM(driftHtml, { url: 'http://localhost/', pretendToBeVisual: true });
    const w = dom.window as unknown as Record<string, unknown>;
    const doc = w.document as Document;
    // Canvas 2D + Web Audio do not exist in jsdom — stub them so the
    // game loop can run. Every 2D method is a no-op; every audio node
    // is a callable proxy (connect/start/destination all inert).
    const ctxStub = new Proxy({}, {
      get(_t, prop) {
        if (prop === 'canvas') return null;
        if (prop === 'measureText') return () => ({ width: 0 });
        if (prop === 'getImageData') return () => ({ data: [] });
        return () => ctxStub;
      },
      set() { return true; },
    });
    (w as unknown as { HTMLCanvasElement: typeof HTMLCanvasElement }).HTMLCanvasElement.prototype.getContext = (() => ctxStub) as never;
    const makeAudioNode = (): unknown => new Proxy(function () {}, {
      get(_t, prop) {
        if (prop === Symbol.toPrimitive) return () => 0;
        if (prop === 'then') return undefined;
        return makeAudioNode();
      },
      apply() { return makeAudioNode(); },
      construct() { return makeAudioNode(); },
      set() { return true; },
    });
    (w as unknown as Record<string, unknown>).AudioContext = function () { return makeAudioNode(); };
    (w as unknown as Record<string, unknown>).webkitAudioContext = (w as unknown as Record<string, unknown>).AudioContext;
    const scripts = [...driftHtml.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)];
    for (const s of scripts) {
      const tag = s[0];
      const code = s[1];
      if (/type\s*=\s*["']importmap["']/i.test(tag)) continue;
      if (!code || !code.trim()) continue;
      const runnable = /type\s*=\s*["']module["']/i.test(tag)
        ? code.replace(/\bimport\s+[\s\S]*?from\s*['"][^'"]+['"];?/g, '').replace(/\bimport\s+['"][^'"]+['"];?/g, '')
        : code;
      // The generated code runs as a plain Function, so bare globals
      // must be passed in as parameters — Node's own globals do not
      // have AudioContext or the jsdom window's localStorage. The
      // run-5 arcade game died on `new AudioContext()` at top level
      // because only window/document/requestAnimationFrame were
      // passed; the game itself was fine.
      const fn = new Function('window', 'document', 'requestAnimationFrame', 'AudioContext', 'localStorage', runnable);
      fn(w, doc, (cb: FrameRequestCallback) => setTimeout(() => cb(0), 16), (w as unknown as Record<string, unknown>).AudioContext, (w as unknown as Record<string, unknown>).localStorage);
    }
    await sleep(500);
    const G = w.NVKGame as {
      state?: (() => Record<string, unknown>) | Record<string, unknown>;
      start?: () => void;
      toggleMute?: () => void;
    };
    check('generated arcade mounts: window.NVKGame exists', !!G, 'no NVKGame hook — the generated game is not testable');
    if (G) {
      // Shape-tolerant: the prompt asks for state() as a function,
      // but a game may expose state as a plain object instead — read
      // either. `over` may be named `gameOver`.
      const readState = (): Record<string, unknown> =>
        typeof G.state === 'function' ? (G.state() as Record<string, unknown>) : ((G.state ?? {}) as Record<string, unknown>);
      const isOver = (s: Record<string, unknown>) => s.over === true || s.gameOver === true;
      const s0 = readState();
      check('generated arcade: state reports score + an over flag', typeof s0.score === 'number' && ('over' in s0 || 'gameOver' in s0), JSON.stringify(s0));
      if (typeof G.start === 'function') {
        G.start();
        check('generated arcade: start() runs without throwing', true);
      } else {
        check('generated arcade: start() runs without throwing', false, 'no start() on NVKGame — the game auto-starts or cannot restart');
      }
      // Keyboard input: hold ArrowLeft briefly, then check the game
      // is still alive and responding (no crash, not instantly over).
      const ev = new (dom.window as unknown as { KeyboardEvent: typeof KeyboardEvent }).KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true });
      dom.window.document.dispatchEvent(ev);
      dom.window.dispatchEvent(ev);
      await sleep(800);
      const s1 = readState();
      check('generated arcade: game runs after input (not crashed, not instantly over)', !isOver(s1), JSON.stringify(s1));
      const mutedBefore = (readState().mute ?? readState().muted) as boolean | undefined;
      if (typeof G.toggleMute === 'function') {
        G.toggleMute();
        const after = (readState().mute ?? readState().muted) as boolean | undefined;
        check('generated arcade: mute toggle flips', after !== mutedBefore, JSON.stringify(readState()));
      } else {
        const muteBtn = doc.querySelector('#mute, [id*="mute" i]') as HTMLElement | null;
        if (muteBtn) {
          muteBtn.dispatchEvent(new (dom.window as unknown as { Event: typeof Event }).Event('click', { bubbles: true }));
          const after = (readState().mute ?? readState().muted) as boolean | undefined;
          check('generated arcade: mute button flips the muted flag', after !== mutedBefore, JSON.stringify(readState()));
        } else {
          check('generated arcade: mute toggle flips', false, 'no toggleMute() and no mute button — the game has no working mute');
        }
      }
    }
    dom.window.close();
  } catch (e) {
    check('generated arcade mounts and plays in jsdom', false, String((e as Error)?.message || e));
  }
}

if (failures > 0) {
  console.error(`\n${failures} live check(s) failed — report honestly, never restore a template.`);
  process.exit(1);
}
console.log('\nAll live gateway generation checks passed.');
process.exit(0);

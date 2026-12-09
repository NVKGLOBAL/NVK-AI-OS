/**
 * NVK OS round-11 fail test (Dec 9, 2026 — live round-10 test).
 *
 * The round-10 live test (real browser, desktop 1920px, entry
 * index-MN0NH8s6.js) passed entry, core glow in both modes, research
 * refresh, particles and persistence. Three fails + one small bug:
 *
 *  FAIL A — CHESS GENERATES BUT DRAWS BLACK. Fresh generation
 *  completed via the repair retries, but the app showed only HUD
 *  text ("Turn: White / Ready / New Game") over solid black — no
 *  board, no pieces, no move possible — while reporting "App
 *  started ✓ — content rendered". TWO defects, proven in a real
 *  headless browser the morning of Dec 9:
 *   (1) The mount reporter counted visible text FIRST, so HUD text
 *       rescued a black WebGL canvas. Canvases decide now; text only
 *       counts when the app has no canvas at all.
 *   (2) The generated chess code built a scene and a camera but
 *       never started a render loop. A minimal no-loop app reads 0%
 *       non-black pixels via in-frame readPixels; the identical app
 *       WITH an animate loop reads 27% non-black and shows a board.
 *       The validator now requires the loop + a renderer.render call,
 *       and the prompts demand the loop start in part 1.
 *   (3) Pixel truth for WebGL requires readPixels INSIDE a
 *       requestAnimationFrame callback in the same frame as the
 *       app's own render — a drawImage readback after the frame
 *       returns black even for a drawing app (the compositor clears
 *       the drawing buffer). The reporter now samples up to 3 frames
 *       in-frame via assessRenderedAsync.
 *  FAIL B — AETHER DRIFT LONE DOT. The tested artifact was built
 *  before round 10's spawn contract, but the failure is real in that
 *  artifact: Start Game works, yet after 10s only a lone green dot
 *  sits at centre, Score 0, nothing spawned, WASD did nothing.
 *  The validator matched the WORD "spawn", so a spawn function
 *  defined but never called passed. It now requires a spawn CALL
 *  (or a timer referencing a spawn function) and a keydown listener;
 *  the prompts demand continuous spawning, keys from the first
 *  seconds, and canvas focus on start; the preview focuses the
 *  iframe's contentWindow on click so keys reach the game.
 *  FAIL C — TALL CONSOLE COVERS PANEL TABS (desktop). A tall sheet
 *  (top ~470px at 1080p) overlapped the panel tab row; a click on
 *  the Document tab was refused as "covered". A shorter sheet
 *  (~670px) cleared it. Measured geometry: bed top ~462px, tab row
 *  ~510–546px, console bottom-anchored at 124px. The tab bar's
 *  z-[1100] is trapped inside Workspace2D's z-10 stacking context,
 *  so z-order alone cannot fix it. Desk/split now caps at
 *  max(160px, 68dvh − 384px): at 1080p the cap is 350px, top ~606px
 *  — 60px below the tab row. Mobile keeps 45dvh (round 9, passed)
 *  except mobile Split, which gets its own lower cap in round 12
 *  (max(120px, min(30dvh, 100dvh − 510px))) so the sheet clears the
 *  tab row; immersive/undocked desktop caps at 45dvh, closing the
 *  previously uncapped hole.
 *  SMALL — NEW FILE appended ".md" to a name already ending in
 *  ".md" ("round10_persistence_test.md.md", seen in round 9 AND
 *  round 10). documentDownload strips one trailing ".md" first.
 *
 * This file pins the unit-level rules and runs the headless-browser
 * proof for FAIL A: a minimal generated-chess-like app WITHOUT a
 * render loop and the identical app WITH one, both through the REAL
 * sandbox path (preparePreviewHtml + srcdoc iframe, three-sandbox
 * served from dist/), asserting the mount reporter says
 * rendered:false for the black app and rendered:true for the drawing
 * one — plus in-frame readPixels ground truth for both.
 *
 * The browser probe needs a headless Chrome: the Playwright
 * headless shell (~/.cache/ms-playwright/chromium_headless_shell-*)
 * or NVK_HEADLESS_CHROME pointing at one. If it is absent the
 * probe FAILS LOUDLY (exit 1, clear message) — a missing browser
 * must never read as a pass. It also needs dist/three-sandbox
 * (run `npm run build` first); without it the probe fails loudly
 * instead of asserting against a 404.
 *
 * Run: npx tsx services/os_round11_fail_test.ts (also wired into
 * `npm test`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, ChildProcess } from 'node:child_process';
import { assessRendered, assessRenderedAsync, preparePreviewHtml, MOUNT_REPORTER_SCRIPT } from './appPreview';
import { documentDownload } from './DocumentStore';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// ------------------------------------------------------- fake DOM helpers
function fake2dCanvas(painted: boolean) {
  const data = new Uint8ClampedArray(4 * 4 * 4);
  if (painted) {
    // Half the pixels green, half black — distinct > 1.
    for (let i = 0; i < data.length; i += 8) {
      data[i] = 0;
      data[i + 1] = 255;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  return {
    width: 4,
    height: 4,
    getContext: (kind: string) =>
      kind === '2d' ? { getImageData: () => ({ data }) } : null,
  };
}
function fakeGlCanvas(painted: boolean, w = 4, h = 4) {
  const gl = {
    drawingBufferWidth: w,
    drawingBufferHeight: h,
    RGBA: 6408,
    UNSIGNED_BYTE: 5121,
    readPixels: (_x: number, _y: number, _w: number, _h: number, _f: number, _t: number, buf: Uint8Array) => {
      if (painted) {
        for (let i = 0; i < buf.length; i += 4) {
          buf[i] = 0;
          buf[i + 1] = 200;
          buf[i + 2] = 0;
          buf[i + 3] = 255;
        }
      } else {
        buf.fill(0);
      }
    },
  };
  return {
    width: w,
    height: h,
    getContext: (kind: string) => (kind === '2d' ? null : kind === 'webgl2' || kind === 'webgl' ? gl : null),
  };
}
const fakeDoc = (innerText: string, canvases: unknown[]) => ({
  body: { innerText, querySelectorAll: () => canvases },
});

// FAIL A — reporter: canvases decide, text alone does not rescue one.
console.log('FAIL A — reporter pixel check (unit):');
check('reporter ships a __name shim so serialized functions run in the iframe (R11-2)',
  MOUNT_REPORTER_SCRIPT.includes('var __name = function (fn) { return fn; };'));
check('HUD text + blank 2D canvas is NOT rendered (the live false positive)',
  assessRendered(fakeDoc('Turn: White / Ready / New Game', [fake2dCanvas(false)])).rendered === false);
check('text with no canvas IS rendered',
  assessRendered(fakeDoc('Turn: White / Ready / New Game', [])).rendered === true);
check('painted 2D canvas IS rendered',
  assessRendered(fakeDoc('', [fake2dCanvas(true)])).rendered === true);
check('WebGL canvas is unverifiable synchronously (rendered null)',
  assessRendered(fakeDoc('Turn: White', [fakeGlCanvas(true)])).rendered === null);

// FAIL A — async WebGL pixel check (fake rAF runs synchronously).
console.log('FAIL A — async WebGL pixel check (unit):');
const raf = (cb: () => void) => {
  cb();
  return 1;
};
(globalThis as Record<string, unknown>).requestAnimationFrame = raf;
{
  const a = await assessRenderedAsync(fakeDoc('Turn: White', [fakeGlCanvas(true)]));
  check('drawing WebGL canvas reports rendered true', a.rendered === true, a.detail);
}
{
  const a = await assessRenderedAsync(fakeDoc('Turn: White', [fakeGlCanvas(false)]));
  check('black WebGL canvas reports rendered false after 3 frames', a.rendered === false, a.detail);
}

// SMALL — documentDownload strips a trailing .md.
console.log('SMALL — documentDownload filename:');
{
  const payload = documentDownload({
    id: 'd1',
    title: 'round10_persistence_test.md',
    body: 'x',
    createdAt: 0,
    updatedAt: 0,
  } as never);
  check('a title ending in .md downloads as exactly one .md',
    payload.filename === 'round10_persistence_test.md', payload.filename);
  const payload2 = documentDownload({
    id: 'd2',
    title: 'Texas solar research',
    body: 'x',
    createdAt: 0,
    updatedAt: 0,
  } as never);
  check('a plain title still gains .md', payload2.filename === 'Texas_solar_research.md', payload2.filename);
}

// FAIL C + FAIL B — source pins (the fix is a className / handler).
console.log('FAIL C / FAIL B — source pins:');
{
  const src = readFileSync('components/spatial/NVKCommandLayer.tsx', 'utf8');
  check('desk/split console caps at max(160px, 68dvh - 384px)',
    src.includes('max-h-[max(160px,calc(68dvh-384px))]'));
  check('mobile console keeps the round-9 45dvh cap except mobile Split (round 12: Split clears the tabs with its own cap)',
    src.includes("isMobileSplit ? 'max-h-[max(120px,min(30dvh,calc(100dvh-510px)))] overflow-y-auto' : 'max-h-[45dvh] overflow-y-auto'"));
  check('immersive/undocked console is capped at 45dvh (no uncapped hole)',
    src.includes(": 'max-h-[45dvh] overflow-y-auto'"));
}
{
  const panel = readFileSync('components/panels/AppPreviewPanel.tsx', 'utf8');
  check('preview iframe focuses its contentWindow on click (keyboard input path)',
    panel.includes('contentWindow?.focus()'));
}

// ------------------------------------------------------- FAIL A browser probe
// A minimal generated-chess-like app, built the way the gateway
// generates it: import map to the LOCAL three bundle, a module
// script, HUD text, a window.NVKChess hook. NO_LOOP builds the
// scene and never starts a loop (the round-10 live shape). LOOP
// starts an animate loop that renders every frame.
console.log('FAIL A — headless-browser probe (real sandbox path):');
const CHESS_APP_BODY = `
<div id="hud">Turn: White / Ready / New Game</div>
<script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
var scene = new THREE.Scene();
var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(0, 8, 10);
var renderer = new THREE.WebGLRenderer();
renderer.setSize(320, 240);
document.body.appendChild(renderer.domElement);
var controls = new OrbitControls(camera, renderer.domElement);
for (let x = 0; x < 8; x++) for (let z = 0; z < 8; z++) {
  let t = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshBasicMaterial({ color: (x + z) % 2 ? 0x00ff88 : 0x111111 }));
  t.position.set(x - 3.5, 0, z - 3.5); scene.add(t);
}
let p = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshBasicMaterial({ color: 0xffffff }));
p.position.set(0, 0.5, 0); scene.add(p);
window.NVKChess = { move: function(){ return true; }, legalMoves: function(){ return []; }, status: function(){ return 'White to move'; }, board: function(){ return []; }, turn: function(){ return 'w'; } };
__LOOP__
</script>`;
const NO_LOOP = `<!DOCTYPE html><html><head><title>Chess</title></head><body>${CHESS_APP_BODY.replace('__LOOP__', '')}</body></html>`;
const WITH_LOOP = `<!DOCTYPE html><html><head><title>Chess</title></head><body>${CHESS_APP_BODY.replace(
  '__LOOP__',
  'function animate(){ requestAnimationFrame(animate); renderer.render(scene, camera); } animate();',
)}</body></html>`;

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, '..', 'dist');
const CHROME_CANDIDATES = [
  process.env.NVK_HEADLESS_CHROME || '',
  join(process.env.HOME || '', '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'),
].filter(Boolean);
const chromePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!existsSync(join(DIST, 'three-sandbox', 'three.module.min.js'))) {
  console.error('  FAIL headless probe: dist/three-sandbox/three.module.min.js is missing — run `npm run build` first.');
  failures++;
} else if (!chromePath) {
  console.error(
    '  FAIL headless probe: no headless Chrome found — expected the Playwright headless shell at ' +
      CHROME_CANDIDATES[CHROME_CANDIDATES.length - 1] +
      ' or NVK_HEADLESS_CHROME pointing at one. A missing browser must never read as a pass.',
  );
  failures++;
} else {
  const probeFailures = await runProbe(chromePath);
  failures += probeFailures;
}

async function runProbe(chrome: string): Promise<number> {
  let probeFailures = 0;
  const probeCheck = (name: string, ok: boolean, detail = '') => {
    if (ok) console.log(`  PASS ${name}`);
    else {
      probeFailures++;
      console.error(`  FAIL ${name} ${detail}`);
    }
  };
  // Serve dist/ (the three-sandbox the preview loads) with CORS —
  // the srcdoc iframe is an opaque origin, so its import of
  // ./three-sandbox needs Access-Control-Allow-Origin: * (the same
  // condition the live preview runs under).
  const mime: Record<string, string> = {
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.json': 'application/json',
    '.map': 'application/json',
  };
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/parent') {
      const app = url.searchParams.get('app') === 'loop' ? WITH_LOOP : NO_LOOP;
      const prepared = preparePreviewHtml(app);
      if (prepared.errors.length > 0) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('preparePreviewHtml refused the probe app: ' + prepared.errors.join('; '));
        return;
      }
      // The probe server stands in for the OS origin:
      // preparePreviewHtml injects <base href="https://nvkglobal.
      // github.io/NVK-AI-OS/"> when run outside a browser, which
      // would send the importmap's ./three-sandbox fetches to the
      // live site (through the egress proxy, which fails here).
      // Point the base at this server instead — in production the
      // base IS the origin serving three-sandbox, so the relative
      // import resolves identically.
      const localHtml = prepared.html.replace(
        /<base href="[^"]*">/i,
        `<base href="http://127.0.0.1:${port}/">`,
      );
      res.writeHead(200, { 'Content-Type': 'text/html' });
      // Escape < as \u003c in the embedded JSON: the instrumented
      // HTML contains literal </script> sequences, which would
      // terminate THIS page's <script> element mid-string. The
      // iframe decodes \u003c back to < when it parses srcdoc.
      res.end(
        `<!DOCTYPE html><html><body><script>
window.__mounts = [];
window.__errors = [];
window.addEventListener('message', function (e) { if (e.data && e.data.type === 'nvk-app-mounted') window.__mounts.push(e.data); if (e.data && e.data.type === 'nvk-app-error') window.__errors.push(e.data.message); });
var f = document.createElement('iframe');
f.setAttribute('sandbox', 'allow-scripts');
f.srcdoc = ${JSON.stringify(localHtml).replace(/</g, '\\u003c')};
document.body.appendChild(f);
</script></body></html>`,
      );
      return;
    }
    if (url.pathname === '/truth') {
      const app = url.searchParams.get('app') === 'loop' ? WITH_LOOP : NO_LOOP;
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        app.replace(
          '</body>',
          `<script>
window.__pixels = null;
function sample() {
  try {
    let c = document.querySelector('canvas');
    let gl = c.getContext('webgl2') || c.getContext('webgl');
    let w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    let buf = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
    let seen = {}, distinct = 0, nonBlack = 0, total = 0;
    let step = Math.max(1, Math.floor(w * h / 512));
    for (let p = 0; p < w * h; p += step) {
      total++;
      let o = p * 4;
      let k = buf[o] + ',' + buf[o + 1] + ',' + buf[o + 2];
      if (!seen[k]) { seen[k] = true; distinct++; }
      if (buf[o] > 12 || buf[o + 1] > 12 || buf[o + 2] > 12) nonBlack++;
    }
    window.__pixels = { distinct, nonBlack, total };
  } catch (e) { window.__pixels = { error: String(e && e.message ? e.message : e) }; }
}
requestAnimationFrame(function () { setTimeout(function () { requestAnimationFrame(sample); }, 500); });
</script></body>`,
        ),
      );
      return;
    }
    const file = join(DIST, decodeURIComponent(url.pathname).replace(/^\/+/, ''));
    if (!existsSync(file) || !file.startsWith(DIST)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const ext = file.slice(file.lastIndexOf('.'));
    res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;

  const profile = mkdtempSync(join(tmpdir(), 'os11-probe-'));
  let chromeProc: ChildProcess | null = null;
  try {
    // Pick a free CDP port (9333..9342) and read the DevTools port
    // from the profile's DevToolsActivePort file.
    let cdpPort = 0;
    for (let p = 9333; p <= 9342; p++) {
      try {
        const res = await fetch(`http://127.0.0.1:${p}/json/version`);
        if (!res.ok) throw new Error('no cdp');
        continue;
      } catch {
        cdpPort = p;
        break;
      }
    }
    if (cdpPort === 0) throw new Error('no free CDP port in 9333..9342');
    chromeProc = spawn(
      chrome,
      [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profile}`,
        'about:blank',
      ],
      { detached: true, stdio: 'ignore' },
    );
    // Wait for the DevTools endpoint.
    let wsUrl = '';
    for (let i = 0; i < 50; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const targets = (await res.json()) as { type: string; webSocketDebuggerUrl?: string }[];
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!wsUrl) throw new Error('Chrome DevTools endpoint never came up');
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    });
    let msgId = 0;
    const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(String(ev.data)) as { id?: number; result?: unknown; error?: { message?: string } };
        if (typeof m.id === 'number' && pending.has(m.id)) {
          const p = pending.get(m.id)!;
          pending.delete(m.id);
          if (m.error) p.reject(new Error(m.error.message || 'CDP error'));
          else p.resolve(m.result);
        }
      } catch {
        /* ignore non-JSON frames */
      }
    };
    const cdp = (method: string, params: Record<string, unknown> = {}): Promise<unknown> =>
      new Promise((resolve, reject) => {
        const id = ++msgId;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
        setTimeout(() => {
          if (pending.has(id)) {
            pending.delete(id);
            reject(new Error(`CDP ${method} timed out`));
          }
        }, 30000);
      });
    const evalJs = async (expression: string): Promise<unknown> => {
      const r = (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })) as {
        result?: { value?: unknown };
        exceptionDetails?: { text?: string; exception?: { description?: string } };
      };
      if (r.exceptionDetails) throw new Error('page JS threw: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result?.value;
    };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    for (const app of ['noloop', 'loop'] as const) {
      // (a) Mount reporter verdict through the real sandbox path.
      await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?app=${app}` });
      let mount: { rendered?: boolean | null; renderDetail?: string } | null = null;
      let iframeErrors: string[] = [];
      for (let i = 0; i < 40; i++) {
        await sleep(250);
        const mounts = (await evalJs('window.__mounts')) as { rendered?: boolean | null; renderDetail?: string }[];
        iframeErrors = ((await evalJs('window.__errors')) as string[]) || [];
        if (mounts && mounts.length > 0) {
          mount = mounts[0];
          break;
        }
      }
      // (b) In-frame readPixels ground truth on the bare app.
      await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/truth?app=${app}` });
      let pixels: { distinct?: number; nonBlack?: number; total?: number; error?: string } | null = null;
      for (let i = 0; i < 40; i++) {
        await sleep(250);
        const p = (await evalJs('window.__pixels')) as typeof pixels;
        if (p) {
          pixels = p;
          break;
        }
      }
      if (app === 'noloop') {
        probeCheck('mount reporter says rendered:false for the no-loop app',
          mount !== null && mount.rendered === false, JSON.stringify(mount) + ' iframeErrors=' + JSON.stringify(iframeErrors));
        probeCheck('in-frame readPixels: no-loop app draws 0 non-black pixels',
          pixels !== null && pixels.nonBlack === 0, JSON.stringify(pixels));
      } else {
        probeCheck('mount reporter says rendered:true for the looping app',
          mount !== null && mount.rendered === true, JSON.stringify(mount) + ' iframeErrors=' + JSON.stringify(iframeErrors));
        probeCheck('in-frame readPixels: looping app draws non-black pixels',
          pixels !== null && (pixels.nonBlack ?? 0) > 0, JSON.stringify(pixels));
      }
    }
    ws.close();
  } catch (e) {
    probeCheck('headless probe ran to completion', false, String((e as Error)?.message || e));
  } finally {
    if (chromeProc) {
      try {
        if (chromeProc.pid) process.kill(-chromeProc.pid, 'SIGTERM');
      } catch {
        try {
          chromeProc.kill('SIGKILL');
        } catch {
          /* already gone */
        }
      }
    }
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
  return probeFailures;
}

if (failures > 0) {
  console.error(`\nROUND-11 FAIL TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-11 FAIL TEST: all checks passed');
}

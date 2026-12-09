/**
 * NVK OS round-13 preview test (Dec 9, 2026 — live round-12 test).
 *
 * The round-12 live test (real device, Dec 9, 13:00–13:09 PT) failed
 * the app preview two ways:
 *
 *  FAIL (a) — PREVIEW SCROLL-TO-CANVAS: stored apps show
 *  header/controls with the game canvas below the fold; manual
 *  scroll needed. Two defects, both in the scroll path:
 *   (1) The panel measured the iframe against window.innerHeight,
 *       but the panel lives inside an inner overflow-y-auto
 *       container (the Workspace2D content area) whose visible
 *       bottom sits well above the window bottom on a phone. An
 *       iframe below that container's fold but inside the window
 *       height read as "in view" and never scrolled. The decision
 *       now measures against the nearest scrollable ancestor's
 *       visible rect (previewIframeNeedsScrollInRect), and scrolls
 *       with block:'start' so the canvas top lands at the container
 *       top. A delayed re-check (600ms after selection change)
 *       covers layout settling mid-transition.
 *   (2) Even a perfectly scrolled iframe cannot help when the
 *       canvas sits below the fold INSIDE the 520px iframe (app
 *       header/controls above it) — the parent cannot scroll a
 *       sandboxed iframe's document. The reporter (which runs
 *       inside the iframe) now scrolls the app's own largest canvas
 *       into view on load and whenever a start posts, but only when
 *       the canvas is actually out of view.
 *
 *  FAIL (b) — ORBITING PARTICLES "No start signal after 10s" for
 *  an app that renders. Two protocol defects, both proven in
 *  headless probes run while fixing this:
 *   (1) RETRY-BUDGET EXHAUSTION. After a rendered:false verdict
 *       the reporter re-checked only THREE times (~6s after load)
 *       and then went permanently silent. An app whose first draw
 *       lands after that window (deferred init, slow three.js
 *       boot, late canvas) was never checked again: false mounts
 *       at 0.1/2.1/4.1/6.2s, app draws at 15s, no mount ever
 *       after. The re-check now runs until a DEADLINE (60s after
 *       parse) instead of a count, so any draw inside that window
 *       flips the panel to Started. After the deadline a
 *       still-false verdict posts once — a never-drawing app still
 *       gets its honest "rendered nothing" error.
 *   (2) WRONG-CANVAS SAMPLING. assessRenderedAsync stopped at the
 *       FIRST canvas with a GL context. An app that declares a
 *       <canvas> in HTML but lets its renderer create its own
 *       canvas draws to the SECOND canvas — the first is an
 *       undrawn decoy (and the probe itself had just created a
 *       bare context on it, so it always "had" GL). Every sample
 *       read black from the decoy while the real canvas painted.
 *       All GL canvases are sampled now; any painted one counts.
 *
 * The panel's own 10s timeout is UNTOUCHED: it is the honest
 * signal for an app that never starts, and a late mount still
 * flips it to Started. A never-drawing app still fails honestly
 * (load-time rendered:false / deadline false post); a never-loading
 * app still posts nothing, so the panel stays on "No start signal".
 *
 * Run: npx tsx services/os_round13_preview_test.ts (also wired
 * into `npm test` by the coordinator).
 *
 * The browser probe needs a headless Chrome (Playwright headless
 * shell or NVK_HEADLESS_CHROME) and dist/three-sandbox. If either
 * is absent the probe FAILS LOUDLY — a missing browser must never
 * read as a pass.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, ChildProcess } from 'node:child_process';
import {
  assessRendered,
  assessRenderedAsync,
  preparePreviewHtml,
  previewIframeNeedsScroll,
  previewIframeNeedsScrollInRect,
  MOUNT_REPORTER_SCRIPT,
} from './appPreview';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// ------------------------------------------------------- shared fixtures
const GOOD_3D_LATE_INIT = `<!DOCTYPE html><html><head><title>late</title><script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js"}}</script></head><body><canvas id="c" width="320" height="240"></canvas><script type="module">
import * as THREE from 'three';
setTimeout(function () {
  var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') });
  renderer.setSize(320, 240);
  var scene = new THREE.Scene();
  var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  var mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x00ff88 }));
  scene.add(mesh);
  function loop() { requestAnimationFrame(loop); renderer.render(scene, camera); }
  loop();
  window.NVKApp = { kind: 'viz' };
}, 15000);
</script></body></html>`;
const GOOD_3D_OWN_CANVAS = `<!DOCTYPE html><html><head><title>own</title><script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js"}}</script></head><body><canvas id="c" width="320" height="240"></canvas><div id="host"></div><script type="module">
import * as THREE from 'three';
var renderer = new THREE.WebGLRenderer();
renderer.setSize(320, 240);
document.getElementById('host').appendChild(renderer.domElement);
var scene = new THREE.Scene();
var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(0, 0, 5);
var mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x00ff88 }));
scene.add(mesh);
function loop() { requestAnimationFrame(loop); renderer.render(scene, camera); }
loop();
window.NVKApp = { kind: 'viz' };
</script></body></html>`;
const NEVER_DRAW = `<!DOCTYPE html><html><head><title>never</title><script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js"}}</script></head><body><canvas id="c" width="320" height="240"></canvas><script type="module">
import * as THREE from 'three';
var renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') });
renderer.setSize(320, 240);
var scene = new THREE.Scene();
var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(0, 0, 5);
scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x00ff88 })));
window.NVKApp = { kind: 'viz' };
</script></body></html>`;
const NEVER_LOAD = `<!DOCTYPE html><html><head><title>hang</title></head><body><canvas id="c" width="320" height="240"></canvas><img src="./hang.png" alt=""><script>
window.NVKApp = { kind: 'viz' };
</script></body></html>`;
const TALL_2D = `<!DOCTYPE html><html><head><title>tall</title><style>body{margin:0;font-family:sans-serif}header{height:600px;background:#111;color:#eee;padding:16px;box-sizing:border-box}h1{margin:0}</style></head><body><header><h1>Orbiting Particles</h1><p>Controls: drag to orbit, scroll to zoom.</p><button>Pause</button> <button>Reset</button></header><canvas id="c" width="320" height="240"></canvas><script>
window.NVKApp = { kind: 'viz' };
function report() {
  var c = document.getElementById('c');
  var r = c.getBoundingClientRect();
  parent.postMessage({ type: 'probe-canvas-rect', top: Math.round(r.top), vh: window.innerHeight }, '*');
}
window.addEventListener('load', function () { setTimeout(report, 500); setTimeout(report, 2000); });
var c = document.getElementById('c');
var ctx = c.getContext('2d');
function loop() { requestAnimationFrame(loop); ctx.fillStyle = '#00ff00'; ctx.fillRect(0, 0, 320, 240); ctx.fillStyle = '#ff0000'; ctx.fillRect(50, 50, 100, 100); }
loop();
</script></body></html>`;

// ------------------------------------------------------- fake DOM helpers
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
const fakeDoc = (innerText: string, canvases: unknown[], scriptTexts: string[] = []) => ({
  body: { innerText, querySelectorAll: () => canvases },
  querySelectorAll: (sel: string) => (sel === 'script' ? scriptTexts.map((t) => ({ textContent: t })) : []),
});
// Node has no rAF: shim it so assessRenderedAsync can sample frames.
(globalThis as unknown as { requestAnimationFrame: unknown }).requestAnimationFrame = (cb: (t: number) => void) =>
  setTimeout(() => cb(0), 0);

// FAIL (a) — scroll decision: window variant + container variant.
console.log('FAIL (a) — preview scroll decision (unit):');
check('window variant: iframe below the window needs a scroll (regression)',
  previewIframeNeedsScroll(900, 1420, 800) === true);
check('window variant: iframe fully in view needs no scroll (regression)',
  previewIframeNeedsScroll(100, 620, 800) === false);
check('window variant: iframe scrolled past the top needs a scroll (regression)',
  previewIframeNeedsScroll(-50, 400, 800) === true);
check('window variant: iframe exactly filling the window needs no scroll (regression)',
  previewIframeNeedsScroll(0, 800, 800) === false);
check('container variant: iframe below the CONTAINER fold needs a scroll even when it is inside the window height',
  previewIframeNeedsScrollInRect(500, 880, 300, 650) === true &&
    previewIframeNeedsScroll(500, 880, 900) === false);
check('container variant: iframe fully inside the container view needs no scroll',
  previewIframeNeedsScrollInRect(350, 600, 300, 650) === false);
check('container variant: iframe above the container top needs a scroll',
  previewIframeNeedsScrollInRect(100, 250, 300, 650) === true);
check('container variant: iframe exactly filling the container view needs no scroll',
  previewIframeNeedsScrollInRect(300, 650, 300, 650) === false);
check('container variant: no scrollable ancestor (view = window) matches the window variant',
  previewIframeNeedsScrollInRect(100, 620, 0, 800) === previewIframeNeedsScroll(100, 620, 800) &&
    previewIframeNeedsScrollInRect(900, 1420, 0, 800) === previewIframeNeedsScroll(900, 1420, 800));

// FAIL (b) — multi-canvas pixel sampling (unit).
console.log('FAIL (b) — WebGL sampler reads every canvas (unit):');
{
  const three = [`import * as THREE from 'three'; new THREE.WebGLRenderer();`];
  const a = await assessRenderedAsync(fakeDoc('', [fakeGlCanvas(false), fakeGlCanvas(true)], three));
  check('declared canvas black + renderer canvas painted IS rendered (the old code read only the first canvas)',
    a.rendered === true && a.detail.includes('painted'), a.detail);
}
{
  const three = [`import * as THREE from 'three'; new THREE.WebGLRenderer();`];
  const a = await assessRenderedAsync(fakeDoc('', [fakeGlCanvas(false), fakeGlCanvas(false)], three));
  check('both GL canvases black is still rendered:false (honest failure, not a false pass)',
    a.rendered === false, a.detail);
}
{
  const three = [`import * as THREE from 'three'; new THREE.WebGLRenderer();`];
  const a = await assessRenderedAsync(fakeDoc('', [fakeGlCanvas(true)], three));
  check('single painted GL canvas still IS rendered (regression)',
    a.rendered === true, a.detail);
}
{
  const three = [`import * as THREE from 'three'; new THREE.WebGLRenderer();`];
  const s = assessRendered(fakeDoc('', [fakeGlCanvas(false), fakeGlCanvas(true)], three));
  check('sync check stays unverifiable (null) when any GL canvas is present',
    s.rendered === null, s.detail);
  check('assessRenderedAsync collects every GL canvas instead of breaking at the first',
    assessRenderedAsync.toString().includes('gls.push'));
}

// FAIL (a)+(b) — reporter protocol pins (source).
console.log('FAIL (a)+(b) — mount reporter protocol (source pins):');
check('reporter no longer caps re-checks at 3 (the silence bug)',
  !MOUNT_REPORTER_SCRIPT.includes('__rechecks < 3') && !MOUNT_REPORTER_SCRIPT.includes('__rechecks++'));
check('reporter re-checks until a deadline, not a count',
  MOUNT_REPORTER_SCRIPT.includes('__recheckDeadline') && MOUNT_REPORTER_SCRIPT.includes('Date.now() + 60000'));
check('reporter posts a final false verdict after the deadline (never-drawing app still fails honestly)',
  MOUNT_REPORTER_SCRIPT.includes('__finalFalsePosted'));
check('reporter still checks on the fallback timer when load has not fired',
  MOUNT_REPORTER_SCRIPT.includes('}, 4000)'));
check('reporter still re-checks after a rendered:false verdict',
  MOUNT_REPORTER_SCRIPT.includes('__checkAndPost(false)') && MOUNT_REPORTER_SCRIPT.includes('__checkAndPost(true)'));
check('reporter scrolls the app canvas into view on load',
  MOUNT_REPORTER_SCRIPT.includes('__scrollCanvasIntoView') &&
    MOUNT_REPORTER_SCRIPT.includes(`__loadFired = true; __scrollCanvasIntoView(); __checkAndPost(true);`));
check('reporter scrolls the canvas again when a start posts',
  MOUNT_REPORTER_SCRIPT.includes('__mountPostedOk = true; __scrollCanvasIntoView();'));
check('reporter only scrolls a canvas that is actually out of view',
  MOUNT_REPORTER_SCRIPT.includes(`(tr.top < 0 || tr.bottom > vh)`));
check('reporter scrolls the largest canvas (the app main surface)',
  MOUNT_REPORTER_SCRIPT.includes('targetArea'));

// FAIL (a) — preview panel scroll (source pins).
console.log('FAIL (a) — preview panel scroll (source pins):');
{
  const panel = readFileSync('components/panels/AppPreviewPanel.tsx', 'utf8');
  check('panel still scrolls only when the iframe is out of the window view (round-12 contract)',
    panel.includes('previewIframeNeedsScroll(r.top, r.bottom, window.innerHeight)'));
  check('panel also measures against the nearest scrollable ancestor',
    panel.includes('previewIframeNeedsScrollInRect(r.top, r.bottom, viewTop, viewBottom)'));
  check('panel finds the nearest scrollable ancestor by overflow + scrollHeight',
    panel.includes(`scrollHeight > node.clientHeight`) && panel.includes('getComputedStyle(node).overflowY'));
  check('panel scrolls with block:start (canvas top lands at the container top)',
    panel.includes(`block: 'start'`));
  check('panel re-checks once after selection change, for layout settling',
    panel.includes('setTimeout(scrollPreviewIntoView, 600)'));
  check('panel still waits 10s for a start signal (timeout contract untouched)',
    panel.includes('}, 10000);') && panel.includes('after 10s') && panel.includes('keeps listening'));
  check('panel still scrolls the iframe into view',
    panel.includes('scrollIntoView'));
}

// ------------------------------------------------------- headless-browser probe
// The real sandbox path (preparePreviewHtml + srcdoc iframe):
//  (a) a tall app's canvas scrolls into view inside the 520px iframe;
//  (b) a late-init app and a renderer-created-canvas app both reach
//      a rendered:true mount (final panel state: started);
//  (b) a never-drawing app still fails honestly (only false mounts);
//  (b) a never-loading app posts nothing at all (panel: timeout).
console.log('FAIL (a)+(b) — headless-browser probe (real sandbox path):');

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

type ProbeMsg = { t: number; data?: { type?: string; rendered?: boolean | null; renderDetail?: string; message?: string; top?: number; vh?: number } };

/** Final panel state under the 10s rule, from the message timeline. */
function panelStateAtEnd(msgs: ProbeMsg[]): string {
  let state = 'waiting';
  const ordered = [...msgs].sort((a, b) => a.t - b.t);
  for (const m of ordered) {
    if (state === 'waiting' && m.t >= 10000) state = 'timeout';
    if (m.data?.type === 'nvk-app-mounted') state = m.data.rendered === false ? 'error' : 'started';
    else if (m.data?.type === 'nvk-app-error') state = 'error';
  }
  if (state === 'waiting') state = 'timeout';
  return state;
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
  const mime: Record<string, string> = {
    '.js': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.json': 'application/json',
    '.map': 'application/json',
    '.png': 'image/png',
  };
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/parent') {
      const name = url.searchParams.get('case') || 'lateInit';
      const height = Number(url.searchParams.get('h') || '240');
      const app =
        name === 'ownCanvas'
          ? GOOD_3D_OWN_CANVAS
          : name === 'neverDraw'
            ? NEVER_DRAW
            : name === 'neverLoad'
              ? NEVER_LOAD
              : name === 'tall'
                ? TALL_2D
                : GOOD_3D_LATE_INIT;
      const prepared = preparePreviewHtml(app);
      if (prepared.errors.length > 0) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('preparePreviewHtml refused the probe app: ' + prepared.errors.join('; '));
        return;
      }
      const localHtml = prepared.html.replace(
        /<base href="[^"]*">/i,
        `<base href="http://127.0.0.1:${port}/">`,
      );
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        `<!DOCTYPE html><html><body><script>
window.__msgs = [];
window.addEventListener('message', function (e) { window.__msgs.push({ t: Date.now() - window.__t0, data: e.data }); });
window.__t0 = Date.now();
var f = document.createElement('iframe');
f.setAttribute('sandbox', 'allow-scripts');
f.style.cssText = 'width:340px;height:${height}px';
f.srcdoc = ${JSON.stringify(localHtml).replace(/</g, '\\u003c')};
document.body.appendChild(f);
</script></body></html>`,
      );
      return;
    }
    if (url.pathname === '/hang.png') {
      // Never respond: the image never finishes, so the iframe's
      // load event never fires — the never-loading shape.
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

  const profile = mkdtempSync(join(tmpdir(), 'os13-probe-'));
  let chromeProc: ChildProcess | null = null;
  try {
    let cdpPort = 0;
    for (let p = 9393; p <= 9402; p++) {
      try {
        const res = await fetch(`http://127.0.0.1:${p}/json/version`);
        if (!res.ok) throw new Error('no cdp');
        continue;
      } catch {
        cdpPort = p;
        break;
      }
    }
    if (cdpPort === 0) throw new Error('no free CDP port in 9393..9402');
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
    const collect = async (seconds: number): Promise<ProbeMsg[]> => {
      for (let i = 0; i < seconds * 4; i++) await sleep(250);
      return ((await evalJs('window.__msgs')) as ProbeMsg[]) || [];
    };

    // (a) Tall app in a 520px iframe: the canvas starts ~600px down
    // the iframe document (below the fold). The reporter's in-iframe
    // scroll must bring it into view — the app reports its own rect.
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?case=tall&h=520` });
    const tallMsgs = await collect(4);
    const rects = tallMsgs.filter((m) => m.data?.type === 'probe-canvas-rect');
    const lastRect = rects[rects.length - 1];
    probeCheck(
      'tall app: canvas scrolled into view inside the 520px iframe (reporter scroll, not the parent)',
      lastRect !== undefined &&
        (lastRect.data?.top ?? -1) >= 0 &&
        (lastRect.data?.top ?? 9999) < (lastRect.data?.vh ?? 0),
      JSON.stringify(rects),
    );
    probeCheck(
      'tall app: still reaches a rendered:true mount',
      tallMsgs.some((m) => m.data?.type === 'nvk-app-mounted' && m.data.rendered === true),
      JSON.stringify(tallMsgs.map((m) => ({ t: m.t, type: m.data?.type, rendered: m.data?.rendered }))),
    );

    // (b) Late-init app (draws at 15s): the old reporter went silent
    // after ~6s; the new one must post a rendered:true mount and the
    // panel must end on Started.
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?case=lateInit` });
    const lateMsgs = await collect(21);
    const lateMounts = lateMsgs.filter((m) => m.data?.type === 'nvk-app-mounted');
    probeCheck(
      'late-init app reaches a rendered:true mount (deadline re-checks, not the 3-retry budget)',
      lateMounts.some((m) => m.data?.rendered === true),
      JSON.stringify(lateMounts.map((m) => ({ t: Math.round(m.t / 100) / 10, rendered: m.data?.rendered }))),
    );
    probeCheck('late-init app: panel ends on Started, not "No start signal"',
      panelStateAtEnd(lateMsgs) === 'started', panelStateAtEnd(lateMsgs));

    // (b) Renderer-created-canvas app: the old sampler read only the
    // undrawn declared canvas; the new one must see the real canvas.
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?case=ownCanvas` });
    const ownMsgs = await collect(10);
    const ownMounts = ownMsgs.filter((m) => m.data?.type === 'nvk-app-mounted');
    probeCheck(
      'renderer-created-canvas app reaches a rendered:true mount',
      ownMounts.some((m) => m.data?.rendered === true),
      JSON.stringify(ownMounts.map((m) => ({ t: Math.round(m.t / 100) / 10, rendered: m.data?.rendered }))),
    );
    probeCheck('renderer-created-canvas app: panel ends on Started',
      panelStateAtEnd(ownMsgs) === 'started', panelStateAtEnd(ownMsgs));

    // (b) Honest failures: a never-drawing app still fails (only
    // false mounts, no true), and a never-loading app posts nothing
    // (panel stays on the honest "No start signal" timeout).
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?case=neverDraw` });
    const neverDrawMsgs = await collect(12);
    const neverDrawMounts = neverDrawMsgs.filter((m) => m.data?.type === 'nvk-app-mounted');
    probeCheck(
      'never-drawing app: only rendered:false mounts, never a true one',
      neverDrawMounts.length > 0 && neverDrawMounts.every((m) => m.data?.rendered === false),
      JSON.stringify(neverDrawMounts.map((m) => ({ t: Math.round(m.t / 100) / 10, rendered: m.data?.rendered }))),
    );
    probeCheck('never-drawing app: panel ends on error, not Started',
      panelStateAtEnd(neverDrawMsgs) === 'error', panelStateAtEnd(neverDrawMsgs));

    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?case=neverLoad` });
    const neverLoadMsgs = await collect(12);
    const neverLoadMounts = neverLoadMsgs.filter((m) => m.data?.type === 'nvk-app-mounted');
    probeCheck(
      'never-loading app: no mount message at all in 12s (panel keeps the honest timeout)',
      neverLoadMounts.length === 0,
      JSON.stringify(neverLoadMsgs.map((m) => ({ t: Math.round(m.t / 100) / 10, type: m.data?.type }))),
    );
    probeCheck('never-loading app: panel ends on timeout',
      panelStateAtEnd(neverLoadMsgs) === 'timeout', panelStateAtEnd(neverLoadMsgs));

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
  console.error(`\nROUND-13 PREVIEW TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-13 PREVIEW TEST: all checks passed');
}

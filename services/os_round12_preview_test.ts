/**
 * NVK OS round-12 preview test (Dec 9, 2026 — live round-11 test).
 *
 * The round-11 live test (real device, 640px, Dec 9, 09:51–10:20 PT)
 * failed the app preview two ways:
 *
 *  FAIL 3 — AETHER DRIFT (fresh generation): builds and validates,
 *  but the preview shows "App failed to start: Script error." The
 *  validator is STATIC (syntax + const-reassignment scan) — it never
 *  executes the file, so a top-level ReferenceError / null deref
 *  passes validation, saves as a success, and dies in the preview.
 *  Two more findings from headless probes run while fixing this:
 *   (a) In Chrome, an inline OR imported module script that throws
 *       reports its REAL message to window.onerror ("Uncaught
 *       ReferenceError: …", with file/line). The live "Script
 *       error." is what some browsers (the live device) report for
 *       module-script errors — the reporter only forwarded
 *       ev.message, so the real error never reached the panel or
 *       the repair pass. It now forwards ev.error's message and
 *       file/line/col whenever the browser provides them.
 *   (b) The preview canvas rendered BELOW the viewport and the page
 *       never scrolled to it — the panel now scrolls the iframe
 *       into view when it is out of view, and a blocked "Open in
 *       new tab" drops the user onto the in-page preview instead.
 *  The fix: a runtime smoke check (services/appPreview.ts) that
 *  executes the generated code BEFORE the builder reports success
 *  (hidden-iframe path in the browser, stub-DOM path in Node), with
 *  the first runtime error fed back into the repair pass.
 *
 *  FAIL 4 — ORBITING PARTICLES / 3D VIZ: generation validates but
 *  the preview reports "No start signal from the app after 5s".
 *  Three protocol defects, all proven in headless probes:
 *   (a) The mount signal fired exactly once, on load. A viz app
 *       that paints 1.2s after load posted rendered:false at load
 *       and never got a second chance — the panel showed "loaded
 *       but rendered nothing" for an app that painted a second
 *       later. The reporter now re-checks after a false verdict.
 *   (b) A three.js module fetch on a phone routinely takes longer
 *       than the panel's 5s window, so a healthy app read as "No
 *       start signal" — the panel now waits 10s, and the reporter
 *       also checks on a fallback timer when load has not fired.
 *   (c) The load-time pixel probe called getContext('2d') FIRST on
 *       every canvas — creating a 2D context on a canvas with no
 *       context yet, after which getContext('webgl') returns null
 *       FOREVER (proven: 2d-then-webgl -> null). An app that
 *       creates its WebGL renderer after load had its renderer
 *       killed by the reporter's own probe. The probe now asks for
 *       the context type the app itself uses first.
 *  A viz app needs no NVKChess/NVKGame: pixel-verified rendering IS
 *  the start signal, and window.NVKApp is the generic hook.
 *
 * Run: npx tsx services/os_round12_preview_test.ts (also wired into
 * `npm test` by the coordinator).
 *
 * The browser probe needs a headless Chrome (Playwright headless
 * shell or NVK_HEADLESS_CHROME) and dist/three-sandbox (run
 * `npm run build` first). If either is absent the probe FAILS
 * LOUDLY — a missing browser must never read as a pass.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, ChildProcess, execSync } from 'node:child_process';
import {
  assessRendered,
  smokeCheckAppHtml,
  smokeCheckInlineScripts,
  preparePreviewHtml,
  previewIframeNeedsScroll,
  MOUNT_REPORTER_SCRIPT,
} from './appPreview';
import { buildApp } from './appBuilder';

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
const BAD_CLASSIC = `<!DOCTYPE html><html><head><title>bad</title></head><body><canvas id="c" width="100" height="100"></canvas><script>let x = doesNotExist.foo; document.body.textContent = 'ran';</script></body></html>`;
const BAD_MODULE = `<!DOCTYPE html><html><head><title>bad3d</title><script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script></head><body><canvas id="c"></canvas><script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
let scene = new THREE.Scene();
let missingVar = oopsUndefinedVar + 1;
</script></body></html>`;
const GOOD_2D = `<!DOCTYPE html><html><head><title>g</title></head><body><canvas id="c" width="200" height="200"></canvas><button id="start">Start</button><script>
let canvas = document.getElementById('c');
let ctx = canvas.getContext('2d');
let score = 0;
document.getElementById('start').addEventListener('click', function () { score++; });
function loop() { requestAnimationFrame(loop); ctx.fillStyle = '#00ff00'; ctx.fillRect(0, 0, 50, 50); }
loop();
window.NVKApp = { kind: 'viz' };
</script></body></html>`;
const GOOD_3D = `<!DOCTYPE html><html><head><title>3d</title><script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script></head><body><canvas id="c"></canvas><script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
let scene = new THREE.Scene();
let camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(0, 8, 10);
let renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') });
renderer.setSize(320, 240);
let controls = new OrbitControls(camera, renderer.domElement);
let mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x00ff88 }));
scene.add(mesh);
function animate() { requestAnimationFrame(animate); renderer.render(scene, camera); }
animate();
window.NVKApp = { kind: 'viz' };
</script></body></html>`;
const NULL_DEREF = `<!DOCTYPE html><html><head><title>n</title></head><body><script>document.getElementById('missing').style.color = 'red';</script></body></html>`;

// ------------------------------------------------------- fake DOM helpers
function fake2dCanvas(painted: boolean) {
  const data = new Uint8ClampedArray(4 * 4 * 4);
  if (painted) {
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
/** Canvas that records which context type was requested, in order. */
function recordingCanvas() {
  const calls: string[] = [];
  return {
    calls,
    width: 4,
    height: 4,
    getContext: (kind: string) => {
      calls.push(kind);
      return null;
    },
  };
}
const fakeDoc = (innerText: string, canvases: unknown[], scriptTexts: string[] = []) => ({
  body: { innerText, querySelectorAll: () => canvases },
  querySelectorAll: (sel: string) => (sel === 'script' ? scriptTexts.map((t) => ({ textContent: t })) : []),
});

// FAIL 3 — stub smoke check: a throwing app fails with its error text.
console.log('FAIL 3 — runtime smoke check, stub path (unit):');
{
  const r = await smokeCheckAppHtml(BAD_CLASSIC);
  check('classic top-level undefined variable is caught (not "success")',
    !r.ok && r.errors.join(' ').includes('doesNotExist is not defined'), JSON.stringify(r));
  check('stub path reports its mode', r.mode === 'stub', r.mode);
}
{
  const r = await smokeCheckAppHtml(BAD_MODULE);
  check('module top-level undefined variable is caught (imports stripped, bindings stubbed)',
    !r.ok && r.errors.join(' ').includes('oopsUndefinedVar is not defined'), JSON.stringify(r));
}
{
  const r = await smokeCheckAppHtml(NULL_DEREF);
  check('null getElementById deref is caught with a TypeError',
    !r.ok && r.errors.join(' ').includes('null'), JSON.stringify(r));
}
{
  const r = await smokeCheckAppHtml(GOOD_2D);
  check('good 2D app passes (no false positive from the stub DOM)', r.ok === true, JSON.stringify(r));
}
{
  const r = await smokeCheckAppHtml(GOOD_3D);
  check('good three.js module app passes (OrbitControls/THREE bindings stubbed, no false ReferenceError)',
    r.ok === true, JSON.stringify(r));
}
{
  const constBug = `<!DOCTYPE html><html><head><title>cb</title></head><body><script>const score = 0; score++;</script></body></html>`;
  const r = await smokeCheckAppHtml(constBug);
  check('reassigned const is caught at runtime', !r.ok && r.errors.join(' ').includes('score'), JSON.stringify(r));
}
{
  const timerOnly = `<!DOCTYPE html><html><head><title>t</title></head><body><script>setTimeout(function () { let x = timerOnlyUndefined.foo; }, 100);</script></body></html>`;
  const r = smokeCheckInlineScripts(timerOnly);
  check('DOCUMENTED LIMIT: stub does not run timer callbacks (iframe path owns those) — stub passes this shape',
    r.ok === true, JSON.stringify(r));
}
{
  const noScript = `<!DOCTYPE html><html><head><title>ns</title></head><body><p>hi</p></body></html>`;
  const r = await smokeCheckAppHtml(noScript);
  check('app with no script fails the smoke check', !r.ok, JSON.stringify(r));
}
{
  const r = await smokeCheckAppHtml('');
  check('empty output fails the smoke check via validation', !r.ok && r.errors.length > 0, JSON.stringify(r));
}

// FAIL 4 — pixel probe order: the reporter's own probe must not
// poison a canvas (R12-1).
console.log('FAIL 4 — canvas context probe order (unit):');
{
  const c = recordingCanvas();
  assessRendered(fakeDoc('', [c], [`import * as THREE from 'three'; new THREE.WebGLRenderer();`]));
  check('three app: first context probe is webgl2, never 2d (no poisoning)',
    c.calls[0] === 'webgl2', JSON.stringify(c.calls));
}
{
  const c = recordingCanvas();
  assessRendered(fakeDoc('', [c], [`let ctx = canvas.getContext('2d'); ctx.fillRect(0,0,1,1);`]));
  check('2D app: first context probe is 2d', c.calls[0] === '2d', JSON.stringify(c.calls));
}
{
  const a = assessRendered(fakeDoc('Turn: White', [fakeGlCanvas(true)], [`import * as THREE from 'three';`]));
  check('WebGL canvas is still unverifiable synchronously (rendered null)', a.rendered === null, a.detail);
}
{
  const a = assessRendered(fakeDoc('Turn: White / Ready / New Game', [fake2dCanvas(false)]));
  check('regression: HUD text + blank 2D canvas is NOT rendered', a.rendered === false, a.detail);
}
{
  const a = assessRendered(fakeDoc('', [fake2dCanvas(true)]));
  check('regression: painted 2D canvas IS rendered', a.rendered === true, a.detail);
}

// FAIL 3+4 — reporter protocol pins (source).
console.log('FAIL 3+4 — mount reporter protocol (source pins):');
check('reporter posts a generic NVKApp start hook (viz needs no NVKChess/NVKGame)',
  MOUNT_REPORTER_SCRIPT.includes('hasApp: !!window.NVKApp'));
check('reporter re-checks after a rendered:false verdict (async-init viz)',
  MOUNT_REPORTER_SCRIPT.includes('__checkAndPost'));
check('reporter checks on a fallback timer when load has not fired',
  MOUNT_REPORTER_SCRIPT.includes('}, 4000)'));
check('reporter formats errors from ev.error (not just the scrubbed ev.message)',
  MOUNT_REPORTER_SCRIPT.includes('__formatAppError(ev)'));
check('reporter names the failing import specifier for an inline module script',
  MOUNT_REPORTER_SCRIPT.includes('inline module script'));
check('reporter flags a scrubbed "Script error." instead of passing it on bare',
  MOUNT_REPORTER_SCRIPT.includes('[browser hid the details'));

// FAIL 3 — preview panel: scroll the canvas into view + 10s window.
console.log('FAIL 3 — preview panel scroll + start-signal window (unit + source pins):');
check('iframe below the viewport needs a scroll', previewIframeNeedsScroll(900, 1420, 800) === true);
check('iframe fully in view needs no scroll', previewIframeNeedsScroll(100, 620, 800) === false);
check('iframe scrolled past the top needs a scroll', previewIframeNeedsScroll(-50, 400, 800) === true);
check('iframe exactly filling the viewport needs no scroll', previewIframeNeedsScroll(0, 800, 800) === false);
{
  const panel = readFileSync('components/panels/AppPreviewPanel.tsx', 'utf8');
  check('panel scrolls the iframe into view', panel.includes('scrollIntoView'));
  check('panel only scrolls when the iframe is out of view',
    panel.includes('previewIframeNeedsScroll(r.top, r.bottom, window.innerHeight)'));
  check('panel waits 10s for a start signal (was 5s — too short for three.js on a phone)',
    panel.includes('}, 10000);'));
  check('timeout copy says 10s and that the panel keeps listening',
    panel.includes('after 10s') && panel.includes('keeps listening'));
  check('blocked "Open in new tab" drops the user onto the in-page preview',
    panel.includes('if (!w) scrollPreviewIntoView();'));
}

// FAIL 3 — appBuilder wiring: the smoke check gates generation and
// feeds the repair pass (mock gateway, no network).
console.log('FAIL 3 — generation-path wiring (mock gateway):');
{
  const src = readFileSync('services/appBuilder.ts', 'utf8');
  check('appBuilder imports the smoke check from appPreview',
    src.includes(`import { smokeCheckAppHtml } from './appPreview';`));
  const calls = (src.match(/smokeCheckAppHtml\(/g) || []).length;
  check('appBuilder invokes the smoke check at the success gates (game split-assemble + split-final + pre-repair + final gate)',
    calls === 4, `found ${calls} call(s)`);
}
{
  const calls: string[] = [];
  const mockFetch = async (_input: string, init?: RequestInit): Promise<Response> => {
    try {
      const body = JSON.parse(String(init?.body || '{}')) as { messages?: { content?: string }[] };
      calls.push(body.messages?.[0]?.content || '');
    } catch {
      calls.push('');
    }
    return new Response(JSON.stringify({ text: BAD_CLASSIC, tier: 'test', model: 'test' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  let threw: unknown = null;
  try {
    await buildApp('Build a counter app', { cloudEnabled: true, fetchImpl: mockFetch, maxAttempts: 1 });
  } catch (e) {
    threw = e;
  }
  check('buildApp FAILS (never reports success) for a generated app that throws on load',
    threw !== null, 'buildApp resolved successfully for the throwing app');
  check('the failure names the runtime error, not just validation',
    threw !== null && String((threw as Error)?.message || threw).includes('doesNotExist is not defined'),
    String((threw as Error)?.message || threw).slice(0, 200));
  check('the repair retry prompt names the runtime error (fed back into the repair pass)',
    calls.length >= 2 && (calls[1] || '').includes('doesNotExist is not defined'),
    `gateway calls: ${calls.length}`);
}
{
  const mockFetchGood = async (): Promise<Response> =>
    new Response(JSON.stringify({ text: GOOD_2D, tier: 'test', model: 'test' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  let built: unknown = null;
  let threw: unknown = null;
  try {
    built = await buildApp('Build a counter app', { cloudEnabled: true, fetchImpl: mockFetchGood, maxAttempts: 1 });
  } catch (e) {
    threw = e;
  }
  check('buildApp still SUCCEEDS for a generated app that runs clean',
    threw === null && built !== null && (built as { html?: string }).html === GOOD_2D,
    threw ? String((threw as Error)?.message || threw).slice(0, 200) : 'no build returned');
}

// ------------------------------------------------------- FAIL 3+4 browser probe
// The real sandbox path (preparePreviewHtml + srcdoc iframe): an
// async-init viz must still reach a rendered:true mount, a WebGL
// renderer created after load must survive the reporter's probe,
// and the iframe smoke path must fail a throwing app with its real
// error text.
console.log('FAIL 3+4 — headless-browser probe (real sandbox path):');

const ASYNC_2D = `<!DOCTYPE html><html><head><title>viz</title></head><body><canvas id="c" width="200" height="200"></canvas><script>
window.NVKApp = { kind: 'viz' };
setTimeout(function () {
  var c = document.getElementById('c');
  var ctx = c.getContext('2d');
  ctx.fillStyle = '#00ff00'; ctx.fillRect(0, 0, 200, 200);
  ctx.fillStyle = '#ff0000'; ctx.fillRect(50, 50, 100, 100);
}, 1200);
function loop() { requestAnimationFrame(loop); }
loop();
</script></body></html>`;

const ASYNC_WEBGL = `<!DOCTYPE html><html><head><title>viz3d</title><script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script></head><body><canvas id="c" width="320" height="240"></canvas><script type="module">
import * as THREE from 'three';
setTimeout(function () {
  try {
    var c = document.getElementById('c');
    var renderer = new THREE.WebGLRenderer({ canvas: c });
    renderer.setSize(320, 240);
    var scene = new THREE.Scene();
    var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    var mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0x00ff88 }));
    scene.add(mesh);
    window.NVKApp = { kind: 'viz' };
    function loop() { requestAnimationFrame(loop); renderer.render(scene, camera); }
    loop();
    parent.postMessage({ type: 'probe-webgl', value: 'webgl-ok' }, '*');
  } catch (e) { parent.postMessage({ type: 'probe-webgl', value: 'webgl-fail: ' + String(e && e.message ? e.message : e) }, '*'); }
}, 800);
</script></body></html>`;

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
  // Bundle the real smoke-check module for the in-page iframe-path
  // test (the bundle pulls in appBuilder/appTemplates too). NOTE:
  // ROOT here is services/ — the entry path must be absolute and
  // the working directory the repo root, or esbuild resolves
  // services/appPreview.ts under services/ and fails.
  const bundlePath = join(tmpdir(), `r12-smoke-bundle-${Date.now()}.mjs`);
  let bundleOk = false;
  try {
    execSync(`npx esbuild ${join(ROOT, 'appPreview.ts')} --bundle --format=esm --outfile=${bundlePath} --log-level=error`, {
      cwd: join(ROOT, '..'),
      stdio: 'pipe',
    });
    bundleOk = existsSync(bundlePath);
  } catch (e) {
    bundleOk = false;
  }
  probeCheck('smoke-check module bundles for the in-page iframe-path test', bundleOk,
    'esbuild services/appPreview.ts --bundle failed');

  const mime: Record<string, string> = {
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.html': 'text/html',
    '.css': 'text/css',
    '.json': 'application/json',
    '.map': 'application/json',
  };
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/parent') {
      const name = url.searchParams.get('case') || 'async2d';
      const app = name === 'asyncWebgl' ? ASYNC_WEBGL : ASYNC_2D;
      const prepared = preparePreviewHtml(app);
      if (prepared.errors.length > 0) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('preparePreviewHtml refused the probe app: ' + prepared.errors.join('; '));
        return;
      }
      // Point the injected <base> at this server (see round-11
      // probe): in production the base IS the origin serving
      // three-sandbox, so the relative import resolves identically.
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
f.srcdoc = ${JSON.stringify(localHtml).replace(/</g, '\\u003c')};
document.body.appendChild(f);
</script></body></html>`,
      );
      return;
    }
    if (url.pathname === '/smoke') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        `<!DOCTYPE html><html><body><script type="module">
import { smokeCheckAppHtml } from '/smoke-bundle.js';
const BAD = ${JSON.stringify(BAD_CLASSIC).replace(/</g, '\\u003c')};
const GOOD = ${JSON.stringify(GOOD_2D).replace(/</g, '\\u003c')};
try {
  const r1 = await smokeCheckAppHtml(BAD, { timeoutMs: 8000 });
  const r2 = await smokeCheckAppHtml(GOOD, { timeoutMs: 8000 });
  window.__smoke = [r1, r2];
} catch (e) { window.__smoke = [{ error: String(e && e.message ? e.message : e) }]; }
</script></body></html>`,
      );
      return;
    }
    if (url.pathname === '/smoke-bundle.js') {
      if (!bundleOk) {
        res.writeHead(500);
        res.end('no bundle');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      res.end(readFileSync(bundlePath));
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

  const profile = mkdtempSync(join(tmpdir(), 'os12-probe-'));
  let chromeProc: ChildProcess | null = null;
  try {
    let cdpPort = 0;
    for (let p = 9363; p <= 9372; p++) {
      try {
        const res = await fetch(`http://127.0.0.1:${p}/json/version`);
        if (!res.ok) throw new Error('no cdp');
        continue;
      } catch {
        cdpPort = p;
        break;
      }
    }
    if (cdpPort === 0) throw new Error('no free CDP port in 9363..9372');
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

    // (a) Async-init 2D viz: load-time verdict is false, but the
    // delayed re-check must post a rendered:true mount — a viz app
    // with no NVKChess/NVKGame still signals start by drawing.
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?case=async2d` });
    let mounts2d: { rendered?: boolean | null }[] = [];
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const msgs = (await evalJs('window.__msgs')) as { data?: { type?: string; rendered?: boolean | null } }[];
      mounts2d = (msgs || []).filter((m) => m.data?.type === 'nvk-app-mounted').map((m) => m.data as { rendered?: boolean | null });
      if (mounts2d.some((m) => m.rendered === true)) break;
    }
    probeCheck('async-init 2D viz reaches a rendered:true mount (delayed re-check)',
      mounts2d.some((m) => m.rendered === true), JSON.stringify(mounts2d));
    probeCheck('async-init 2D viz first mount was false (the re-check did the work, not the load-time check)',
      mounts2d.length > 0 && mounts2d[0]?.rendered === false, JSON.stringify(mounts2d));

    // (b) Async-init WebGL: renderer created 800ms AFTER load must
    // survive the reporter's probe (R12-1 poisoning fix) and the
    // app must reach a rendered:true mount.
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/parent?case=asyncWebgl` });
    let webgl: string | null = null;
    let mountsGl: { rendered?: boolean | null }[] = [];
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const msgs = (await evalJs('window.__msgs')) as { data?: { type?: string; value?: string; rendered?: boolean | null } }[];
      const probe = (msgs || []).find((m) => m.data?.type === 'probe-webgl');
      if (probe?.data?.value) webgl = probe.data.value;
      mountsGl = (msgs || []).filter((m) => m.data?.type === 'nvk-app-mounted').map((m) => m.data as { rendered?: boolean | null });
      if (webgl && mountsGl.some((m) => m.rendered === true)) break;
    }
    probeCheck('WebGL renderer created after load succeeds (reporter probe did not poison the canvas)',
      webgl === 'webgl-ok', String(webgl));
    probeCheck('async-init WebGL viz reaches a rendered:true mount',
      mountsGl.some((m) => m.rendered === true), JSON.stringify(mountsGl));

    // (c) Iframe smoke path (real browser): a throwing app fails
    // with its real error text; a clean app passes.
    if (bundleOk) {
      await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/smoke` });
      let smoke: { ok?: boolean; errors?: string[]; mode?: string; error?: string }[] | null = null;
      for (let i = 0; i < 120; i++) {
        await sleep(250);
        const s = (await evalJs('window.__smoke')) as typeof smoke;
        if (s) {
          smoke = s;
          break;
        }
      }
      probeCheck('iframe smoke check fails the throwing app with the real error text',
        smoke !== null && smoke[0]?.ok === false && (smoke[0]?.errors || []).join(' ').includes('doesNotExist is not defined') && smoke[0]?.mode === 'iframe',
        JSON.stringify(smoke));
      probeCheck('iframe smoke check passes the clean app',
        smoke !== null && smoke[1]?.ok === true && smoke[1]?.mode === 'iframe',
        JSON.stringify(smoke));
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
    try {
      rmSync(bundlePath, { force: true });
    } catch {
      /* bundle temp file is disposable */
    }
  }
  return probeFailures;
}

if (failures > 0) {
  console.error(`\nROUND-12 PREVIEW TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-12 PREVIEW TEST: all checks passed');
}

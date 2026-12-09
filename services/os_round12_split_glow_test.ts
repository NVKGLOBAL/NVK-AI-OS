/**
 * NVK OS round-12 split-glow test (Dec 9, 2026 — live round-11 test).
 *
 * The round-11 live test (real device browser, 640px, Dec 9 09:51–
 * 10:20 PT) failed the split-mode core glow: the split stage showed
 * a flat black disc with a small NVK face icon and only a faint green
 * glow — NOT a glowing green orb — while immersive passed. The
 * headless reproduction (same 640px viewport, real built app, in-frame
 * readPixels + composited screenshot) proved the split orb's shader
 * is innocent and the framing is guilty:
 *
 *   - The WebGL core draws BRIGHT GREEN at its centre (centre
 *     21x21 mean (77, 199, 140), green fraction of the canvas
 *     0.0196). No Color-vs-Vector3 bug in AgentCore (its uniforms
 *     are plain floats; the atmosphere colour is a real THREE.Color),
 *     no NaN, no HalfFloat composer in the path (split renders
 *     direct, no composer at all).
 *   - But the core is TINY: mobile runs camera distance 25, fov 65,
 *     so a size-2.5 core is 5 / (2*25*tan(32.5°)) = 15.7% of the
 *     stage — ~45px in a 288px stage — and the 44px face (App.tsx,
 *     fixed 'mini') covers 98% of its diameter. The orb the shader
 *     draws is a dot hidden behind a dark face plate; the only glow
 *     is the rim and the CSS underlay. Immersive, by contrast, is
 *     26% of a full-screen viewport (~234px) with a 44px face.
 *   - Plus an uncaught ReferenceError in the render loop, live in
 *     the round-11 build: PerformanceScaler's `fps` was declared
 *     INSIDE the stall-guard block but the DPR branch below read it
 *     OUTSIDE that block ("fps is not defined", every 30-frame
 *     window after the first 3s). The DPR branch never ran and the
 *     frame's render was skipped.
 *
 * Fix (JarvisDesktop3D.tsx only): mobile runs size 4.0 at distance
 * 16 — core diameter 8 / (2*16*tan(32.5°)) = 39% of stage height
 * (~113px in a 288px stage), the 44px face covers 39% of it (a
 * centre mark, like immersive), the outer ring (1.78*4 = 7.1) stays
 * inside the glyph orbit (radius 8); `fps` is hoisted to the
 * 30-frame block and the DPR branch runs only on a valid window.
 * Desktop keeps size 2.5 at distance 20 (27%, ~97px) — the
 * proportion that already matches immersive.
 *
 * This file pins the framing from source (fails on the old 2.5/25
 * numbers, passes on 4.0/16), pins the fps hoist, pins the AgentCore
 * colour path, and runs the headless-browser proof against dist/:
 * the split stage's WebGL canvas must draw a green centre and a
 * green fraction >= 0.05 (pre-fix: 0.0196), with no 'fps is not
 * defined' in the console.
 *
 * The browser probe needs dist/ (run `npm run build` first) and the
 * Playwright headless shell (or NVK_HEADLESS_CHROME pointing at
 * one). If either is absent the probe FAILS LOUDLY — a missing
 * browser must never read as a pass.
 *
 * Run: npx tsx services/os_round12_split_glow_test.ts
 * (also wired into `npm test`.)
 */
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, ChildProcess } from 'node:child_process';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// ------------------------------------------------------- framing from source
const VISIBLE_HEIGHT_UNITS = (dist: number, fovDeg: number) =>
  2 * dist * Math.tan(((fovDeg / 2) * Math.PI) / 180);
/** Core diameter in px for a stage `stagePx` tall. */
const corePx = (size: number, dist: number, fovDeg: number, stagePx: number) =>
  ((2 * size) / VISIBLE_HEIGHT_UNITS(dist, fovDeg)) * stagePx;

const jarvis = readFileSync('components/three/JarvisDesktop3D.tsx', 'utf8');
const agentCore = readFileSync('components/three/AgentCore.tsx', 'utf8');
const face = readFileSync('components/visuals/NvkAvatarFace.tsx', 'utf8');

console.log('FRAMING — mobile split core (source-derived):');
const sizeMatch = jarvis.match(/size=\{isMobile \? ([0-9.]+) : ([0-9.]+)\}/);
// Fallback for the pre-fix flat form `size={2.5}`: one size for both
// modes, so the desktop pin still evaluates (it was correct pre-fix)
// while the mobile pins fail on the real 45px number.
const flatSizeMatch = sizeMatch ?? jarvis.match(/size=\{([0-9.]+)\}/);
const distMatches = [...jarvis.matchAll(/isMobile \? ([0-9.]+) : 20/g)].map((m) => Number(m[1]));
const fovMatch = jarvis.match(/fov=\{isMobile \? ([0-9.]+) : ([0-9.]+)\}/);
check('AgentCore size prop is mobile-aware (isMobile ? M : 2.5)', sizeMatch !== null, sizeMatch?.[0] ?? 'no match');
check('all five mobile camera distances agree on one value', distMatches.length === 5 && new Set(distMatches).size === 1, `found [${distMatches.join(', ')}]`);
const mobileSize = sizeMatch ? Number(sizeMatch[1]) : flatSizeMatch ? Number(flatSizeMatch[1]) : NaN;
const desktopSize = sizeMatch ? Number(sizeMatch[2]) : flatSizeMatch ? Number(flatSizeMatch[1]) : NaN;
const mobileDist = distMatches.length > 0 ? distMatches[0] : NaN;
const mobileFov = fovMatch ? Number(fovMatch[1]) : NaN;
const desktopFov = fovMatch ? Number(fovMatch[2]) : NaN;
console.log(`  mobile size ${mobileSize}, dist ${mobileDist}, fov ${mobileFov}; desktop size ${desktopSize}, fov ${desktopFov}`);
const mobileCorePx = corePx(mobileSize, mobileDist, mobileFov, 288);
const desktopCorePx = corePx(desktopSize, 20, desktopFov, 360);
console.log(`  mobile core: ${mobileCorePx.toFixed(0)}px in a 288px stage; desktop core: ${desktopCorePx.toFixed(0)}px in a 360px stage`);
// The face is App.tsx's fixed 'mini' (44px) — pinned by the class in
// NvkAvatarFace.tsx, so a face resize fails this pin too.
check("split face is the 44px 'mini'", face.includes('w-[44px] h-[44px]'));
const FACE_PX = 44;
check('mobile split core is large (>= 100px in a 288px stage)', mobileCorePx >= 100, `got ${mobileCorePx.toFixed(0)}px (pre-fix: 45px)`);
check('face covers at most 45% of the mobile core diameter', FACE_PX / mobileCorePx <= 0.45, `ratio ${(FACE_PX / mobileCorePx).toFixed(2)} (pre-fix: 0.98)`);
check('outer stream ring stays inside the glyph orbit (1.78*size < 8)', 1.78 * mobileSize < 8, `ring ${(1.78 * mobileSize).toFixed(2)}`);
check('desktop core keeps its immersive-matching proportion (85–110px)', desktopCorePx >= 85 && desktopCorePx <= 110, `got ${desktopCorePx.toFixed(0)}px`);

// ------------------------------------------------------- fps hoist
console.log('FPS SCALER — no out-of-scope `fps` in the render loop:');
check('fps is hoisted to the 30-frame block', jarvis.includes('let fps: number | null = null;'));
check('DPR branch runs only on a valid window', jarvis.includes('if (fps !== null && now - lastScaleTime.current > 3000)'));
check('no block-scoped fps declaration remains', !jarvis.includes('const fps = Math.min(120, Math.max(0, fpsValue));'));

// ------------------------------------------------------- AgentCore colour path
console.log('AGENTCORE — colour path (round-10 bug class):');
check('atmosphere colour is a real THREE.Color', agentCore.includes('uColor: { value: new THREE.Color(stateConfig.color) }'));
check('core deep band is luminous green (0.55, not a dark disc)', agentCore.includes('vec3 deepGreen = vec3(0.03, 0.55, 0.22);'));
check('no Vector3 anywhere in AgentCore (no Color.lerp-toward-Vector3 site)', !agentCore.includes('Vector3'));
check('core material is the green stream shader, not a flat basic material',
  agentCore.includes('new THREE.ShaderMaterial({') && agentCore.includes('fragmentShader: AGENT_CORE_FRAGMENT_SHADER'));

// ------------------------------------------------------- headless-browser probe
// Serves dist/ at /NVK-AI-OS/ (the live base) plus /api/health so the
// boot checks pass, then drives the real app at 640x900 through the
// exact live-tester path: boot -> LAUNCH WORKSPACE -> tap "3D Split".
console.log('HEADLESS PROBE — split stage, real app, 640px:');
const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, '..', 'dist');
const CHROME_CANDIDATES = [
  process.env.NVK_HEADLESS_CHROME || '',
  join(process.env.HOME || '', '.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell'),
].filter(Boolean);
const chromePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!existsSync(join(DIST, 'index.html'))) {
  console.error('  FAIL headless probe: dist/index.html is missing — run `npm run build` first.');
  failures++;
} else if (!chromePath) {
  console.error(
    '  FAIL headless probe: no headless Chrome found — expected the Playwright headless shell at ' +
      CHROME_CANDIDATES[CHROME_CANDIDATES.length - 1] +
      ' or NVK_HEADLESS_CHROME pointing at one. A missing browser must never read as a pass.',
  );
  failures++;
} else {
  failures += await runProbe(chromePath);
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
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
  };
  const server = createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/NVK-AI-OS/' || pathname === '/NVK-AI-OS') pathname = '/NVK-AI-OS/index.html';
    if (!pathname.startsWith('/NVK-AI-OS/')) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    const file = join(DIST, pathname.slice('/NVK-AI-OS/'.length));
    if (!existsSync(file) || !file.startsWith(DIST)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mime[extname(file)] || 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;

  const profile = mkdtempSync(join(tmpdir(), 'os12-probe-'));
  let chromeProc: ChildProcess | null = null;
  try {
    let cdpPort = 0;
    for (let p = 9370; p <= 9380; p++) {
      try {
        const res = await fetch(`http://127.0.0.1:${p}/json/version`);
        if (res.ok) continue;
      } catch {
        cdpPort = p;
        break;
      }
    }
    if (cdpPort === 0) throw new Error('no free CDP port in 9370..9380');
    chromeProc = spawn(
      chrome,
      [
        '--headless',
        '--no-sandbox',
        '--disable-gpu',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--no-proxy-server',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profile}`,
        '--window-size=640,900',
        'about:blank',
      ],
      { detached: true, stdio: 'ignore' },
    );
    let wsUrl = '';
    for (let i = 0; i < 100; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        const targets = (await res.json()) as { type: string; webSocketDebuggerUrl?: string }[];
        const page = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page?.webSocketDebuggerUrl) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch { /* not up yet */ }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!wsUrl) throw new Error('Chrome DevTools endpoint never came up');
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('CDP websocket failed to open'));
    });
    let msgId = 0;
    const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    const consoleMsgs: string[] = [];
    ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(String(ev.data)) as {
          id?: number;
          result?: unknown;
          error?: { message?: string };
          method?: string;
          params?: { type?: string; args?: { value?: unknown; description?: string }[]; exceptionDetails?: { exception?: { description?: string }; text?: string } };
        };
        if (typeof m.id === 'number' && pending.has(m.id)) {
          const p = pending.get(m.id)!;
          pending.delete(m.id);
          if (m.error) p.reject(new Error(m.error.message || 'CDP error'));
          else p.resolve(m.result);
        } else if (m.method === 'Runtime.consoleAPICalled') {
          const args = (m.params?.args || []).map((a) => String(a.value ?? a.description ?? '')).join(' ');
          consoleMsgs.push(`${m.params?.type}: ${args}`.slice(0, 300));
        } else if (m.method === 'Runtime.exceptionThrown') {
          consoleMsgs.push(`EXCEPTION: ${(m.params?.exceptionDetails?.exception?.description || m.params?.exceptionDetails?.text || '').slice(0, 300)}`);
        }
      } catch { /* ignore non-JSON frames */ }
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

    await cdp('Runtime.enable');
    await cdp('Emulation.setDeviceMetricsOverride', { width: 640, height: 900, deviceScaleFactor: 1, mobile: true });
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem('nvk_workspace_mode', 'split'); localStorage.setItem('nvk_workspace_mode_chosen', '1'); localStorage.setItem('nvk_boot_seen', '1'); localStorage.setItem('nvk_tutorial_completed', '1');`,
    });
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/NVK-AI-OS/` });

    // Boot screen -> LAUNCH WORKSPACE.
    let launched = false;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const clicked = (await evalJs(`(() => {
        const b = [...document.querySelectorAll('button')].find(x => x.innerText.trim() === 'LAUNCH WORKSPACE' || x.innerText.trim() === 'SKIP');
        if (b) { b.click(); return true; }
        return document.querySelectorAll('canvas').length > 0;
      })()`).catch(() => false)) as boolean;
      if (clicked) {
        launched = true;
        break;
      }
    }
    probeCheck('boot screen launches into the workspace', launched);
    // Wait for the workspace canvases (immersive first on a phone).
    let canvases = 0;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      canvases = (await evalJs(`document.querySelectorAll('canvas').length`).catch(() => 0)) as number;
      if (canvases > 0) break;
    }
    probeCheck('workspace mounts a WebGL canvas', canvases > 0, `canvases=${canvases}`);
    // The live tester reached split by tapping "3D Split".
    const splitClicked = (await evalJs(`(() => {
      const b = [...document.querySelectorAll('button')].find(x => x.innerText.includes('3D Split'));
      if (b) { b.click(); return true; }
      return false;
    })()`).catch(() => false)) as boolean;
    probeCheck('Header offers a "3D Split" switch', splitClicked);
    let stageH = -1;
    let stageBadge = false;
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const s = (await evalJs(`(() => {
        // Measure the SPLIT stage canvas specifically (badge-anchored),
        // not the first canvas in the document — during the
        // immersive→split transition the first canvas can be the
        // immersive orb or a transient 150px layout. Fall back to the
        // first canvas only when the badge is not in the DOM yet.
        const badge = [...document.querySelectorAll('span')].find(s => s.textContent.trim() === '3D STAGE' || s.textContent.trim() === 'LIVE 3D SPATIAL STAGE');
        const stage = badge ? badge.closest('div.relative') : null;
        const c = stage ? stage.querySelector('canvas') : document.querySelector('canvas');
        return {
          stageBadge: document.body.innerText.includes('3D STAGE'),
          canvasH: c ? c.getBoundingClientRect().height : -1,
        };
      })()`).catch(() => null)) as { stageBadge: boolean; canvasH: number } | null;
      if (s) {
        stageBadge = s.stageBadge;
        stageH = s.canvasH;
        // Break ONLY when the pass condition holds — a transient
        // 150px canvas mid-transition used to break the loop early
        // (round-12 integration: failed in the full suite under load
        // while passing standalone).
        if (stageH >= 220 && stageH <= 360) break;
      }
    }
    probeCheck('split stage mounts (32vh stage, not full-screen immersive)', stageH >= 220 && stageH <= 360, `canvasH=${stageH} badge=${stageBadge}`);
    await sleep(6000);

    // In-frame readPixels on the stage canvas (round-11 pattern:
    // sample inside rAF, after the app's own render in the same
    // frame, or the buffer reads black).
    await evalJs(`(() => {
      window.__splitPixels = null;
      const badge = [...document.querySelectorAll('span')].find(s => s.textContent.trim() === '3D STAGE' || s.textContent.trim() === 'LIVE 3D SPATIAL STAGE');
      const stage = badge ? badge.closest('div.relative') : null;
      const c = stage ? stage.querySelector('canvas') : document.querySelector('canvas');
      if (!c) { window.__splitPixels = { error: 'canvas gone at sample time' }; return; }
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) { window.__splitPixels = { error: 'no gl context' }; return; }
      function sample() {
        try {
          const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
          const buf = new Uint8Array(w * h * 4);
          gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          let green = 0, total = 0;
          const step = Math.max(1, Math.floor((w * h) / 4096));
          for (let p = 0; p < w * h; p += step) {
            total++;
            const o = p * 4;
            if (buf[o + 1] > 40 && buf[o + 1] > buf[o] + 20 && buf[o + 1] > buf[o + 2] + 10) green++;
          }
          let cR = 0, cG = 0, cB = 0, cN = 0;
          const cx = Math.floor(w / 2), cy = Math.floor(h / 2);
          for (let y = cy - 10; y <= cy + 10; y++) for (let x = cx - 10; x <= cx + 10; x++) {
            const o = (y * w + x) * 4;
            cR += buf[o]; cG += buf[o + 1]; cB += buf[o + 2]; cN++;
          }
          window.__splitPixels = {
            greenFrac: +(green / total).toFixed(4),
            centreMean: [+((cR / cN)).toFixed(1), +((cG / cN)).toFixed(1), +((cB / cN)).toFixed(1)],
          };
        } catch (e) { window.__splitPixels = { error: String(e && e.message ? e.message : e) }; }
      }
      requestAnimationFrame(() => requestAnimationFrame(sample));
    })()`).catch((e) => {
      probeCheck('readPixels setup ran', false, String((e as Error)?.message || e));
    });
    let pixels: { greenFrac?: number; centreMean?: number[]; error?: string } | null = null;
    for (let i = 0; i < 20; i++) {
      await sleep(250);
      const p = (await evalJs('window.__splitPixels').catch(() => null)) as typeof pixels;
      if (p) {
        pixels = p;
        break;
      }
    }
    if (!pixels) {
      probeCheck('in-frame readPixels returned a sample', false, 'no sample within 5s');
    } else if (pixels.error) {
      probeCheck('in-frame readPixels returned a sample', false, pixels.error);
    } else {
      const [cr, cg, cb] = pixels.centreMean!;
      console.log(`  stage canvas: greenFrac ${pixels.greenFrac}, centre RGB (${cr}, ${cg}, ${cb})`);
      probeCheck('split core centre is bright green (not a black disc)', cg > 120 && cg > cr + 40, `centre (${cr}, ${cg}, ${cb})`);
      probeCheck('split core covers real stage area (green fraction >= 0.05)', (pixels.greenFrac ?? 0) >= 0.05, `greenFrac ${pixels.greenFrac} (pre-fix: 0.0196)`);
    }
    const fpsErrors = consoleMsgs.filter((m) => m.includes('fps is not defined'));
    probeCheck("render loop throws no 'fps is not defined'", fpsErrors.length === 0, fpsErrors.slice(0, 2).join(' | '));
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
        } catch { /* already gone */ }
      }
    }
    server.close();
    rmSync(profile, { recursive: true, force: true });
  }
  return probeFailures;
}

if (failures > 0) {
  console.error(`\nROUND-12 SPLIT-GLOW TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-12 SPLIT-GLOW TEST: all checks passed');
}

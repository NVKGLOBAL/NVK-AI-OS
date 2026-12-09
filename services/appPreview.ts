// services/appPreview.ts
// App Preview instrumentation (Dec 8, 2026, live failure #2 — chess).
//
// The preview renders a built app in a sandboxed iframe via srcDoc, and
// "Open in new tab" serves it from a blob: URL. Both views broke the
// same two ways, and both failed SILENTLY (black page):
//   1. Relative imports (`./three-sandbox/three.module.min.js`) resolve
//      against the parent origin in srcDoc — that works — but a blob:
//      URL has no base URL at all, so the same app can never load its
//      3D code there. Injecting a <base href> (the OS origin) fixes
//      both views without touching the stored artifact.
//   2. A sandboxed iframe is opaque-origin: the parent cannot read its
//      DOM, so a failed app looked identical to a loading one. A tiny
//      injected reporter posts `nvk-app-mounted` / `nvk-app-error` to
//      the parent via postMessage; the panel turns that into a real
//      status line ("Started" / "Failed: …" / "No start signal").
// The stored artifact is never modified — instrumentation applies only
// to the preview/blob copy. Content that fails validateAppHtml is
// refused with its real errors instead of a black iframe: an invalid
// app is a rebuild signal, not a preview.
//
// Round 7 (Dec 8, 2026, live failure #3 — 3D viz mounts blank):
// the reporter was injected before </body>, so the app's scripts ran
// FIRST; a synchronous top-level error fired before the reporter's
// error listener was even registered, the error was missed, `load`
// still fired, and the panel claimed "App started ✓" for a blank
// iframe. Two fixes:
//   1. The reporter is injected at the TOP of <head> — before any
//      app script — so its error/unhandledrejection listeners are
//      registered before the app's code runs. A top-level error can
//      no longer slip past.
//   2. "Started" now means pixels actually rendered. On `load` the
//      reporter runs assessRendered (same pure function the Node
//      tests pin): visible text, or a 2D canvas with more than one
//      distinct sampled color. A canvas that never drew, and a body
//      with no text, reports rendered: false — and the panel shows
//      "loaded but rendered nothing" instead of a false ✓. A WebGL
//      canvas cannot be read back from the parent, so it reports
//      rendered: null (unverifiable) and the panel says so instead
//      of claiming pixels it cannot see.
import { validateAppHtml } from './appBuilder';

export const APP_MOUNTED_MESSAGE = 'nvk-app-mounted';
export const APP_ERROR_MESSAGE = 'nvk-app-error';

export interface RenderAssessment {
  /** true: pixels/text verified. false: loaded but rendered nothing.
   * null: a WebGL canvas is present — pixels cannot be read back,
   * so rendering is unverifiable from the preview. */
  rendered: boolean | null;
  detail: string;
}

/**
 * Pure rendered-content check. Injected into the preview reporter
 * (via .toString()) so the SAME rule runs in the iframe and in Node
 * tests — no parallel implementations to drift. Self-contained:
 * no external references, no template literals (the reporter embeds
 * it in a template string, so a ${} inside would interpolate).
 *
 * Round 11 (Dec 9, 2026, live failure #1 — chess): the old rule
 * checked visible text FIRST, so a 3D app whose HUD text rendered
 * ("Turn: White / Ready / New Game") reported rendered: true over a
 * PURE BLACK WebGL canvas — the exact live false positive ("App
 * started ✓ — content rendered", no board). Canvases decide now:
 * text only counts when the app has NO canvas at all. A canvas that
 * exists is the app; HUD text is chrome around it, not proof the
 * app drew. A WebGL canvas returns rendered: null here — its pixels
 * cannot be read back synchronously (the drawing buffer is cleared
 * after present, so a later getImageData/drawImage reads black even
 * for a drawing app — proven in a headless probe Dec 9). The async
 * assessRenderedAsync below reads them in-frame instead.
 */
export function assessRendered(doc: any): RenderAssessment {
  try {
    const body = doc && doc.body;
    if (!body) return { rendered: false, detail: 'no document body' };
    const text = String(body.innerText || '').trim();
    const canvases = body.querySelectorAll ? body.querySelectorAll('canvas') : [];
    // R12-1 (2026-12-09, round-11 live failure #4 — Orbiting
    // Particles): the old code called getContext('2d') FIRST on
    // every canvas. A canvas has exactly ONE context type: calling
    // getContext('2d') on a canvas with no context yet CREATES a 2D
    // context, and a later getContext('webgl') on it returns null
    // forever — proven in a headless probe Dec 9 (2d then webgl ->
    // null). An app that creates its WebGL renderer AFTER load
    // (async init) therefore had its renderer killed by the
    // reporter's own load-time probe. Probe the type the app itself
    // uses FIRST (its scripts name three/WebGLRenderer, or they
    // don't), and only ask for the other type when the first returns
    // null — null means a context of the other type already exists,
    // so that call returns the existing context and creates nothing.
    // A context-less canvas gets a context of the expected type
    // created by the probe — harmless, because the app's own
    // getContext of that type then returns the same context.
    // The reporter script itself mentions webgl, so it is excluded
    // from the scan (it carries the 'nvk-app-mounted' marker).
    let wantsWebgl = false;
    try {
      const scripts = doc && doc.querySelectorAll ? doc.querySelectorAll('script') : [];
      let code = '';
      for (let s = 0; s < (scripts.length || 0); s++) {
        const t = String(scripts[s].textContent || '');
        if (t.indexOf('nvk-app-mounted') !== -1) continue;
        code += t + '\n';
      }
      wantsWebgl = /WebGLRenderer|getContext\s*\(\s*['"]webgl|from\s*['"]three['"]/.test(code);
    } catch (e) {
      /* no script list (Node fakes) — 2D-first, the pre-R12 behaviour */
    }
    if (!canvases || canvases.length === 0) {
      if (text.length > 0) return { rendered: true, detail: 'visible text (' + text.length + ' chars)' };
      return { rendered: false, detail: 'no visible text and no canvas content' };
    }
    let sawWebgl = false;
    for (let i = 0; i < canvases.length; i++) {
      const c = canvases[i];
      let ctx2d = null;
      let gl = null;
      try {
        if (wantsWebgl) {
          gl = (c.getContext && (c.getContext('webgl2') || c.getContext('webgl'))) || null;
          if (!gl) ctx2d = (c.getContext && c.getContext('2d')) || null;
        } else {
          ctx2d = (c.getContext && c.getContext('2d')) || null;
          if (!ctx2d) gl = (c.getContext && (c.getContext('webgl2') || c.getContext('webgl'))) || null;
        }
      } catch (e) {
        /* canvas tainted or unreadable — try the next one */
      }
      if (ctx2d) {
        try {
          const w = c.width || 0;
          const h = c.height || 0;
          if (w === 0 || h === 0) continue;
          const img = ctx2d.getImageData(0, 0, w, h);
          const d = img.data;
          // Sample up to ~4096 pixels; count distinct colors. A
          // cleared canvas is one color (transparent); a solid fill
          // is one color; a drawn scene has many.
          const step = Math.max(1, Math.floor(d.length / 4 / 4096));
          const seen: Record<string, boolean> = {};
          let distinct = 0;
          for (let p = 0; p < d.length; p += 4 * step) {
            const key = d[p] + ',' + d[p + 1] + ',' + d[p + 2] + ',' + d[p + 3];
            if (!seen[key]) {
              seen[key] = true;
              distinct++;
              if (distinct > 8) break;
            }
          }
          if (distinct > 1) return { rendered: true, detail: 'canvas ' + i + ' painted (' + distinct + '+ colors)' };
          continue;
        } catch (e) {
          /* tainted canvas — fall through to the WebGL check below */
        }
      }
      if (gl) sawWebgl = true;
    }
    if (sawWebgl) return { rendered: null, detail: 'WebGL canvas present — pixels not verifiable from the preview' };
    return { rendered: false, detail: 'canvas present but nothing drawn (HUD text only, no painted pixels)' };
  } catch (e) {
    return { rendered: false, detail: 'render check failed: ' + String((e as Error)?.message || e) };
  }
}

/**
 * Async rendered-content check for WebGL apps (round 11, Dec 9,
 * 2026). A WebGL canvas with preserveDrawingBuffer off clears its
 * drawing buffer after present, so any read AFTER the frame (a later
 * getImageData, a drawImage into a 2D canvas, a screenshot-time
 * readback from another task) returns transparent black even when
 * the scene draws — proven in a headless probe Dec 9 (looping chess
 * read back 0 non-black pixels via drawImage, 27% via in-frame
 * readPixels, and a screenshot showed a real board). The only honest
 * read is gl.readPixels inside a requestAnimationFrame callback that
 * runs AFTER the app's own rAF render in the SAME frame, before the
 * compositor clears the buffer. This samples up to 3 consecutive
 * frames (an app whose first frame lands a frame late is not a
 * failure) and reports false only when all three are black.
 * Self-contained like assessRendered: no external references, no
 * template literals — the reporter serializes it the same way.
 * Honest limit: it verifies apps that render every frame (a loop).
 * An app that renders exactly once at load and never again reads
 * black here — the chess/game validators now require a loop, so
 * that shape is out of contract for generated 3D apps.
 *
 * R13-2 (2026-12-09, round-12 live failure #4 — Orbiting
 * Particles): the sampler used to stop at the FIRST canvas with a
 * GL context. A generated app that declares a <canvas> in HTML but
 * lets its renderer create its own canvas draws to the SECOND
 * canvas — the first is an undrawn decoy (and the probe itself had
 * just created a bare context on it, so it always "had" GL). Every
 * sample read black from the decoy and the app reported "rendered
 * nothing" while its real canvas painted. All GL canvases are
 * sampled now; any painted one counts, and false needs ALL of them
 * black across all three frames.
 */
export function assessRenderedAsync(doc: any): Promise<RenderAssessment> {
  const sync = assessRendered(doc);
  if (sync.rendered !== null) return Promise.resolve(sync);
  return new Promise((resolve) => {
    let done = false;
    function finish(a: RenderAssessment) {
      if (!done) {
        done = true;
        resolve(a);
      }
    }
    // Never hang the mount signal: if rAF never fires, fall back
    // to the honest "unverifiable" instead of silence.
    setTimeout(
      () => finish({ rendered: null, detail: 'WebGL canvas present — pixels not verifiable from the preview' }),
      2000,
    );
    const canvases = doc && doc.body && doc.body.querySelectorAll ? doc.body.querySelectorAll('canvas') : [];
    // R13-2: collect EVERY canvas with a GL context — the app may
    // draw to a canvas it created itself, not the declared one.
    const gls: { gl: any; index: number }[] = [];
    for (let i = 0; i < canvases.length; i++) {
      try {
        const g = canvases[i].getContext && (canvases[i].getContext('webgl2') || canvases[i].getContext('webgl'));
        if (g) gls.push({ gl: g, index: i });
      } catch (e) {
        /* try the next canvas */
      }
    }
    if (gls.length === 0) {
      finish({ rendered: null, detail: 'WebGL canvas present — pixels not verifiable from the preview' });
      return;
    }
    let frames = 0;
    function sample() {
      frames++;
      let sawPainted = false;
      let paintedDetail = '';
      let sampledAny = false;
      for (let k = 0; k < gls.length; k++) {
        const entry = gls[k] as { gl: any; index: number };
        const g = entry.gl;
        try {
          const w = g.drawingBufferWidth || 0;
          const h = g.drawingBufferHeight || 0;
          if (w === 0 || h === 0) continue;
          const buf = new Uint8Array(w * h * 4);
          g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, buf);
          sampledAny = true;
          const seen: Record<string, boolean> = {};
          let distinct = 0;
          let nonBlack = 0;
          let total = 0;
          const step = Math.max(1, Math.floor((w * h) / 4096));
          for (let p = 0; p < w * h; p += step) {
            total++;
            const o = p * 4;
            const key = buf[o] + ',' + buf[o + 1] + ',' + buf[o + 2];
            if (!seen[key]) {
              seen[key] = true;
              distinct++;
            }
            if (buf[o] > 12 || buf[o + 1] > 12 || buf[o + 2] > 12) nonBlack++;
          }
          if (nonBlack > 0) {
            sawPainted = true;
            paintedDetail =
              'WebGL canvas painted (' + distinct + '+ colors, ' + nonBlack + '/' + total + ' non-black sampled pixels)';
            break;
          }
        } catch (e) {
          /* this canvas is unreadable — try the next one */
        }
      }
      if (sawPainted) {
        finish({ rendered: true, detail: paintedDetail });
        return;
      }
      if (!sampledAny) {
        finish({ rendered: null, detail: 'WebGL canvas present — pixels not verifiable from the preview' });
        return;
      }
      if (frames >= 3) {
        finish({ rendered: false, detail: 'WebGL canvas present but drew nothing (0 non-black pixels across 3 frames)' });
        return;
      }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(sample);
      else finish({ rendered: null, detail: 'WebGL canvas present — pixels not verifiable from the preview' });
    }
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(sample);
    else finish({ rendered: null, detail: 'WebGL canvas present — pixels not verifiable from the preview' });
  });
}

export const MOUNT_REPORTER_SCRIPT = `<script>
// R8-1 (2026-12-08, round-8 root cause): the check MUST be bound to
// the name the load handler calls. It used to be a bare serialized
// function declaration, whose name the minifier rewrites
// (assessRendered -> yx) while the call site inside this template
// literal stays 'assessRendered(document)'. In dev/tsx tests the
// names matched and the reporter posted; in the minified production
// bundle the call threw ReferenceError, the try/catch swallowed it,
// and the panel waited 5s and reported "No start signal" for EVERY
// app (chess, Aether Drift, 3D viz — round 7). Binding the serialized
// function to a const named assessRendered makes the call resolve
// no matter what the minifier names the function itself.
const assessRendered = ${assessRendered.toString()};
const assessRenderedAsync = ${assessRenderedAsync.toString()};
// R11-2 (2026-12-09): esbuild wraps every named inner function
// with __name(fn, "name") — and the reporter serializes
// assessRenderedAsync via .toString() into this iframe, where the
// bundler's __name helper does not exist, so the load handler's
// promise rejected with "__name is not defined" and NO mount message
// ever posted (proven by the round-11 headless probe: mount null for
// both apps). A no-op __name shim here makes the serialized code
// self-contained again, in dev and in the production bundle alike.
var __name = function (fn) { return fn; };
// R11-1 (2026-12-09, round-10 live failure #1): the load-time
// mount signal used the SYNC check, which cannot read WebGL pixels
// — it returned "unverifiable" for every 3D app, and the pre-round-11
// sync rule ALSO counted HUD text first, so a black chess board with
// "Turn: White / Ready / New Game" reported "App started ✓ — content
// rendered". The load handler now waits for the async pixel check
// (up to 3 in-frame readPixels samples; non-WebGL apps resolve
// immediately, so nothing is delayed). The panel already maps
// rendered: false to "App loaded but rendered nothing".
window.addEventListener('error', function (ev) { try { parent.postMessage({ type: '${APP_ERROR_MESSAGE}', message: __formatAppError(ev) }, '*'); } catch (e) {} });
// R9-2 (2026-12-08, round-8 live failure #2): a failed STATIC module
// import (e.g. three.js not loading) fires an error event on the
// <script> element — it does NOT bubble to window, so the bubble-phase
// listener above never saw it and the app sat black with "App started"
// and no error. A capture-phase listener DOES see resource errors:
// ev.target is the failed element (window for runtime errors, which
// the bubble listener already reports — skip those here so nothing is
// posted twice). R12-1: an inline module script has no src, so the
// old code posted its whole textContent ("module failed to load:
// import './missing.js'; ...") — extract the failing import
// specifier instead, so the panel names the file that did not load.
window.addEventListener('error', function (ev) { try { var t = ev.target; if (t && t !== window && t.tagName === 'SCRIPT') { var spec = ''; if (t.src) { spec = String(t.src); } else { var code = String(t.textContent || ''); var mm = code.match(/from\s*['"]([^'"]+)['"]/); spec = mm ? mm[1] : 'inline module script'; } parent.postMessage({ type: '${APP_ERROR_MESSAGE}', message: 'module failed to load: ' + spec }, '*'); } } catch (e) {} }, true);
window.addEventListener('unhandledrejection', function (ev) { try { parent.postMessage({ type: '${APP_ERROR_MESSAGE}', message: 'unhandled rejection: ' + String((ev.reason && ev.reason.message) || ev.reason || 'unknown') }, '*'); } catch (e) {} });
// R12-1 (2026-12-09, round-11 live failure #3 — Aether Drift "Script
// error."): the panel showed only ev.message, which is scrubbed to
// the literal string "Script error." for module-script errors on
// some browsers (the live device test) — the real error never
// reached the panel or the repair pass. Include ev.error's message
// (present even when the event message is scrubbed, in browsers
// that provide it) and the file/line/col when present, so a real
// name is reported whenever the browser has one.
function __formatAppError(ev) {
  var m = String(ev.message || '');
  var e = ev.error;
  if (e && e.message) { var em = String(e.message); if (m.indexOf(em) === -1) m = m ? m + ' — ' + em : em; }
  if (ev.filename) m += ' (' + String(ev.filename) + ':' + (ev.lineno || 0) + ':' + (ev.colno || 0) + ')';
  if (m === 'Script error.' || m.indexOf('Script error.') === 0) m += ' [browser hid the details — a module script threw at load; the smoke check reports the exact error]';
  return m || 'unknown error';
}
// R13-1 (2026-12-09, round-12 live failure #4 — Orbiting Particles
// "No start signal after 10s" for an app that renders): the mount
// signal re-checked after a rendered:false verdict, but only THREE
// times (~6s after load). An app that first draws after that window
// — deferred init, a slow three.js boot, a canvas created late —
// was never checked again: the reporter went permanently silent and
// the panel stayed on "No start signal" / "rendered nothing" forever
// (proven in a headless probe Dec 9: false mounts at 0.1/2.1/4.1/6.2s,
// app draws at 15s, no mount ever after). The re-check now runs
// until a DEADLINE (60s after parse) instead of a count, so any draw
// inside that window flips the panel to Started. After the deadline
// a still-false verdict posts once — a never-drawing app still gets
// its honest "rendered nothing" error — and then the reporter stops.
// The panel's own 10s timeout is untouched: it is the honest signal
// for an app that never starts, and a late mount still flips it.
var __mountPostedOk = false;
var __loadFired = false;
var __recheckDeadline = Date.now() + 60000;
var __finalFalsePosted = false;
function __later(fn, ms) { if (typeof setTimeout === 'function') setTimeout(fn, ms); }
// R13-3 (2026-12-09, round-12 live failure #3 — preview scroll):
// the parent can scroll the iframe into view, but it cannot scroll
// the sandboxed iframe's own document — a game whose header/controls
// sit above its canvas leaves the canvas below the iframe's fold
// (520px) no matter what the parent does. The reporter runs INSIDE
// the iframe, so it scrolls the app's own canvas into view on load
// and whenever a start posts — only when the canvas is actually out
// of view, and only the largest canvas (the app's main surface).
function __scrollCanvasIntoView() {
  try {
    var cs = document.querySelectorAll ? document.querySelectorAll('canvas') : [];
    var target = null;
    var targetArea = 0;
    for (var i = 0; i < cs.length; i++) {
      var r = cs[i].getBoundingClientRect ? cs[i].getBoundingClientRect() : null;
      if (!r) continue;
      var area = Math.max(0, r.width) * Math.max(0, r.height);
      if (area > targetArea) { targetArea = area; target = cs[i]; }
    }
    if (!target) return;
    var tr = target.getBoundingClientRect();
    var vh = (typeof window !== 'undefined' && window.innerHeight) || 0;
    if (vh > 0 && (tr.top < 0 || tr.bottom > vh)) target.scrollIntoView({ block: 'start' });
  } catch (e) {}
}
function __postMount(a) { try { parent.postMessage({ type: '${APP_MOUNTED_MESSAGE}', hasChess: !!window.NVKChess, hasGame: !!window.NVKGame, hasApp: !!window.NVKApp, rendered: a.rendered, renderDetail: a.detail }, '*'); } catch (e) {} if (a.rendered !== false) { __mountPostedOk = true; __scrollCanvasIntoView(); } }
function __checkAndPost(allowFalse) {
  if (__mountPostedOk) return;
  try {
    assessRenderedAsync(document).then(function (a) {
      if (__mountPostedOk) return;
      if (a.rendered === false && !allowFalse) { if (Date.now() < __recheckDeadline) { __later(function () { __checkAndPost(false); }, 2500); } else if (!__finalFalsePosted) { __finalFalsePosted = true; __postMount(a); } return; }
      __postMount(a);
      if (a.rendered === false && Date.now() < __recheckDeadline) { __later(function () { __checkAndPost(true); }, 2000); }
    });
  } catch (e) {}
}
window.addEventListener('load', function () { __loadFired = true; __scrollCanvasIntoView(); __checkAndPost(true); });
__later(function () { if (!__loadFired && !__mountPostedOk) __checkAndPost(false); }, 4000);
</script>`;

export interface PreparedPreview {
  /** Instrumented HTML for the preview/blob copy ('' when invalid). */
  html: string;
  /** Validation errors — non-empty means the app was refused, not rendered. */
  errors: string[];
}

/** Base URL relative imports resolve against (the OS origin in the
 * browser; the live site when rendered outside one, e.g. tests). */
export function previewBaseHref(): string {
  try {
    if (typeof window !== 'undefined' && window.location?.href) {
      return new URL('.', window.location.href).href;
    }
  } catch {
    /* fall through */
  }
  return 'https://nvkglobal.github.io/NVK-AI-OS/';
}

/**
 * Validate + instrument built-app HTML for preview. Pure — no DOM, so
 * it runs in Node tests. Returns errors instead of HTML when the file
 * is not a valid app, so the panel can say why instead of showing a
 * black page.
 */
export function preparePreviewHtml(content: string): PreparedPreview {
  const check = validateAppHtml(content);
  if (!check.ok) return { html: '', errors: check.errors };
  let html = content;
  if (!/<base\b/i.test(html)) {
    const baseTag = `<base href="${previewBaseHref()}">`;
    if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${baseTag}`);
    else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, (m) => `${m}\n${baseTag}`);
    else html = `${baseTag}\n${html}`;
  }
  // Round 7: the reporter goes at the TOP of <head> — before any app
  // script — so its error listeners are registered before the app's
  // code runs. The old </body> injection let a synchronous top-level
  // error fire before the listener existed, and `load` then claimed
  // a dead app had "started".
  if (/<head[^>]*>/i.test(html)) html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${MOUNT_REPORTER_SCRIPT}`);
  else if (/<html[^>]*>/i.test(html)) html = html.replace(/<html[^>]*>/i, (m) => `${m}\n${MOUNT_REPORTER_SCRIPT}`);
  else html = `${MOUNT_REPORTER_SCRIPT}\n${html}`;
  return { html, errors: [] };
}

/**
 * Round 12 (Dec 9, 2026, live failure #3 — Aether Drift): pure
 * scroll decision for the preview iframe — true when any part of it
 * sits outside the viewport, so the panel scrolls the canvas into
 * view instead of leaving it below the fold on a phone. Pure, so
 * Node tests can pin it without a browser.
 *
 * Round 13 (Dec 9, 2026, same live failure — the scroll still did
 * not happen on load): the panel lives inside an inner
 * overflow-y-auto container (the Workspace2D content area) whose
 * visible bottom sits well above the window bottom on a phone, so
 * measuring against window.innerHeight alone misses the real fold.
 * previewIframeNeedsScrollInRect is the same decision against an
 * ARBITRARY visible rect (the nearest scrollable ancestor's bounds);
 * the window variant below is that function with viewTop 0.
 */
export function previewIframeNeedsScrollInRect(
  rectTop: number,
  rectBottom: number,
  viewTop: number,
  viewBottom: number,
): boolean {
  return rectBottom > viewBottom || rectTop < viewTop;
}

export function previewIframeNeedsScroll(rectTop: number, rectBottom: number, viewportHeight: number): boolean {
  return previewIframeNeedsScrollInRect(rectTop, rectBottom, 0, viewportHeight);
}

// ---------------------------------------------------------------------------
// Round 12 (Dec 9, 2026, live failures #3 + #4) — runtime smoke check.
//
// validateAppHtml is STATIC: it parses (new Function) and scans for
// const-reassignment, but it never executes anything. A file can
// parse, be complete, and carry no external scripts — and still throw
// the instant it runs (an undefined name, a null getElementById, a
// THREE call on a canvas the reporter poisoned). The live Aether
// Drift run proved it: validation passed, the artifact saved as a
// success, and the preview then showed "App failed to start: Script
// error." The smoke check executes the generated code BEFORE the
// builder reports success, and the first runtime error — message
// included — goes back into the failure set the repair pass reads.
//
// Two execution paths, one result shape; the caller never picks:
//   - iframe (browser): the REAL sandbox path — preparePreviewHtml
//     + a hidden sandboxed iframe, the same reporter the preview
//     uses. Catches async/load/import errors and real rendering.
//   - stub (no DOM — Node, tests): the inline scripts run under
//     `new Function` against a stub document/window (Proxy-based:
//     any unknown property/method absorbs the call, so only genuine
//     JS errors throw). Catches synchronous top-level errors with
//     their exact message — the detail a browser scrubs to "Script
//     error." for module scripts. It does NOT run timers, rAF
//     callbacks or event handlers (they are stubbed to no-ops), so
//     an error that only fires inside a callback is invisible here
//     and left to the iframe path; and module code runs sloppily
//     (top-level `this` is the stub window, not undefined).
// A generated app that throws anywhere the smoke check can see is a
// failed build, never a success.

export interface SmokeCheckResult {
  ok: boolean;
  errors: string[];
  /** Pixel verdict from the iframe run (undefined on the stub path). */
  rendered?: boolean | null;
  renderDetail?: string;
  /** Which execution path ran. */
  mode: 'iframe' | 'stub';
}

export const SMOKE_CHECK_TIMEOUT_MS = 8000;

/** Inline <script> bodies (import maps and src scripts excluded). */
export function extractInlineScripts(html: string): { code: string; isModule: boolean }[] {
  const out: { code: string; isModule: boolean }[] = [];
  for (const m of html.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)) {
    const tag = m[0] || '';
    if (/type\s*=\s*["']importmap["']/i.test(tag)) continue;
    out.push({ code: m[1] ?? '', isModule: /type\s*=\s*["']module["']/i.test(tag) });
  }
  return out;
}

/**
 * Strip module syntax the same way validateAppHtml does (imports /
 * exports cannot run under new Function), and collect the names the
 * imports bind so the stub can provide them (an OrbitControls the
 * stub never heard of would be a false ReferenceError).
 */
export function stripModuleSyntax(code: string): { code: string; bindings: string[] } {
  const bindings: string[] = [];
  const stripped = code
    .replace(/\bimport\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\s*['"][^'"]+['"];?/g, (_m, name: string) => {
      bindings.push(name);
      return '';
    })
    .replace(/\bimport\s+([A-Za-z_$][\w$]*)\s+from\s*['"][^'"]+['"];?/g, (_m, name: string) => {
      bindings.push(name);
      return '';
    })
    .replace(/\bimport\s*\{([^}]*)\}\s*from\s*['"][^'"]+['"];?/g, (_m, names: string) => {
      for (const part of names.split(',')) {
        const asMatch = part.trim().match(/([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)/);
        if (asMatch) bindings.push(asMatch[2] as string);
        else {
          const n = part.trim().match(/^([A-Za-z_$][\w$]*)$/);
          if (n) bindings.push(n[1] as string);
        }
      }
      return '';
    })
    .replace(/\bimport\s*['"][^'"]+['"];?/g, '')
    .replace(/\bexport\s+(default\s+)?/g, '')
    .replace(/\bexport\s*\{[^}]*\};?/g, '');
  return { code: stripped, bindings };
}

/**
 * A stand-in for anything the app touches that the stub does not
 * model: any property read returns the same stub, any call returns
 * it, `new` returns it, setting a property succeeds. The traps that
 * must NOT return the stub: `then` (undefined, so awaiting a stub
 * resolves instead of hanging on a never-called resolve), and the
 * primitive conversions (toString/valueOf/Symbol.toPrimitive — a
 * template literal or string concat over a stub must not throw
 * "Cannot convert object to primitive value").
 */
function stubProxy(): any {
  const target: any = function () {
    return proxy;
  };
  const proxy: any = new Proxy(target, {
    get(_t, prop) {
      if (prop === 'then') return undefined;
      if (prop === 'toString') return () => '';
      if (prop === 'valueOf') return () => 0;
      if (prop === Symbol.toPrimitive) return () => '';
      if (prop === Symbol.toStringTag) return 'Stub';
      return proxy;
    },
    set() {
      return true;
    },
    has(_t, prop) {
      return prop !== 'then';
    },
    apply() {
      return proxy;
    },
    construct() {
      return proxy;
    },
    defineProperty() {
      return true;
    },
    deleteProperty() {
      return true;
    },
  });
  return proxy;
}

function stubCanvasElement(width: number, height: number): any {
  const contexts: Record<string, any> = {};
  const canvas: any = {
    width,
    height,
    style: stubProxy(),
    classList: { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } },
    dataset: {},
    textContent: '',
    getContext(kind: string) {
      if (contexts[kind]) return contexts[kind];
      if (kind === '2d') {
        const ctx: any = {
          canvas,
          fillStyle: '',
          strokeStyle: '',
          getImageData: (_x: number, _y: number, w: number, h: number) => ({
            data: new Uint8ClampedArray(Math.max(0, w * h * 4)),
            width: w,
            height: h,
          }),
          measureText: () => ({ width: 0 }),
        };
        // Any other 2D method (fillRect, drawImage, save, …) absorbs
        // the call; any property set sticks on the plain object.
        const proxied = new Proxy(ctx, {
          get(t, p) {
            if (p === 'then') return undefined;
            if (p in t) return (t as any)[p];
            return stubProxy();
          },
          set(t, p, v) {
            (t as any)[p] = v;
            return true;
          },
        });
        contexts[kind] = proxied;
        return proxied;
      }
      if (kind === 'webgl' || kind === 'webgl2' || kind === 'experimental-webgl') {
        const gl: any = {
          canvas,
          drawingBufferWidth: width,
          drawingBufferHeight: height,
          getParameter: () => 0,
          getError: () => 0,
          readPixels: () => undefined,
        };
        const proxied = new Proxy(gl, {
          get(t, p) {
            if (p === 'then') return undefined;
            if (p in t) return (t as any)[p];
            return stubProxy();
          },
          set(t, p, v) {
            (t as any)[p] = v;
            return true;
          },
        });
        contexts[kind] = proxied;
        return proxied;
      }
      return null;
    },
    toDataURL: () => 'data:image/png;base64,stub',
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    getAttribute() {
      return null;
    },
    getBoundingClientRect: () => ({ top: 0, left: 0, width, height, right: width, bottom: height }),
    focus() {},
  };
  return canvas;
}

function stubElement(tag: string): any {
  const el: any = {
    tagName: String(tag || 'div').toUpperCase(),
    style: stubProxy(),
    classList: { add() {}, remove() {}, toggle() { return false; }, contains() { return false; } },
    dataset: {},
    children: [] as any[],
    childNodes: [] as any[],
    textContent: '',
    innerHTML: '',
    clientWidth: 300,
    clientHeight: 150,
    appendChild(child: any) {
      el.children.push(child);
      return child;
    },
    append(...kids: any[]) {
      for (const k of kids) el.children.push(k);
    },
    prepend(...kids: any[]) {
      el.children.unshift(...kids);
    },
    remove() {},
    insertBefore(child: any) {
      return child;
    },
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
    getAttribute() {
      return null;
    },
    getBoundingClientRect: () => ({ top: 0, left: 0, width: 300, height: 150, right: 300, bottom: 150 }),
    focus() {},
    blur() {},
    click() {},
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  return el;
}

/**
 * A minimal document: element ids parsed from the HTML resolve to
 * element stubs (a getElementById for an id the page never declared
 * returns null, exactly like the real DOM — so a `.style` on it
 * throws the same TypeError the live app would throw), canvas
 * elements resolve to canvas stubs with their declared size, and
 * createElement hands out fresh stubs the app can append and query.
 */
function stubDocument(html: string): any {
  const ids = new Set<string>();
  const idInfo = new Map<string, { tag: string; attrs: string }>();
  for (const m of html.matchAll(/<([A-Za-z][\w-]*)((?:\s+[^>]*?)?)>/g)) {
    const attrs = m[2] || '';
    const idm = attrs.match(/\bid\s*=\s*["']([^"']+)["']/i);
    if (idm && idm[1]) {
      ids.add(idm[1]);
      idInfo.set(idm[1], { tag: (m[1] || 'div').toLowerCase(), attrs });
    }
  }
  const tags = new Set<string>();
  for (const m of html.matchAll(/<(canvas|video|div|button|input|select|span|p|h1|h2|h3|ul|li|form|table|a)\b/gi)) {
    if (m[1]) tags.add(m[1].toLowerCase());
  }
  const created: any[] = [];
  const byId = new Map<string, any>();
  let parsedCanvas: any = null;
  const getParsedCanvas = () => {
    if (!parsedCanvas) {
      const m = html.match(/<canvas[^>]*>/i);
      const attrs = m ? m[0] : '';
      const w = attrs.match(/\bwidth\s*=\s*["']?(\d+)/i);
      const h = attrs.match(/\bheight\s*=\s*["']?(\d+)/i);
      parsedCanvas = stubCanvasElement(w ? parseInt(w[1] as string, 10) : 300, h ? parseInt(h[1] as string, 10) : 150);
    }
    return parsedCanvas;
  };
  const doc: any = {
    body: stubElement('body'),
    head: stubElement('head'),
    documentElement: stubElement('html'),
    title: '',
    getElementById(id: string) {
      if (byId.has(id)) return byId.get(id);
      if (!ids.has(id)) return null;
      const info = idInfo.get(id);
      let el: any;
      if (info && info.tag === 'canvas') {
        const w = info.attrs.match(/\bwidth\s*=\s*["']?(\d+)/i);
        const h = info.attrs.match(/\bheight\s*=\s*["']?(\d+)/i);
        el = stubCanvasElement(w ? parseInt(w[1] as string, 10) : 300, h ? parseInt(h[1] as string, 10) : 150);
      } else {
        el = stubElement(info ? info.tag : 'div');
      }
      byId.set(id, el);
      return el;
    },
    querySelector(sel: string) {
      const s = String(sel || '').trim();
      if (s.startsWith('#')) return doc.getElementById(s.slice(1));
      if (s === 'canvas' && tags.has('canvas')) return getParsedCanvas();
      if (tags.has(s.toLowerCase())) return stubElement(s);
      for (const el of created) {
        if (el.tagName && el.tagName.toLowerCase() === s.toLowerCase()) return el;
      }
      return null;
    },
    querySelectorAll(sel: string) {
      const one = doc.querySelector(sel);
      return one ? [one] : [];
    },
    getElementsByTagName(tag: string) {
      const t = String(tag || '').toLowerCase();
      if (t === 'canvas' && tags.has('canvas')) return [getParsedCanvas()];
      const found = created.filter((el) => el.tagName && el.tagName.toLowerCase() === t);
      return found;
    },
    getElementsByClassName() {
      return [];
    },
    createElement(tag: string) {
      const t = String(tag || 'div').toLowerCase();
      const el = t === 'canvas' ? stubCanvasElement(300, 150) : stubElement(t);
      created.push(el);
      return el;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return doc;
}

/**
 * Execute the app's inline scripts against the stub DOM and report
 * the first synchronous top-level runtime error. Scripts run
 * CONCATENATED in one function body, in document order — the split
 * path assembles part 1 + part 2 into a single script, so top-level
 * names must be shared across the file's scripts, not isolated per
 * <script>. If concatenation itself throws a duplicate-declaration
 * SyntaxError (two scripts declaring the same top-level `let`),
 * fall back to running each script separately and report the first
 * non-declaration error.
 */
export function smokeCheckInlineScripts(html: string): SmokeCheckResult {
  const scripts = extractInlineScripts(html);
  if (scripts.length === 0) {
    return { ok: false, errors: ['no inline <script> — the app has no behavior'], mode: 'stub' };
  }
  const doc = stubDocument(html);
  const responseStub = {
    ok: true,
    status: 200,
    json: async () => ({}),
    text: async () => '',
    arrayBuffer: async () => new ArrayBuffer(0),
  };
  const win: any = {
    document: doc,
    navigator: { userAgent: 'NVK-smoke-check', platform: 'stub', language: 'en-US' },
    location: { href: 'https://nvkglobal.github.io/NVK-AI-OS/', origin: 'https://nvkglobal.github.io', pathname: '/NVK-AI-OS/' },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {}, clear() {} },
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    requestAnimationFrame: () => 0,
    setTimeout: () => 0,
    setInterval: () => 0,
    clearTimeout() {},
    clearInterval() {},
    fetch: () => Promise.resolve(responseStub),
    AudioContext: stubProxy(),
    THREE: stubProxy(),
    performance: { now: () => Date.now() },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    alert() {},
    confirm: () => true,
    prompt: () => null,
    Image: stubProxy(),
    devicePixelRatio: 1,
    innerWidth: 800,
    innerHeight: 600,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    WebGLRenderingContext: stubProxy(),
    HTMLCanvasElement: stubProxy(),
  };
  win.window = win;
  win.self = win;
  win.globalThis = win;
  const baseNames = [
    'window',
    'document',
    'navigator',
    'location',
    'localStorage',
    'sessionStorage',
    'console',
    'requestAnimationFrame',
    'setTimeout',
    'setInterval',
    'clearTimeout',
    'clearInterval',
    'fetch',
    'AudioContext',
    'THREE',
    'performance',
    'matchMedia',
    'alert',
    'confirm',
    'prompt',
    'Image',
    'devicePixelRatio',
    'innerWidth',
    'innerHeight',
    'addEventListener',
    'removeEventListener',
    'getComputedStyle',
    'WebGLRenderingContext',
    'HTMLCanvasElement',
    'self',
    'globalThis',
  ];
  const runWithParams = (code: string, names: string[], values: unknown[]): { ok: boolean; error?: string } => {
    try {
      const fn = new Function(...names, code);
      fn(...values);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String((e as Error)?.message || e) };
    }
  };
  // One shared scope for the whole file (see the doc comment above).
  const parts: string[] = [];
  const allBindings: string[] = [];
  for (const s of scripts) {
    if (s.isModule) {
      const stripped = stripModuleSyntax(s.code);
      parts.push(stripped.code);
      allBindings.push(...stripped.bindings);
    } else {
      parts.push(s.code);
    }
  }
  const names: string[] = [];
  for (const n of [...baseNames, ...allBindings]) if (!names.includes(n)) names.push(n);
  const values = names.map((n) => (win[n] !== undefined ? win[n] : stubProxy()));
  const joined = runWithParams(parts.join('\n;\n'), names, values);
  if (joined.ok) return { ok: true, errors: [], mode: 'stub' };
  if (/has already been declared/.test(joined.error || '')) {
    // Duplicate top-level `let` across two scripts: run each script
    // in its own scope instead of failing the file for it.
    for (let i = 0; i < scripts.length; i++) {
      const s = scripts[i] as { code: string; isModule: boolean };
      const one = s.isModule ? stripModuleSyntax(s.code) : { code: s.code, bindings: [] as string[] };
      const n2: string[] = [];
      for (const n of [...baseNames, ...one.bindings]) if (!n2.includes(n)) n2.push(n);
      const v2 = n2.map((n) => (win[n] !== undefined ? win[n] : stubProxy()));
      const r = runWithParams(one.code, n2, v2);
      if (!r.ok) {
        return { ok: false, errors: [`Runtime error on load in script ${i + 1}: ${r.error}`], mode: 'stub' };
      }
    }
    return { ok: true, errors: [], mode: 'stub' };
  }
  return { ok: false, errors: [`Runtime error on load: ${joined.error}`], mode: 'stub' };
}

/**
 * The iframe path: run the app in a hidden sandboxed iframe through
 * the same reporter the preview uses, and wait for its verdict. The
 * iframe is on-screen but invisible (opacity 0) so requestAnimationFrame
 * and WebGL keep running; a 1px or off-screen frame would be throttled
 * in some browsers. The listener is attached BEFORE srcdoc is set —
 * a fast app can mount before the next line runs (panel R8-2).
 */
async function smokeCheckIframe(html: string, timeoutMs: number): Promise<SmokeCheckResult> {
  const prepared = preparePreviewHtml(html);
  if (prepared.errors.length > 0) return { ok: false, errors: prepared.errors, mode: 'iframe' };
  return new Promise((resolve) => {
    const doc = (globalThis as unknown as { document: Document }).document;
    const iframe = doc.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:240px;opacity:0;pointer-events:none;border:0;';
    let done = false;
    const finish = (r: SmokeCheckResult) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      try {
        iframe.remove();
      } catch {
        /* already gone */
      }
      resolve(r);
    };
    const timer = window.setTimeout(() => {
      finish({
        ok: false,
        errors: [`No start signal from the app within ${timeoutMs}ms — it may have failed to load`],
        mode: 'iframe',
      });
    }, timeoutMs);
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== iframe.contentWindow) return;
      if (ev.data?.type === APP_ERROR_MESSAGE) {
        finish({ ok: false, errors: [`Runtime error on load: ${String(ev.data?.message || 'unknown error')}`], mode: 'iframe' });
      }
      if (ev.data?.type === APP_MOUNTED_MESSAGE) {
        if (ev.data.rendered === false) {
          finish({
            ok: false,
            errors: [`App loaded but rendered nothing${ev.data.renderDetail ? ` (${ev.data.renderDetail})` : ''}`],
            rendered: false,
            renderDetail: String(ev.data.renderDetail || ''),
            mode: 'iframe',
          });
        } else {
          finish({
            ok: true,
            errors: [],
            rendered: ev.data.rendered ?? null,
            renderDetail: String(ev.data.renderDetail || ''),
            mode: 'iframe',
          });
        }
      }
    };
    window.addEventListener('message', onMessage);
    (doc.body || doc.documentElement).appendChild(iframe);
    iframe.srcdoc = prepared.html;
  });
}

/**
 * Runtime smoke check for a generated app. In the browser this runs
 * the real sandbox path; where there is no DOM (Node, tests) it runs
 * the stub path. Either way a throwing app comes back ok:false with
 * the error text — the builder treats that as a failed build, never
 * a success, and the text travels into the repair pass.
 */
export async function smokeCheckAppHtml(html: string, opts?: { timeoutMs?: number }): Promise<SmokeCheckResult> {
  const timeoutMs = opts?.timeoutMs ?? SMOKE_CHECK_TIMEOUT_MS;
  if (typeof document === 'undefined') {
    const check = validateAppHtml(html);
    if (!check.ok) return { ok: false, errors: check.errors, mode: 'stub' };
    return smokeCheckInlineScripts(html);
  }
  return smokeCheckIframe(html, timeoutMs);
}

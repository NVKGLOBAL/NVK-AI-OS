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
    if (!canvases || canvases.length === 0) {
      if (text.length > 0) return { rendered: true, detail: 'visible text (' + text.length + ' chars)' };
      return { rendered: false, detail: 'no visible text and no canvas content' };
    }
    let sawWebgl = false;
    for (let i = 0; i < canvases.length; i++) {
      const c = canvases[i];
      try {
        const ctx2d = c.getContext && c.getContext('2d');
        if (ctx2d) {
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
        }
        // No 2D context — a WebGL canvas returns null for '2d' but a
        // context for 'webgl'. Its pixels cannot be read back
        // (preserveDrawingBuffer is off), so it is unverifiable
        // synchronously — assessRenderedAsync reads them in-frame.
        const gl = (c.getContext && (c.getContext('webgl2') || c.getContext('webgl'))) || null;
        if (gl) sawWebgl = true;
      } catch (e) {
        /* canvas tainted or unreadable — try the next one */
      }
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
    let gl: any = null;
    for (let i = 0; i < canvases.length; i++) {
      try {
        const g = canvases[i].getContext && (canvases[i].getContext('webgl2') || canvases[i].getContext('webgl'));
        if (g) {
          gl = g;
          break;
        }
      } catch (e) {
        /* try the next canvas */
      }
    }
    if (!gl) {
      finish({ rendered: null, detail: 'WebGL canvas present — pixels not verifiable from the preview' });
      return;
    }
    let frames = 0;
    function sample() {
      frames++;
      try {
        const w = gl.drawingBufferWidth || 0;
        const h = gl.drawingBufferHeight || 0;
        if (w === 0 || h === 0) {
          finish({ rendered: false, detail: 'WebGL canvas present but drew nothing (0x0 drawing buffer)' });
          return;
        }
        const buf = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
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
          finish({
            rendered: true,
            detail: 'WebGL canvas painted (' + distinct + '+ colors, ' + nonBlack + '/' + total + ' non-black sampled pixels)',
          });
          return;
        }
      } catch (e) {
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
window.addEventListener('error', function (ev) { try { parent.postMessage({ type: '${APP_ERROR_MESSAGE}', message: String(ev.message || (ev.error && ev.error.message) || 'unknown error') }, '*'); } catch (e) {} });
// R9-2 (2026-12-08, round-8 live failure #2): a failed STATIC module
// import (e.g. three.js not loading) fires an error event on the
// <script> element — it does NOT bubble to window, so the bubble-phase
// listener above never saw it and the app sat black with "App started"
// and no error. A capture-phase listener DOES see resource errors:
// ev.target is the failed element (window for runtime errors, which
// the bubble listener already reports — skip those here so nothing is
// posted twice). A failed module script posts its src so the panel
// can say which file did not load instead of "Script error."
window.addEventListener('error', function (ev) { try { var t = ev.target; if (t && t !== window && t.tagName === 'SCRIPT') { parent.postMessage({ type: '${APP_ERROR_MESSAGE}', message: 'module failed to load: ' + String(t.src || t.textContent || 'inline script') }, '*'); } } catch (e) {} }, true);
window.addEventListener('unhandledrejection', function (ev) { try { parent.postMessage({ type: '${APP_ERROR_MESSAGE}', message: 'unhandled rejection: ' + String((ev.reason && ev.reason.message) || ev.reason || 'unknown') }, '*'); } catch (e) {} });
window.addEventListener('load', function () { try { assessRenderedAsync(document).then(function (a) { parent.postMessage({ type: '${APP_MOUNTED_MESSAGE}', hasChess: !!window.NVKChess, hasGame: !!window.NVKGame, rendered: a.rendered, renderDetail: a.detail }, '*'); }); } catch (e) {} });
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

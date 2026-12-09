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
import { validateAppHtml } from './appBuilder';

export const APP_MOUNTED_MESSAGE = 'nvk-app-mounted';
export const APP_ERROR_MESSAGE = 'nvk-app-error';

export const MOUNT_REPORTER_SCRIPT = `<script>
window.addEventListener('load', function () { try { parent.postMessage({ type: '${APP_MOUNTED_MESSAGE}', hasChess: !!window.NVKChess, hasGame: !!window.NVKGame }, '*'); } catch (e) {} });
window.addEventListener('error', function (ev) { try { parent.postMessage({ type: '${APP_ERROR_MESSAGE}', message: String(ev.message || ev.error || 'unknown error') }, '*'); } catch (e) {} });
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
  if (/<\/body>/i.test(html)) html = html.replace(/<\/body>/i, `${MOUNT_REPORTER_SCRIPT}\n</body>`);
  else html = `${html}\n${MOUNT_REPORTER_SCRIPT}`;
  return { html, errors: [] };
}

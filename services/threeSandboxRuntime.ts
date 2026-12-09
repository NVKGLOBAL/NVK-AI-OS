/**
 * NVK OS app-builder three.js sandbox runtime (Dec 8, 2026 — Top-50 #38).
 *
 * Generated apps ban external <script> tags, so spatial visualisations
 * capped at 2D canvases: there was no 3D runtime in the sandbox. The
 * runtime is now bundled LOCALLY:
 *
 *   public/three-sandbox/three.module.min.js   — three r177, minified
 *     (337 KB, copied from node_modules/three at build time; Vite
 *     copies public/ verbatim into dist/, so it ships with the OS)
 *   public/three-sandbox/three.core.min.js     — three r177 core
 *     (376 KB, same source). three.module.min.js is NOT self-contained:
 *     it imports './three.core.min.js' (twice), and the file was never
 *     copied into public/ — every generated 3D app's `import 'three'`
 *     failed with "Failed to fetch dynamically imported module" and
 *     the canvas stayed black (round 8, Dec 8, 2026, live failure #2).
 *     Proven in a real headless browser: the import fails without the
 *     file and succeeds with it, in the sandboxed srcdoc iframe and
 *     at top level alike. three.core.min.js has no imports of its own.
 *   public/three-sandbox/addons/controls/OrbitControls.js — OrbitControls
 *     (imports 'three', resolved by the import map below)
 *
 * A generated 3D app includes the import map (threeSandboxImportMap)
 * and imports from 'three' / 'three/addons/...' — zero CDN, zero
 * external requests at runtime. The import map uses a RELATIVE base
 * (./three-sandbox/), so it resolves against the OS origin in the
 * preview iframe (srcdoc base = the OS page URL) and against the
 * deployed app's own origin when the app is deployed with its folder.
 *
 * Honest limits, stated here so no one mistakes them for a guarantee:
 *   - The preview iframe is sandboxed (allow-scripts, no
 *     same-origin), so the module fetch is a cross-origin fetch from
 *     an opaque origin — it needs the host to allow it (GitHub Pages
 *     and the Vite dev server both send Access-Control-Allow-Origin:
 *     *). The parent's live browser test mounts a 3D template and
 *     watches for console errors — that is the proof this works live.
 *   - A DOWNLOADED single .html file opened on its own does NOT carry
 *     the runtime: the three-sandbox folder must sit alongside it.
 *     Deploying a 3D app needs the folder uploaded with index.html
 *     (deployApp uploads index.html only — see the template features).
 *   - The validator (appBuilder.validateAppHtml) allows the import
 *     map and local three-sandbox references, and still rejects any
 *     CDN/external script.
 */

export const THREE_SANDBOX_DIR = 'three-sandbox';
export const THREE_SANDBOX_MODULE = `${THREE_SANDBOX_DIR}/three.module.min.js`;
/** three.module.min.js imports this sibling — it must ship with it (round 9). */
export const THREE_SANDBOX_CORE = `${THREE_SANDBOX_DIR}/three.core.min.js`;
export const THREE_SANDBOX_ORBIT_CONTROLS = `${THREE_SANDBOX_DIR}/addons/controls/OrbitControls.js`;

/** Files that must ship alongside a generated 3D app. */
export const THREE_SANDBOX_FILES = [THREE_SANDBOX_MODULE, THREE_SANDBOX_CORE, THREE_SANDBOX_ORBIT_CONTROLS];

/**
 * The relative imports inside three.module.min.js — the files it needs
 * next to it at runtime. Pure (no FS): callers resolve these against
 * public/ or dist/ and fail the build/deploy when one is missing.
 * Round 9 (Dec 8, 2026): this list is what the missing-file bug was —
 * the module's own dependency was never listed anywhere, so nothing
 * checked it.
 */
export function threeModuleRelativeImports(): string[] {
  return ['./three.core.min.js'];
}

/**
 * Import map for a generated 3D app. `base` is the path prefix from
 * the app file to the OS root — './' in preview/deployed-at-root.
 * Returns the <script type="importmap"> block to embed in the app.
 */
export function threeSandboxImportMap(base = './'): string {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  const map = {
    imports: {
      three: `${prefix}${THREE_SANDBOX_MODULE}`,
      'three/addons/': `${prefix}${THREE_SANDBOX_DIR}/addons/`,
    },
  };
  return `<script type="importmap">\n${JSON.stringify(map, null, 2)}\n</script>`;
}

/** True when an import-map JSON block maps 'three' to a local path. */
export function isLocalThreeImportMap(jsonText: string): boolean {
  try {
    const parsed = JSON.parse(jsonText) as { imports?: Record<string, string> };
    const three = parsed?.imports?.['three'] ?? '';
    const addons = parsed?.imports?.['three/addons/'] ?? '';
    return (
      typeof three === 'string' &&
      three.includes(THREE_SANDBOX_MODULE) &&
      !/^https?:\/\//i.test(three) &&
      typeof addons === 'string' &&
      addons.includes(THREE_SANDBOX_DIR) &&
      !/^https?:\/\//i.test(addons)
    );
  } catch {
    return false;
  }
}

/** True when a URL is a local three-sandbox reference (never a CDN). */
export function isLocalThreeUrl(url: string): boolean {
  return (
    url.includes(THREE_SANDBOX_DIR) &&
    !/^https?:\/\//i.test(url) &&
    !url.includes('cdn') &&
    !url.includes('unpkg') &&
    !url.includes('jsdelivr')
  );
}

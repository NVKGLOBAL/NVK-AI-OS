/**
 * NVK OS three.js sandbox runtime test (Dec 8, 2026 — Top-50 #38).
 *
 * Generated apps ban external <script> tags and had no 3D runtime, so
 * spatial visualisations capped at 2D canvases. The runtime is now
 * bundled LOCALLY in public/three-sandbox/ (three.module.min.js +
 * OrbitControls.js, copied from node_modules — Vite ships public/
 * verbatim into dist/), and generated 3D apps import it through an
 * import map. Zero CDN, zero external requests at runtime.
 *
 * Run: npx tsx services/os_three_sandbox_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import {
  threeSandboxImportMap,
  isLocalThreeImportMap,
  isLocalThreeUrl,
  THREE_SANDBOX_FILES,
} from './threeSandboxRuntime';
import { validateAppHtml, buildApp } from './appBuilder';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// 1 — the local files exist and are real three.js.
for (const f of THREE_SANDBOX_FILES) {
  const path = `public/${f}`;
  check(`local runtime file exists: ${f}`, existsSync(path));
}
const threeSize = statSync('public/three-sandbox/three.module.min.js').size;
check('three.module.min.js is the real minified build (> 100 KB)', threeSize > 100_000, `${threeSize} bytes`);
const threeSrc = readFileSync('public/three-sandbox/three.module.min.js', 'utf8');
check('three.module.min.js is the three.js build (r177)', threeSrc.includes('Three.js Authors') && threeSrc.includes('WebGLRenderer'));
const orbitSrc = readFileSync('public/three-sandbox/addons/controls/OrbitControls.js', 'utf8');
check('OrbitControls imports only "three" (resolved by the import map)', orbitSrc.includes("from 'three'") && !orbitSrc.includes('http'));
check('OrbitControls defines the controls class', orbitSrc.includes('class OrbitControls'));

// 2 — the import map is local-only.
const map = threeSandboxImportMap('./');
check('import map maps three to the local copy', map.includes('./three-sandbox/three.module.min.js'));
check('import map maps three/addons/ to the local addons dir', map.includes('./three-sandbox/addons/'));
check('import map is recognised as local', isLocalThreeImportMap(map.replace(/<script[^>]*>/, '').replace(/<\/script>/, '')));
check(
  'a CDN import map is NOT recognised as local',
  !isLocalThreeImportMap('{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.177.0/build/three.module.js"}}'),
);
check('local three URL recognised', isLocalThreeUrl('./three-sandbox/three.module.min.js'));
check('CDN URL rejected', !isLocalThreeUrl('https://unpkg.com/three@0.177.0/build/three.module.js'));

// 3 — the validator allows the local runtime and still bans CDNs.
const GOOD_3D = `<!DOCTYPE html><html><head><title>T</title></head><body><div id="v"></div>${map}<script type="module">import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js'; var s = new THREE.Scene(); document.title = 'ok';</script></body></html>`;
const good = validateAppHtml(GOOD_3D);
check('a 3D app with the local import map validates', good.ok, good.errors.join('; '));
const cdnMap = GOOD_3D.replace('./three-sandbox/three.module.min.js', 'https://cdn.jsdelivr.net/npm/three/build/three.module.js');
const badCdn = validateAppHtml(cdnMap);
check('a CDN import map fails validation', !badCdn.ok && badCdn.errors.some((e) => e.includes('no CDN')), badCdn.errors.join('; '));
const badJson = GOOD_3D.replace(JSON.stringify({ imports: { three: './three-sandbox/three.module.min.js', 'three/addons/': './three-sandbox/addons/' } }, null, 2), '{not json');
check('a broken import map fails validation', !validateAppHtml(badJson).ok);

// 4 — the builder routes 3D prompts to the local-runtime templates
// when cloud generation is OFF (round 5: templates are the offline
// fallback only — cloud on generates everything).
const orbit = await buildApp('Build a 3D orbit particle field', { cloudEnabled: false });
check('3D particle prompt builds offline via the verified template', orbit.engine === 'verified-template' && orbit.templateId === 'orbit-particles');
check('built 3D app carries the local import map', orbit.html.includes('three-sandbox/three.module.min.js'));
check('built 3D app has zero external script/link/img URLs', !/src\s*=\s*["']https?:|href\s*=\s*["']https?:/i.test(orbit.html));

// 5 — the gateway prompt tells the model to use the local runtime.
import { buildGatewayPrompt } from './appBuilder';
check(
  'gateway prompt instructs 3D apps to use the local three runtime',
  buildGatewayPrompt('build a 3D solar system').includes('./three-sandbox/three.module.min.js') &&
    buildGatewayPrompt('build a 3D solar system').includes('Never a CDN'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll three.js sandbox checks passed (#38).');

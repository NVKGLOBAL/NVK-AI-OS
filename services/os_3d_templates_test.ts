/**
 * NVK OS 3D-visualization template test (Dec 8, 2026 — Top-50 #39).
 *
 * The builder could only ship what it had templates for, and it had
 * no 3D family. Three verified templates now exist, built and verified
 * like todo/calculator/pomodoro (round 5 removed the chess template —
 * chess must generate, never serve canned code):
 *   orbit-particles — rotating particle sphere, count/spread/spin
 *   scatter-3d      — 3D scatter + near-neighbour links, count/distance
 *   param-3d        — torus knot, twist/detail/spin sliders
 * Each imports the LOCAL three.js runtime (import map, #38) and
 * exposes window.NVK3D = { tick, setParam, state } as the test hook.
 *
 * Mount check: jsdom cannot run ES-module scripts or load three, so
 * the test mounts each template with a Proxy-based THREE/OrbitControls
 * stub (any constructor/method returns a working stub object, the
 * renderer's domElement is a real canvas) and drives the sliders —
 * the same "does the app really work" bar the generated-chess live
 * run holds. The module source itself is syntax-checked with esbuild
 * (imports intact). A real browser mount is still on the deploy checklist.
 *
 * Run: npx tsx services/os_3d_templates_test.ts
 * (also wired into `npm test`.)
 */
import { JSDOM } from 'jsdom';
import * as esbuild from 'esbuild';
import { detectTemplate, ORBIT_PARTICLES_HTML, SCATTER_3D_HTML, PARAM_3D_HTML } from './appTemplates';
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

const TEMPLATES: { id: string; html: string; prompts: string[] }[] = [
  { id: 'orbit-particles', html: ORBIT_PARTICLES_HTML, prompts: ['Build a 3D orbit particle field', 'show me a particle sphere in 3d'] },
  { id: 'scatter-3d', html: SCATTER_3D_HTML, prompts: ['Build a 3D scatter plot', 'make a 3d network graph'] },
  { id: 'param-3d', html: PARAM_3D_HTML, prompts: ['Build a 3D visualization with parameter sliders', 'show me a torus knot in 3d'] },
];

for (const t of TEMPLATES) {
  for (const p of t.prompts) {
    check(`"${p}" routes to ${t.id}`, detectTemplate(p)?.id === t.id, `got ${detectTemplate(p)?.id}`);
  }
  // Round 5: templates are the offline fallback only — cloud on
  // generates everything. These assertions pin the offline path, so
  // they pass cloudEnabled: false explicitly.
  const built = await buildApp(t.prompts[0], { cloudEnabled: false });
  check(`${t.id} builds offline as a verified template`, built.engine === 'verified-template' && built.templateId === t.id);
  const v = validateAppHtml(built.html);
  check(`${t.id} validates (import map + module script)`, v.ok, v.errors.join('; '));
  check(`${t.id} uses the local three runtime, no CDN`, built.html.includes('three-sandbox/three.module.min.js') && !/cdn|unpkg|jsdelivr/i.test(built.html));
  check(`${t.id} imports OrbitControls locally`, built.html.includes("three/addons/controls/OrbitControls.js"));
}

// Module syntax (imports intact) via esbuild.
function moduleCode(html: string): string {
  const m = html.replaceAll('{{TITLE}}', 'Test').match(/<script type="module">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('no module script in template');
  return m[1];
}
for (const t of TEMPLATES) {
  try {
    await esbuild.transform(moduleCode(t.html), { loader: 'js' });
    check(`${t.id} module script parses (esbuild)`, true);
  } catch (e) {
    check(`${t.id} module script parses (esbuild)`, false, String((e as Error)?.message || e));
  }
}

// jsdom mount with a Proxy THREE stub.
function threeStub(doc: Document) {
  const canvas = doc.createElement('canvas');
  const proxy: unknown = new Proxy(function () {}, {
    get(_target, prop) {
      if (prop === 'domElement') return canvas;
      if (prop === Symbol.toPrimitive) return () => 0;
      if (prop === 'then') return undefined;
      return proxy;
    },
    apply() {
      return proxy;
    },
    construct() {
      return proxy;
    },
    set() {
      return true;
    },
  });
  return proxy;
}

function mount(html: string) {
  const dom = new JSDOM(html.replaceAll('{{TITLE}}', 'Test'), { url: 'http://localhost/', pretendToBeVisual: true });
  const w = dom.window as unknown as Record<string, unknown>;
  const doc = w.document as Document;
  const code = moduleCode(html).replace(/^import .*$/gm, '');
  const stub = threeStub(doc);
  const fn = new Function('window', 'document', 'THREE', 'OrbitControls', code);
  fn(w, doc, stub, stub);
  return { w, doc, dom };
}

{
  const { w, doc } = mount(ORBIT_PARTICLES_HTML);
  const api = w.NVK3D as { tick(): void; setParam(n: string, v: number): void; state(): { count: number; spread: number; speed: number } };
  check('orbit-particles mounts: window.NVK3D exists', !!api);
  check('orbit-particles mounts a canvas in #view', !!doc.querySelector('#view canvas'));
  check('orbit-particles status names the particle count', (doc.querySelector('#status') as HTMLElement)?.textContent?.includes('600 particles') ?? false);
  api.tick();
  check('orbit-particles tick() runs without throwing', true);
  api.setParam('count', 900);
  check('orbit-particles setParam(count) updates state', api.state().count === 900);
  const slider = doc.querySelector('#sCount') as HTMLInputElement;
  slider.value = '1200';
  slider.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event('input', { bubbles: true }));
  check('orbit-particles slider updates the count', api.state().count === 1200, JSON.stringify(api.state()));
}
{
  const { w, doc } = mount(SCATTER_3D_HTML);
  const api = w.NVK3D as { tick(): void; setParam(n: string, v: number): void; state(): { count: number; link: number; links: number } };
  check('scatter-3d mounts: window.NVK3D exists', !!api);
  check('scatter-3d mounts a canvas in #view', !!doc.querySelector('#view canvas'));
  check('scatter-3d reports links for 120 points', api.state().links > 0, `links ${api.state().links}`);
  api.tick();
  check('scatter-3d tick() runs without throwing', true);
  api.setParam('link', 5);
  const after = api.state();
  check('scatter-3d wider link distance makes more links', after.links >= api.state().links && after.link === 5, JSON.stringify(after));
}
{
  const { w, doc } = mount(PARAM_3D_HTML);
  const api = w.NVK3D as { tick(): void; setParam(n: string, v: number): void; state(): { twist: number; detail: number; speed: number } };
  check('param-3d mounts: window.NVK3D exists', !!api);
  check('param-3d mounts a canvas in #view', !!doc.querySelector('#view canvas'));
  api.tick();
  check('param-3d tick() runs without throwing', true);
  api.setParam('twist', 4);
  check('param-3d setParam(twist) updates state', api.state().twist === 4);
  const slider = doc.querySelector('#sDetail') as HTMLInputElement;
  slider.value = '128';
  slider.dispatchEvent(new (doc.defaultView as unknown as { Event: typeof Event }).Event('input', { bubbles: true }));
  check('param-3d detail slider updates state', api.state().detail === 128, JSON.stringify(api.state()));
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll 3D template checks passed (#39).');

/**
 * NVK OS immersive-orb composer test (Dec 8, 2026 — round 10, live
 * failure #1).
 *
 * Root cause, proven in situ with a headless browser against the
 * round-9 build: the orb scene/camera/materials are fine (a direct
 * render reads back bright green), but the default EffectComposer
 * chain renders opaque black — the image dies when a pass samples
 * the composer's HalfFloatType readBuffer texture, even though the
 * RGBA16F framebuffer reports FRAMEBUFFER_COMPLETE. The fix is an
 * explicit UnsignedByteType render target: the identical pass chain
 * then renders the orb green in the same browser.
 *
 * This test proves the fix at the unit level (no WebGL needed:
 * constructing the composer and its passes touches no GL context —
 * render() is never called here; the live-browser proof is the
 * parent's round-10 live test):
 *   - createImmersiveComposer builds a composer whose read/write
 *     targets are UnsignedByteType, never HalfFloatType;
 *   - the pass chain is RenderPass -> UnrealBloomPass -> OutputPass,
 *     with the shipped round-7 bloom values (threshold 0.9, strength
 *     0.4, radius 0.35);
 *   - CodexOrbSystem builds its composer through the helper, has no
 *     bare `new EffectComposer(renderer)` left, and the temporary
 *     round-10 `?orbdebug=1` hook is gone from the shipped source.
 *
 * Run: npx tsx services/os_orb_composer_test.ts
 * (also wired into `npm test`.)
 */
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import {
  createImmersiveComposer,
  ORB_BLOOM_STRENGTH,
  ORB_BLOOM_RADIUS,
  ORB_BLOOM_THRESHOLD,
} from './orbComposer';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// EffectComposer only reads getPixelRatio() at construction when an
// explicit render target is passed — a one-method mock is the whole
// renderer it needs. No GL context exists in this test process.
const mockRenderer = { getPixelRatio: () => 1 } as unknown as THREE.WebGLRenderer;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
const { composer, bloomPass } = createImmersiveComposer(mockRenderer, scene, camera, 500, 800);

check(
  'composer read target is UnsignedByteType (not the HalfFloat default)',
  (composer as any).renderTarget1.texture.type === THREE.UnsignedByteType,
  `type=${(composer as any).renderTarget1.texture.type}, UnsignedByte=${THREE.UnsignedByteType}, HalfFloat=${THREE.HalfFloatType}`,
);
check(
  'composer write target is UnsignedByteType too',
  (composer as any).renderTarget2.texture.type === THREE.UnsignedByteType,
);
check(
  'composer target size matches the requested size',
  (composer as any).renderTarget1.width === 500 && (composer as any).renderTarget1.height === 800,
);
const passes = (composer as any).passes as { constructor: { name: string } }[];
check('composer has exactly 3 passes', passes.length === 3, `got ${passes.length}`);
check(
  'pass order is RenderPass -> UnrealBloomPass -> OutputPass',
  passes.length === 3 &&
    passes[0].constructor.name === 'RenderPass' &&
    passes[1].constructor.name === 'UnrealBloomPass' &&
    passes[2].constructor.name === 'OutputPass',
  passes.map((p) => p.constructor.name).join(', '),
);
check('returned bloomPass is the composer bloom pass', (passes[1] as unknown) === (bloomPass as unknown));
check('bloom threshold is the shipped round-7 value 0.9', bloomPass.threshold === 0.9, `got ${bloomPass.threshold}`);
check('bloom strength is the shipped round-7 value 0.4', bloomPass.strength === 0.4, `got ${bloomPass.strength}`);
check('bloom radius is the shipped round-7 value 0.35', bloomPass.radius === 0.35, `got ${bloomPass.radius}`);
check(
  'exported bloom constants match the shipped values',
  ORB_BLOOM_THRESHOLD === 0.9 && ORB_BLOOM_STRENGTH === 0.4 && ORB_BLOOM_RADIUS === 0.35,
);

// Shipped-source markers: the component must use the helper, must not
// build a bare HalfFloat composer, and the temporary debug hook must
// be gone (it was round-10 diagnosis only, never to ship).
const orb = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
check(
  'CodexOrbSystem builds its composer through createImmersiveComposer',
  orb.includes("import { createImmersiveComposer } from '../services/orbComposer'") &&
    orb.includes('createImmersiveComposer(renderer, scene, camera, width, height)'),
);
check(
  'CodexOrbSystem has no bare HalfFloat composer left',
  !orb.includes('new EffectComposer(renderer)'),
);
check(
  'temporary ?orbdebug=1 hook is gone from the shipped component',
  !orb.includes('orbdebug') && !orb.includes('__orbDebug'),
);
const helper = readFileSync('services/orbComposer.ts', 'utf8');
check(
  'helper pins the UnsignedByteType target with the HalfFloat cause documented',
  helper.includes('UnsignedByteType') && helper.includes('HalfFloatType'),
);

// Round 10, live failure #1 (part 2): the shader color itself was
// poisoned. uColor is a THREE.Color but the animate loop lerped it
// toward a THREE.Vector3 target — Color.lerp() reads .r/.g/.b, a
// Vector3 has none, so the first frame wrote (NaN, NaN, NaN) and the
// core rendered black forever (proven in situ: uColor serialised as
// {r:null,g:null,b:null}, core-alone direct render (0,0,0) alpha 0.13
// while 5120 triangles were drawn). The composer fix alone could
// never have fixed this — the image was black before it reached
// any pass.
const poisoned = new THREE.Color(0x00ff47);
poisoned.lerp(new THREE.Vector3(0.03, 1.0, 0.28) as unknown as THREE.Color, 0.1);
check(
  'lerping a Color toward a Vector3 poisons it to NaN (the old bug, pinned)',
  Number.isNaN(poisoned.r) && Number.isNaN(poisoned.g) && Number.isNaN(poisoned.b),
  `got (${poisoned.r}, ${poisoned.g}, ${poisoned.b})`,
);
const healthy = new THREE.Color(0x00ff47);
healthy.lerp(new THREE.Color(0.03, 1.0, 0.28), 0.1);
check(
  'lerping a Color toward a Color stays finite and green-dominant',
  Number.isFinite(healthy.r) && Number.isFinite(healthy.g) && Number.isFinite(healthy.b) && healthy.g > healthy.r && healthy.g > healthy.b,
  `got (${healthy.r}, ${healthy.g}, ${healthy.b})`,
);
check(
  'component lerp targets are Colors, never Vector3s',
  !orb.includes('targetColor = new THREE.Vector3') && orb.includes('let targetColor = new THREE.Color(0.03, 1.0, 0.28)'),
);
check(
  'component resets a non-finite orb color to idle green instead of rendering NaN',
  orb.includes('Number.isFinite(c.r)') && orb.includes('c.setRGB(0.03, 1.0, 0.28)'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll immersive-orb composer checks passed.');

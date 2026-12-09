/**
 * NVK OS — immersive orb composer (Dec 8, 2026, round 10, live failure #1).
 *
 * Root cause, proven in situ with a headless browser against the round-9
 * build: the orb scene, camera, materials and animation loop are all
 * correct — a direct `renderer.render(scene, camera)` reads back bright
 * green (148, 228, 196) — but the default EffectComposer chain renders
 * opaque black. Bisection proved the image dies when a pass samples the
 * composer's readBuffer: RenderPass alone renders green; RenderPass +
 * OutputPass renders black; RenderPass + Bloom renders black. The
 * composer's default render target is HalfFloatType, and sampling that
 * target's texture destroys the image in this browser even though the
 * RGBA16F framebuffer reports FRAMEBUFFER_COMPLETE (EXT_color_buffer_float
 * present) — the mechanism is unidentified, but the failure is real and
 * reproducible, and it is the whole of the round-9 immersive failure:
 * split mode (AgentCore, direct render) glows while immersive
 * (CodexOrbSystem, composer) shows a black 3D space.
 *
 * Fix, proven in situ in the same session: build the composer with an
 * explicit UnsignedByteType render target. The identical pass chain —
 * RenderPass + UnrealBloomPass + OutputPass, same bloom params as the
 * shipped component — then renders the orb green (center 148, 228, 196,
 * identical to the direct render; edge samples show streams/bloom
 * working). Byte targets are universal (WebGL1-era); the orb shader
 * caps lighting at 1.6 with hue preserved, so LDR clipping is
 * invisible. The byte composer's canvas is still opaque black where
 * nothing is drawn (bloom composite alpha), so the CssOrbGlow underlay
 * stays hidden — the orb itself is what matters.
 *
 * Every composer in the immersive path must be built through this
 * helper. Never call `new EffectComposer(renderer)` bare in a component
 * — the bare constructor is the HalfFloat default, i.e. this bug.
 *
 * Run: npx tsx services/os_orb_composer_test.ts
 * (also wired into `npm test`.)
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/** Round-7 bloom values (Dec 8, 2026, live failure #1): threshold 0.9
    blooms only the brightest rim/stream peaks, strength 0.4 keeps the
    halo a glow, not a washout. The constructor values below (1.2 / 0.4 /
    0.85) are the shipped component's, immediately overridden to these —
    kept verbatim so the built chain is byte-identical in behaviour to
    the chain the headless proof ran against. */
export const ORB_BLOOM_STRENGTH = 0.4;
export const ORB_BLOOM_RADIUS = 0.35;
export const ORB_BLOOM_THRESHOLD = 0.9;

export interface ImmersiveComposer {
  composer: EffectComposer;
  bloomPass: UnrealBloomPass;
}

export function createImmersiveComposer(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  width: number,
  height: number,
): ImmersiveComposer {
  // The explicit UnsignedByteType target IS the fix — the default
  // HalfFloatType target renders black in this browser (see header).
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.UnsignedByteType });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 1.2, 0.4, 0.85);
  bloomPass.threshold = ORB_BLOOM_THRESHOLD;
  bloomPass.strength = ORB_BLOOM_STRENGTH;
  bloomPass.radius = ORB_BLOOM_RADIUS;
  composer.addPass(bloomPass);
  // OutputPass applies the renderer's ACES tone mapping + sRGB output
  // transform as the final pass — the core reads green, not clipped
  // white (Dec 8, 2026, live failure: blown-out white disc).
  composer.addPass(new OutputPass());
  return { composer, bloomPass };
}

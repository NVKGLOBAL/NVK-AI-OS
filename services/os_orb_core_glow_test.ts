/**
 * NVK OS orb core-glow test (Dec 8, 2026 — Failure 1: black core).
 *
 * Root cause, proven here by arithmetic rather than assertion: the
 * HolographicCore orb is a custom GLSL shader on a radius-5 sphere.
 * Its only bright terms were the rim (0 face-on), a torus ring at
 * radius 2.8 that is BURIED inside the sphere (torusCore ~ 0 on the
 * visible surface), and a pulse term (at most 0.4, oscillating to 0).
 * Additive blending then added ~nothing at the disc centre: a black
 * disc with a bright rim — a black hole, exactly what NvK reported.
 *
 * This test ports the fragment shader's brightness path to JS and
 * checks the OLD math (centre ~ black) against the NEW math
 * (coreGlow base + uActivity flare: centre solid green, brighter
 * while real work runs). It also reads CodexOrbSystem.tsx and asserts
 * the fix markers are actually in the shipped source.
 *
 * Run: npx tsx services/os_orb_core_glow_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface FragmentInputs {
  /** Normal facing the camera: 1 = disc centre, 0 = rim. */
  dotProduct: number;
  /** Local position of the shaded fragment on the radius-5 sphere. */
  pos: [number, number, number];
  uTime: number;
  uEntropy: number;
  uHover: number;
  /** New uniform: real execution activity (0.12 idle baseline, 1 on a run). */
  uActivity: number;
}

export interface FragmentOut {
  glowFactor: number;
  alpha: number;
  /** Additive-blend contribution: lighting * alpha. ~0 = black. */
  contribution: number;
}

/**
 * Faithful port of the CodexOrbSystem fragment shader's brightness
 * path. `withCoreGlow` selects the Dec 8 fix (coreGlow base term +
 * uActivity flare + coreGlow in alpha); false reproduces the old
 * shader exactly (uActivity ignored, no coreGlow).
 */
export function fragmentBrightness(inp: FragmentInputs, withCoreGlow: boolean): FragmentOut {
  const { dotProduct, pos, uTime, uEntropy, uHover, uActivity } = inp;
  const [px, py, pz] = pos;
  const rimIntensity = Math.pow(1 - dotProduct, 3);

  // Torus ring at radius 2.8 in the XY plane (inside the radius-5 sphere).
  const lenXy = Math.hypot(px, py);
  const qx = lenXy > 0.0001 ? (px / lenXy) * 2.8 : 2.8;
  const distToTorus = Math.hypot(px - qx, py, pz);
  const torusCore = Math.exp(-0.7 * distToTorus * distToTorus);

  const dXy = lenXy - 2.8;
  const poloidalLen = Math.hypot(dXy, pz);
  const poloidalDir: [number, number] =
    poloidalLen > 0.0001 ? [dXy / poloidalLen, pz / poloidalLen] : [1, 0];
  const toroidalDir: [number, number] =
    lenXy > 0.0001 ? [px / lenXy, py / lenXy] : [1, 0];
  const angleT = Math.atan2(toroidalDir[1], toroidalDir[0] + 0.00001);
  const angleP = Math.atan2(poloidalDir[1], poloidalDir[0] + 0.00001);

  const spiralFlow = Math.sin(angleP * 4 + angleT * 8 - uTime * 4.5);
  const flowLine = smoothstep(0.7, 1, spiralFlow) * torusCore;
  const toroidalGrid = Math.abs(Math.sin(angleT * 12));
  const poloidalGrid = Math.abs(Math.sin(angleP * 8));
  const gridPattern =
    (smoothstep(0.92, 1, toroidalGrid) + smoothstep(0.92, 1, poloidalGrid)) * torusCore * 0.45;
  const scanline = Math.sin(pz * 12 + uTime * 5.5);
  const scanlineIntensity = smoothstep(0.6, 1, scanline) * 0.12;

  const centerPulse = 0.5 + 0.5 * Math.sin(uTime * 3.5);
  const pulseAxiom = dotProduct * centerPulse * 0.4;

  // Dec 8 fix: solid base glow on every front-facing fragment.
  const coreGlow = withCoreGlow ? dotProduct * 0.65 : 0;
  const activityTerm = withCoreGlow ? uActivity * 1.4 : 0;

  const glowFactor =
    rimIntensity * 3.0 +
    pulseAxiom +
    coreGlow +
    activityTerm +
    torusCore * 1.8 +
    flowLine * 4.0 +
    gridPattern * 2.2 +
    scanlineIntensity +
    uHover * 2.0;

  const flicker =
    1 - (Math.sin(uTime * (18 + uEntropy * 36)) * 0.5 + 0.5) * uEntropy * 0.15;
  const lighting = glowFactor * flicker * (1.1 + uEntropy * 0.6 + uHover * 0.5);

  let alphaVal = clamp(
    rimIntensity * (0.95 + uHover * 0.35) +
      (withCoreGlow ? coreGlow * 0.55 : 0) +
      torusCore * (0.55 + uHover * 0.3) +
      flowLine * 0.95 +
      gridPattern * 0.5 +
      scanlineIntensity * 0.5,
    0,
    1,
  );
  alphaVal = clamp(alphaVal * (1 + uEntropy * 0.4 + uHover * 0.2), 0.15, 0.99);

  return { glowFactor, alpha: alphaVal, contribution: lighting * alphaVal };
}

// Disc centre, face-on, at a mid pulse phase (uTime = 0).
const centre: FragmentInputs = {
  dotProduct: 1,
  pos: [0, 0, 5],
  uTime: 0,
  uEntropy: 0,
  uHover: 0,
  uActivity: 0.12,
};
// Disc centre at the WORST pulse phase: sin(uTime * 3.5) = -1.
const centreDark: FragmentInputs = {
  ...centre,
  uTime: -Math.PI / 2 / 3.5,
};
// Rim of the disc.
const rim: FragmentInputs = { ...centre, dotProduct: 0, pos: [5, 0, 0] };

const oldCentre = fragmentBrightness(centre, false);
const newCentre = fragmentBrightness(centre, true);
const oldDark = fragmentBrightness(centreDark, false);
const newDark = fragmentBrightness(centreDark, true);
const oldRim = fragmentBrightness(rim, false);
const newRim = fragmentBrightness(rim, true);
const newActive = fragmentBrightness({ ...centre, uActivity: 1 }, true);

console.log(`  old centre contribution: ${oldCentre.contribution.toFixed(3)} (black hole)`);
console.log(`  new centre contribution: ${newCentre.contribution.toFixed(3)}`);
console.log(`  old worst-phase centre: ${oldDark.contribution.toFixed(3)}`);
console.log(`  new worst-phase centre: ${newDark.contribution.toFixed(3)}`);
console.log(`  old rim: ${oldRim.contribution.toFixed(3)} | new rim: ${newRim.contribution.toFixed(3)}`);
console.log(`  new centre while active: ${newActive.contribution.toFixed(3)}`);

// The bug, reproduced in numbers: the old centre is effectively black.
check('old shader disc centre is ~black (< 0.05)', oldCentre.contribution < 0.05, `got ${oldCentre.contribution.toFixed(3)}`);
check('old shader worst-phase centre is ~black (< 0.05)', oldDark.contribution < 0.05, `got ${oldDark.contribution.toFixed(3)}`);
// The fix: the centre is solidly lit at every pulse phase.
check('new shader disc centre is lit (>= 0.3)', newCentre.contribution >= 0.3, `got ${newCentre.contribution.toFixed(3)}`);
check('new shader worst-phase centre stays lit (>= 0.3)', newDark.contribution >= 0.3, `got ${newDark.contribution.toFixed(3)}`);
// No regression at the rim, and real activity flares the core.
check('rim stays bright in the new shader (>= 1.0)', newRim.contribution >= 1.0, `got ${newRim.contribution.toFixed(3)}`);
check('activity flare brightens the core', newActive.contribution > newCentre.contribution, `${newActive.contribution.toFixed(3)} vs ${newCentre.contribution.toFixed(3)}`);

// The fix markers must be in the shipped source, not just in this test.
const src = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
check('fragment shader declares uActivity', src.includes('uniform float uActivity;'));
check('fragment shader has coreGlow base term', src.includes('float coreGlow = dotProduct * 0.65;'));
check('idle orb colour is sovereign green, not cyan', src.includes('new THREE.Vector3(0.05, 1.0, 0.45)'));
check('orb subscribes to the event bus for activity', src.includes("nvkEventBus.subscribe") && src.includes("orbActivityRef.current = 1.0;"));
check('animate loop writes uActivity to the shader', src.includes('uniforms.uActivity'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll orb core-glow checks passed.');

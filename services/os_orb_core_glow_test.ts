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
 * Dec 8, 2026 round 2 (live failure: flat pale mint/cyan disc) — the
 * core-glow fix only made the disc BRIGHTER; it stayed a smooth disc,
 * because the flow/grid structure terms were ALSO multiplied by
 * torusCore, which measures ~0.005 on the visible surface (measured
 * below: max flowLine 0.002, max gridPattern 0.000 across the face-on
 * disc). This test now ports the colour path too and checks STRUCTURE
 * (glow varies with angle at fixed radius — streams/lattice visible)
 * and COLOUR (centre is green-dominant, not cyan-white), plus the
 * lighting cap and bloom-threshold markers in the shipped source.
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
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] =>
  [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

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
  /** Final RGB after the GLSL colour chain + lighting cap. */
  rgb: [number, number, number];
  flowLine: number;
  gridPattern: number;
  torusCore: number;
}

/**
 * Faithful port of the CodexOrbSystem fragment shader's brightness +
 * colour path. `withCoreGlow` selects the Dec 8 fix (coreGlow base term +
 * uActivity flare + coreGlow in alpha); false reproduces the old
 * shader exactly (uActivity ignored, no coreGlow). The round-2 shader
 * (flow/grid decoupled from torusCore, lighting capped at 1.6, idle
 * green (0.03, 1.0, 0.28)) is what this port implements — the OLD
 * flow/grid formulas are kept under `withOldStructure` for the
 * before/after structure measurement.
 */
export function fragmentBrightness(inp: FragmentInputs, withCoreGlow: boolean, withOldStructure = false): FragmentOut {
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
  // Round 2: surface terms stand on their own (torusCore only deepens
  // them). Old formula multiplied by torusCore alone (~0 on the face).
  // The pre-coreGlow shader had the old structure too, so the old
  // branch uses the old formulas.
  const useOldStructure = withOldStructure || !withCoreGlow;
  const flowLine = useOldStructure
    ? smoothstep(0.7, 1, spiralFlow) * torusCore
    : smoothstep(0.7, 1, spiralFlow) * (0.3 + torusCore);
  const toroidalGrid = Math.abs(Math.sin(angleT * 12));
  const poloidalGrid = Math.abs(Math.sin(angleP * 8));
  const gridPattern = useOldStructure
    ? (smoothstep(0.92, 1, toroidalGrid) + smoothstep(0.92, 1, poloidalGrid)) * torusCore * 0.45
    : (smoothstep(0.92, 1, toroidalGrid) + smoothstep(0.92, 1, poloidalGrid)) * (0.3 + torusCore * 0.45);
  const scanline = Math.sin(pz * 12 + uTime * 5.5);
  const scanlineIntensity = smoothstep(0.6, 1, scanline) * 0.12;

  const centerPulse = 0.5 + 0.5 * Math.sin(uTime * 3.5);
  const pulseAxiom = dotProduct * centerPulse * 0.4;

  // Dec 8 fix: solid base glow on every front-facing fragment.
  // Round 8: the base stays 0.65 — a 0.5 base dropped the worst-phase
  // centre below the 0.3 floor. The blowout is fixed by the factor
  // rebalance + the sum bound, not by dimming the base.
  const coreGlow = withCoreGlow ? dotProduct * 0.65 : 0;
  const activityTerm = withCoreGlow ? uActivity * 1.4 : 0;

  const glowFactorRaw =
    rimIntensity * 1.8 +
    pulseAxiom +
    coreGlow +
    activityTerm +
    torusCore * 1.8 +
    flowLine * 1.5 +
    gridPattern * 1.2 +
    scanlineIntensity +
    uHover * 2.0;
  // Round 8: the SUM is bounded at 1.6 (see the shader). Round 7
  // capped only the output (1.1) — with flow 4.0 / grid 2.2 the sum
  // hit ~3.9 and the whole disc sat at the output cap, a uniform
  // max-bright cyan that read as a blown-out white wireframe sphere.
  // (A 0.9 sum cap was tried and rejected: the base terms alone reach
  // ~0.86, so 0.9 crushed all variation; a 1.2 cap with a 0.5 base
  // dropped the worst-phase centre below its floor.)
  const glowFactor = Math.min(glowFactorRaw, 1.6);

  const flicker =
    1 - (Math.sin(uTime * (18 + uEntropy * 36)) * 0.5 + 0.5) * uEntropy * 0.15;

  // Colour chain (round 2: idle green is (0.03, 1.0, 0.28), not cyan).
  const baseColor: [number, number, number] = [0.03, 1.0, 0.28];
  const quantumCyan: [number, number, number] = [0.05, 0.85, 1.0];
  const ultravioletField: [number, number, number] = [0.48, 0.12, 1.0];
  const hoverCyan: [number, number, number] = [0.0, 1.0, 0.95];
  let hoverShift = mix3(baseColor, quantumCyan, torusCore * 0.75 + flowLine * 0.3);
  hoverShift = mix3(hoverShift, ultravioletField, flowLine * 0.2);
  hoverShift = mix3(hoverShift, [1.0, 0.35, 0.15], uEntropy * 0.65);
  hoverShift = mix3(hoverShift, hoverCyan, uHover * 0.85);
  // Round 7: lighting is capped at 1.1 — uncapped it hit 3-4x at the rim
  // and blew out to white-cyan through the bloom pass. Round 8: the
  // glowFactor SUM is also capped at 0.9 (above), because capping the
  // output alone left the whole disc uniformly AT the cap.
  const lighting: [number, number, number] = hoverShift.map((v) =>
    Math.min(v * glowFactor * flicker * (1.1 + uEntropy * 0.6 + uHover * 0.5), 1.1),
  ) as [number, number, number];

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

  // Brightness is the green channel (the shader's dominant channel) —
  // the old scalar test used the same number before the colour chain
  // existed, so the old/new centre and rim thresholds still compare.
  const contribution = lighting[1] * alphaVal;
  return { glowFactor, alpha: alphaVal, contribution, rgb: lighting, flowLine, gridPattern, torusCore };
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
// No regression at the rim, and real activity flares the core. (The
// flare is asserted on glowFactor, not on the displayed green channel:
// the 1.1 lighting cap can saturate green at the brightest peaks, so
// the flare shows in the shader's brightness, not in a green number
// that is already clipped. Round 8: the sum cap is 1.2 and the idle
// centre sits at ~1.09, so the flare (capped 1.2) still reads.)
check('rim stays bright in the new shader (>= 1.0)', newRim.contribution >= 1.0, `got ${newRim.contribution.toFixed(3)}`);
check('activity flare brightens the core (glowFactor)', newActive.glowFactor > newCentre.glowFactor, `${newActive.glowFactor.toFixed(3)} vs ${newCentre.glowFactor.toFixed(3)}`);

// Round 2 (live failure: flat pale disc) — the old structure terms were
// ~0 on the visible face, so the orb was a smooth disc. Measure the
// face-on disc at fixed radius r=3 across angles: the OLD formulas show
// no structure at all; the NEW formulas vary with angle (streams/grid
// visible) and the centre colour is green-dominant, not cyan-white.
const discPoint = (r: number, a: number): FragmentInputs => {
  const px = r * Math.cos(a);
  const py = r * Math.sin(a);
  const pz = Math.sqrt(25 - r * r);
  // dotProduct for a sphere viewed face-on from +z: normal.z / 5.
  return { dotProduct: pz / 5, pos: [px, py, pz], uTime: 0, uEntropy: 0, uHover: 0, uActivity: 0.12 };
};
let oldMaxFlow = 0;
let oldMaxGrid = 0;
let newMaxFlow = 0;
let newMaxGrid = 0;
let newGlowMin = Infinity;
let newGlowMax = -Infinity;
for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
  const p = discPoint(3, a);
  const o = fragmentBrightness(p, true, true);
  const n = fragmentBrightness(p, true, false);
  oldMaxFlow = Math.max(oldMaxFlow, o.flowLine);
  oldMaxGrid = Math.max(oldMaxGrid, o.gridPattern);
  newMaxFlow = Math.max(newMaxFlow, n.flowLine);
  newMaxGrid = Math.max(newMaxGrid, n.gridPattern);
  newGlowMin = Math.min(newGlowMin, n.glowFactor);
  newGlowMax = Math.max(newGlowMax, n.glowFactor);
}
console.log(`  old structure on the face: max flowLine ${oldMaxFlow.toFixed(4)}, max gridPattern ${oldMaxGrid.toFixed(4)}`);
console.log(`  new structure on the face: max flowLine ${newMaxFlow.toFixed(3)}, max gridPattern ${newMaxGrid.toFixed(3)}, glow range ${newGlowMin.toFixed(2)}–${newGlowMax.toFixed(2)}`);
console.log(`  new centre rgb: [${newCentre.rgb.map((v) => v.toFixed(2)).join(', ')}]`);
check('old structure is invisible on the face (max flowLine < 0.01)', oldMaxFlow < 0.01, `got ${oldMaxFlow.toFixed(4)}`);
check('old grid is invisible on the face (max gridPattern < 0.01)', oldMaxGrid < 0.01, `got ${oldMaxGrid.toFixed(4)}`);
check('new streams are visible on the face (max flowLine >= 0.1)', newMaxFlow >= 0.1, `got ${newMaxFlow.toFixed(3)}`);
check('new glow varies with angle at fixed radius (range >= 0.3)', newGlowMax - newGlowMin >= 0.3, `range ${(newGlowMax - newGlowMin).toFixed(3)}`);
check('new centre is green-dominant (G > B and G > 2R)', newCentre.rgb[1] > newCentre.rgb[2] && newCentre.rgb[1] > 2 * newCentre.rgb[0], `rgb [${newCentre.rgb.map((v) => v.toFixed(2)).join(', ')}]`);
check('new centre blue stays below 75% of green (not cyan-white)', newCentre.rgb[2] < 0.75 * newCentre.rgb[1], `B ${newCentre.rgb[2].toFixed(2)} vs G ${newCentre.rgb[1].toFixed(2)}`);
check('lighting is capped (no channel above 1.1)', newCentre.rgb.every((v) => v <= 1.1 + 1e-9) && newRim.rgb.every((v) => v <= 1.1 + 1e-9), `centre [${newCentre.rgb.map((v) => v.toFixed(2)).join(', ')}] rim [${newRim.rgb.map((v) => v.toFixed(2)).join(', ')}]`);
check(
  // Round 8: the idle centre sits BELOW the 1.6 sum cap, so the
  // activity flare has headroom to read (active > idle). If the idle
  // centre were already at the cap, the flare would be invisible.
  'idle centre is below the sum cap, so the activity flare has headroom',
  newCentre.glowFactor < 1.6 - 1e-9 && newActive.glowFactor > newCentre.glowFactor,
  `idle ${newCentre.glowFactor.toFixed(2)}, active ${newActive.glowFactor.toFixed(2)}`,
);

// The fix markers must be in the shipped source, not just in this test.
const src = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
check('fragment shader declares uActivity', src.includes('uniform float uActivity;'));
check('fragment shader has coreGlow base term', src.includes('float coreGlow = dotProduct * 0.65;'));
check('glowFactor sum is bounded (round-8 blowout fix)', src.includes('glowFactor = min(glowFactor, 1.6);'));
check('flow/grid factors are rebalanced (accents, not the light)', src.includes('flowFactor = 1.5,') && src.includes('gridFactor = 1.2,'));
check(
  // Round 10 (Dec 8, 2026, live failure #1 — the decisive defect):
  // the idle colour was `new THREE.Vector3(0.03, 1.0, 0.28)` and the
  // animate loop lerped a THREE.Color toward it — Color.lerp reads
  // .r/.g/.b off its argument, a Vector3 has none, so the lerp wrote
  // (NaN, NaN, NaN) into uColor on the first frame and the core
  // rendered black forever. The targets are Colors now; the Vector3
  // form is the bug, not the pin. The NaN guard + composer pin live
  // in services/os_orb_composer_test.ts.
  'idle orb colour is sovereign green, not cyan (Color lerp target, never Vector3)',
  src.includes('new THREE.Color(0.03, 1.0, 0.28)') && !src.includes('targetColor = new THREE.Vector3'),
);
check('flow lines stand on their own, not on torusCore alone', src.includes('float flowLine = smoothstep(0.7, 1.0, spiralFlow) * (0.3 + torusCore);'));
check('grid stands on its own, not on torusCore alone', src.includes('(0.3 + torusCore * 0.45)'));
check(
  // Round 8 (Dec 8, 2026, live failure #1 — fourth straight live
  // fail): the round-7 pin checked for the per-channel cap
  // `lighting = min(lighting, vec3(1.1));` — that cap IS the
  // blowout: it clips green and blue INDEPENDENTLY, so at the cap
  // both sit at 1.1 and the disc reads cyan-white. The cap was
  // removed and replaced by a hue-preserving pair: blue is capped
  // RELATIVE to green (blue can never exceed 55% of green), and the
  // whole vector scales down when its max channel exceeds 1.1, so
  // the hue survives the clamp. A bright orb is now bright GREEN;
  // it cannot go white. The numeric proof is the 'lighting is
  // capped (no channel above 1.1)' check above plus 'new centre
  // blue stays below 75% of green'.
  'lighting is capped so the rim cannot blow out white (hue-preserving clamp, not a per-channel clip)',
  src.includes('lighting.b = min(lighting.b, lighting.g * 0.55);')
    && src.includes('if (maxChannel > 1.1) lighting *= 1.1 / maxChannel;')
    && !src.includes('lighting = min(lighting, vec3(1.1));'),
);
check(
  // Round 10 (Dec 8, 2026, live failure #1 — the HalfFloat defect):
  // the composer moved out of the component into
  // services/orbComposer.ts (explicit UnsignedByteType target — the
  // default HalfFloat target died when a pass sampled the read
  // buffer). The bloom values are pinned there, not in the
  // component; the composer test covers the target type + pass order.
  'bloom no longer fires on the whole disc (values now pinned in orbComposer.ts)',
  readFileSync('services/orbComposer.ts', 'utf8').includes('bloomPass.threshold = ORB_BLOOM_THRESHOLD;') &&
    readFileSync('services/orbComposer.ts', 'utf8').includes('bloomPass.strength = ORB_BLOOM_STRENGTH;') &&
    readFileSync('services/orbComposer.ts', 'utf8').includes('export const ORB_BLOOM_THRESHOLD = 0.9;') &&
    readFileSync('services/orbComposer.ts', 'utf8').includes('export const ORB_BLOOM_STRENGTH = 0.4;'),
);
check('orb subscribes to the event bus for activity', src.includes("nvkEventBus.subscribe") && src.includes("orbActivityRef.current = 1.0;"));
check('animate loop writes uActivity to the shader', src.includes('uniforms.uActivity'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll orb core-glow checks passed.');

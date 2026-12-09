/**
 * NVK OS Split-stage core test (Dec 8, 2026 — Failure 1, round 3).
 *
 * Root cause, proven from the live bundle: the live test saw the
 * "LIVE 3D SPATIAL STAGE" badge, which exists ONLY in the Split branch
 * (App.tsx) — so the stage rendered JarvisDesktop3D -> AgentCore, NOT
 * CodexOrbSystem. Round 2 fixed CodexOrbSystem's shader (immersive
 * mode only) and never touched the component the test actually saw.
 * That component was a MeshBasicMaterial sphere in #00ffb3: unlit,
 * perfectly uniform, so no streams or lattice could ever appear on
 * it — a flat pale mint disc by construction. Its particle "lattice"
 * sat at radius 1.25-1.5 while the opaque core sphere had radius 2.5
 * in Split mode, so the particles were buried INSIDE the sphere and
 * invisible. The wireframe cage (opacity 0.35) read only as a halo.
 *
 * This test ports the NEW AgentCore fragment shader to JS and checks
 * the shipped source carries the fix: green-dominant colour, visible
 * structure (brightness varies with surface angle), a brighter rim,
 * and a particle shell that always orbits OUTSIDE the core.
 *
 * Run: npx tsx services/os_agent_core_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';
import { agentCoreParticleRadius, agentCoreRadii } from '../components/three/AgentCore';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Port of AGENT_CORE_FRAGMENT_SHADER, minus the rim (added separately). */
function agentCoreRgb(lon: number, lat: number, t: number, activity: number, facing: number): [number, number, number] {
  const rim = Math.pow(1 - facing, 2);
  const stream1 = Math.sin(lon * 5.0 + lat * 6.0 - t * 1.4);
  const stream2 = Math.sin(lat * 9.0 + lon * 2.0 + t * 2.1);
  // Round 8: stream thresholds 0.55/0.60 -> 0.40/0.45 and deep band
  // 0.30 -> 0.55 — the round-7 values made the live core read as "a
  // dark disc". Port must match AGENT_CORE_FRAGMENT_SHADER exactly.
  const flow = smoothstep(0.40, 0.95, stream1) * 0.75 + smoothstep(0.45, 0.95, stream2) * 0.55;
  const pulse = 0.88 + 0.12 * Math.sin(t * 2.0);
  const deep: [number, number, number] = [0.03, 0.55, 0.22];
  const bright: [number, number, number] = [0.04, 1.0, 0.42];
  const f = clamp(flow, 0, 1);
  const col: [number, number, number] = [
    deep[0] + (bright[0] - deep[0]) * f + 0.05 * rim * 0.85,
    deep[1] + (bright[1] - deep[1]) * f + 0.9 * rim * 0.85,
    deep[2] + (bright[2] - deep[2]) * f + 0.4 * rim * 0.85,
  ];
  const k = pulse * (0.9 + activity * 0.5);
  return [col[0] * k, col[1] * k, col[2] * k];
}

// Sample the face-on disc at several times and surface angles.
let minGreen = Infinity;
let maxGreen = -Infinity;
let allGreenDominant = true;
let worstRatio = Infinity;
for (let t = 0; t <= 6; t += 0.5) {
  for (let lon = -Math.PI; lon <= Math.PI; lon += Math.PI / 8) {
    for (let lat = -1; lat <= 1; lat += 0.25) {
      const rgb = agentCoreRgb(lon, lat, t, 0.15, 1);
      minGreen = Math.min(minGreen, rgb[1]);
      maxGreen = Math.max(maxGreen, rgb[1]);
      if (!(rgb[1] > rgb[2] * 1.5 && rgb[1] > rgb[0] * 3)) allGreenDominant = false;
      worstRatio = Math.min(worstRatio, rgb[1] / Math.max(rgb[2], 1e-9));
    }
  }
}
const centre = agentCoreRgb(0, 1, 0, 0.15, 1);
const rim = agentCoreRgb(0, 1, 0, 0.15, 0);
console.log(`  centre rgb at t=0: [${centre.map((v) => v.toFixed(3)).join(', ')}]`);
console.log(`  green range across face/time: ${minGreen.toFixed(3)}–${maxGreen.toFixed(3)} (worst G/B ratio ${worstRatio.toFixed(2)})`);

check('centre is green-dominant (G > 1.5B and G > 3R)', centre[1] > centre[2] * 1.5 && centre[1] > centre[0] * 3, `rgb [${centre.map((v) => v.toFixed(2)).join(', ')}]`);
check(
  // Round 8 (Dec 8, 2026, live failure #1): the round-7 deep band
  // (0.30) made the live core read as "a dark disc". The centre must
  // be LUMINOUS green at idle (G >= 0.45), not a dark disc and not a
  // pale wash — the rim-only atmosphere keeps it from washing pale.
  'centre is luminous green at idle (G >= 0.45 — not the round-7 dark disc)',
  centre[1] >= 0.45, `centre G ${centre[1].toFixed(3)}`,
);
check('every sampled fragment is green-dominant (no cyan wash anywhere)', allGreenDominant, `worst G/B ${worstRatio.toFixed(2)}`);
check('streams are visible (green brightness varies >= 0.25 across the face)', maxGreen - minGreen >= 0.25, `range ${(maxGreen - minGreen).toFixed(3)}`);
check('rim is brighter than the centre (fresnel glow, not a flat disc)', rim[1] > centre[1] * 1.3, `rim G ${rim[1].toFixed(2)} vs centre G ${centre[1].toFixed(2)}`);
check('activity brightens the core (working glows harder than idle)', agentCoreRgb(0, 1, 0, 1.0, 1)[1] > agentCoreRgb(0, 1, 0, 0.15, 1)[1] * 1.2);

// The particle shell must orbit outside the core at every size.
let radiusOk = true;
for (const size of [0.5, 1.0, 2.5, 4.0]) {
  for (let r = 0; r <= 1; r += 0.05) {
    const rad = agentCoreParticleRadius(size, r);
    if (!(rad > size && rad < size * 1.6)) radiusOk = false;
  }
}
check('particle shell always orbits outside the core (size < r < 1.6x size)', radiusOk);

// Phase 2 (Dec 8, 2026): the round-3 shell fix was defeated by a
// pre-existing double scale — geometry radius `size` x a `size *
// pulse` mesh scale made the effective core radius size^2 (6.25 in
// Split mode), so the shells, rings and particles round 3 moved
// outside were buried INSIDE the opaque core again. The composed
// radii must keep everything outside the core at the worst-case
// pulse (1.06), at every size.
let composedOk = true;
let composedDetail = '';
for (const size of [0.5, 1.0, 2.5, 4.0]) {
  const r = agentCoreRadii(size, 1.06);
  const ok =
    r.core === size * 1.06 &&
    r.particleMin > r.core &&
    r.particleMax > r.core &&
    r.shell1 > r.core &&
    r.shell2 > r.core &&
    r.ring1 > r.core &&
    r.ring2 > r.core &&
    r.atmosphere > r.core;
  if (!ok) {
    composedOk = false;
    composedDetail = `size ${size}: ${JSON.stringify(r)}`;
  }
}
check('composed radii keep particles, shells, rings and atmosphere outside the core at max pulse', composedOk, composedDetail);
const split = agentCoreRadii(2.5, 1.06);
console.log(`  Split-mode (size 2.5, max pulse) effective radii: core ${split.core.toFixed(2)}, particles ${split.particleMin.toFixed(2)}–${split.particleMax.toFixed(2)}, shells ${split.shell1.toFixed(2)}/${split.shell2.toFixed(2)}, rings ${split.ring1.toFixed(2)}/${split.ring2.toFixed(2)}`);
check('Split-mode core is size 2.5, not size^2 6.25 (no double scale)', Math.abs(agentCoreRadii(2.5, 1).core - 2.5) < 1e-9, `core ${agentCoreRadii(2.5, 1).core}`);

// The fix markers must be in the shipped source, not just in this test.
const src = readFileSync('components/three/AgentCore.tsx', 'utf8');
check('core uses the custom shader, not a flat basic material', src.includes('AGENT_CORE_FRAGMENT_SHADER') && src.includes('<primitive object={coreMaterial} attach="material" />'));
check('shader has flowing stream terms driven by time', src.includes('stream1 = sin(lon * 5.0') && src.includes('uTime * 1.4'));
check('shader has a fresnel rim term', src.includes('pow(1.0 - facing, 2.0)'));
check('particle radius scales with core size', src.includes('agentCoreParticleRadius(size, Math.random())'));
check('two lattice shells are present and counter-rotating', src.includes('shell2Ref') && src.includes('rotation.y -= 0.003'));
check('stream rings orbit the core', src.includes('torusGeometry') && src.includes('ring1Ref'));
// Dec 8, 2026 (round-6 live failure #1): the old check pinned
// opacity={0.45} — a UNIFORM additive sphere that washed the core's
// stream bands into a flat pale disc. The atmosphere is now a
// fresnel-rim shader: transparent over the disc centre (the streams
// stay legible) and bright at the silhouette (uIntensity 0.85), so
// the halo survives without the wash.
check('atmosphere is a rim-only shader, bright at the silhouette (no uniform wash)',
  src.includes('AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER') &&
  src.includes('<primitive object={atmosphereMaterial} attach="material" />') &&
  src.includes('uIntensity: { value: 0.85 }') &&
  !src.includes('opacity={0.45}'));
check('core mesh scale is pulse-only (no size^2 double scale)', src.includes('meshRef.current.scale.setScalar(pulse)') && !src.includes('setScalar(size * pulse)'));
check('atmosphere scale is pulse-only (no size^2 double scale)', src.includes('atmosphereRef.current.scale.setScalar(1.35 * pulse)') && !src.includes('setScalar(size * 1.35 * pulse)'));
check('composed radii helper is exported and used by the test', src.includes('export function agentCoreRadii'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll AgentCore checks passed.');

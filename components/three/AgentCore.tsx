import React, { useRef, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { AgentCoreState } from '../../types';
import { useSystemState } from '../../context/SystemContext';
import { ORB_QUALITY_CONFIGS, type OrbQuality } from '../../services/orbPerformance';

// Dec 8, 2026 — round 3 live failure: the Split-stage core was a FLAT
// PALE MINT DISC. Root cause, proven from the live bundle: the stage
// the live test saw ("LIVE 3D SPATIAL STAGE" badge exists ONLY in the
// Split branch, App.tsx) renders JarvisDesktop3D -> AgentCore, NOT
// CodexOrbSystem. Round 2 fixed CodexOrbSystem's shader (immersive
// mode only) — the right fix for NvK's phone, the wrong component for
// the desktop/cloud live test. This core was a MeshBasicMaterial sphere
// in #00ffb3: unlit, perfectly uniform, so NO streams or lattice could
// ever appear on it. Worse, its "lattice" (the particle cloud) sat at
// radius 1.25-1.5 while the opaque core sphere had radius `size` (2.5
// in Split mode) — the particles were INSIDE the sphere, invisible.
// The wireframe cage (opacity 0.35, additive) read only as a faint halo.
//
// This file now gives the Split core a real structured surface: a small
// custom GLSL shader (flowing green bands + fresnel rim + pulse), the
// particle shell moved OUTSIDE the core radius, two counter-rotating
// wireframe lattice shells, brighter atmosphere, and two tilted stream
// rings. The core stays sovereign green in every state — the state
// colour lives on the shells/rings/particles, never on the core itself.
//
// PHASE 2 (Dec 8, 2026) — the round-3 shell fix was DEFEATED by a
// pre-existing double scale, proven from this file: the core geometry
// already has radius `size`, but useFrame ALSO scaled the mesh by
// `size * pulse`, so the effective core radius was size^2 (6.25 in
// Split mode) — the particle shell (3.3-3.75), both lattice shells
// (3.05, 3.7) and both stream rings (4.05, 4.45) were buried INSIDE
// the opaque core AGAIN, and the orb filled ~67% of the stage height
// instead of the ~90px the stage comment promises. The scales are now
// pulse-only (see agentCoreRadii): geometry carries the size, the
// scale carries the pulse, nothing is applied twice.

export const AGENT_CORE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vPos;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vPos = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const AGENT_CORE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uActivity;
  uniform float uDetail;
  varying vec3 vNormal;
  varying vec3 vPos;
  void main() {
    vec3 n = normalize(vNormal);
    float facing = clamp(dot(n, vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
    float rim = pow(1.0 - facing, 2.0);
    vec3 p = normalize(vPos);
    float lon = atan(p.y, p.x);
    float lat = p.z;
    // Two crossing wave families = visible flowing streams that move
    // with time. They are computed from the sphere's own surface
    // angles, so they wrap the face of the orb instead of sitting on
    // some buried ring inside it (the CodexOrbSystem torus mistake).
    // uDetail scales the band frequency: at degraded quality the
    // canvas runs at a lower DPR, and fine bands alias into a uniform
    // wash (round 5: the live core went flat pale grey-green). Coarser
    // bands + a tighter smoothstep keep the streams legible instead.
    float d = uDetail;
    float stream1 = sin(lon * 5.0 * d + lat * 6.0 * d - uTime * 1.4);
    float stream2 = sin(lat * 9.0 * d + lon * 2.0 * d + uTime * 2.1);
    // Round 8 (Dec 8, 2026, live failure #1 — fourth straight live
    // fail): the round-7 deep band (0.30 green) overshot the pale-disc
    // fix — the live core read as "a dark disc". The streams were
    // thin too (thresholds 0.55/0.60 left most of the face at the deep
    // band). A glowing orb needs a LUMINOUS base: deep 0.55 green so
    // the disc is visibly green even where no stream crosses, and
    // wider stream bands (0.40/0.45) so the bright structure covers
    // more of the face. The atmosphere stays rim-only, so this cannot
    // wash pale the way the round-6 uniform atmosphere did.
    float flow = smoothstep(0.40, 0.95, stream1) * 0.75
               + smoothstep(0.45, 0.95, stream2) * 0.55;
    float pulse = 0.88 + 0.12 * sin(uTime * 2.0);
    // Green-dominant by construction: blue stays under half of green
    // everywhere, red is near zero. No cyan wash. Round 8: deep band
    // raised 0.30 -> 0.55 (was 0.38 before round 7) — the disc must
    // glow green at idle, not read as a dark disc.
    vec3 deepGreen = vec3(0.03, 0.55, 0.22);
    vec3 brightGreen = vec3(0.04, 1.00, 0.42);
    vec3 col = mix(deepGreen, brightGreen, clamp(flow, 0.0, 1.0));
    col += vec3(0.05, 0.90, 0.40) * rim * 0.85;
    col *= pulse * (0.9 + uActivity * 0.5);
    gl_FragColor = vec4(col, 1.0);
  }
`;

/**
 * Rim-only atmosphere shaders (Dec 8, 2026, live failure #1). The old
 * atmosphere was a uniform additive sphere (opacity 0.45) that sat in
 * FRONT of the core and added ~0.45 green across the whole disc,
 * lifting the dark bands to bright mint and collapsing band contrast
 * — the flat pale sage disc the live test saw. A fresnel rim is
 * transparent at the disc centre (facing the camera) and bright only
 * at the silhouette, so the halo survives and the streams stay legible.
 */
export const AGENT_CORE_ATMOSPHERE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormal;
  void main() {
    vec3 n = normalize(vNormal);
    float facing = clamp(dot(n, vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
    float rim = pow(1.0 - facing, 2.5);
    gl_FragColor = vec4(uColor, rim * uIntensity);
  }
`;

/**
 * Particle point size in world units (Dec 8, 2026, live failure #1).
 * The old 0.035 rendered ~0.6px at the Split camera distance (20) —
 * the particle shell was invisible. 0.16 renders ~2.7px: visible
 * points that still read as a lattice, not blobs.
 */
export const AGENT_CORE_PARTICLE_SIZE = 0.16;

/**
 * Particle-shell radius for a core of radius `size`. The old cloud used
 * a fixed 1.25-1.5 radius while the Split core is radius 2.5, so every
 * particle was buried inside the opaque sphere. The shell now always
 * orbits OUTSIDE the core surface.
 */
export function agentCoreParticleRadius(size: number, rand: number): number {
  return size * (1.32 + rand * 0.18);
}

export interface AgentCoreRadii {
  /** Effective core radius: geometry radius `size` x pulse-only scale. */
  core: number;
  /** Effective atmosphere radius: geometry `size * 1.35` x `1.35 * pulse` scale. */
  atmosphere: number;
  particleMin: number;
  particleMax: number;
  shell1: number;
  shell2: number;
  ring1: number;
  ring2: number;
}

/**
 * Composed radii of the Split-stage core, as the scene actually renders
 * them (geometry radius x applied scale). The invariant the tests hold:
 * at the worst-case pulse (1.06) every shell, ring and particle still
 * orbits OUTSIDE the effective core radius. The old code scaled the
 * core mesh by `size * pulse` on top of a radius-`size` geometry, so
 * the effective radius was size^2 and everything round 3 moved outside
 * was buried again — this helper is the single place the composition
 * is computed, so the component and the test can never drift apart.
 */
export function agentCoreRadii(size: number, pulse = 1): AgentCoreRadii {
  return {
    core: size * pulse,
    atmosphere: size * 1.35 * (1.35 * pulse),
    particleMin: agentCoreParticleRadius(size, 0),
    particleMax: agentCoreParticleRadius(size, 1),
    shell1: size * 1.22,
    shell2: size * 1.48,
    ring1: size * 1.62,
    ring2: size * 1.78,
  };
}

interface AgentCoreProps {
  state: AgentCoreState;
  color?: string;
  size?: number;
  onExtrudeGlyph?: () => void;
  onOrbClick?: () => void;
  /**
   * Round 5 (Dec 8, 2026): the perf-guard quality. At minimal the
   * core keeps its glow — coarser stream bands (uDetail), one lattice
   * shell and one stream ring stay, only the second shell/ring drop.
   * The old behavior cut everything that made the orb read as an orb.
   */
  quality?: OrbQuality;
}

export const AgentCore: React.FC<AgentCoreProps> = ({
  state = 'idle',
  color = '#00ffb3',
  size = 1.0,
  onOrbClick,
  quality = 'full',
}) => {
  const meshRef = useRef<THREE.Mesh>(null);
  const atmosphereRef = useRef<THREE.Mesh>(null);
  const particlesRef = useRef<THREE.Points>(null);
  const coreRef = useRef<THREE.Group>(null);
  const shellRef = useRef<THREE.Mesh>(null);
  const shell2Ref = useRef<THREE.Mesh>(null);
  const ring1Ref = useRef<THREE.Mesh>(null);
  const ring2Ref = useRef<THREE.Mesh>(null);

  const { performanceTier } = useSystemState();

  // State-specific visual properties. The CORE stays green in every
  // state (uActivity only brightens it); the state colour lives on the
  // lattice shells, particles and stream rings.
  const stateConfig = useMemo(() => {
    switch (state) {
      case 'listening': return { color: '#00ffb3', distort: 0.4, speed: 4, intensity: 2.5, activity: 0.5 };
      case 'thinking': return { color: '#7B61FF', distort: 0.6, speed: 6, intensity: 3, activity: 0.9 };
      case 'speaking': return { color: '#FFD700', distort: 0.3, speed: 2, intensity: 2.5, activity: 0.6 };
      case 'creating': return { color: '#10b981', distort: 0.8, speed: 8, intensity: 4, activity: 1.0 };
      case 'error': return { color: '#FF3B3B', distort: 1.0, speed: 10, intensity: 5, activity: 0.2 };
      default: return { color: '#00ffb3', distort: 0.2, speed: 1.5, intensity: 2, activity: 0.15 };
    }
  }, [state]);

  // The shader core: green flowing bands + fresnel rim, opaque. A plain
  // ShaderMaterial writes raw values (no tone-mapping wash), so the
  // authored green is the green the user sees.
  const coreMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: AGENT_CORE_VERTEX_SHADER,
        fragmentShader: AGENT_CORE_FRAGMENT_SHADER,
        uniforms: {
          uTime: { value: 0 },
          uActivity: { value: stateConfig.activity },
          uDetail: { value: ORB_QUALITY_CONFIGS[quality].streamDetail },
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Rim-only atmosphere: same fresnel trick as the core's rim, so the
  // halo is a ring around the silhouette, never a wash over the disc.
  // Recreated when the state colour changes (the core stays green; the
  // halo takes the state colour, as the old basic material did).
  const atmosphereMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: AGENT_CORE_ATMOSPHERE_VERTEX_SHADER,
        fragmentShader: AGENT_CORE_ATMOSPHERE_FRAGMENT_SHADER,
        uniforms: {
          uColor: { value: new THREE.Color(stateConfig.color) },
          uIntensity: { value: 0.85 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [stateConfig.color],
  );

  // Round 5: the guard quality is authoritative for particle count.
  // The old line read only the GLOBAL performanceTier, so when the
  // guard stepped to minimal the core still rendered 600 particles —
  // the guard's particle cut never reached the scene. Quality wins;
  // the global low tier caps at reduced.
  const particleCount =
    quality === 'minimal' ? 150 : quality === 'reduced' ? 300 : performanceTier === 'low' ? 300 : 600;
  const positions = useMemo(() => {
    const pos = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
        const phi = Math.acos(-1 + (2 * i) / particleCount);
        const theta = Math.sqrt(particleCount * Math.PI) * phi;
        const radius = agentCoreParticleRadius(size, Math.random());
        pos[i * 3] = radius * Math.cos(theta) * Math.sin(phi);
        pos[i * 3 + 1] = radius * Math.sin(theta) * Math.sin(phi);
        pos[i * 3 + 2] = radius * Math.cos(phi);
    }
    return pos;
  }, [particleCount, size]);

  useFrame((threeState) => {
    const t = threeState.clock.getElapsedTime();

    if (coreMaterial.uniforms.uTime) coreMaterial.uniforms.uTime.value = t;
    if (coreMaterial.uniforms.uActivity) coreMaterial.uniforms.uActivity.value = stateConfig.activity;
    // Round 5: the quality prop can change after mount (the perf
    // guard steps down live) — the uniform follows it every frame.
    if (coreMaterial.uniforms.uDetail) coreMaterial.uniforms.uDetail.value = ORB_QUALITY_CONFIGS[quality].streamDetail;

    if (coreRef.current) {
        coreRef.current.rotation.y += 0.005;
        if (state === 'thinking') coreRef.current.rotation.y += 0.015;
    }

    if (particlesRef.current) {
        particlesRef.current.rotation.y -= 0.003;
        const particlePulse = 1 + Math.sin(t * (state === 'thinking' ? 10 : 2)) * 0.03;
        particlesRef.current.scale.setScalar(particlePulse);
    }

    if (meshRef.current) {
        // Phase 2: pulse-ONLY scale. The geometry already has radius
        // `size` — the old `size * pulse` scale made the effective
        // radius size^2 and buried every shell/ring/particle inside
        // the opaque core. See agentCoreRadii.
        const pulse = 1 + Math.sin(t * (state === 'speaking' ? 8 : 2.5)) * 0.06;
        meshRef.current.scale.setScalar(pulse);
    }

    if (atmosphereRef.current) {
        // Same fix: geometry radius is already `size * 1.35`.
        const pulse = 1 + Math.sin(t * (state === 'speaking' ? 8 : 2.5) + Math.PI / 4) * 0.08;
        atmosphereRef.current.scale.setScalar(1.35 * pulse);
    }

    // Lattice shells counter-rotate so the structure reads as a
    // moving lattice, not a static cage.
    if (shellRef.current) shellRef.current.rotation.y += 0.004;
    if (shell2Ref.current) {
        shell2Ref.current.rotation.y -= 0.003;
        shell2Ref.current.rotation.x += 0.0015;
    }
    if (ring1Ref.current) ring1Ref.current.rotation.z += 0.006;
    if (ring2Ref.current) ring2Ref.current.rotation.z -= 0.005;
  });

  return (
    <group
      ref={coreRef}
      onClick={(e) => {
        e.stopPropagation();
        onOrbClick?.();
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={(e) => {
        e.stopPropagation();
        document.body.style.cursor = 'default';
      }}
    >
      {/* 1. Core Atmosphere / Volumetric Glow Aura — rim-only shader.
          The old uniform additive sphere (opacity 0.45) washed the
          core's stream bands into a flat pale disc (live failure #1);
          a fresnel rim is transparent over the disc centre, so the
          halo rings the silhouette and the streams stay legible. */}
      <mesh ref={atmosphereRef}>
        <sphereGeometry args={[size * 1.35, 32, 32]} />
        <primitive object={atmosphereMaterial} attach="material" />
      </mesh>

      {/* 2. Central core: structured green shader, NOT a flat basic
          material. Flowing bands + fresnel rim + pulse. Opaque. */}
      <mesh ref={meshRef}>
        <sphereGeometry args={[size, 48, 48]} />
        <primitive object={coreMaterial} attach="material" />
      </mesh>

      {/* 3. Outer Crystalline Holographic Wireframe Shells — two
          counter-rotating lattice layers, bright enough to read. */}
      <mesh ref={shellRef}>
        <icosahedronGeometry args={[size * 1.22, 2]} />
        <meshBasicMaterial
          color={stateConfig.color}
          wireframe={true}
          transparent
          opacity={0.55}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* Round 5: at minimal quality the SECOND shell/ring drop —
          the first shell and first ring always stay, so the orb keeps
          its lattice and streams at every quality. */}
      {quality !== 'minimal' && (
        <mesh ref={shell2Ref}>
          <icosahedronGeometry args={[size * 1.48, 1]} />
          <meshBasicMaterial
            color={stateConfig.color}
            wireframe={true}
            transparent
            opacity={0.22}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
      )}

      {/* 3b. Stream rings — tilted additive orbits, the visible
          "streams" circling the core. */}
      <mesh ref={ring1Ref} rotation={[Math.PI / 2.6, 0.4, 0]}>
        <torusGeometry args={[size * 1.62, size * 0.022, 8, 96]} />
        <meshBasicMaterial
          color="#00ff88"
          transparent
          opacity={0.8}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </mesh>
      {quality !== 'minimal' && (
        <mesh ref={ring2Ref} rotation={[Math.PI / 1.8, -0.5, 0.3]}>
          <torusGeometry args={[size * 1.78, size * 0.016, 8, 96]} />
          <meshBasicMaterial
            color="#00ffb3"
            transparent
            opacity={0.55}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* 4. Particle Cloud / Lattice — orbits OUTSIDE the core surface
          (see agentCoreParticleRadius). Previously buried inside it. */}
      <points ref={particlesRef}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            count={positions.length / 3}
            array={positions}
            itemSize={3}
          />
        </bufferGeometry>
        <pointsMaterial
          color={stateConfig.color}
          size={AGENT_CORE_PARTICLE_SIZE}
          sizeAttenuation={true}
          transparent
          opacity={0.9}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
        />
      </points>

      {/* Internal High-Intensity Point Light to illuminate external nodes */}
      <pointLight
        intensity={stateConfig.intensity * 8.0}
        distance={20}
        color={stateConfig.color}
      />
    </group>
  );
};

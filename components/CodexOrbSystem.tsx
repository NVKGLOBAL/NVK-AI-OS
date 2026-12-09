
import React, { useEffect, useRef, useCallback, useState } from 'react';
import * as THREE from 'three';
import { createPortal } from 'react-dom';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { createImmersiveComposer } from '../services/orbComposer';
import { reportOrbFps, ORB_QUALITY_CONFIGS, type OrbQuality } from '../services/orbPerformance';
import { CSS3DRenderer, CSS3DObject } from 'three/addons/renderers/CSS3DRenderer.js';
import { gsap } from 'gsap';
import { useIsMobile } from '../lib/useIsMobile';
import { CyberSynth, playHaptic } from '../lib/soundEffects';
import { resolveAxiomPanelId, AXIOM_TAP_TOLERANCE_UNITS } from '../lib/axiomPanelMapping';
import { NvkAvatarFace, avatarModeForOrbState } from './visuals/NvkAvatarFace';
import { CssOrbGlow } from './visuals/CssOrbGlow';
import type { PanelDefinition, NodeInfo, SubAgent, ThoughtGlyph, ClusterNode, NavigationInput, NVKOrbState } from '../types';
import { OrbMode, ParticleBackgroundMode, PanelLayout } from '../types';
import { nvkEventBus } from '../src/nvk/events/NVKEventBus';
import type { SystemStateContextType } from '../context/SystemContext';

const IS_MOBILE = typeof navigator !== 'undefined' ? /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) : false;
// Round-3 phone fix (2026-11-27): the decorative orbit rings (axiom
// radius 15, sub-agent radius 10) sit half off-screen on a narrow phone
// viewport — the horizontal half-FOV at aspect ~0.46 only spans ~9
// units at the orb plane. Scale the rings to fit; the orb itself and
// the interactive panel nodes are untouched.
const MOBILE_ORBIT_SCALE = 0.5;

const vertexShader = `
  uniform float uTime;
  uniform float uEntropy;
  uniform vec3 uMouse;
  uniform vec3 uClickPos;
  uniform float uClickRadius;
  uniform float uClickForce;
  varying vec3 vNormal;
  varying vec3 vLocalPosition;
  
  // Perlin noise function
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec3 permute(vec3 x) { return mod289(((x*34.0)+1.0)*x); }

  float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
    vec2 i  = floor(v + dot(v, C.yy) );
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289(i);
    vec3 p = permute( permute( i.y + vec3(0.0, i1.y, 1.0 )) + i.x + vec3(0.0, i1.x, 1.0 ));
    vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
    m = m*m;
    m = m*m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * ( a0*a0 + h*h );
    vec3 g;
    g.x  = a0.x  * x0.x  + h.x  * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
  }

  void main() {
    vNormal = normalize(normalMatrix * normal);
    
    // Hover deformation
    float hoverDist = distance(position, uMouse);
    float hoverDisp = 0.0;
    if (hoverDist < 8.0 && hoverDist > 0.1) {
      float f = (8.0 - hoverDist) / 8.0;
      hoverDisp = f * f * 1.8;
    }

    // Click deformation
    float clickDist = distance(position, uClickPos);
    float clickDisp = 0.0;
    if (clickDist < uClickRadius && clickDist > 0.1) {
      float cf = (uClickRadius - clickDist) / uClickRadius;
      clickDisp = cf * uClickForce * 2.5;
    }

    float noise = snoise(position.xy * (1.5 + uEntropy * 3.0) + uTime * 0.2) * 0.15 * uEntropy;
    vec3 newPosition = position + normal * (noise + hoverDisp + clickDisp);
    vLocalPosition = newPosition;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(newPosition, 1.0);
  }
`;

const fragmentShader = `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uEntropy;
  uniform float uTorusFactor;
  uniform float uFlowFactor;
  uniform float uGridFactor;
  uniform float uScanlineFactor;
  uniform float uHover;
  uniform float uActivity;
  varying vec3 vNormal;
  varying vec3 vLocalPosition;
  
  void main() {
    // Normal vectors
    vec3 normalMat = normalize(vNormal);
    float dotProduct = clamp(dot(normalMat, vec3(0.0, 0.0, 1.0)), 0.0, 1.0);
    
    // Holographic outer Fresnel glow
    float rimIntensity = pow(1.0 - dotProduct, 3.0);
    
    // Safe Toroidal coordinates representation (highly robust, no NaN)
    vec2 p_xy = vLocalPosition.xy;
    float len_xy = length(p_xy);
    
    vec3 q;
    if (len_xy > 0.0001) {
      q = vec3(p_xy / len_xy * 2.8, 0.0);
    } else {
      q = vec3(2.8, 0.0, 0.0);
    }
    
    // Distance from the current shaded pixel to the torus major ring
    float distToTorus = length(vLocalPosition - q);
    
    // Core torus Gaussian density field (peaks directly on the torus ring, fades outwards)
    float torusCore = exp(-0.7 * distToTorus * distToTorus);
    
    // Safe poloidal direction vector
    float d_xy = len_xy - 2.8;
    vec2 poloidalVec = vec2(d_xy, vLocalPosition.z);
    float poloidalLen = length(poloidalVec);
    vec2 poloidalDir = (poloidalLen > 0.0001) ? poloidalVec / poloidalLen : vec2(1.0, 0.0);
    
    // Safe toroidal direction vector (around the XY ring)
    vec2 toroidalDir = (len_xy > 0.0001) ? p_xy / len_xy : vec2(1.0, 0.0);
    
    // Helical quantum energy streams swirling on the torus surface
    // Use angle-free waves: sin(scalar coordinates * multiplier - time * speed)
    float angleT = atan(toroidalDir.y, toroidalDir.x + 0.00001);
    float angleP = atan(poloidalDir.y, poloidalDir.x + 0.00001);
    
    float spiralFlow = sin(angleP * 4.0 + angleT * 8.0 - uTime * 4.5);
    // Dec 8, 2026 (live failure: flat pale disc) — the old flow/grid
    // terms were multiplied by torusCore, which measures ~0.005 on the
    // visible sphere surface (the radius-2.8 torus ring is buried inside
    // the radius-5 sphere), so the orb showed NO streams and NO grid —
    // a smooth disc. The surface terms now stand on their own (torusCore
    // only deepens them near the ring), so the streams and lattice are
    // actually visible on the face of the orb.
    float flowLine = smoothstep(0.7, 1.0, spiralFlow) * (0.3 + torusCore);
    
    // Fine holographic wireframe grid lines representing field resonance coordinates
    float toroidalGrid = abs(sin(angleT * 12.0));
    float poloidalGrid = abs(sin(angleP * 8.0));
    float gridPattern = (smoothstep(0.92, 1.0, toroidalGrid) + smoothstep(0.92, 1.0, poloidalGrid)) * (0.3 + torusCore * 0.45);
    
    // Vertical scanning cyber-lines
    float scanline = sin(vLocalPosition.z * 12.0 + uTime * 5.5);
    float scanlineIntensity = smoothstep(0.6, 1.0, scanline) * uScanlineFactor;
    
    // Soft, pulsing overall base glow
    float centerPulse = 0.5 + 0.5 * sin(uTime * 3.5);
    float pulseAxiom = dotProduct * centerPulse * 0.4;

    // CORE GLOW (Dec 8, 2026 fix): the disc centre used to go black.
    // The torus ring (radius 2.8) is buried inside the radius-5
    // sphere, so torusCore is ~0 on the visible surface; the rim term
    // is 0 face-on; only pulseAxiom (at most 0.4, oscillating to 0)
    // lit the centre. Additive blending then added ~nothing: a black
    // disc with a bright rim — a black hole, not a sentient core.
    // coreGlow gives every front-facing fragment a solid base so the
    // centre is always lit; uActivity flares it when real work runs
    // (driven by the event bus, not a clock), so the glow tracks
    // execution.
    float coreGlow = dotProduct * 0.65;
    
    // Merge glowing elements together
    float glowFactor = (rimIntensity * 1.8 + pulseAxiom + coreGlow + uActivity * 1.4 + torusCore * uTorusFactor + flowLine * uFlowFactor + gridPattern * uGridFactor + scanlineIntensity + uHover * 2.0);
    // Round 8 (Dec 8, 2026, live failure #1 — fourth straight live
    // fail): capping the OUTPUT (min(lighting, 1.1), round 7) did NOT
    // stop the blowout. With flowFactor 4.0 and gridFactor 2.2 the SUM
    // hit ~3.9 face-on, so the whole disc sat AT the 1.1 cap — a
    // uniform max-bright cyan that reads as a blown-out white
    // wireframe sphere through ACES + bloom. The fix is a REBALANCE:
    // the flow/grid factor defaults drop to 1.5 / 1.2 (accents on a
    // 0.65 base, not the light itself), and the sum is bounded at 1.6
    // as a safety net so a uActivity/uHover spike cannot re-saturate
    // the disc. The base coreGlow stays 0.65: the worst-phase centre
    // needs it to stay lit (a 0.5 base dropped it below the 0.3
    // floor). The centre IS bright green (green at the 1.1 output
    // cap) — that is fine, it is not the blowout: the blowout was
    // BLUE at the cap too (cyan-white). Here blue stays ~0.42 while
    // green is 1.1, a vivid green, and the disc varies across its
    // face instead of sitting uniformly at the cap.
    glowFactor = min(glowFactor, 1.6);
    
    // Tactile entropy flicker
    float flicker = 1.0 - (sin(uTime * (18.0 + uEntropy * 36.0)) * 0.5 + 0.5) * uEntropy * 0.15;
    
    // Color space configuration: base vibrant green blended with electric quantum cyan and deep ultraviolet neon
    vec3 baseColor = uColor;
    vec3 quantumCyan = vec3(0.05, 0.85, 1.0);
    vec3 ultravioletField = vec3(0.48, 0.12, 1.0);
    vec3 hoverCyan = vec3(0.0, 1.0, 0.95);
    
    // Shift color based on specific field features
    vec3 baseMelt = mix(baseColor, quantumCyan, torusCore * 0.75 + flowLine * 0.3);
    vec3 streamMelt = mix(baseMelt, ultravioletField, flowLine * 0.2);
    vec3 entropyShift = mix(streamMelt, vec3(1.0, 0.35, 0.15), uEntropy * 0.65);
    vec3 hoverShift = mix(entropyShift, hoverCyan, uHover * 0.85);
    
    vec3 lighting = hoverShift * glowFactor * flicker * (1.1 + uEntropy * 0.6 + uHover * 0.5);
    // Dec 8, 2026 (live failure: pale mint/cyan disc) — the old uncapped
    // lighting hit 3-4x at the rim and blew out to white-cyan through
    // the bloom pass. Capped, the rim stays bright GREEN instead of
    // washing pale, and the centre keeps its green hue.
    // Round 8 (Dec 8, 2026, live failure #1 — fourth straight live
    // fail): the per-channel min(lighting, 1.1) did NOT fix it either.
    // It clips green and blue INDEPENDENTLY, so at the cap both sit
    // at 1.1 — the disc reads cyan-white, not green. Two changes:
    // blue is capped RELATIVE to green first (green-dominant by
    // construction — blue can never exceed 55% of green), and the
    // clamp scales the whole vector down when it exceeds 1.1, which
    // preserves the hue instead of equalizing the channels. A bright
    // orb is now bright GREEN; it cannot go white.
    lighting.b = min(lighting.b, lighting.g * 0.55);
    float maxChannel = max(lighting.r, max(lighting.g, lighting.b));
    if (maxChannel > 1.1) lighting *= 1.1 / maxChannel;
    
    // Alpha transparency channel: high transparency on centers, high opacity on rim glow and torus tracks
    float alphaVal = clamp(
      rimIntensity * (0.95 + uHover * 0.35) + 
      coreGlow * 0.55 +
      torusCore * (0.55 + uHover * 0.3) + 
      flowLine * 0.95 + 
      gridPattern * 0.5 + 
      scanlineIntensity * 0.5, 
      0.0, 
      1.0
    );
    
    // Ensure visibility of the core by establishing a solid minimum alpha threshold
    alphaVal = clamp(alphaVal * (1.0 + uEntropy * 0.4 + uHover * 0.2), 0.15, 0.99);
    
    gl_FragColor = vec4(lighting, alphaVal);
  }
`;

const AXIOM_NODES_DATA: (NodeInfo & { label: string })[] = [
  { label: 'Network', axiom: 'AX-Δ.07', role: 'Interconnectivity, Synapse Tracing' },
  { label: 'Security', axiom: 'AX-Θ.22', role: 'Boundary Logic, Trait Shielding' },
  { label: 'Data Streams', axiom: 'AX-Ω.000', role: 'Core Ritual Flow, Axiom Feed' },
  { label: 'Archive', axiom: 'AX-WEFT.04', role: 'Lore Shard Access, Dream Cache' },
  { label: 'Analytics', axiom: 'AX-INFINITY.1', role: 'Axiom Drift Monitoring, Echo Tracking' },
  { label: 'Status', axiom: 'AX-PEACE.05', role: 'Codex Resonance, Seeker Reflection' },
];

// Axiom → panel mapping lives in lib/axiomPanelMapping.ts (pure module,
// covered by services/axiom_panel_mapping_test.ts). Axiom taps open their
// mapped real panel — the same path the dock uses. The N10 "Tactical
// Brief" is gone from the tap path: it needed a model and posted into a
// closed echo feed, so it was invisible in the default no-model state.

interface CodexOrbSystemProps {
  onNodeHover: (info: NodeInfo | null) => void;
  axiomsRevealed: boolean;
  panels: PanelDefinition[];
  clusterNodes: ClusterNode[];
  onPanelNodeClick: (nodeId: string) => void;
  openNodeIds: string[];
  panelLayout?: PanelLayout;
  getPanelContent: (nodeId: string) => React.ReactNode;
  systemState: SystemStateContextType;
  orbMode: OrbMode;
  particleMode: ParticleBackgroundMode;
  onPinPanel: (nodeId: string) => void;
  onClosePanel: (nodeId: string) => void;
  onTacticalBrief?: (nodeId: string) => void;
  // Axiom taps open their mapped panel (same path as the dock). The
  // Tactical Brief is no longer fired from the tap path; it survives only
  // as the "Tactical Brief (AI)" button on an already-open panel.
  onAxiomOpenPanel?: (panelId: string) => void;
  nodeAnimationSpeed: number;
  masterPanelSize?: number;
  nodeSpacing?: number;
  nodeFlow?: number;
  onCoreOrbClick: () => void;
  subAgents?: SubAgent[];
  thoughts?: ThoughtGlyph[];
  photoSources?: string[];
  onSwapPanel?: (nodeId: string) => void;
  navigationInput?: NavigationInput | null;
  flightInput?: FlightInput | null;
  recenterTrigger?: number;
  autoRecenter?: boolean;
  onToggleAutoRecenter?: () => void;
  onRendererError?: (hasError: boolean) => void;
  torusFactor?: number;
  flowFactor?: number;
  gridFactor?: number;
  scanlineFactor?: number;
  isLiveActive?: boolean;
  nvkOrbState?: NVKOrbState;
  // S1: Header slider overrides (0–10 scale, matching the Header sliders).
  // A non-null value replaces the orb's internal entropy input for the core;
  // null/undefined keeps the orb's existing internal behavior exactly.
  entropyOverride?: number | null;
  negentropyOverride?: number | null;
}

type PanelObject = {
  cssObject: CSS3DObject;
  domElement: HTMLDivElement;
  contentElement: HTMLDivElement;
};

export const CodexOrbSystem: React.FC<CodexOrbSystemProps> = ({ 
  onNodeHover, 
  axiomsRevealed, 
  panels, 
  clusterNodes,
  onPanelNodeClick,
  openNodeIds,
  panelLayout = PanelLayout.SPATIAL_ORBIT,
  getPanelContent,
  systemState,
  orbMode,
  particleMode,
  onPinPanel,
  onClosePanel,
  onTacticalBrief,
  onAxiomOpenPanel,
  nodeAnimationSpeed,
  masterPanelSize = 1,
  nodeSpacing = 1,
  nodeFlow = 0.5,
  onCoreOrbClick,
  subAgents = [],
  thoughts = [],
  photoSources = [],
  onSwapPanel,
  navigationInput,
  flightInput,
  recenterTrigger = 0,
  autoRecenter = false,
  onToggleAutoRecenter,
  onRendererError,
  torusFactor = 1.8,
  // Round 8 (Dec 8, 2026, live failure #1): flow 4.0 / grid 2.2 made
  // the flow+grid terms (up to 2.5) dominate the whole glow budget —
  // the disc blew out white. They are accents on a 0.65 coreGlow, so
  // they are rebalanced to 1.5 / 1.2; the glowFactor sum is also
  // bounded at 1.6 in the shader. Nobody passes these as props (no
  // caller sets them), so changing the defaults is safe.
  flowFactor = 1.5,
  gridFactor = 1.2,
  scanlineFactor = 0.12,
  isLiveActive = false,
  nvkOrbState = 'IDLE',
  entropyOverride,
  negentropyOverride,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  // Round 9 (Dec 8, 2026, live failure #1): on phones the 220px face
  // is a dark disc the size of the green core itself — it covered the
  // orb and read as "a black disc". Phones get the 44px mini face (as
  // in Split), so the glowing green core stays visible around it.
  const isMobile = useIsMobile();
  const navigationInputRef = useRef<NavigationInput | null>(null);
  const flightInputRef = useRef<FlightInput | null>(null);
  const [panelContainers, setPanelContainers] = useState<Record<string, HTMLDivElement>>({});
  const intersectedRef = useRef<THREE.Object3D | null>(null);
  const animationFrameIdRef = useRef<number | null>(null);
  const axiomNodesGroupRef = useRef<THREE.Group | null>(null);
  const panelNodesGroupRef = useRef<THREE.Group>(new THREE.Group());
  const subAgentsGroupRef = useRef<THREE.Group>(new THREE.Group());
  const thoughtsGroupRef = useRef<THREE.Group>(new THREE.Group());
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  // Dec 8, 2026 (live failure #1): the orb guard's quality steps had
  // no effect in immersive mode — nothing held the bloom pass or the
  // renderer, so the guard was a Split-only fiction on NvK's phone.
  // These refs let the guard listener apply quality here too.
  const bloomPassRef = useRef<UnrealBloomPass | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const composerRef = useRef<EffectComposer | null>(null);
  // Immersive FPS window (30 frames, like the Split PerformanceScaler)
  // feeding reportOrbFps — immersive never reported FPS before, so
  // System Monitor showed a stale reading on mobile.
  const fpsFramesRef = useRef(0);
  const fpsWindowStartRef = useRef(performance.now());
  const focusedNodeIdRef = useRef<string | null>(null);
  // N3: mirror of the openNodeIds prop for the animate loop, whose effect
  // closure predates prop changes.
  const openNodeIdsRef = useRef(openNodeIds);
  // N8: pending damped HUD-zoom target distance (null = no button zoom in flight).
  const zoomTargetDistanceRef = useRef<number | null>(null);
  // N4: node the camera flew to and is following; null when released.
  const [followedNodeId, setFollowedNodeId] = useState<string | null>(null);
  const isTransitioningRef = useRef<boolean>(false);
  const focusSpeedMultiplierRef = useRef<number>(1.0);
  const prevOpenNodeIdsRef = useRef<string[]>([]);
  // R10-6: first panel sync after mount — the open nodes are restored
  // persisted state, not new user opens (see the newlyOpened guard below).
  const isFirstPanelSyncRef = useRef(true);
  // Retest #15 / discriminating test (2026-11-23): selecting a Codex Mode
  // opens its preset panels, and the auto-focus flew the camera to the
  // last one and locked it in follow mode ("Following: System Health"),
  // taking the orb out of frame — the centre went black and Focus NVK
  // could not bring it back. Mode-driven panel opens are NOT user panel
  // clicks, so they must not trigger the fly-to. Track the previous
  // orbMode; when it changes, the newly opened panels are mode presets
  // and the camera stays on the orb.
  const prevOrbModeRef = useRef<OrbMode>(orbMode);
  const focusOnPanelNodeRef = useRef<(nodeId: string) => void>(() => {});
  const panelObjectsRef = useRef<Map<string, PanelObject>>(new Map());
  const modeObjectsRef = useRef<THREE.Group>(new THREE.Group());
  const defaultOrbObjectsRef = useRef<THREE.Group>(new THREE.Group());
  const backgroundParticlesGroupRef = useRef<THREE.Group>(new THREE.Group());
  const speedRef = useRef(nodeAnimationSpeed);
  const hoverScaleRef = useRef(1.0);
  const clickScaleImpulseRef = useRef(0.0);
  const clickWobbleVelRef = useRef(0.0);
  const panelLayoutRef = useRef(panelLayout);
  const masterPanelSizeRef = useRef(masterPanelSize);
  const nodeSpacingRef = useRef(nodeSpacing);
  const nodeFlowRef = useRef(nodeFlow);
  const torusFactorRef = useRef(torusFactor);
  const flowFactorRef = useRef(flowFactor);
  const gridFactorRef = useRef(gridFactor);
  const scanlineFactorRef = useRef(scanlineFactor);
  const isLiveActiveRef = useRef(isLiveActive);

  useEffect(() => {
    isLiveActiveRef.current = isLiveActive;
  }, [isLiveActive]);

  // Dec 8, 2026 (live failure #1): apply the orb guard's quality in
  // immersive mode. reportOrbFps (from the animate loop above)
  // dispatches 'nvk-orb-perf' on every window; when the guard steps
  // down, bloom strength and DPR follow the config. The glow survives
  // at minimal (bloom 0, DPR 0.75) because the core shader carries it,
  // not the bloom pass — the guard must never delete the look again.
  useEffect(() => {
    const onPerf = (e: Event) => {
      const quality = (e as CustomEvent<{ quality?: OrbQuality }>).detail?.quality;
      if (!quality) return;
      const cfg = ORB_QUALITY_CONFIGS[quality];
      if (bloomPassRef.current) bloomPassRef.current.strength = cfg.bloomStrength;
      const renderer = rendererRef.current;
      const mount = mountRef.current;
      if (renderer && mount) {
        const dpr = Math.min(window.devicePixelRatio || 1, cfg.dpr);
        renderer.setPixelRatio(dpr);
        renderer.setSize(mount.clientWidth, mount.clientHeight);
        const composer = composerRef.current;
        if (composer) {
          composer.setPixelRatio(dpr);
          composer.setSize(mount.clientWidth, mount.clientHeight);
        }
      }
    };
    window.addEventListener('nvk-orb-perf', onPerf);
    return () => window.removeEventListener('nvk-orb-perf', onPerf);
  }, []);

  const hoveredCoreRef = useRef<THREE.Object3D | null>(null);
  const autoRecenterRef = useRef(autoRecenter);
  const nvkOrbStateRef = useRef<NVKOrbState>(nvkOrbState);
  // Orb activity (Dec 8, 2026 core-glow fix): real execution activity
  // from the event bus. Spikes to 1 on every real run event (intent,
  // tool start, task complete, artifact created) and decays toward
  // the 0.12 idle baseline each frame. The shader's uActivity flare
  // reads this — the glow tracks work actually happening, not a clock.
  // (AGENTS.md rule 6: the orb subscribes to the event bus.)
  const orbActivityRef = useRef(0.12);
  const [rendererError, setRendererError] = React.useState(false);
  const [retryCount, setRetryCount] = React.useState(0);
  // Silent-black fallback view (phone fix, 2026-11-27): when the canvas
  // is black on a phone the orb must still be visible as a CSS orb —
  // without the "3D Engine Context Lost" heading, which is wrong here
  // (the context is not lost, the canvas just paints black).
  const [blackFallback, setBlackFallback] = React.useState(false);
  // Round-3 (2026-11-27): the diagnosable reason for the fallback,
  // shown under the fallback banner instead of failing silently.
  const [blackFallbackReason, setBlackFallbackReason] = React.useState<string | null>(null);
  // Round-3 (2026-11-27): the HUD hides while the console is expanded
  // on phones — the HUD column otherwise sits on top of the expanded
  // sheet and covers its header and chips. NVKCommandLayer broadcasts
  // 'nvk-console-state'; the window property covers mount order.
  const [consoleExpanded, setConsoleExpanded] = React.useState<boolean>(
    () => typeof window !== 'undefined' && Boolean((window as any).__nvkConsoleExpanded),
  );
  // Pixel-sampling watchdog RETIRED (2026-11-27, phone retest 14:00–
  // 14:06 PT): the canvas visibly rendered on every fresh load while
  // the sampler reported black — readPixels returns black on iOS
  // WKWebView while the scene renders (preserveDrawingBuffer:false),
  // so sampled pixels can never be the failure signal. The fallback
  // now fires only on REAL failures (onShaderError, webglcontextlost,
  // render throw) with the diagnosable reason kept. lib/orbWatchdog
  // stays as a tested pure module but the stage no longer consults it.

  const onNodeHoverRef = useRef(onNodeHover);
  const onPanelNodeClickRef = useRef(onPanelNodeClick);
  const onCoreOrbClickRef = useRef(onCoreOrbClick);
  const onTacticalBriefRef = useRef(onTacticalBrief);
  const onAxiomOpenPanelRef = useRef(onAxiomOpenPanel);
  const onSwapPanelRef = useRef(onSwapPanel);
  const onRendererErrorRef = useRef(onRendererError);

  useEffect(() => {
    onRendererErrorRef.current = onRendererError;
  }, [onRendererError]);

  useEffect(() => {
    const onConsoleState = (e: Event) => {
      const detail = (e as CustomEvent<{ expanded?: boolean }>).detail;
      if (detail && typeof detail.expanded === 'boolean') setConsoleExpanded(detail.expanded);
    };
    window.addEventListener('nvk-console-state', onConsoleState);
    return () => window.removeEventListener('nvk-console-state', onConsoleState);
  }, []);

  useEffect(() => {
    torusFactorRef.current = torusFactor;
    flowFactorRef.current = flowFactor;
    gridFactorRef.current = gridFactor;
    scanlineFactorRef.current = scanlineFactor;
  }, [torusFactor, flowFactor, gridFactor, scanlineFactor]);

  useEffect(() => {
    navigationInputRef.current = navigationInput || null;
  }, [navigationInput]);

  useEffect(() => {
    flightInputRef.current = flightInput || null;
  }, [flightInput]);

  useEffect(() => {
    autoRecenterRef.current = autoRecenter;
  }, [autoRecenter]);

  // S1: mirrors of the Header slider override props for the animate loop.
  const entropyOverrideRef = useRef(entropyOverride);
  const negentropyOverrideRef = useRef(negentropyOverride);

  useEffect(() => {
    entropyOverrideRef.current = entropyOverride;
  }, [entropyOverride]);

  useEffect(() => {
    negentropyOverrideRef.current = negentropyOverride;
  }, [negentropyOverride]);

  useEffect(() => {
    openNodeIdsRef.current = openNodeIds;
  }, [openNodeIds]);

  useEffect(() => {
    onNodeHoverRef.current = onNodeHover;
    onPanelNodeClickRef.current = onPanelNodeClick;
    onCoreOrbClickRef.current = onCoreOrbClick;
    onTacticalBriefRef.current = onTacticalBrief;
    onAxiomOpenPanelRef.current = onAxiomOpenPanel;
    onSwapPanelRef.current = onSwapPanel;
  }, [onNodeHover, onPanelNodeClick, onCoreOrbClick, onTacticalBrief, onAxiomOpenPanel, onSwapPanel]);

  useEffect(() => {
    nvkOrbStateRef.current = nvkOrbState;
  }, [nvkOrbState]);

  // Dec 8, 2026 core-glow fix: the orb's activity flare is driven by
  // REAL runs, not a timer. Every intent, tool start, task completion
  // and artifact creation spikes the activity the shader reads; the
  // animate loop decays it back to the idle baseline. A user just
  // looking at the OS sees a steady green glow; running work makes it
  // flare. (AGENTS.md rule 6: the orb subscribes to the event bus.)
  useEffect(() => {
    const unsub = nvkEventBus.subscribe((event) => {
      if (
        event.type === 'intent.detected' ||
        event.type === 'tool.started' ||
        event.type === 'tool.completed' ||
        event.type === 'task.completed' ||
        event.type === 'artifact.created' ||
        event.type === 'plan.created'
      ) {
        orbActivityRef.current = 1.0;
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    speedRef.current = nodeAnimationSpeed;
  }, [nodeAnimationSpeed]);

  useEffect(() => {
    panelLayoutRef.current = panelLayout;
  }, [panelLayout]);

  useEffect(() => {
    masterPanelSizeRef.current = masterPanelSize;
  }, [masterPanelSize]);

  useEffect(() => {
    nodeSpacingRef.current = nodeSpacing;
  }, [nodeSpacing]);

  useEffect(() => {
    nodeFlowRef.current = nodeFlow;
  }, [nodeFlow]);

  // N2: one shared camera clamp for every zoom path — the wheel (bounded
  // below by the OrbitControls limits) and the HUD zoom buttons (zoomBy).
  // Keeps the camera 6–40 units from its target and the polar angle inside
  // 0.15π–0.85π. The pan-target clamp is skipped while following a panel
  // or mid-tween, because those targets are set by code, not by panning.
  const clampCamera = useCallback((opts?: { clampTarget?: boolean }) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    if (opts?.clampTarget !== false && controls.target.length() > 30) {
      controls.target.setLength(30);
    }
    const offset = new THREE.Vector3().subVectors(camera.position, controls.target);
    const spherical = new THREE.Spherical().setFromVector3(offset);
    spherical.radius = THREE.MathUtils.clamp(spherical.radius, 6, 40);
    spherical.phi = THREE.MathUtils.clamp(spherical.phi, Math.PI * 0.15, Math.PI * 0.85);
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(spherical));
  }, []);

  // N8: HUD zoom buttons set a target distance; the animate loop eases the
  // camera toward it (damped) instead of gsap-tweening the camera. The
  // wheel sets the same distance through OrbitControls, so both paths
  // stop at the same limits.
  const zoomBy = useCallback((factor: number) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const dist = camera.position.distanceTo(controls.target);
    zoomTargetDistanceRef.current = THREE.MathUtils.clamp(dist * factor, 6, 40);
  }, []);

  // Focus NVK — centre the orb. Extracted (2026-11-27) so the console
  // header's Focus button can run the same routine while the HUD is
  // hidden: the stage listens for 'nvk-focus-orb' (see the effect
  // below). The HUD button below calls this too — one routine, two
  // triggers.
  const focusNvk = useCallback(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    // Retest #15 (2026-11-23): Focus NVK tweened the camera to the orb
    // but did NOT clear the follow lock, so the "Following: <panel>"
    // follow pulled the camera straight back to the panel and the orb
    // stayed out of frame. Clear the follow (like Reset Viewport does)
    // so Focus NVK actually returns the camera to the orb.
    // Retest #16 (2026-11-23): the follow lock DID clear (the pill
    // disappeared) but the camera still did not return to the orb — the
    // focused panel is a DOM overlay (PinnedPanel, z-1090) that covers
    // the centre of the screen, so no camera move can reveal the orb
    // while it is open. Focus NVK must also close the focused panel,
    // so the orb is actually visible. The panel re-opens by clicking
    // its node again.
    const focusedId = focusedNodeIdRef.current;
    focusedNodeIdRef.current = null;
    setFollowedNodeId(null);
    if (focusedId) onClosePanel(focusedId);
    // Retest #17 (2026-11-24): kill any in-flight camera tween before
    // starting this one. A stray tap tween used to outlive this 1.0s
    // tween and drag the camera back to a panel node, leaving the orb
    // far right of centre. Focus NVK now owns the camera for the full
    // tween, like focusOnPanelNode does (isTransitioningRef, cleared on
    // completion, so a user drag still takes over mid-tween).
    gsap.killTweensOf(camera.position);
    gsap.killTweensOf(controls.target);
    isTransitioningRef.current = true;
    gsap.to(camera.position, { x: 0, y: 0, z: 14, duration: 1, ease: 'power2.inOut' });
    gsap.to(controls.target, { x: 0, y: 0, z: 0, duration: 1, ease: 'power2.inOut', onUpdate: () => controls.update(), onComplete: () => { isTransitioningRef.current = false; } });
    // N7: camera only — Focus must never start the microphone.
    // Phone fix (2026-11-27): the expanded mobile console sheet covers
    // the orb at z-1095 — collapse it so Focus NVK actually reveals the
    // orb. Desktop unaffected (IS_MOBILE gate); the console is a
    // draggable panel there and must not collapse on focus.
    if (IS_MOBILE) window.dispatchEvent(new CustomEvent('nvk-collapse-console'));
  }, [onClosePanel]);

  // Focus NVK from the console header (2026-11-27): while the console
  // is expanded on phones the HUD hides, so its Focus button is
  // unreachable — the console header carries a Focus button that
  // dispatches 'nvk-focus-orb' and the stage runs the same routine
  // (same window-event pattern as 'nvk-collapse-console'). This effect
  // sits after focusNvk's definition — the deps array reads it at
  // render time, so it cannot live above the declaration.
  useEffect(() => {
    const onFocusOrb = () => focusNvk();
    window.addEventListener('nvk-focus-orb', onFocusOrb);
    return () => window.removeEventListener('nvk-focus-orb', onFocusOrb);
  }, [focusNvk]);

  const focusOnPanelNode = useCallback((nodeId: string) => {
    const currentCamera = cameraRef.current;
    const currentControls = controlsRef.current;
    const currentPanelNodesGroup = panelNodesGroupRef.current;
    if (!currentCamera || !currentControls || !currentPanelNodesGroup) return;

    const panelNode = currentPanelNodesGroup.getObjectByName(nodeId);
    if (panelNode) {
      focusedNodeIdRef.current = nodeId;
      setFollowedNodeId(nodeId);
      isTransitioningRef.current = true;

      // Retest #17 (2026-11-24): a camera tween must own the camera.
      // GSAP's default overwrite:false lets two tweens on
      // camera.position / controls.target both write every tick, and
      // the LONGER one wins the final value once the shorter ends —
      // that is how a stray tap tween dragged the camera back to a
      // panel node after Focus NVK's shorter tween finished. Kill any
      // in-flight camera tween before starting a new one.
      gsap.killTweensOf(currentCamera.position);
      gsap.killTweensOf(currentControls.target);

      const targetPos = new THREE.Vector3();
      panelNode.getWorldPosition(targetPos);

      // Deep Focus Zoom Target: 6.5 units — kept outside the OrbitControls
      // minDistance of 6 (N2) so the tween and the clamp never fight.
      const cameraOffset = new THREE.Vector3(0, 0, 6.5);
      cameraOffset.applyQuaternion(panelNode.quaternion);
      const newCameraPos = targetPos.clone().add(cameraOffset);

      gsap.to(currentCamera.position, {
          x: newCameraPos.x,
          y: newCameraPos.y,
          z: newCameraPos.z,
          duration: 1.2,
          ease: "power2.inOut"
      });

      gsap.to(currentControls.target, {
          x: targetPos.x,
          y: targetPos.y,
          z: targetPos.z,
          duration: 1.2,
          ease: "power2.inOut",
          onUpdate: () => currentControls.update(),
          onComplete: () => {
              isTransitioningRef.current = false;
          }
      });

      // Premium glowing halo flash on DOM element for visual focus recognition
      const panelObj = panelObjectsRef.current.get(nodeId);
      if (panelObj?.domElement) {
        const el = panelObj.domElement;
        gsap.killTweensOf(el);
        gsap.fromTo(el, 
          { boxShadow: '0 0 60px rgba(245, 158, 11, 1.0), 0 0 30px rgba(20, 184, 166, 0.8)' },
          { boxShadow: '0 0 0px rgba(245, 158, 11, 0), 0 0 0px rgba(20, 184, 166, 0)', duration: 1.8, ease: 'power2.out', clearProps: 'boxShadow' }
        );
      }
    }
  }, []);

  useEffect(() => {
    focusOnPanelNodeRef.current = focusOnPanelNode;
  }, [focusOnPanelNode]);

  const cleanup = useCallback((renderer?: THREE.WebGLRenderer, cssRenderer?: CSS3DRenderer, scene?: THREE.Scene, controls?: OrbitControls, resizeObserver?: ResizeObserver) => {
    console.log('CodexOrbSystem cleanup called');
    if (animationFrameIdRef.current) {
        cancelAnimationFrame(animationFrameIdRef.current);
    }
    controls?.dispose();
    resizeObserver?.disconnect();
    
    panelObjectsRef.current.clear();

    scene?.traverse(object => {
      if ('geometry' in object && (object as any).geometry) {
        ((object as any).geometry as THREE.BufferGeometry).dispose();
      }
      if ('material' in object && (object as any).material) {
        const material = (object as any).material;
        const disposeMat = (m: any) => {
          if (m.map && typeof m.map.dispose === 'function') {
            m.map.dispose();
          }
          if (typeof m.dispose === 'function') {
            m.dispose();
          }
        };
        if (Array.isArray(material)) {
          material.forEach(disposeMat);
        } else if (material) {
          disposeMat(material);
        }
      }
    });

    renderer?.dispose();
    cameraRef.current = null;
    controlsRef.current = null;
    if(mountRef.current) {
        while (mountRef.current.firstChild) {
            mountRef.current.removeChild(mountRef.current.firstChild);
        }
    }
  }, []);

  useEffect(() => {
    const group = backgroundParticlesGroupRef.current;

    // Cleanup function to remove old particles
    const cleanupParticles = () => {
      while(group.children.length > 0) {
        const child = group.children[0];
        group.remove(child);
        if (child instanceof THREE.Points) {
          child.geometry.dispose();
          (child.material as THREE.Material).dispose();
        }
      }
    };
    
    cleanupParticles();

    // Create new particles based on mode
    // #33 (Dec 8, 2026): halved from 1200 — the background field is
    // one of the live 3–10 FPS cost drivers. See services/orbPerformance.
    const particleCount = IS_MOBILE ? 400 : 600;
    const particleGeometry = new THREE.BufferGeometry();
    const particleMaterial = new THREE.PointsMaterial({ 
      color: 0x00ffb3, 
      size: 0.05, 
      blending: THREE.AdditiveBlending, 
      transparent: true, 
      opacity: 0.7 
    });

    switch (particleMode) {
      case ParticleBackgroundMode.Orbital: {
        const positions = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount; i++) {
          const theta = Math.random() * 2 * Math.PI;
          const phi = Math.acos(2 * Math.random() - 1);
          const r = 5.5 + Math.random() * 1.5;
          positions[i*3] = r * Math.sin(phi) * Math.cos(theta);
          positions[i*3+1] = r * Math.sin(phi) * Math.sin(theta);
          positions[i*3+2] = r * Math.cos(phi);
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        const orbParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(orbParticles);
        break;
      }
      case ParticleBackgroundMode.Galaxy: {
        const galaxyPositions = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount; i++) {
          const radius = Math.random() * 20;
          const angle = Math.random() * 2 * Math.PI;
          galaxyPositions[i*3] = radius * Math.cos(angle);
          galaxyPositions[i*3+1] = (Math.random() - 0.5) * 0.5; // Flat disc
          galaxyPositions[i*3+2] = radius * Math.sin(angle);
        }
        particleMaterial.size = 0.08;
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(galaxyPositions, 3));
        const galaxyParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(galaxyParticles);
        break;
      }
      case ParticleBackgroundMode.Stardust: {
        const halfWidth = 25;
        const numStardustParticles = particleCount / 2;
        const stardustPositions = new Float32Array(numStardustParticles * 3);
        for (let i = 0; i < numStardustParticles; i++) { 
          stardustPositions[i*3] = (Math.random() - 0.5) * halfWidth * 2;
          stardustPositions[i*3+1] = (Math.random() - 0.5) * 30;
          stardustPositions[i*3+2] = (Math.random() - 0.5) * 30;
        }
        particleMaterial.size = 0.1;
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(stardustPositions, 3));
        const stardustParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(stardustParticles);
        break;
      }
      case ParticleBackgroundMode.Wormhole: {
        const numWormholeParticles = particleCount * 2;
        const wormholePositions = new Float32Array(numWormholeParticles * 3);
        for (let i = 0; i < numWormholeParticles; i++) {
          const radius = 5 + Math.random() * 20;
          const angle = Math.random() * Math.PI * 2;
          wormholePositions[i*3] = radius * Math.cos(angle);
          wormholePositions[i*3+1] = radius * Math.sin(angle);
          wormholePositions[i*3+2] = (Math.random() - 0.5) * 50;
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(wormholePositions, 3));
        particleMaterial.size = 0.08;
        particleMaterial.color.set(0xaa88ff);
        const wormholeParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(wormholeParticles);
        break;
      }
      case ParticleBackgroundMode.CosmicWeb: {
        const numWebParticles = Math.floor(particleCount * 1.5);
        const webPositions = new Float32Array(numWebParticles * 3);
        const clusterCenters = [
            new THREE.Vector3(-15, 5, -10), new THREE.Vector3(10, -10, 15),
            new THREE.Vector3(5, 15, -5), new THREE.Vector3(-10, -8, 8),
            new THREE.Vector3(18, 0, 0),
        ];
        for (let i = 0; i < numWebParticles; i++) {
            let pos: THREE.Vector3;
            if (Math.random() > 0.3) { // 70% in clusters
                const center = clusterCenters[i % clusterCenters.length];
                pos = new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 5).add(center);
            } else { // 30% in filaments
                const c1 = clusterCenters[i % clusterCenters.length];
                const c2 = clusterCenters[(i + 1) % clusterCenters.length];
                pos = new THREE.Vector3().lerpVectors(c1, c2, Math.random());
                pos.add(new THREE.Vector3().randomDirection().multiplyScalar(Math.random() * 0.5));
            }
            webPositions[i*3] = pos.x;
            webPositions[i*3+1] = pos.y;
            webPositions[i*3+2] = pos.z;
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(webPositions, 3));
        particleMaterial.size = 0.1;
        particleMaterial.color.set(0x88aaff);
        const webParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(webParticles);
        break;
      }
      case ParticleBackgroundMode.NeutrinoStream: {
        const positions = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount; i++) {
          positions[i*3] = (Math.random() - 0.5) * 40;
          positions[i*3+1] = (Math.random() - 0.5) * 40;
          positions[i*3+2] = (Math.random() - 0.5) * 40;
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        particleMaterial.size = 0.03;
        particleMaterial.color.set(0xaaaaff);
        const streamParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(streamParticles);
        break;
      }
      case ParticleBackgroundMode.QuantumFoam: {
        const numFoamParticles = particleCount * 2;
        const positions = new Float32Array(numFoamParticles * 3);
        const lives = new Float32Array(numFoamParticles);
        for (let i = 0; i < numFoamParticles; i++) {
            positions[i*3] = (Math.random() - 0.5) * 20;
            positions[i*3+1] = (Math.random() - 0.5) * 20;
            positions[i*3+2] = (Math.random() - 0.5) * 20;
            lives[i] = Math.random() * 50;
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        particleGeometry.setAttribute('life', new THREE.BufferAttribute(lives, 1));
        particleMaterial.size = 0.02;
        particleMaterial.color.set(0xccddff);
        const foamParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(foamParticles);
        break;
      }
      case ParticleBackgroundMode.NebulaCloud: {
        const numNebulaParticles = particleCount * 3;
        const positions = new Float32Array(numNebulaParticles * 3);
        const colors = new Float32Array(numNebulaParticles * 3);
        const color = new THREE.Color();
        for (let i = 0; i < numNebulaParticles; i++) {
            const r = 10 + Math.random() * 5;
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            positions[i*3] = r * Math.sin(phi) * Math.cos(theta);
            positions[i*3+1] = r * Math.sin(phi) * Math.sin(theta);
            positions[i*3+2] = r * Math.cos(phi);

            color.setHSL(0.5 + Math.random() * 0.2, 0.8, 0.5 + Math.random() * 0.2);
            colors[i*3] = color.r;
            colors[i*3+1] = color.g;
            colors[i*3+2] = color.b;
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        particleGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        particleMaterial.size = 0.2;
        particleMaterial.vertexColors = true;
        particleMaterial.opacity = 0.3;
        const nebulaParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(nebulaParticles);
        break;
      }
      case ParticleBackgroundMode.SupernovaRemnant: {
        const positions = new Float32Array(particleCount * 3);
        const velocities = new Float32Array(particleCount * 3);
        const colors = new Float32Array(particleCount * 3);
        const color = new THREE.Color();
        for (let i = 0; i < particleCount; i++) {
            positions[i*3] = 0;
            positions[i*3+1] = 0;
            positions[i*3+2] = 0;
            
            const velocity = new THREE.Vector3().randomDirection().multiplyScalar(0.01 + Math.random() * 0.05);
            velocities[i*3] = velocity.x;
            velocities[i*3+1] = velocity.y;
            velocities[i*3+2] = velocity.z;

            color.setHSL(0.1 * Math.random(), 1.0, 0.6);
            colors[i*3] = color.r;
            colors[i*3+1] = color.g;
            colors[i*3+2] = color.b;
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        particleGeometry.setAttribute('velocity', new THREE.BufferAttribute(velocities, 3));
        particleGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        particleMaterial.size = 0.1;
        particleMaterial.vertexColors = true;
        const supernovaParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(supernovaParticles);
        break;
      }
      case ParticleBackgroundMode.AetherFlow: {
        const positions = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount; i++) {
          positions[i*3] = (Math.random() - 0.5) * 50;
          positions[i*3+1] = (Math.random() - 0.5) * 50;
          positions[i*3+2] = (Math.random() - 0.5) * 50;
        }
        particleGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        particleMaterial.size = 0.04;
        particleMaterial.color.set(0x5577cc);
        particleMaterial.opacity = 0.4;
        const aetherParticles = new THREE.Points(particleGeometry, particleMaterial);
        group.add(aetherParticles);
        break;
      }
      case ParticleBackgroundMode.None:
      default:
        // Already cleaned up
        break;
    }

    // Ensure all background particle systems have a color attribute for dynamic multi-spectral color changes
    group.children.forEach(child => {
      if (child instanceof THREE.Points) {
        const geom = child.geometry;
        const posAttr = geom.attributes.position;
        if (posAttr) {
          if (!geom.attributes.color) {
            const count = posAttr.count;
            const colors = new Float32Array(count * 3);
            let baseColor = new THREE.Color(0x00ffb3);
            if (child.material instanceof THREE.PointsMaterial) {
              baseColor.copy(child.material.color);
              child.material.color.setHex(0xffffff); // Set to white so vertex colors dictate exact rendering
              child.material.vertexColors = true;
            }
            for (let i = 0; i < count; i++) {
              colors[i * 3] = baseColor.r;
              colors[i * 3 + 1] = baseColor.g;
              colors[i * 3 + 2] = baseColor.b;
            }
            geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          } else {
            // If color already exists, ensure material uses white and vertexColors
            if (child.material instanceof THREE.PointsMaterial) {
              child.material.color.setHex(0xffffff);
              child.material.vertexColors = true;
            }
          }
        }
      }
    });
    
    return cleanupParticles;
  }, [particleMode]);

  useEffect(() => {
    if (!mountRef.current) return;
    const currentMount = mountRef.current;
    
    const width = currentMount.clientWidth > 0 ? currentMount.clientWidth : (window.innerWidth > 0 ? window.innerWidth : 800);
    const height = currentMount.clientHeight > 0 ? currentMount.clientHeight : (window.innerHeight > 0 ? window.innerHeight : 600);

    const scene = new THREE.Scene();
    sceneRef.current = scene;
    const camera = new THREE.PerspectiveCamera(75, width / height, 0.1, 1000);
    cameraRef.current = camera;
    camera.position.z = 25;
    
    let renderer: THREE.WebGLRenderer;
    try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
        rendererRef.current = renderer;
        // Round 9 (Dec 8, 2026, live failure #1): alpha:true alone
        // does not guarantee a transparent canvas — set the clear
        // color's alpha to 0 explicitly, so the deterministic CSS orb
        // (CssOrbGlow, rendered under the canvas) shows through
        // wherever the scene draws nothing instead of opaque black.
        renderer.setClearColor(0x000000, 0);
        // Dec 8, 2026 (live failure #1 — blown-out white disc): the
        // core shader writes HDR-ish values (lighting capped at 1.6)
        // and the composer had NO OutputPass, so those values went
        // straight to the canvas unclipped — flat white. ACES tone
        // mapping + OutputPass (below) bring the bright green back
        // into range instead of clipping it.
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;
    } catch (e) {
        console.error("CodexOrbSystem: WebGL Context Creation Failed", e);
        setRendererError(true);
        onRendererErrorRef.current?.(true);
        return;
    }

    renderer.domElement.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        console.warn('CodexOrbSystem: WebGL context lost');
        setRendererError(true);
        onRendererErrorRef.current?.(true);
    }, false);

    // Round-3 (2026-11-27): a shader compile failure is a REAL failure —
    // fall back immediately with the reason. This is now the primary
    // failure signal — pixel sampling is retired (see the refs note
    // above), so a real failure must never depend on a probe. The
    // default three.js handler only logs to the console; this one also
    // surfaces the fallback honestly. (This three version's bundled
    // types do not declare onShaderError on WebGLDebug, so the
    // assignment goes through the runtime shape.)
    (renderer.debug as unknown as { onShaderError?: (gl: WebGLRenderingContext, program: WebGLProgram, glVertexShader: WebGLShader, glFragmentShader: WebGLShader) => void }).onShaderError = (glCtx, _program, glVertexShader, glFragmentShader) => {
        const vertexLog = glCtx.getShaderInfoLog(glVertexShader) || '';
        const fragmentLog = glCtx.getShaderInfoLog(glFragmentShader) || '';
        const reason = `Shader compile error${vertexLog || fragmentLog ? `: ${(vertexLog + ' ' + fragmentLog).trim().slice(0, 200)}` : ''}`;
        console.error('[NVK Orb] ' + reason);
        setBlackFallbackReason(reason);
        setBlackFallback(true);
    };

    // Round 8 (Dec 8, 2026, live failure #1 — immersive ran 16 FPS
    // while Split ran 60): the fullscreen UnrealBloom pass scales
    // with the square of the pixel ratio, and a phone at DPR 2–3
    // renders 4–9x the pixels of the quality budget. The guard only
    // steps down under 15 FPS, so 16 FPS stayed "full" forever.
    // Cap the initial ratio at 1.25 — the bloom still glows, the
    // pixel bill drops by more than half on retina phones.
    const targetPixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
    renderer.setPixelRatio(targetPixelRatio);
    renderer.setSize(width, height);
    currentMount.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';

    const cssRenderer = new CSS3DRenderer();
    cssRenderer.setSize(width, height);
    cssRenderer.domElement.style.position = 'absolute';
    cssRenderer.domElement.style.top = '0';
    cssRenderer.domElement.className = 'css3d-renderer';
    cssRenderer.domElement.style.pointerEvents = 'none'; // IMPORTANT: let touches pass through to WebGL canvas
    currentMount.appendChild(cssRenderer.domElement);

    let composer: EffectComposer | null = null;
    try {
        // Round 10 (Dec 8, 2026, live failure #1 — immersive orb never
        // rendered): the composer is built through createImmersiveComposer
        // (services/orbComposer.ts), which passes an explicit
        // UnsignedByteType render target. The bare `new
        // EffectComposer(renderer)` defaulted to a HalfFloatType target
        // whose sampled texture renders opaque black in this browser —
        // the whole of the round-9 immersive failure, proven in situ.
        // Pass chain and bloom params are unchanged from the shipped
        // component; only the target type changed.
        const built = createImmersiveComposer(renderer, scene, camera, width, height);
        bloomPassRef.current = built.bloomPass;
        composer = built.composer;
        composerRef.current = composer;
    } catch (e) {
        console.warn("CodexOrbSystem: EffectComposer initialization warning, falling back to direct render", e);
        composer = null;
    }
    
    // Bind to renderer.domElement so we receive events
    const controls = new OrbitControls(camera, renderer.domElement);
    controlsRef.current = controls;
    controls.enableDamping = true;
    controls.dampingFactor = 0.2;
    controls.rotateSpeed = 0.5;
    controls.panSpeed = 0.5;
    controls.screenSpacePanning = true;
    // N2: bounded orbit — the wheel can no longer pass through the orb or
    // lose it. Pan is clamped to a radius around the origin by clampCamera().
    controls.minDistance = 6;
    controls.maxDistance = 40;
    controls.minPolarAngle = Math.PI * 0.15;
    controls.maxPolarAngle = Math.PI * 0.85;
    
    let lastInteractionTime = Date.now();
    controls.addEventListener('change', () => {
      lastInteractionTime = Date.now();
    });

    // N3: any pointer/keyboard activity anywhere in the stage resets the
    // auto-recenter idle timer — reading or typing in a panel counts.
    const markStageInteraction = () => { lastInteractionTime = Date.now(); };
    window.addEventListener('pointermove', markStageInteraction, { passive: true });
    window.addEventListener('pointerdown', markStageInteraction, { passive: true });
    window.addEventListener('keydown', markStageInteraction);
    
    controls.addEventListener('start', () => {
      // N4: user input takes over immediately — cancel any pending damped
      // HUD zoom and any in-flight focus tween. Follow state is NOT dropped
      // here; it releases via the "Following" chip, Recenter, or orb tap.
      zoomTargetDistanceRef.current = null;
      if (isTransitioningRef.current) {
        gsap.killTweensOf(camera.position);
        gsap.killTweensOf(controls.target);
        isTransitioningRef.current = false;
      }
      lastInteractionTime = Date.now();
    });
    
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2(-10, -10);
    let mouseActive = false;
    const mouse3D = new THREE.Vector3(-1000, -1000, -1000);
    const clickWave3D = {
      position: new THREE.Vector3(-1000, -1000, -1000),
      radius: 0,
      active: false,
      force: 0,
    };

    const triggerClickWave = (clientX: number, clientY: number) => {
        if (!currentMount) return;
        const rect = currentMount.getBoundingClientRect();
        const mouse2D = new THREE.Vector2(
            ((clientX - rect.left) / rect.width) * 2 - 1,
            -((clientY - rect.top) / rect.height) * 2 + 1
        );
        raycaster.setFromCamera(mouse2D, camera);
        const tempPos = new THREE.Vector3();
        const planeNormal = new THREE.Vector3();
        camera.getWorldDirection(planeNormal).negate();
        const plane = new THREE.Plane(planeNormal, 0);
        if (raycaster.ray.intersectPlane(plane, tempPos)) {
            clickWave3D.position.copy(tempPos);
            clickWave3D.radius = 0.1;
            clickWave3D.active = true;
            clickWave3D.force = 3.5;
        }
    };

    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let lastTapTime = 0;

    const updateMousePosFromCoords = (clientX: number, clientY: number) => {
        if (!currentMount) return;
        const rect = currentMount.getBoundingClientRect();
        const width = rect.width > 0 ? rect.width : window.innerWidth;
        const height = rect.height > 0 ? rect.height : window.innerHeight;
        const left = rect.left || 0;
        const top = rect.top || 0;
        mouse.x = ((clientX - left) / width) * 2 - 1;
        mouse.y = -((clientY - top) / height) * 2 + 1;
        mouseActive = true;
    };

    const handleMouseMove = (event: MouseEvent) => {
        updateMousePosFromCoords(event.clientX, event.clientY);
    };

    const handleMouseLeave = () => {
        mouse.x = -10;
        mouse.y = -10;
        mouseActive = false;
    };

    // Retest #18 (2026-11-24): the ret17 canvas-only gate
    // (`event.target === renderer.domElement`) is TOO strict, and it
    // broke orb taps. The orb sits at the centre of the viewport —
    // exactly where DOM overlays live: an open panel's CSS3D div
    // (850x750px, pointerEvents auto — and CSS3D has no depth
    // occlusion against the WebGL canvas, so a panel behind the orb
    // still covers it on screen), a closed panel's orphaned div, the
    // chat console's drag region. A tap on the orb whose topmost
    // element was one of those was silently dropped, so orb taps
    // stopped toggling voice while node taps (away from the overlays)
    // kept working. The pre-ret17 behaviour raycast every window
    // pointerup and never had this failure.
    //
    // A stage tap is therefore decided by target SEMANTICS, not target
    // identity. A press is a UI press when it lands on (or inside) an
    // interactive control, or outside the stage container (the HUD
    // column, Following pill, chat console, PinnedPanels, header and
    // dock are all siblings of the mount, not children). Anything else
    // inside the stage container — the canvas itself, the CSS3D
    // overlay, a panel div's non-interactive area, a stale overlay
    // element — is a 3D tap, and the raycast decides orb vs node vs
    // nothing. HUD-button clicks (the ret17 bug) are still excluded:
    // buttons are controls.
    const isStageTap = (event: { target: EventTarget | null }): boolean => {
        const target = event.target;
        if (!(target instanceof Element)) return false;
        if (target === renderer.domElement) return true;
        if (target.closest('button, input, textarea, select, a[href], [role="button"], [contenteditable="true"]')) return false;
        return !!currentMount && currentMount.contains(target);
    };

    const handlePointerDown = (event: PointerEvent) => {
        // Retest #17 (2026-11-24): a click on a HUD button (Focus NVK,
        // zoom, Reset) ALSO fired this window-level handler, because
        // React's stopPropagation on the button's `click` does not stop
        // the native pointerdown/pointerup, and pointerup fires BEFORE
        // click. The tap raycast from the button's screen position
        // (bottom-right corner) hit a panel node and started
        // focusOnPanelNode's 1.2s camera tween; Focus NVK's 1.0s tween
        // then ran without killing it, and the tap tween ran unopposed
        // for its last 0.2s, dragging the camera back to the panel node
        // — the orb ended far right of centre. A press that starts on a
        // DOM control is a UI press, not a 3D tap: only a press inside
        // the stage container, and never on a control, may start a tap
        // / click wave (isStageTap above).
        // Retest #18: the gate is the stage-tap predicate above, not a
        // bare canvas-identity check — a tap on the orb that lands on
        // an overlaying panel div must still raycast.
        if (!isStageTap(event)) return;
        touchStartX = event.clientX;
        touchStartY = event.clientY;
        touchStartTime = Date.now();
        updateMousePosFromCoords(event.clientX, event.clientY);
        triggerClickWave(event.clientX, event.clientY);
    };

    const handlePointerUp = (event: PointerEvent) => {
        // Retest #17: same stage-tap gate as handlePointerDown — a
        // pointerup on a HUD button must not raycast a 3D tap.
        // Retest #18: the gate is the isStageTap predicate, not a bare
        // canvas-identity check (see above).
        if (!isStageTap(event)) return;
        const dx = Math.abs(event.clientX - touchStartX);
        const dy = Math.abs(event.clientY - touchStartY);
        const dt = Date.now() - touchStartTime;
        if (dx < 20 && dy < 20 && dt < 600) {
            handleTapOrClick(event.clientX, event.clientY);
        }
    };

    const handleTouchStart = (event: TouchEvent) => {
        // Retest #17: stage-tap gate, same as the pointer handlers —
        // a touch that starts on a DOM control is a UI touch, not a 3D tap.
        // Retest #18: isStageTap predicate, not a bare canvas check.
        if (!isStageTap(event)) return;
        if (event.touches.length > 0) {
            const touch = event.touches[0];
            touchStartX = touch.clientX;
            touchStartY = touch.clientY;
            touchStartTime = Date.now();
            updateMousePosFromCoords(touch.clientX, touch.clientY);
            triggerClickWave(touch.clientX, touch.clientY);
        }
    };

    const handleTouchMove = (event: TouchEvent) => {
        if (event.touches.length > 0) {
            updateMousePosFromCoords(event.touches[0].clientX, event.touches[0].clientY);
        }
    };

    const handleTouchEnd = (event: TouchEvent) => {
        mouseActive = false;
        // Retest #17: stage-tap gate, same as the pointer handlers —
        // a touch that ends on a DOM control must not raycast a 3D tap.
        // Retest #18: isStageTap predicate, not a bare canvas check.
        if (!isStageTap(event)) return;
        if (event.changedTouches.length > 0) {
            const touch = event.changedTouches[0];
            const dx = Math.abs(touch.clientX - touchStartX);
            const dy = Math.abs(touch.clientY - touchStartY);
            const dt = Date.now() - touchStartTime;
            if (dx < 20 && dy < 20 && dt < 600) {
                handleTapOrClick(touch.clientX, touch.clientY);
            }
        }
    };

    // Default Orb Mode objects
    const orbGeometry = new THREE.IcosahedronGeometry(5, 15);
    const orbMaterial = new THREE.ShaderMaterial({ 
      vertexShader, 
      fragmentShader, 
      uniforms: { 
        uColor: { value: new THREE.Color(0x00ff47) }, 
        uTime: { value: 0 }, 
        uEntropy: { value: 0 },
        uMouse: { value: new THREE.Vector3(-1000, -1000, -1000) },
        uClickPos: { value: new THREE.Vector3(-1000, -1000, -1000) },
        uClickRadius: { value: 0 },
        uClickForce: { value: 0 },
        uTorusFactor: { value: torusFactorRef.current },
        uFlowFactor: { value: flowFactorRef.current },
        uGridFactor: { value: gridFactorRef.current },
        uScanlineFactor: { value: scanlineFactorRef.current },
        uHover: { value: 0.0 },
        uActivity: { value: 0.12 }
      }, 
      blending: THREE.AdditiveBlending, 
      transparent: true 
    });
    const orb = new THREE.Mesh(orbGeometry, orbMaterial);
    orb.name = 'core_orb';
    defaultOrbObjectsRef.current.add(orb);
    
    scene.add(defaultOrbObjectsRef.current);
    scene.add(modeObjectsRef.current);
    scene.add(backgroundParticlesGroupRef.current);

    axiomNodesGroupRef.current = new THREE.Group();
    panelNodesGroupRef.current.clear(); 

    // Set initial scale based on axiomsRevealed
    const initialScale = axiomsRevealed ? 1 : 0;
    axiomNodesGroupRef.current.scale.set(initialScale, initialScale, initialScale);
    panelNodesGroupRef.current.scale.set(initialScale, initialScale, initialScale);

    AXIOM_NODES_DATA.forEach((data, i) => {
      const nodeGeometry = new THREE.SphereGeometry(0.8, 16, 16);
      const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0x00ffb3, wireframe: true });
      const node = new THREE.Mesh(nodeGeometry, nodeMaterial);
      node.userData = { ...data, type: 'axiom' };
      axiomNodesGroupRef.current?.add(node);
    });
    
    clusterNodes.forEach((nodeData) => {
      const panelDef = panels.find(p => p.id === nodeData.panelId);
      const nodeGeometry = new THREE.OctahedronGeometry(1.5, 0);
      const nodeMaterial = new THREE.MeshBasicMaterial({ color: 0xffa500, wireframe: true, transparent: true, opacity: 0.6 });
      const node = new THREE.Mesh(nodeGeometry, nodeMaterial);
      node.userData = { 
        ...panelDef, 
        id: nodeData.id,
        panelId: nodeData.panelId,
        name: nodeData.label || panelDef?.name || nodeData.panelId,
        axiom: panelDef?.name || nodeData.panelId, 
        role: panelDef?.description || 'Custom Node', 
        type: 'panel' 
      };
      node.name = nodeData.id;

      // Add Glyph Label/Icon Sprite
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = 'rgba(0, 255, 179, 0.1)';
        ctx.fillRect(0, 0, 256, 128);
        ctx.strokeStyle = '#00ffb3';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, 256, 128);
        
        ctx.fillStyle = '#00ffb3';
        ctx.font = 'bold 32px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(nodeData.label || panelDef?.name || 'NODE', 128, 60);
        
        ctx.font = '16px monospace';
        ctx.fillStyle = '#ffa500';
        ctx.fillText(panelDef?.category || 'SYSTEM', 128, 90);
      }
      const tex = new THREE.CanvasTexture(canvas);
      const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.8 });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.y = 1.5;
      sprite.scale.set(4, 2, 1);
      node.add(sprite);

      panelNodesGroupRef.current.add(node);
    });

    scene.add(axiomNodesGroupRef.current);
    scene.add(panelNodesGroupRef.current);
    scene.add(subAgentsGroupRef.current);
    scene.add(thoughtsGroupRef.current);

    const handleTapOrClick = (clientX: number, clientY: number) => {
        const now = Date.now();
        if (now - lastTapTime < 250) return; // Prevent double trigger
        lastTapTime = now;

        if (!currentMount || !cameraRef.current) return;
        updateMousePosFromCoords(clientX, clientY);

        const clickRaycaster = new THREE.Raycaster();
        clickRaycaster.setFromCamera(mouse, cameraRef.current);

        const allNodes = [...(axiomNodesGroupRef.current?.children || []), ...panelNodesGroupRef.current.children];
        const coreOrb = defaultOrbObjectsRef.current.getObjectByName('core_orb') || modeObjectsRef.current.getObjectByName('core_orb');
        
        const interactables = coreOrb ? [...allNodes, coreOrb] : allNodes;
        if (modeObjectsRef.current) {
            interactables.push(...modeObjectsRef.current.children);
        }

        const intersects = clickRaycaster.intersectObjects(interactables, true);
        let hitTarget: THREE.Object3D | null = null;

        if (intersects.length > 0) {
            let obj: THREE.Object3D | null = intersects[0].object;
            while (obj && obj !== scene) {
                if (obj.name === 'core_orb' || obj.userData?.type === 'panel' || obj.userData?.type === 'axiom') {
                    hitTarget = obj;
                    break;
                }
                obj = obj.parent;
            }
            if (!hitTarget) hitTarget = intersects[0].object;
        }

        let isCoreOrb = false;
        let targetObj = hitTarget || intersectedRef.current || hoveredCoreRef.current;

        if (targetObj) {
            let curr: THREE.Object3D | null = targetObj;
            while (curr) {
                if (curr.name === 'core_orb') {
                    isCoreOrb = true;
                    break;
                }
                curr = curr.parent;
            }
        }

        // Axiom hit tolerance: the nodes are small (r=0.8) and orbit at
        // ~1.5 units/s, so a tap aimed from a ~1s-old screenshot can miss
        // the mesh by two node diameters. If the ray passes close to an
        // axiom node's current world position, treat it as a tap on that
        // node. Never steals a direct panel hit or a core-orb tap.
        if (!isCoreOrb && (!targetObj || (targetObj.userData?.type !== 'axiom' && targetObj.userData?.type !== 'panel'))) {
            const ray = clickRaycaster.ray;
            const tmp = new THREE.Vector3();
            let bestNode: THREE.Object3D | null = null;
            let bestDist = AXIOM_TAP_TOLERANCE_UNITS;
            axiomNodesGroupRef.current?.children.forEach((child) => {
                child.getWorldPosition(tmp);
                const d = ray.distanceToPoint(tmp);
                if (d < bestDist) {
                    bestDist = d;
                    bestNode = child;
                }
            });
            if (bestNode) targetObj = bestNode;
        }

        // Touch target proximity fallback: if ray passes within 6.5 units of origin (0,0,0) and no specific panel node was hit
        // N10: never steal an axiom tap — axiom nodes are handled by their own branch below.
        if (!isCoreOrb && targetObj?.userData?.type !== 'axiom' && (!targetObj || targetObj.userData?.type !== 'panel')) {
            const ray = clickRaycaster.ray;
            const closestPointOnRay = new THREE.Vector3();
            ray.closestPointToPoint(new THREE.Vector3(0, 0, 0), closestPointOnRay);
            if (closestPointOnRay.distanceTo(new THREE.Vector3(0, 0, 0)) < 6.5) {
                isCoreOrb = true;
            }
        }

        if (isCoreOrb) {
            CyberSynth.playClick();
            CyberSynth.playWarp();
            playHaptic([40, 25, 40]);

            focusedNodeIdRef.current = null;
            setFollowedNodeId(null);
            isTransitioningRef.current = false;

            // Instant spring impulse (deterministic tap feedback — N11)
            clickScaleImpulseRef.current = 0.55;
            clickWobbleVelRef.current = 0.9;
            triggerClickWave(clientX, clientY);

            // N11: deterministic tap feedback only — the spring impulse and
            // click wave fired above, plus the LISTENING color/entropy shift
            // driven by nvkOrbState when voice actually starts. No random spin.

            onCoreOrbClickRef.current();

            // R10-1: a core-orb tap toggles voice ONLY — the camera stays
            // put. The tween that used to fly the camera to (0, 0, 14)
            // here zoomed the ring from ~320px to ~700px and pushed the
            // nodes out of frame on every tap (retest #10), even though
            // voice toggled and no panel opened. The explicit camera
            // return lives on the "Focus NVK" HUD button, not on the tap.
        } else if (targetObj && targetObj.userData?.type === 'axiom') {
            // Axiom taps open their mapped real panel — the same path the
            // dock uses (handleAppClick), so the tap creates the node +
            // pinned instance. The Tactical Brief is NOT fired here: it
            // needs a model and posts into a closed echo feed, so it was
            // invisible in the default no-model state.
            const panelId = resolveAxiomPanelId(targetObj.userData.label as string);
            if (panelId && onAxiomOpenPanelRef.current) {
                CyberSynth.playClick();
                playHaptic(25);
                triggerClickWave(clientX, clientY);
                onAxiomOpenPanelRef.current(panelId);
            }
        } else if (targetObj && targetObj.userData?.type === 'panel') {
            CyberSynth.playClick();
            playHaptic(25);
            const nodeId = targetObj.userData.id;
            // N12: a tap on an already-open node focuses it instead of
            // toggle-closing it while the camera still flies to it. The
            // toggle stays in handlePanelNodeClick for its other callers
            // (panel list / close affordances); only the 3D tap path is
            // focus-only for open nodes.
            if (!openNodeIdsRef.current.includes(nodeId)) {
                onPanelNodeClickRef.current(nodeId);
            }
            focusOnPanelNodeRef.current(nodeId);
        }
    };

    // N12: single tap entry point. handleTapOrClick used to have THREE
    // callers — pointerup, touchend, and a window 'click' listener. On a
    // touch-emulated tap the browser synthesises a mouse click ~300 ms
    // after touchend, past the 250 ms debounce inside handleTapOrClick,
    // so one physical tap classified TWICE (first run: core = voice ON,
    // second run: panel = Nexus Browser opens). The window click listener
    // is dropped: pointerup already fires for mouse, and pointerup +
    // touchend (both inside the debounce window) cover touch. Do NOT
    // re-add a window 'click' tap path without re-centralising the
    // debounce around it.
    
    // Updated handleResize to check for dimensions and maintain high DPI resolution
    const handleResize = () => {
        if (!currentMount) return;
        const w = currentMount.clientWidth > 0 ? currentMount.clientWidth : (window.innerWidth > 0 ? window.innerWidth : 800);
        const h = currentMount.clientHeight > 0 ? currentMount.clientHeight : (window.innerHeight > 0 ? window.innerHeight : 600);

        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        const pr = Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(pr);
        renderer.setSize(w, h);
        cssRenderer.setSize(w, h);
        if (composer) {
            composer.setSize(w, h);
        }
    };
    
    // Use ResizeObserver for robust size detection
    const resizeObserver = new ResizeObserver(() => {
      handleResize();
    });
    resizeObserver.observe(currentMount);
    requestAnimationFrame(() => handleResize());

    window.addEventListener('mousemove', handleMouseMove);
    // We can still listen to window resize for good measure, but ResizeObserver handles the container
    window.addEventListener('resize', handleResize); 
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true });
    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchend', handleTouchEnd, { passive: true });
    window.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    window.addEventListener('mouseleave', handleMouseLeave);

    const clock = new THREE.Clock();
    
    // Recenter logic
    if (recenterTrigger > 0) {
        gsap.to(camera.position, {
            x: 0,
            y: 0,
            z: 25,
            duration: 1.5,
            ease: "expo.inOut"
        });
        gsap.to(controls.target, {
            x: 0,
            y: 0,
            z: 0,
            duration: 1.5,
            ease: "expo.inOut",
            onUpdate: () => controls.update()
        });
    }
    // Round 9 (Dec 8, 2026, live failure #1): after a reload the orb
    // was not in the camera view (empty black space). The camera is
    // constructed at z=25 with a (0,0,0) target, but nothing ever
    // asserted that framing after mount — any post-init camera move
    // (follow tween, controls settle) could leave the orb off-screen
    // with no path back. Frame it explicitly on mount: orb centred,
    // camera at (0,0,25), controls target at the origin, update now.
    camera.position.set(0, 0, 25);
    controls.target.set(0, 0, 0);
    controls.update();

    // Helper to restore base points configurations
    const restorePointsBase = (points: THREE.Points) => {
      const positions = points.geometry.attributes.position;
      if (!positions || !points.userData.physicsInited) return;
      const count = positions.count;
      const posArr = positions.array as Float32Array;
      const offsets = points.userData.physicsOffsets;
      if (!offsets) return;
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        posArr[i3] -= offsets[i3];
        posArr[i3 + 1] -= offsets[i3 + 1];
        posArr[i3 + 2] -= offsets[i3 + 2];
      }
    };

    const tempParentPos = new THREE.Vector3();
    const tempChildPos = new THREE.Vector3();

    let cumulativeTime = 0;
    // Pixel sampling RETIRED (2026-11-27, phone retest 14:00–14:06 PT):
    // probeCanvasBlack used to read the just-rendered frame with
    // gl.readPixels and fall back on sustained black. The phone retest
    // proved the sampler wrong, not the scene: the lattice visibly
    // rendered on every fresh load (animated wireframe, drifting
    // camera) while the sampler reported black, and RETRY — which only
    // hid the fallback overlay — brought the live scene back. On iOS
    // WKWebView readPixels returns black while the scene renders
    // (preserveDrawingBuffer:false), so no pixel verdict can ever be
    // the failure signal. The fallback now fires only on real failures
    // (onShaderError, webglcontextlost, render throw). The orb shader
    // is NOT rewritten — no shader error evidence exists.
    const animate = () => {
        animationFrameIdRef.current = requestAnimationFrame(animate);
        (window as any).frameCount = ((window as any).frameCount || 0) + 1;
        const rawDelta = clock.getDelta();

        // Dec 8, 2026 (live failure #1): immersive FPS was never
        // reported, so the orb guard had no signal on mobile and
        // System Monitor showed a stale split reading. 30-frame
        // windows, same cadence as the Split PerformanceScaler.
        // A stalled window (>3s — tab backgrounded, first paint)
        // is skipped, not reported as 0 FPS: a stall is not a frame
        // rate, and the wild 9/60/6/8/0/7 swings the live test saw
        // were partly stall windows feeding the guard raw.
        fpsFramesRef.current += 1;
        if (fpsFramesRef.current >= 30) {
            const nowMs = performance.now();
            const elapsed = nowMs - fpsWindowStartRef.current;
            if (elapsed > 0 && elapsed <= 3000) {
                reportOrbFps(Math.min(120, Math.max(0, Math.round((30 * 1000) / elapsed))));
            }
            fpsFramesRef.current = 0;
            fpsWindowStartRef.current = nowMs;
        }

        // If tab was backgrounded or frame rate spiked (> 0.2s pause), clamp delta to prevent layout jumps and preserve animation loop
        const delta = Math.min(rawDelta, 0.1);

        // Target: 60 FPS standard (delta = ~0.0166s -> dtSim = 1.0)
        const dtSim = delta * 60;
        
        // Smoothly lerp speed multiplier for focus mode (slow layout animation to a near-halt for legibility)
        const targetMultiplier = focusedNodeIdRef.current ? 0.04 : 1.0;
        focusSpeedMultiplierRef.current += (targetMultiplier - focusSpeedMultiplierRef.current) * 0.08 * dtSim;
        
        cumulativeTime += delta * (speedRef.current || 0.5);
        const elapsedTime = cumulativeTime;

        // Round-3 phone fix (2026-11-27): the decorative orbit rings
        // (axiom 15, sub-agent 10) sit half off-screen on a narrow
        // phone viewport — the horizontal half-FOV at aspect ~0.46
        // only spans ~9 units at the orb plane. Scale the rings to
        // fit; the orb itself is untouched.
        const orbitScale = IS_MOBILE ? MOBILE_ORBIT_SCALE : 1;

        try {
            // Restore Points base before existing animations modify them
            const restorePoints = (obj: THREE.Object3D) => {
                if (obj instanceof THREE.Points) {
                    restorePointsBase(obj);
                }
                obj.children.forEach(restorePoints);
            };
            restorePoints(modeObjectsRef.current);

            // --- Entropy Heart Visuals ---
            // S1: Header slider overrides (0–10 scale, normalized to the
            // orb's internal 0–1 range). An explicit entropy target replaces
            // the internal entropy; otherwise a negentropy target sets the
            // orb's order level — the complement of the entropy the shaders
            // consume (the orb has no separate negentropy channel, so
            // negentropy biases the same uEntropy input inversely);
            // otherwise the internal value stands, exactly as before.
            const entropyOverrideValue = entropyOverrideRef.current;
            const negentropyOverrideValue = negentropyOverrideRef.current;
            const entropyValue = entropyOverrideValue != null
              ? THREE.MathUtils.clamp(entropyOverrideValue / 10, 0, 1)
              : negentropyOverrideValue != null
                ? THREE.MathUtils.clamp(1 - negentropyOverrideValue / 10, 0, 1)
                : systemState.entropy;
            const pulseSpeed = 1 + entropyValue * 3;
            const pulseIntensity = 0.5 + entropyValue * 0.5;
            const currentSpeed = speedRef.current || 0.5;
            
            // Default orb animations reacting to entropy
            const rotationSpeed = 0.001 + entropyValue * 0.005;
            orb.rotation.y += rotationSpeed * currentSpeed * dtSim;
            // Smooth hover scale interpolation
            const isCoreCurrentlyHovered = hoveredCoreRef.current !== null;
            const targetHover = isCoreCurrentlyHovered ? 1.0 : 0.0;
            const targetHoverScale = isCoreCurrentlyHovered ? 1.25 : 1.0;
            hoverScaleRef.current += (targetHoverScale - hoverScaleRef.current) * Math.min(0.2 * dtSim, 1.0);

            // Spring physics simulation for click impulse
            if (clickScaleImpulseRef.current > 0.001 || Math.abs(clickWobbleVelRef.current) > 0.001) {
                const kSpring = 0.22;
                const damping = 0.82;
                const force = -clickScaleImpulseRef.current * kSpring;
                clickWobbleVelRef.current = (clickWobbleVelRef.current + force * dtSim) * Math.pow(damping, dtSim);
                clickScaleImpulseRef.current += clickWobbleVelRef.current * dtSim;
                if (clickScaleImpulseRef.current < 0) {
                    clickScaleImpulseRef.current = 0;
                    clickWobbleVelRef.current = 0;
                }
            } else {
                clickScaleImpulseRef.current = 0;
                clickWobbleVelRef.current = 0;
            }

            if (orb.material instanceof THREE.ShaderMaterial) {
              const currentNvkState = nvkOrbStateRef.current;
              // Dec 8, 2026: the idle orb is sovereign green, not cyan.
              // The core is NVK green; other states keep their meaning
              // (THINKING purple, LISTENING blue, ERROR red).
              //
              // Round 10 (Dec 8, 2026, live failure #1 — the immersive
              // core NEVER rendered, black in every live test): these
              // targets used to be THREE.Vector3, but uColor is a
              // THREE.Color and Color.lerp() reads .r/.g/.b off its
              // argument — a Vector3 has none, so the lerp wrote
              // (NaN, NaN, NaN) into uColor on the FIRST animation
              // frame and the core rendered black forever (NaN never
              // recovers through a later lerp). Proven in situ: the
              // running app's uColor serialised as
              // {r:null,g:null,b:null} and the core alone
              // direct-rendered (0,0,0) with alpha 0.13. The targets
              // are Colors now, so the lerp is real; and the guard
              // below resets a non-finite color to idle green, so one
              // bad frame can never brick the orb again.
              let targetColor = new THREE.Color(0.03, 1.0, 0.28); // idle: sovereign green
              let stateEntropyBoost = 0;

              if (currentNvkState === 'LISTENING') {
                targetColor = new THREE.Color(0.1, 0.65, 1.0);
              } else if (currentNvkState === 'THINKING') {
                targetColor = new THREE.Color(0.75, 0.2, 1.0);
                stateEntropyBoost = 0.4;
              } else if (currentNvkState === 'ACTING') {
                targetColor = new THREE.Color(0.0, 1.0, 0.55);
                stateEntropyBoost = 0.25;
              } else if (currentNvkState === 'DISCOVERY') {
                targetColor = new THREE.Color(1.0, 0.75, 0.1);
              } else if (currentNvkState === 'ERROR') {
                targetColor = new THREE.Color(1.0, 0.2, 0.25);
                stateEntropyBoost = 0.6;
              } else if (currentNvkState === 'WAITING') {
                // Slice 3: blocked on the user (confirmation pending) —
                // amber, distinct from THINKING purple and ERROR red.
                targetColor = new THREE.Color(1.0, 0.62, 0.1);
              } else if (currentNvkState === 'COMPLETE') {
                // Slice 3: a run finished successfully — green, transient
                // (App settles COMPLETE → IDLE after ~2s).
                targetColor = new THREE.Color(0.1, 1.0, 0.4);
              }

              if (orb.material.uniforms.uColor) {
                orb.material.uniforms.uColor.value.lerp(targetColor, 0.1 * dtSim);
                // Round 10: a non-finite color bricks the core black
                // with no recovery (see the targetColor note above).
                // Reset to idle green instead of rendering NaN.
                const c = orb.material.uniforms.uColor.value;
                if (!Number.isFinite(c.r) || !Number.isFinite(c.g) || !Number.isFinite(c.b)) {
                  c.setRGB(0.03, 1.0, 0.28);
                }
              }

              orb.material.uniforms.uTime.value = elapsedTime * pulseSpeed * (currentNvkState === 'THINKING' ? 2.2 : 1.0);
              orb.material.uniforms.uEntropy.value = Math.min(1.0, entropyValue + stateEntropyBoost);
              orb.material.uniforms.uMouse.value.copy(mouse3D);
              orb.material.uniforms.uClickPos.value.copy(clickWave3D.position);
              orb.material.uniforms.uClickRadius.value = clickWave3D.radius;
              orb.material.uniforms.uClickForce.value = clickWave3D.force;
              orb.material.uniforms.uTorusFactor.value = torusFactorRef.current;
              orb.material.uniforms.uFlowFactor.value = flowFactorRef.current;
              orb.material.uniforms.uGridFactor.value = gridFactorRef.current;
              orb.material.uniforms.uScanlineFactor.value = scanlineFactorRef.current;
              if (orb.material.uniforms.uHover) {
                orb.material.uniforms.uHover.value += (targetHover - orb.material.uniforms.uHover.value) * 0.2 * dtSim;
              }
              // Activity flare: decay toward the 0.12 idle baseline and
              // hand the live value to the shader. Spikes come from the
              // event-bus subscription below (real runs only).
              orbActivityRef.current += (0.12 - orbActivityRef.current) * Math.min(0.03 * dtSim, 1);
              if (orb.material.uniforms.uActivity) {
                orb.material.uniforms.uActivity.value = orbActivityRef.current;
              }
            }
            
            // N12: liveVolume deleted — its only source was a constant 0, so
            // the volume-driven pulse/rotation was dead. The orb still reacts
            // to real voice activity via nvkOrbState (LISTENING color/entropy).
            let basePulseScale = 1 + Math.sin(elapsedTime * pulseSpeed * 2) * 0.05 * pulseIntensity;

            const finalCoreScale = (basePulseScale + clickScaleImpulseRef.current) * hoverScaleRef.current;
            orb.scale.setScalar(finalCoreScale);
            if (modeObjectsRef.current) {
               modeObjectsRef.current.scale.setScalar(finalCoreScale);
            }
        
        // --- Particle Background Animations ---
        const backgroundGroup = backgroundParticlesGroupRef.current;
        switch (particleMode) {
          case ParticleBackgroundMode.Orbital:
            if (backgroundGroup.children.length > 0) {
              backgroundGroup.children[0].rotation.y += (rotationSpeed * 1.5) * speedRef.current * dtSim;
              const mat = (backgroundGroup.children[0] as THREE.Points).material as THREE.PointsMaterial;
              mat.opacity = 0.5 + entropyValue * 0.4;
              mat.size = 0.05 + entropyValue * 0.05;
            }
            break;
          case ParticleBackgroundMode.Galaxy:
            backgroundGroup.rotation.y += 0.0005 * (1 + entropyValue) * speedRef.current * dtSim;
            break;
          case ParticleBackgroundMode.Stardust: {
            const stardust = backgroundGroup.children[0] as THREE.Points;
            if (stardust) {
              const positions = stardust.geometry.attributes.position;
              const halfWidth = 25; // Define bounds for wrapping
              for (let i = 0; i < positions.count; i++) {
                let x = positions.getX(i);
                x -= (0.01 + entropyValue * 0.02) * speedRef.current * dtSim;
                if (x < -halfWidth) {
                  x = halfWidth;
                }
                positions.setX(i, x);
              }
              positions.needsUpdate = true;
            }
            break;
          }
          case ParticleBackgroundMode.Wormhole: {
            const wormhole = backgroundGroup.children[0] as THREE.Points;
            if (wormhole) {
              const positions = wormhole.geometry.attributes.position;
              for (let i=0; i < positions.count; i++) {
                let z = positions.getZ(i);
                z -= (0.1 + entropyValue * 0.2) * speedRef.current * dtSim;
                if (z < -25) {
                    z = 25;
                }
                positions.setZ(i, z);
              }
              positions.needsUpdate = true;
              wormhole.rotation.z += 0.001 * speedRef.current * dtSim;
            }
            break;
          }
          case ParticleBackgroundMode.CosmicWeb:
            backgroundGroup.rotation.y += 0.0002 * speedRef.current * dtSim;
            backgroundGroup.rotation.x += 0.0001 * speedRef.current * dtSim;
            break;
          case ParticleBackgroundMode.NeutrinoStream: {
            const stream = backgroundGroup.children[0] as THREE.Points;
            if (stream) {
              const positions = stream.geometry.attributes.position;
              for (let i = 0; i < positions.count; i++) {
                let y = positions.getY(i);
                y += 0.2 * speedRef.current * dtSim; // Fast vertical movement
                if (y > 20) {
                    y = -20;
                }
                positions.setY(i, y);
              }
              positions.needsUpdate = true;
            }
            break;
          }
          case ParticleBackgroundMode.QuantumFoam: {
            const foam = backgroundGroup.children[0] as THREE.Points;
            if (foam) {
              const positions = foam.geometry.attributes.position;
              const lives = foam.geometry.attributes.life as THREE.BufferAttribute;
              for (let i = 0; i < positions.count; i++) {
                lives.setX(i, lives.getX(i) - 1 * speedRef.current * dtSim);
                if (lives.getX(i) <= 0) {
                    positions.setXYZ(i, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 20);
                    lives.setX(i, Math.random() * 50);
                }
              }
              positions.needsUpdate = true;
              lives.needsUpdate = true;
            }
            break;
          }
          case ParticleBackgroundMode.NebulaCloud:
            backgroundGroup.rotation.y += 0.0001 * speedRef.current * dtSim;
            backgroundGroup.rotation.x += 0.0002 * speedRef.current * dtSim;
            break;
          case ParticleBackgroundMode.SupernovaRemnant: {
            const supernova = backgroundGroup.children[0] as THREE.Points;
            if (supernova) {
              const positions = supernova.geometry.attributes.position;
              const velocities = supernova.geometry.attributes.velocity as THREE.BufferAttribute;
              const maxRadiusSq = 30 * 30;
              for (let i = 0; i < positions.count; i++) {
                positions.setX(i, positions.getX(i) + velocities.getX(i) * speedRef.current * dtSim);
                positions.setY(i, positions.getY(i) + velocities.getY(i) * speedRef.current * dtSim);
                positions.setZ(i, positions.getZ(i) + velocities.getZ(i) * speedRef.current * dtSim);

                const distSq = positions.getX(i)**2 + positions.getY(i)**2 + positions.getZ(i)**2;
                if (distSq > maxRadiusSq) {
                    positions.setXYZ(i, 0, 0, 0);
                }
              }
              positions.needsUpdate = true;
            }
            break;
          }
          case ParticleBackgroundMode.AetherFlow: {
            const aether = backgroundGroup.children[0] as THREE.Points;
            if (aether) {
              const positions = aether.geometry.attributes.position;
              for (let i = 0; i < positions.count; i++) {
                let x = positions.getX(i);
                x += 0.02 * speedRef.current * dtSim;
                if (x > 25) {
                    x = -25;
                }
                positions.setX(i, x);
              }
              positions.needsUpdate = true;
            }
            break;
          }
        }

        // Mode specific animations
        const group = modeObjectsRef.current;
        switch(orbMode) {
            case OrbMode.CrystallineMatrix:
                group.rotation.y += 0.0005 * currentSpeed;
                group.children.forEach(crystal => {
                    if (crystal instanceof THREE.Mesh && crystal.geometry instanceof THREE.BoxGeometry && crystal.userData?.rotationSpeed) {
                      crystal.rotation.x += crystal.userData.rotationSpeed.x * currentSpeed;
                      crystal.rotation.y += crystal.userData.rotationSpeed.y * currentSpeed;
                    }
                });
                break;
            case OrbMode.EntropicStorm:
            case OrbMode.ChaoticNucleus:
                const storm = group.children.find(c => c instanceof THREE.Points) as THREE.Points | undefined;
                if (storm && storm.userData?.velocities) {
                    const positions = storm.geometry.attributes.position;
                    const velocities = storm.userData.velocities;
                    const entropyFactor = entropyValue * (orbMode === OrbMode.ChaoticNucleus ? 0.35 : 0.2);
                    for (let i=0; i < positions.count; i++) {
                        velocities[i].x += (Math.random() - 0.5) * entropyFactor * 0.01;
                        velocities[i].y += (Math.random() - 0.5) * entropyFactor * 0.01;
                        velocities[i].z += (Math.random() - 0.5) * entropyFactor * 0.01;
                        positions.setX(i, positions.getX(i) + velocities[i].x * currentSpeed);
                        positions.setY(i, positions.getY(i) + velocities[i].y * currentSpeed);
                        positions.setZ(i, positions.getZ(i) + velocities[i].z * currentSpeed);
                        const dSq = positions.getX(i)**2 + positions.getY(i)**2 + positions.getZ(i)**2;
                        if (dSq > 10**2) {
                            positions.setXYZ(i, (Math.random()-0.5)*2, (Math.random()-0.5)*2, (Math.random()-0.5)*2);
                        }
                    }
                    positions.needsUpdate = true;
                }
                group.children.filter(c => c instanceof THREE.Mesh).forEach(shard => {
                  if (shard.userData?.rotSpeed) {
                    shard.rotation.x += shard.userData.rotSpeed.x * currentSpeed;
                    shard.rotation.y += shard.userData.rotSpeed.y * currentSpeed;
                  }
                });
                break;
            case OrbMode.AethericWeave:
                group.rotation.y += 0.001 * speedRef.current;
                group.children.forEach((strand, i) => {
                    if (strand instanceof THREE.Mesh && strand.material instanceof THREE.ShaderMaterial) {
                      strand.material.uniforms.uTime.value = elapsedTime + i * 0.2;
                    }
                });
                break;
            case OrbMode.StarlightConductor:
                const star = group.children[0] as THREE.Mesh;
                if(star) star.rotation.y += 0.002 * speedRef.current;
                const starfield = group.children[1] as THREE.Points;
                if(starfield) starfield.rotation.y += 0.0003 * speedRef.current;
                break;
            case OrbMode.VoidShell:
                group.rotation.y += 0.001 * speedRef.current;
                const voidParticles = group.children[1] as THREE.Points;
                if(voidParticles) voidParticles.rotation.y += 0.002 * speedRef.current;
                break;
            case OrbMode.BioLattice:
                group.rotation.y += 0.001 * speedRef.current;
                group.children.forEach((node, i) => {
                    if (node instanceof THREE.Mesh && node.material instanceof THREE.MeshBasicMaterial) {
                      const pulse = 0.5 + Math.sin(elapsedTime * 2 + i * 0.5) * 0.5;
                      node.material.opacity = 0.4 + pulse * 0.5;
                    }
                });
                break;
            case OrbMode.ResonantSpire:
                group.rotation.y += 0.0015 * speedRef.current;
                const spireContainer = group.children[0];
                if (spireContainer) {
                    spireContainer.children.forEach(child => {
                        if (child instanceof THREE.Mesh && child.geometry instanceof THREE.TorusGeometry) {
                            child.rotation.z += child.userData.rotationSpeed * speedRef.current;
                        }
                        if (child instanceof THREE.Mesh && child.geometry instanceof THREE.SphereGeometry) {
                            // Pulse the tip
                            const pulse = 0.5 + Math.sin(elapsedTime * 3) * 0.5;
                            (child.material as THREE.MeshBasicMaterial).color.setHSL(0, 0, 0.8 + pulse * 0.2);
                        }
                    });
                }
                break;
            case OrbMode.TemporalRift:
                 group.rotation.y += 0.0008 * speedRef.current;
                 group.children.forEach((plane, i) => {
                    if (plane instanceof THREE.Mesh && plane.material instanceof THREE.ShaderMaterial) {
                      plane.material.uniforms.uTime.value = elapsedTime * (1 + i*0.1);
                    }
                 });
                break;
        }

        axiomNodesGroupRef.current?.children.forEach((node, i) => {
          const angle = (i / AXIOM_NODES_DATA.length) * Math.PI * 2 + elapsedTime * 0.1;
          node.position.x = 15 * orbitScale * Math.cos(angle);
          node.position.z = 15 * orbitScale * Math.sin(angle);
          node.position.y = (Math.sin(angle * 2.5) * 5);
        });
        
        panelNodesGroupRef.current?.children.forEach((node, i) => {
          const layout = panelLayoutRef.current;
          const total = clusterNodes.length;
          
          // Apply master panel size
          node.scale.set(masterPanelSizeRef.current, masterPanelSizeRef.current, masterPanelSizeRef.current);

          if (layout === PanelLayout.SPATIAL_ORBIT) {
            const angle = (i / total) * Math.PI * 2 - elapsedTime * 0.08 * nodeFlowRef.current;
            const radius = 20 * nodeSpacingRef.current;
            node.position.x = radius * Math.cos(angle);
            node.position.z = radius * Math.sin(angle);
            node.position.y = (Math.cos(angle * 3) * 6 * nodeSpacingRef.current);
            node.lookAt(0, 0, 0);
          } else if (layout === PanelLayout.GRID_MATRIX) {
            const cols = Math.ceil(Math.sqrt(total));
            const row = Math.floor(i / cols);
            const col = i % cols;
            const spacing = 22 * nodeSpacingRef.current;
            node.position.x = (col - cols / 2) * spacing + (spacing / 2);
            node.position.y = (row - Math.ceil(total / cols) / 2) * -spacing + (spacing / 2);
            node.position.z = -15;
            node.rotation.set(0, 0, 0);
          } else if (layout === PanelLayout.LATTICE_MESH) {
            const angle = (i / total) * Math.PI * 2;
            const radius = 25 * nodeSpacingRef.current;
            node.position.x = radius * Math.cos(angle);
            node.position.y = ((i % 2 === 0 ? 10 : -10) + Math.sin(elapsedTime * 0.5 * nodeFlowRef.current + i) * 2) * nodeSpacingRef.current;
            node.position.z = radius * Math.sin(angle);
            node.lookAt(0, 0, 0);
          } else if (layout === PanelLayout.CCTV_ARRAY) {
            const cols = 4;
            const row = Math.floor(i / cols);
            const col = i % cols;
            const radius = 30 * nodeSpacingRef.current;
            const theta = (col / cols) * Math.PI - Math.PI / 2;
            const phi = (row / Math.ceil(total / cols)) * Math.PI / 2 - Math.PI / 4;
            node.position.x = radius * Math.sin(theta) * Math.cos(phi);
            node.position.y = radius * Math.sin(phi);
            node.position.z = radius * Math.cos(theta) * Math.cos(phi) - 10;
            node.lookAt(0, 0, -10);
          } else if (layout === PanelLayout.TOPOLOGY_MESH) {
            const angle = i * Math.PI * 2.39996; // Golden ratio
            const radius = Math.sqrt(i + 1) * 4 * nodeSpacingRef.current;
            node.position.x = radius * Math.cos(angle);
            node.position.z = radius * Math.sin(angle);
            node.position.y = Math.sin(radius * 0.5 - elapsedTime * nodeFlowRef.current) * 5 * nodeSpacingRef.current;
            node.lookAt(0, node.position.y, 0);
          } else if (layout === PanelLayout.SEARCH_NEXUS) {
            if (i === 0) {
              node.position.set(0, 0, 10);
              node.rotation.set(0, 0, 0);
            } else {
              const angle = ((i - 1) / (total - 1)) * Math.PI * 2 + elapsedTime * 0.1 * nodeFlowRef.current;
              const radius = 15 * nodeSpacingRef.current;
              node.position.x = radius * Math.cos(angle);
              node.position.z = radius * Math.sin(angle) - 5;
              node.position.y = Math.sin(elapsedTime * nodeFlowRef.current + i) * 3 * nodeSpacingRef.current;
              node.lookAt(0, 0, 10);
            }
          } else if (layout === PanelLayout.FOCUS_PRIMARY) {
            if (i === 0) {
              node.position.set(0, 0, 15);
              node.rotation.set(0, 0, 0);
            } else {
              const spacing = 5 * nodeSpacingRef.current;
              node.position.set(-30 + (i * spacing), -15, -10);
              node.rotation.set(0, 0, 0);
            }
          } else if (layout === PanelLayout.TAB_BROWSER) {
            // N12: node[0] must NOT sit on the camera→origin axis. At
            // (0, 0, 15) it parked dead centre in front of the core orb,
            // so a centre-orb tap raycast the panel node first and opened
            // its panel instead of toggling voice. Park it above the orb
            // at (0, 8, 12): off the centre ray, still clickable, visible
            // on any aspect, and clear of the axiom orbits — an axiom node
            // sweeps within ~1 unit of (8, 4, 12), so that spot is not used.
            if (i === 0) {
              node.position.set(0, 8, 12);
            } else {
              node.position.set(0, 0, 15 - i * 0.1);
              node.position.x = 1000; // Hide others
            }
            node.rotation.set(0, 0, 0);
          }
        });

        subAgentsGroupRef.current?.children.forEach((node, i) => {
          const count = subAgentsGroupRef.current.children.length;
          const angle = (i / count) * Math.PI * 2 + elapsedTime * 0.2;
          node.position.x = 10 * orbitScale * Math.cos(angle);
          node.position.z = 10 * orbitScale * Math.sin(angle);
          node.position.y = Math.sin(elapsedTime * 2 + i) * 2;
          node.rotation.y += 0.01;
          node.rotation.x += 0.01;
        });

        thoughtsGroupRef.current?.children.forEach((node, i) => {
          node.userData.age += 0.016; // approx delta time
          const age = node.userData.age;
          node.position.y = 5 + age * 2;
          node.position.x = Math.sin(age * 2 + i) * 5;
          node.position.z = Math.cos(age * 2 + i) * 5;
          if (node.material instanceof THREE.Material) {
            node.material.opacity = Math.max(0, 1 - age / 10);
          }
        });

        raycaster.setFromCamera(mouse, camera);
        const allNodes = [...(axiomNodesGroupRef.current?.children || []), ...panelNodesGroupRef.current.children];
        const coreOrb = defaultOrbObjectsRef.current.getObjectByName('core_orb') || modeObjectsRef.current.getObjectByName('core_orb');
        const interactables = coreOrb ? [...allNodes, coreOrb] : allNodes;

        const intersects = raycaster.intersectObjects(interactables, true);
        let firstIntersect: THREE.Object3D | null = null;
        if (intersects.length > 0) {
            let obj: THREE.Object3D | null = intersects[0].object;
            while (obj && obj !== scene) {
                if (obj.name === 'core_orb' || obj.userData?.type === 'panel' || obj.userData?.type === 'axiom') {
                    firstIntersect = obj;
                    break;
                }
                obj = obj.parent;
            }
            if (!firstIntersect) firstIntersect = intersects[0].object;
        }

        let isHoveringCore = false;
        if (firstIntersect) {
            let curr: THREE.Object3D | null = firstIntersect;
            while (curr) {
                if (curr.name === 'core_orb') {
                    isHoveringCore = true;
                    break;
                }
                curr = curr.parent;
            }
        }

        if (isHoveringCore && firstIntersect) {
            if (hoveredCoreRef.current !== firstIntersect) {
                hoveredCoreRef.current = firstIntersect;
                document.body.style.cursor = 'pointer';
                if ((hoveredCoreRef.current as THREE.Mesh).material instanceof THREE.ShaderMaterial) {
                    gsap.to(((hoveredCoreRef.current as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uEntropy, { value: 1.0, duration: 0.3 });
                }
            }
            intersectedRef.current = firstIntersect;
        } else {
            if (hoveredCoreRef.current) {
                document.body.style.cursor = 'default';
                if ((hoveredCoreRef.current as THREE.Mesh).material instanceof THREE.ShaderMaterial) {
                    gsap.to(((hoveredCoreRef.current as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uEntropy, { value: entropyValue, duration: 0.3 });
                }
                hoveredCoreRef.current = null;
            }

            if (firstIntersect) {
                if (intersectedRef.current !== firstIntersect) {
                    if (intersectedRef.current) gsap.to(intersectedRef.current.scale, { x: 1, y: 1, z: 1, duration: 0.3 });
                    intersectedRef.current = firstIntersect;
                    gsap.to(intersectedRef.current.scale, { x: 1.5, y: 1.5, z: 1.5, duration: 0.3 });
                    onNodeHoverRef.current(intersectedRef.current.userData as NodeInfo);
                    document.body.style.cursor = 'pointer';
                }
            } else {
                if (intersectedRef.current) {
                    gsap.to(intersectedRef.current.scale, { x: 1, y: 1, z: 1, duration: 0.3 });
                    onNodeHoverRef.current(null);
                    document.body.style.cursor = 'default';
                }
                intersectedRef.current = null;
            }
        }

        // Flight Navigation (6-DOF)
        if (flightInputRef.current && !flightInputRef.current.isLocked) {
            const { translation, rotation } = flightInputRef.current;
            const speed = 0.5 * speedRef.current;
            const rotSpeed = 0.02;

            // 1. Translation
            const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
            const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
            const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);

            const moveVector = new THREE.Vector3()
                .add(right.multiplyScalar(translation.x * speed))
                .add(up.multiplyScalar(translation.y * speed))
                .add(forward.multiplyScalar(translation.z * speed));

            camera.position.add(moveVector);
            controls.target.add(moveVector);

            // 2. Rotation (Pitch/Yaw)
            if (Math.abs(rotation.yaw) > 0.1 || Math.abs(rotation.pitch) > 0.1) {
                // We rotate the camera around its current position
                // This is a bit tricky with OrbitControls enabled, but we can adjust the target
                const offset = controls.target.clone().sub(camera.position);
                
                // Yaw (around world up or camera up? Usually world up for navigation)
                const yawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rotation.yaw * rotSpeed);
                offset.applyQuaternion(yawQuat);
                
                // Pitch (around camera right)
                const pitchQuat = new THREE.Quaternion().setFromAxisAngle(right, -rotation.pitch * rotSpeed);
                offset.applyQuaternion(pitchQuat);
                
                controls.target.copy(camera.position).add(offset);
            }
        }

        // OmniWheel Navigation (Legacy/Simplified)
        if (navigationInputRef.current && (!flightInputRef.current || !flightInputRef.current.isLocked)) {
            const { x, y } = navigationInputRef.current;
            const speed = 0.5 * speedRef.current;
            
            // Calculate movement vector relative to camera orientation
            const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
            const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
            
            const moveVector = right.clone().multiplyScalar(x * speed).add(up.clone().multiplyScalar(y * speed));
            
            camera.position.add(moveVector);
            controls.target.add(moveVector);
        }

        // Lock mechanism
        if (flightInputRef.current?.isLocked) {
            controls.enabled = false;
        } else {
            controls.enabled = true;
        }

        // --- Interaction & Physical Physics Simulation of Particles / Meshes ---
        if (clickWave3D.active) {
            clickWave3D.radius += 0.55 * speedRef.current * dtSim; // Faster expansion velocity
            clickWave3D.force *= Math.pow(0.92, dtSim); // Safe exponential friction decay
            if (clickWave3D.force < 0.002 || clickWave3D.radius > 18.0) {
                clickWave3D.active = false;
                clickWave3D.force = 0;
                clickWave3D.radius = 0;
                clickWave3D.position.set(-1000, -1000, -1000);
            }
        } else {
            clickWave3D.force = 0;
            clickWave3D.radius = 0;
        }

        // Sync local cursor projected 3D plane
        if (mouseActive) {
            raycaster.setFromCamera(mouse, camera);
            const planeNormal = new THREE.Vector3();
            camera.getWorldDirection(planeNormal).negate();
            const plane = new THREE.Plane(planeNormal, 0);
            raycaster.ray.intersectPlane(plane, mouse3D);
        } else {
            mouse3D.set(-1000, -1000, -1000);
        }

        // Extract camera direction once per frame for screen-space calculations
        const cameraDir = new THREE.Vector3();
        camera.getWorldDirection(cameraDir).normalize();

        // Interact on all active Points systems (background + mode-specific)
        const interactWithPoints = (points: THREE.Points) => {
            const positions = points.geometry.attributes.position;
            if (!positions) return;
            const count = positions.count;
            if (!points.userData.physicsInited) {
                points.userData.physicsInited = true;
                points.userData.physicsVelocities = new Float32Array(count * 3);
                points.userData.physicsOffsets = new Float32Array(count * 3);
                points.userData.originalPositions = (positions.array as Float32Array).slice();
            }
            const vels = points.userData.physicsVelocities;
            const offsets = points.userData.physicsOffsets;
            const posArr = positions.array as Float32Array;
            const origArr = points.userData.originalPositions;

            // Resolve dynamic colors array for multi-spectral responsive shifting
            const colorsAttr = points.geometry.attributes.color;
            const colorsArr = colorsAttr ? colorsAttr.array as Float32Array : null;
            if (colorsAttr && !points.userData.originalColors) {
                points.userData.originalColors = colorsArr.slice();
            }
            const origColors = points.userData.originalColors;

            const pointsWorldPos = new THREE.Vector3();
            points.getWorldPosition(pointsWorldPos);
            
            const localMouse = mouse3D.clone().sub(pointsWorldPos);
            const invRotation = points.quaternion.clone().invert();
            localMouse.applyQuaternion(invRotation);
            
            const localClickPos = clickWave3D.position.clone().sub(pointsWorldPos).applyQuaternion(invRotation);
            
            const repelRadius = 5.0; // Slightly larger for better range and tactility
            const repelRadiusSq = repelRadius * repelRadius;
            const clickActive = clickWave3D.active;
            const clickRadius = clickWave3D.radius;
            const clickRadiusSq = clickRadius * clickRadius;
            const clickForce = clickWave3D.force;
            const speedFact = speedRef.current;

            for (let i = 0; i < count; i++) {
                const i3 = i * 3;
                let ox = offsets[i3];
                let oy = offsets[i3 + 1];
                let oz = offsets[i3 + 2];
                
                let vx = vels[i3];
                let vy = vels[i3 + 1];
                let vz = vels[i3 + 2];
                
                const k = 0.085; // Snappy return spring
                vx += -ox * k * dtSim;
                vy += -oy * k * dtSim;
                vz += -oz * k * dtSim;
                
                const px = origArr[i3];
                const py = origArr[i3 + 1];
                const pz = origArr[i3 + 2];

                let mouseDist = -1;
                let hoverIntensity = 0;
                
                if (mouse3D.x > -900) {
                    const dx = px - localMouse.x;
                    const dy = py - localMouse.y;
                    const dz = pz - localMouse.z;
                    const distSq = dx*dx + dy*dy + dz*dz;
                    if (distSq < repelRadiusSq && distSq > 0.0001) {
                        mouseDist = Math.sqrt(distSq);
                        hoverIntensity = (repelRadius - mouseDist) / repelRadius;
                        
                        // Linear push force (repulsion)
                        const push = hoverIntensity * hoverIntensity * 0.32 * speedFact * dtSim;
                        const invDist = 1 / mouseDist;
                        const pX = dx * invDist;
                        const pY = dy * invDist;
                        const pZ = dz * invDist;
                        vx += pX * push;
                        vy += pY * push;
                        vz += pZ * push;

                        // Screen-space circular swirl tangent (cross product of direction with camera vector)
                        // Bends the particles into a liquid magnetic vortex around the cursor!
                        const tx = pY * cameraDir.z - pZ * cameraDir.y;
                        const ty = pZ * cameraDir.x - pX * cameraDir.z;
                        const tz = pX * cameraDir.y - pY * cameraDir.x;
                        const swirl = hoverIntensity * 0.48 * speedFact * dtSim;
                        vx += tx * swirl;
                        vy += ty * swirl;
                        vz += tz * swirl;
                    }
                }

                let waveIntensity = 0;
                if (clickActive) {
                    const dx = px - localClickPos.x;
                    const dy = py - localClickPos.y;
                    const dz = pz - localClickPos.z;
                    const distSq = dx*dx + dy*dy + dz*dz;
                    if (distSq < clickRadiusSq && distSq > 0.0001) {
                        const dist = Math.sqrt(distSq);
                        const ratio = (clickRadius - dist) / clickRadius;
                        
                        // Push outward along shockwave wavefront
                        const blast = ratio * clickForce * 0.65 * speedFact * dtSim;
                        const invDist = 1 / dist;
                        const bX = dx * invDist;
                        const bY = dy * invDist;
                        const bZ = dz * invDist;
                        vx += bX * blast;
                        vy += bY * blast;
                        vz += bZ * blast;

                        // Shockwave swirling wavefront shear (creates a gorgeous spiraling ripple)
                        const tx = bY * cameraDir.z - bZ * cameraDir.y;
                        const ty = bZ * cameraDir.x - bX * cameraDir.z;
                        const tz = bX * cameraDir.y - bY * cameraDir.x;
                        const shear = ratio * clickForce * 0.38 * speedFact * dtSim;
                        vx += tx * shear;
                        vy += ty * shear;
                        vz += tz * shear;

                        // Precision wave ring highlighter
                        const waveWidth = 2.2;
                        const waveDist = Math.abs(dist - clickRadius);
                        if (waveDist < waveWidth) {
                            waveIntensity = (1.0 - waveDist / waveWidth) * (clickForce / 3.5);
                        }
                    }
                }
                
                // Damping scaled relative to time step
                const damping = Math.pow(0.86, dtSim);
                vx *= damping;
                vy *= damping;
                vz *= damping;
                
                ox += vx * dtSim;
                oy += vy * dtSim;
                oz += vz * dtSim;
                
                vels[i3] = vx;
                vels[i3 + 1] = vy;
                vels[i3 + 2] = vz;
                
                offsets[i3] = ox;
                offsets[i3 + 1] = oy;
                offsets[i3 + 2] = oz;
                
                posArr[i3] = px + ox;
                posArr[i3 + 1] = py + oy;
                posArr[i3 + 2] = pz + oz;

                // Dynamically modify RGB values for high-tactility feedback
                if (colorsArr && origColors) {
                    const r0 = origColors[i3];
                    const g0 = origColors[i3 + 1];
                    const b0 = origColors[i3 + 2];

                    // Speed-based kinetic glow
                    const velocitySq = vx*vx + vy*vy + vz*vz;
                    const kineticGlow = Math.min(velocitySq * 0.15, 0.6);

                    // Hover golden-white plasma glow
                    const hoverGlow = hoverIntensity * 0.5;

                    // Click shockwave neon pink/fuchsia ignition ripple
                    const rippleGlow = waveIntensity * 1.5;

                    // Blend components (over-exposing RGB values slightly so they pop through the UnrealBloomPass)
                    let tr = r0 + kineticGlow * 0.4 + hoverGlow * 0.6 + rippleGlow * 1.0;
                    let tg = g0 + kineticGlow * 0.6 + hoverGlow * 0.8 + rippleGlow * 0.2;
                    let tb = b0 + kineticGlow * 1.0 + hoverGlow * 0.3 + rippleGlow * 1.0;

                    colorsArr[i3] = Math.min(tr, 1.5);
                    colorsArr[i3 + 1] = Math.min(tg, 1.5);
                    colorsArr[i3 + 2] = Math.min(tb, 1.5);
                }
            }
            positions.needsUpdate = true;
            if (colorsAttr) {
                colorsAttr.needsUpdate = true;
            }
        };

        const interactWithMesh = (child: THREE.Mesh) => {
            if (!child.userData.originalPos) {
                child.userData.originalPos = child.position.clone();
            }
            if (!child.userData.physicsVel) {
                child.userData.physicsVel = new THREE.Vector3();
            }
            if (!child.userData.physicsOffset) {
                child.userData.physicsOffset = new THREE.Vector3();
            }
            
            const targetPos = child.userData.originalPos;
            const vel = child.userData.physicsVel as THREE.Vector3;
            const offset = child.userData.physicsOffset as THREE.Vector3;
            
            const k = 0.11; // Harder & crisp resilient return spring constant for meshes
            vel.x += -offset.x * k * dtSim;
            vel.y += -offset.y * k * dtSim;
            vel.z += -offset.z * k * dtSim;
            
            // Resolve world child position once
            tempParentPos.set(0, 0, 0);
            if (child.parent) {
                child.parent.getWorldPosition(tempParentPos);
            }
            tempChildPos.copy(child.userData.originalPos).add(tempParentPos).add(offset);
            
            let mouseDist = -1;
            if (mouse3D.x > -900) {
                const dx = tempChildPos.x - mouse3D.x;
                const dy = tempChildPos.y - mouse3D.y;
                const dz = tempChildPos.z - mouse3D.z;
                const distSq = dx*dx + dy*dy + dz*dz;
                const repelRadius = 6.0;
                const repelRadiusSq = repelRadius * repelRadius;
                if (distSq < repelRadiusSq && distSq > 0.01) {
                    mouseDist = Math.sqrt(distSq);
                    const force = (repelRadius - mouseDist) / repelRadius;
                    
                    // Push force (away from mouse)
                    const push = force * force * 0.75 * speedRef.current * dtSim; // Stronger push force
                    const invDist = 1 / mouseDist;
                    const pX = dx * invDist;
                    const pY = dy * invDist;
                    const pZ = dz * invDist;
                    vel.x += pX * push;
                    vel.y += pY * push;
                    vel.z += pZ * push;

                    // Grid vortex orbital swing on meshes
                    const tx = pY * cameraDir.z - pZ * cameraDir.y;
                    const ty = pZ * cameraDir.x - pX * cameraDir.z;
                    const tz = pX * cameraDir.y - pY * cameraDir.x;
                    const swirl = force * 0.65 * speedRef.current * dtSim;
                    vel.x += tx * swirl;
                    vel.y += ty * swirl;
                    vel.z += tz * swirl;
                }
            }
            
            if (clickWave3D.active) {
                const dx = tempChildPos.x - clickWave3D.position.x;
                const dy = tempChildPos.y - clickWave3D.position.y;
                const dz = tempChildPos.z - clickWave3D.position.z;
                const distSq = dx*dx + dy*dy + dz*dz;
                const clickRadius = clickWave3D.radius;
                const clickRadiusSq = clickRadius * clickRadius;
                if (distSq < clickRadiusSq && distSq > 0.01) {
                    const dist = Math.sqrt(distSq);
                    const ratio = (clickRadius - dist) / clickRadius;
                    
                    // Blast force (push)
                    const blast = ratio * clickWave3D.force * 1.15 * speedRef.current * dtSim; // Deeper wave displacement
                    const invDist = 1 / dist;
                    const bX = dx * invDist;
                    const bY = dy * invDist;
                    const bZ = dz * invDist;
                    vel.x += bX * blast;
                    vel.y += bY * blast;
                    vel.z += bZ * blast;

                    // Shockwave swirling shear on meshes
                    const tx = bY * cameraDir.z - bZ * cameraDir.y;
                    const ty = bZ * cameraDir.x - bX * cameraDir.z;
                    const tz = bX * cameraDir.y - bY * cameraDir.x;
                    const shear = ratio * clickWave3D.force * 0.55 * speedRef.current * dtSim;
                    vel.x += tx * shear;
                    vel.y += ty * shear;
                    vel.z += tz * shear;
                }
            }
            
            const damping = Math.pow(0.86, dtSim);
            vel.x *= damping;
            vel.y *= damping;
            vel.z *= damping;
            
            offset.x += vel.x * dtSim;
            offset.y += vel.y * dtSim;
            offset.z += vel.z * dtSim;
            
            child.position.copy(targetPos).add(offset);

            // Expressive pulse scaling
            if (mouse3D.x > -900) {
                const dist = mouseDist >= 0 ? mouseDist : tempChildPos.distanceTo(mouse3D);
                if (dist < 6.0) {
                    const sf = 1.0 + (6.0 - dist) / 6.0 * 0.35;
                    child.scale.set(sf, sf, sf);
                } else {
                    child.scale.set(1, 1, 1);
                }
            } else {
                child.scale.set(1, 1, 1);
            }
        };

        const applyPointsInteraction = (obj: THREE.Object3D) => {
            if (obj instanceof THREE.Points) {
                interactWithPoints(obj);
            }
            obj.children.forEach(applyPointsInteraction);
        };
        applyPointsInteraction(group);

        group.children.forEach(child => {
            if (child instanceof THREE.Mesh && child.name !== 'core_orb' && !child.userData.isLatticeLine) {
                if (child.children.length > 0) {
                    child.children.forEach(subchild => {
                        if (subchild instanceof THREE.Mesh && subchild.name !== 'core_orb') {
                            interactWithMesh(subchild);
                        }
                    });
                } else {
                    interactWithMesh(child);
                }
            }
        });

        // Let standard shader materials consume mouse/click values
        group.children.forEach(child => {
            if (child instanceof THREE.Mesh && child.material instanceof THREE.ShaderMaterial) {
                child.material.uniforms.uMouse.value.copy(mouse3D);
                child.material.uniforms.uClickPos.value.copy(clickWave3D.position);
                child.material.uniforms.uClickRadius.value = clickWave3D.radius;
                child.material.uniforms.uClickForce.value = clickWave3D.force;
            }
        });

        // Dynamic BioLattice line matching
        if (orbMode === OrbMode.BioLattice) {
            const latticeLinesObj = group.getObjectByName('lattice_lines') as THREE.LineSegments | undefined;
            if (latticeLinesObj && latticeLinesObj.userData.links) {
                const linksList = latticeLinesObj.userData.links as { nodeI: THREE.Mesh, nodeJ: THREE.Mesh }[];
                const linePositions = latticeLinesObj.geometry.attributes.position;
                if (linePositions) {
                    const posArr = linePositions.array as Float32Array;
                    for (let index = 0; index < linksList.length; index++) {
                        const { nodeI, nodeJ } = linksList[index];
                        const i6 = index * 6;
                        posArr[i6] = nodeI.position.x;
                        posArr[i6 + 1] = nodeI.position.y;
                        posArr[i6 + 2] = nodeI.position.z;
                        posArr[i6 + 3] = nodeJ.position.x;
                        posArr[i6 + 4] = nodeJ.position.y;
                        posArr[i6 + 5] = nodeJ.position.z;
                    }
                    linePositions.needsUpdate = true;
                }
            }
        }

        // N4: follow-lock is a one-shot tween in focusOnPanelNode (which
        // completes and releases control). No per-frame camera/target lerp
        // runs here — the user orbits the followed panel freely, and the
        // "Following" chip is the release path.

        // --- Auto Recenter Idle Logic (N3) ---
        // 30 s idle, only when no panel is open and the pointer is not over
        // a panel. Any pointer/keyboard activity in the stage (see the
        // markStageInteraction listeners) resets the timer.
        if (autoRecenterRef.current && !focusedNodeIdRef.current) {
            const now = Date.now();
            const anyPanelOpen = openNodeIdsRef.current.length > 0;
            const pointerOverPanel = Array.from(panelObjectsRef.current.values()).some(
                (panelObj) => panelObj.domElement.matches(':hover')
            );
            if (!anyPanelOpen && !pointerOverPanel && now - lastInteractionTime > 30000) {
                const defaultPos = new THREE.Vector3(0, 0, 25);
                const defaultTarget = new THREE.Vector3(0, 0, 0);
                camera.position.lerp(defaultPos, 0.015 * dtSim);
                controls.target.lerp(defaultTarget, 0.015 * dtSim);
            }
        }

        controls.update();

        // N2/N8: shared camera clamp (pan radius, distance, polar angle)
        // plus the damped HUD zoom toward zoomTargetDistanceRef.
        const following = focusedNodeIdRef.current !== null || isTransitioningRef.current;
        clampCamera({ clampTarget: !following });
        if (zoomTargetDistanceRef.current !== null && !isTransitioningRef.current) {
            const zoomOffset = new THREE.Vector3().subVectors(camera.position, controls.target);
            const zoomDist = zoomOffset.length();
            const zoomTarget = zoomTargetDistanceRef.current;
            const nextDist = zoomDist + (zoomTarget - zoomDist) * Math.min(0.25 * dtSim, 1);
            if (Math.abs(zoomTarget - nextDist) < 0.05) {
                zoomTargetDistanceRef.current = null;
                camera.position.copy(controls.target).addScaledVector(zoomOffset.normalize(), zoomTarget);
            } else {
                camera.position.copy(controls.target).addScaledVector(zoomOffset.normalize(), nextDist);
            }
            clampCamera({ clampTarget: focusedNodeIdRef.current === null });
        }
        try {
            // No pixel sampling here: readPixels returns black on iOS
            // WKWebView while the scene visibly renders, so sampled
            // pixels must never decide the fallback (see the retirement
            // note where probeCanvasBlack used to live). Real failures
            // surface through onShaderError, webglcontextlost, and
            // this try/catch.
            if (composer) {
                composer.render();
            } else {
                renderer.render(scene, camera);
            }
        } catch (rErr) {
            renderer.render(scene, camera);
        }
        
        panelObjectsRef.current.forEach(panelObj => {
            panelObj.cssObject.lookAt(camera.position);
        });
        cssRenderer.render(scene, camera);
        } catch (frameErr: any) {
            // S8: log the stack to the console only. Never paint a stack
            // dump into the DOM. Hand the user the existing "3D Engine
            // Context Lost" fallback + RETRY instead of a dead scene.
            console.error("CodexOrb frame error caught:", frameErr);
            setRendererError(true);
            onRendererErrorRef.current?.(true);
        }
    };

    animate();


    let localRenderer = renderer;
    let localCssRenderer = cssRenderer;
    let localScene = scene;
    let localControls = controls;
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('pointermove', markStageInteraction);
      window.removeEventListener('pointerdown', markStageInteraction);
      window.removeEventListener('keydown', markStageInteraction);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);
      window.removeEventListener('mouseleave', handleMouseLeave);
      cleanup(localRenderer, localCssRenderer, localScene, localControls, resizeObserver);
    };
  }, [clusterNodes, panels, cleanup, retryCount]);

  useEffect(() => {
    if (axiomsRevealed) {
        if (axiomNodesGroupRef.current) gsap.to(axiomNodesGroupRef.current.scale, { x: 1, y: 1, z: 1, duration: 2, ease: 'elastic.out(1, 0.5)' });
        if (panelNodesGroupRef.current) gsap.to(panelNodesGroupRef.current.scale, { x: 1, y: 1, z: 1, duration: 2.5, ease: 'elastic.out(1, 0.5)', delay: 0.2 });
    }
  }, [axiomsRevealed]);

  useEffect(() => {
    const group = subAgentsGroupRef.current;
    group.clear();
    
    subAgents.forEach((agent, i) => {
      const geometry = new THREE.IcosahedronGeometry(1.5, 2);
      const material = new THREE.MeshBasicMaterial({ 
        color: new THREE.Color(agent.color), 
        wireframe: true,
        transparent: true,
        opacity: agent.status === 'idle' ? 0.5 : 1.0
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.userData = { ...agent, type: 'subAgent', index: i };
      
      // Add a small label
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 64;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = agent.color;
        ctx.font = 'bold 24px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(agent.name, 128, 32);
        ctx.font = '16px monospace';
        ctx.fillText(agent.task, 128, 56);
      }
      const tex = new THREE.CanvasTexture(canvas);
      const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.position.y = 2.5;
      sprite.scale.set(6, 1.5, 1);
      mesh.add(sprite);

      group.add(mesh);
    });
  }, [subAgents]);

  useEffect(() => {
    const group = thoughtsGroupRef.current;
    group.clear();

    thoughts.forEach((thought, i) => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
        ctx.fillRect(0, 0, 512, 128);
        ctx.strokeStyle = '#00ffb3';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, 512, 128);
        ctx.fillStyle = '#00ffb3';
        ctx.font = '20px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        
        // Simple word wrap
        const words = thought.text.split(' ');
        let line = '';
        let y = 32;
        for(let n = 0; n < words.length; n++) {
          const testLine = line + words[n] + ' ';
          const metrics = ctx.measureText(testLine);
          if (metrics.width > 480 && n > 0) {
            ctx.fillText(line, 256, y);
            line = words[n] + ' ';
            y += 24;
          } else {
            line = testLine;
          }
        }
        ctx.fillText(line, 256, y);
      }
      const tex = new THREE.CanvasTexture(canvas);
      const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true });
      const sprite = new THREE.Sprite(spriteMat);
      
      // Initial position (will be animated in render loop)
      sprite.userData = { ...thought, index: i, age: 0 };
      group.add(sprite);
    });
  }, [thoughts]);

  useEffect(() => {
    const currentPanelObjects = panelObjectsRef.current;
    const currentPanelNodesGroup = panelNodesGroupRef.current;

    openNodeIds.forEach(nodeId => {
      if (!currentPanelObjects.has(nodeId) && currentPanelNodesGroup) {
        const panelNode = currentPanelNodesGroup.getObjectByName(nodeId);
        if (panelNode) {
          const panelElement = document.createElement('div');
          panelElement.className = 'border rounded-lg shadow-2xl flex flex-col overflow-hidden transition-[color,background-color,border-color,text-decoration-color,fill,stroke,opacity,box-shadow,transform,translate,scale,rotate,filter,backdrop-filter] duration-200';
          // Round 7 (Dec 8, 2026, live failure #4): fixed 850px sheets
          // are wider than a 640px phone viewport — toolbars cut off
          // at the right edge. Cap the sheet to the viewport at
          // creation; the resize handle and the maximize button use
          // the same cap. NvK is iPhone-only: narrow is the primary
          // layout, not an edge case.
          const panelSheetWidth = () => Math.max(300, Math.min(850, window.innerWidth - 16));
          const panelSheetHeight = () => Math.max(200, Math.min(750, window.innerHeight - 120));
          panelElement.style.width = `${panelSheetWidth()}px`;
          panelElement.style.height = `${panelSheetHeight()}px`;
          panelElement.style.pointerEvents = 'auto';

          const applyTransparency = (opacityVal: number) => {
            panelElement.style.backgroundColor = `rgba(15, 23, 42, ${opacityVal})`;
            const blurVal = Math.max(4, (1.1 - opacityVal) * 20);
            panelElement.style.backdropFilter = `blur(${blurVal}px)`;
            panelElement.style.webkitBackdropFilter = `blur(${blurVal}px)`;
            const isHovered = panelElement.matches(':hover');
            if (!isHovered) {
              panelElement.style.borderColor = `rgba(100, 116, 139, ${Math.min(0.7, 0.25 + (1 - opacityVal) * 0.45)})`;
            }
          };
          applyTransparency(0.95); // Default transparency for 3D panels

          const titleBar = document.createElement('div');
          titleBar.className = 'panel-title-bar';
          const titleText = document.createElement('h3');
          titleText.className = 'panel-title-text';
          titleText.innerText = panelNode.userData.name;
          const controlsContainer = document.createElement('div');
          controlsContainer.className = 'panel-controls';
          
          const contentElement = document.createElement('div');
          contentElement.className = 'flex-grow p-4 overflow-auto custom-scrollbar relative';

          const focusButton = document.createElement('button');
          focusButton.className = 'panel-control text-amber-500 hover:text-amber-400 transition-colors duration-200';
          focusButton.innerHTML = '<i class="ri-focus-3-line"></i>';
          focusButton.title = 'Focus Camera';
          focusButton.onclick = (e) => {
            e.stopPropagation();
            focusOnPanelNodeRef.current(nodeId);
          };

          const minimizeButton = document.createElement('button');
          minimizeButton.className = 'panel-control';
          minimizeButton.innerHTML = '<i class="ri-subtract-line"></i>';
          minimizeButton.title = 'Minimize Panel';
          minimizeButton.onclick = (e) => {
            e.stopPropagation();
            contentElement.style.display = 'none';
            panelElement.style.height = 'auto';
          };
          
          const maximizeButton = document.createElement('button');
          maximizeButton.className = 'panel-control';
          maximizeButton.innerHTML = '<i class="ri-add-line"></i>';
          maximizeButton.title = 'Restore Panel';
          maximizeButton.onclick = (e) => {
            e.stopPropagation();
            contentElement.style.display = 'flex';
            panelElement.style.height = `${panelSheetHeight()}px`;
          };

          const tacticalButton = document.createElement('button');
          tacticalButton.className = 'panel-control text-cyan-400 hover:text-cyan-300';
          tacticalButton.innerHTML = '<i class="ri-sparkling-line"></i>';
          tacticalButton.title = 'Tactical Brief (AI)';
          tacticalButton.onclick = (e) => {
            e.stopPropagation();
            if (onTacticalBriefRef.current) onTacticalBriefRef.current(nodeId);
          };

          const pinButton = document.createElement('button');
          pinButton.className = 'panel-control text-emerald-400 hover:text-emerald-300';
          pinButton.innerHTML = '<i class="ri-pushpin-line"></i>';
          pinButton.title = 'Pin to UI';
          pinButton.onclick = (e) => {
            e.stopPropagation();
            onPinPanel(nodeId);
            onClosePanel(nodeId); // Close in 3D when pinned to UI
          };

          const swapButton = document.createElement('button');
          swapButton.className = 'panel-control text-orange-400 hover:text-orange-300';
          swapButton.innerHTML = '<i class="ri-arrow-left-right-line"></i>';
          swapButton.title = 'Swap Panel';
          swapButton.onclick = (e) => {
            e.stopPropagation();
            if (onSwapPanelRef.current) onSwapPanelRef.current(nodeId);
          };

          const closeButton = document.createElement('button');
          closeButton.className = 'panel-control panel-control-close';
          closeButton.innerHTML = '<i class="ri-close-line font-bold text-sm"></i>';
          closeButton.title = 'Close panel (X)';
          closeButton.onclick = (e) => { e.stopPropagation(); onClosePanel(nodeId); };

          // Dynamic Sizing & Zoom Controls for 3D panels
          let zoomFactor = 1.0;
          let isAutoScaleActive = false;
          const scale = 0.01; // Increased baseline scale for standard size readability
          let cssObject: CSS3DObject;

          const sizeControlsSeparator = document.createElement('div');
          sizeControlsSeparator.className = 'w-[1px] h-4 bg-slate-700/60 mx-1.5 self-center';

          const zoomOutBtn = document.createElement('button');
          zoomOutBtn.className = 'panel-control hover:text-cyan-400 p-0 text-xs';
          zoomOutBtn.innerHTML = '<i class="ri-zoom-out-line"></i>';
          zoomOutBtn.title = 'Zoom Out';

          const zoomInBtn = document.createElement('button');
          zoomInBtn.className = 'panel-control hover:text-cyan-400 p-0 text-xs';
          zoomInBtn.innerHTML = '<i class="ri-zoom-in-line"></i>';
          zoomInBtn.title = 'Zoom In';

          const zoomText = document.createElement('span');
          zoomText.className = 'text-[10px] font-mono text-cyan-300 px-1 select-none min-w-[32px] text-center';
          zoomText.innerText = '100%';

          const autoScaleBtn = document.createElement('button');
          autoScaleBtn.className = 'panel-control text-slate-500 hover:text-cyan-400 text-xs';
          autoScaleBtn.innerHTML = '<i class="ri-aspect-ratio-line"></i>';
          autoScaleBtn.title = 'Toggle Auto Scale / fit container';

          const updateZoom = (z: number) => {
            zoomFactor = z;
            zoomText.innerText = `${Math.round(zoomFactor * 100)}%`;
            contentElement.style.transform = `scale(${zoomFactor})`;
            contentElement.style.transformOrigin = 'top left';
            contentElement.style.width = `${100 / zoomFactor}%`;
            contentElement.style.height = `${100 / zoomFactor}%`;

            if (cssObject) {
              const targetScale = scale * zoomFactor;
              gsap.to(cssObject.scale, {
                x: targetScale,
                y: targetScale,
                z: targetScale,
                duration: 0.3,
                ease: 'power2.out'
              });
            }
          };

          const updateAutoScale = () => {
             const currentWidth = parseInt(panelElement.style.width, 10);
             const calculatedScale = Math.min(2.0, Math.max(0.4, currentWidth / 850));
             updateZoom(calculatedScale);
          };

          autoScaleBtn.onclick = (e) => {
             e.stopPropagation();
             isAutoScaleActive = !isAutoScaleActive;
             if (isAutoScaleActive) {
                autoScaleBtn.className = 'panel-control text-cyan-400 text-xs';
                zoomOutBtn.style.display = 'none';
                zoomInBtn.style.display = 'none';
                zoomText.className = 'text-[10px] font-mono text-emerald-400 px-1 select-none min-w-[32px] text-center';
                updateAutoScale();
             } else {
                autoScaleBtn.className = 'panel-control text-slate-500 hover:text-cyan-400 text-xs';
                zoomOutBtn.style.display = 'inline-block';
                zoomInBtn.style.display = 'inline-block';
                zoomText.className = 'text-[10px] font-mono text-cyan-300 px-1 select-none min-w-[32px] text-center';
                updateZoom(1.0);
             }
          };

          zoomOutBtn.onclick = (e) => {
             e.stopPropagation();
             isAutoScaleActive = false;
             autoScaleBtn.className = 'panel-control text-slate-500 hover:text-cyan-400 text-xs';
             updateZoom(Math.max(0.4, zoomFactor - 0.1));
          };

          zoomInBtn.onclick = (e) => {
             e.stopPropagation();
             isAutoScaleActive = false;
             autoScaleBtn.className = 'panel-control text-slate-500 hover:text-cyan-400 text-xs';
             updateZoom(Math.min(2.0, zoomFactor + 0.1));
          };

          controlsContainer.appendChild(focusButton);
          controlsContainer.appendChild(tacticalButton);
          controlsContainer.appendChild(pinButton);
          controlsContainer.appendChild(swapButton);
          
          controlsContainer.appendChild(sizeControlsSeparator);
          controlsContainer.appendChild(autoScaleBtn);
          controlsContainer.appendChild(zoomOutBtn);
          controlsContainer.appendChild(zoomText);
          controlsContainer.appendChild(zoomInBtn);

          // Dynamic Transparency Controls
          const transparencySeparator = document.createElement('div');
          transparencySeparator.className = 'w-[1px] h-4 bg-slate-700/60 mx-1.5 self-center';
          controlsContainer.appendChild(transparencySeparator);

          const transContainer = document.createElement('div');
          transContainer.className = 'flex items-center gap-1.5 relative px-1';
          
          const transIcon = document.createElement('button');
          transIcon.className = 'panel-control text-slate-500 hover:text-cyan-400 text-xs flex items-center justify-center pointer-events-none';
          transIcon.innerHTML = '<i class="ri-opacity-line"></i>';
          transIcon.title = 'Adjust Transparency';
          
          const transSlider = document.createElement('input');
          transSlider.type = 'range';
          transSlider.min = '0.1';
          transSlider.max = '1.0';
          transSlider.step = '0.05';
          transSlider.value = '0.95';
          transSlider.className = 'w-14 md:w-20 accent-cyan-400 cursor-pointer h-1 rounded';
          transSlider.setAttribute('style', '-webkit-appearance: none; height: 4px; background: #1e293b;');
          
          const transLabel = document.createElement('span');
          transLabel.className = 'text-[10px] font-mono text-cyan-300 min-w-[28px] text-center select-none';
          transLabel.innerText = '95%';

          transSlider.oninput = (e) => {
            e.stopPropagation();
            const val = parseFloat(transSlider.value);
            transLabel.innerText = `${Math.round(val * 100)}%`;
            applyTransparency(val);
          };
          
          transSlider.onmousedown = (e) => e.stopPropagation();
          transSlider.onpointerdown = (e) => e.stopPropagation();

          transContainer.appendChild(transIcon);
          transContainer.appendChild(transSlider);
          transContainer.appendChild(transLabel);
          controlsContainer.appendChild(transContainer);

          controlsContainer.appendChild(minimizeButton);
          controlsContainer.appendChild(maximizeButton);
          controlsContainer.appendChild(closeButton);
          titleBar.appendChild(titleText);
          titleBar.appendChild(controlsContainer);
          panelElement.appendChild(titleBar);

          panelElement.appendChild(contentElement);
          
          const resizeHandle = document.createElement('div');
          resizeHandle.className = 'panel-resize-handle';
          resizeHandle.innerHTML = '<i class="ri-corner-down-right-line"></i>';
          panelElement.appendChild(resizeHandle);
          
          let startX=0, startY=0, startWidth=850, startHeight=750;
          const onMouseDown = (e: MouseEvent) => {
            e.stopPropagation(); e.preventDefault();
            startX = e.clientX; startY = e.clientY;
            startWidth = parseInt(panelElement.style.width, 10);
            startHeight = parseInt(panelElement.style.height, 10);
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
          };
          const onMouseMove = (e: MouseEvent) => {
            const dx = e.clientX - startX; 
            const dy = e.clientY - startY;
            panelElement.style.width = `${Math.min(panelSheetWidth(), Math.max(300, startWidth + dx))}px`;
            panelElement.style.height = `${Math.min(panelSheetHeight(), Math.max(200, startHeight + dy))}px`;
            if (isAutoScaleActive) {
               updateAutoScale();
            }
          };
          const onMouseUp = () => {
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
          };
          resizeHandle.addEventListener('mousedown', onMouseDown);

          cssObject = new CSS3DObject(panelElement);
          cssObject.scale.set(scale, scale, scale);
          cssObject.position.set(0, 0, 0); // Center on node
          
          // lookAt handles orientation in animate loop
          
          panelNode.add(cssObject);

          // Double-Click Alignment
          titleBar.ondblclick = (e) => {
            e.stopPropagation();
            focusOnPanelNodeRef.current(nodeId);
          };

          panelElement.ondblclick = (e) => {
            const target = e.target as HTMLElement;
            // Check if target or any parent is interactive (buttons, inputs, sliders, etc.)
            const isInteractive = target.closest('button, input, textarea, select, a, [role="button"]');
            if (!isInteractive) {
              e.stopPropagation();
              focusOnPanelNodeRef.current(nodeId);
            }
          };

          // High-Fidelity Hover Glow & 3D Scaling
          panelElement.onmouseenter = () => {
            panelElement.style.boxShadow = '0 0 25px rgba(20, 184, 166, 0.6)';
            panelElement.style.borderColor = 'rgba(20, 184, 166, 0.8)';
            gsap.to(cssObject.scale, {
              x: scale * 1.02,
              y: scale * 1.02,
              z: scale * 1.02,
              duration: 0.3,
              ease: 'power2.out'
            });
          };

          panelElement.onmouseleave = () => {
            const opacityVal = parseFloat(transSlider.value);
            panelElement.style.boxShadow = '';
            panelElement.style.borderColor = `rgba(100, 116, 139, ${Math.min(0.7, 0.25 + (1 - opacityVal) * 0.45)})`;
            gsap.to(cssObject.scale, {
              x: scale,
              y: scale,
              z: scale,
              duration: 0.3,
              ease: 'power2.out'
            });
          };
          
          currentPanelObjects.set(nodeId, { cssObject, domElement: panelElement, contentElement });
          setPanelContainers(prev => ({ ...prev, [nodeId]: contentElement }));
        }
      }
    });

    currentPanelObjects.forEach((panelObj, nodeId) => {
      if (!openNodeIds.includes(nodeId)) {
        if (panelObj.cssObject.parent) {
          panelObj.cssObject.parent.remove(panelObj.cssObject);
        }
        // Retest #18 (2026-11-24): three's CSS3DRenderer never removes
        // the element of an object that leaves the scene — renderObject
        // only ever appends elements, and display is set to 'none' only
        // when object.visible === false, never on scene-removal. Without
        // this, a closed panel's 850x750 pointerEvents:auto div stays in
        // the CSS3D overlay at its last transform (for a focused panel:
        // frozen over the centre of the screen) — invisible content,
        // still hit-testable — and swallows taps meant for the orb
        // behind it. Remove the element outright on close.
        panelObj.domElement.remove();
        currentPanelObjects.delete(nodeId);
        setPanelContainers(prev => {
          const next = { ...prev };
          delete next[nodeId];
          return next;
        });
      }
    });

    // Auto-Guided Viewport Tracking: Detect newly opened panel nodes
    // R10-6: on the first sync after mount the open nodes are restored
    // persisted state, not new opens — auto-focusing the last one flew
    // the camera to a panel ("NVK Service Tiers") and hid the orb on
    // every reload. Only user opens after mount get the fly-to.
    // Retest #15 (2026-11-23): a Codex Mode switch opens its preset
    // panels, and the fly-to locked the camera in follow mode on the
    // last one ("Following: System Health"), taking the orb out of
    // frame. Mode-driven opens are not user panel clicks — when
    // orbMode changed since the last sync, skip the fly-to so the
    // camera stays on the orb.
    const isFirstPanelSync = isFirstPanelSyncRef.current;
    isFirstPanelSyncRef.current = false;
    const modeChanged = prevOrbModeRef.current !== orbMode;
    prevOrbModeRef.current = orbMode;
    const newlyOpened = (isFirstPanelSync || modeChanged)
      ? []
      : openNodeIds.filter(id => !prevOpenNodeIdsRef.current.includes(id));
    prevOpenNodeIdsRef.current = openNodeIds;

    if (newlyOpened.length > 0) {
      const targetId = newlyOpened[newlyOpened.length - 1];
      setTimeout(() => {
        focusOnPanelNodeRef.current(targetId);
      }, 100);
    }

  }, [openNodeIds, orbMode, getPanelContent, systemState, onPinPanel, onClosePanel, onTacticalBrief]);
  
  useEffect(() => {
    const group = modeObjectsRef.current;
    group.traverse((obj) => {
      if (obj !== group) {
        if ('geometry' in obj && (obj as any).geometry) {
          ((obj as any).geometry as THREE.BufferGeometry).dispose();
        }
        if ('material' in obj && (obj as any).material) {
          const material = (obj as any).material;
          const disposeMat = (m: any) => {
            if (m.map && typeof m.map.dispose === 'function') {
              m.map.dispose();
            }
            if (typeof m.dispose === 'function') {
              m.dispose();
            }
          };
          if (Array.isArray(material)) {
            material.forEach(disposeMat);
          } else if (material) {
            disposeMat(material);
          }
        }
      }
    });
    while(group.children.length > 0){ 
      group.remove(group.children[0]);
    }
    
    defaultOrbObjectsRef.current.visible = orbMode === OrbMode.HolographicCore;
    
    // A visible central core for modes that don't have a clear one.
    // Retest #13 (2026-11-23): these modes used an INVISIBLE core
    // (a sphere with material.visible = false) as a click target only,
    // so the centre of the stage was empty — no orb visible, nothing
    // to click. The click target is still here (the mesh is named
    // 'core_orb', so the raycaster and the proximity fallback find
    // it), but it is now a small bright sphere the user can SEE and
    // click, like the AgentCore nucleus in Split mode. Radius 1.5
    // keeps it modest inside the particle field.
    const addInvisibleCore = () => {
        const coreGeo = new THREE.SphereGeometry(1.5, 32, 32);
        const coreMat = new THREE.MeshBasicMaterial({ color: 0x00ffb3 });
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.name = 'core_orb';
        group.add(core);
    };


    const createShaderMaterial = (uniforms: any) => new THREE.ShaderMaterial({
        uniforms: {
          ...uniforms,
          uMouse: { value: new THREE.Vector3(-1000, -1000, -1000) },
          uClickPos: { value: new THREE.Vector3(-1000, -1000, -1000) },
          uClickRadius: { value: 0 },
          uClickForce: { value: 0 }
        },
        vertexShader: `
            uniform vec3 uMouse;
            uniform vec3 uClickPos;
            uniform float uClickRadius;
            uniform float uClickForce;
            varying vec3 vNormal;
            void main() {
                vNormal = normalize(normalMatrix * normal);
                vec4 worldPos = modelMatrix * vec4(position, 1.0);
                
                // Hover deformation
                float hoverDist = distance(worldPos.xyz, uMouse);
                float hoverDisp = 0.0;
                if (hoverDist < 8.0 && hoverDist > 0.1) {
                  float f = (8.0 - hoverDist) / 8.0;
                  hoverDisp = f * f * 1.5;
                }

                // Click deformation
                float clickDist = distance(worldPos.xyz, uClickPos);
                float clickDisp = 0.0;
                if (clickDist < uClickRadius && clickDist > 0.1) {
                  float cf = (uClickRadius - clickDist) / uClickRadius;
                  clickDisp = cf * uClickForce * 2.0;
                }

                vec3 newPosition = position + normal * (hoverDisp + clickDisp);
                gl_Position = projectionMatrix * modelViewMatrix * vec4(newPosition, 1.0);
            }
        `,
        fragmentShader: `
            uniform float uTime;
            uniform vec3 uColor1;
            uniform vec3 uColor2;
            varying vec3 vNormal;
            void main() {
                float intensity = pow(0.5 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.0);
                vec3 finalColor = mix(uColor1, uColor2, intensity * (0.5 + sin(uTime * 2.0) * 0.5));
                gl_FragColor = vec4(finalColor, intensity);
            }
        `,
        transparent: true,
        blending: THREE.AdditiveBlending,
    });

    switch (orbMode) {
      case OrbMode.CrystallineMatrix:
        const coreGeo = new THREE.DodecahedronGeometry(2.5, 0);
        const coreMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.8, emissive: 0xaaaaff, emissiveIntensity: 0.3 });
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.name = 'core_orb';
        group.add(core);

        const crystalGeo = new THREE.BoxGeometry(0.3, 0.6, 0.3);
        const numCrystals = IS_MOBILE ? 15 : 40;
        for (let i = 0; i < numCrystals; i++) {
          const crystalMat = new THREE.MeshStandardMaterial({color: new THREE.Color().setHSL(Math.random(), 0.8, 0.6), metalness: 0.1, roughness: 0.2, transparent: true, opacity: 0.7});
          const crystal = new THREE.Mesh(crystalGeo, crystalMat);
          crystal.scale.set(Math.random() * 0.5 + 0.5, Math.random() * 1.5 + 0.5, Math.random() * 0.5 + 0.5);
          const phi = Math.acos(2 * Math.random() - 1);
          const theta = Math.random() * 2 * Math.PI;
          const r = 6 + Math.random() * 2;
          crystal.position.setFromSphericalCoords(r, phi, theta);
          crystal.lookAt(0, 0, 0);
          crystal.userData.rotationSpeed = new THREE.Vector3((Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * 0.02, (Math.random() - 0.5) * 0.02);
          group.add(crystal);
        }
        break;
      case OrbMode.PhotoGallery:
        addInvisibleCore();
        if (photoSources && photoSources.length > 0) {
          photoSources.forEach((src, i) => {
            const loader = new THREE.TextureLoader();
            loader.load(src, (texture) => {
              const aspect = texture.image.width / texture.image.height;
              const photoGeo = new THREE.PlaneGeometry(3 * aspect, 3);
              const photoMat = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
              const photo = new THREE.Mesh(photoGeo, photoMat);
              
              const phi = Math.acos(2 * (i / photoSources.length) - 1);
              const theta = Math.sqrt(photoSources.length * Math.PI) * phi;
              const r = 10;
              photo.position.setFromSphericalCoords(r, phi, theta);
              photo.lookAt(0, 0, 0);
              photo.userData.isPhoto = true;
              photo.userData.originalPos = photo.position.clone();
              group.add(photo);
            });
          });
        } else {
          // Placeholder if no photos
          const placeholderGeo = new THREE.TorusGeometry(8, 0.2, 16, 100);
          const placeholderMat = new THREE.MeshBasicMaterial({ color: 0x333333, wireframe: true });
          group.add(new THREE.Mesh(placeholderGeo, placeholderMat));
        }
        break;
      case OrbMode.EntropicStorm:
      case OrbMode.ChaoticNucleus:
        addInvisibleCore(); // Add invisible core for interaction
        const stormGeo = new THREE.BufferGeometry();
        const stormPositions = [];
        const velocities = [];
        // #33 (Dec 8, 2026): halved from 1200/800 — same FPS cost driver.
        let numParticles = orbMode === OrbMode.ChaoticNucleus ? 600 : 400;
        if (IS_MOBILE) {
          numParticles = Math.floor(numParticles / 4);
        }
        for (let i = 0; i < numParticles; i++) {
          stormPositions.push((Math.random() - 0.5) * 15, (Math.random() - 0.5) * 15, (Math.random() - 0.5) * 15);
          velocities.push(new THREE.Vector3((Math.random()-0.5)*0.1, (Math.random()-0.5)*0.1, (Math.random()-0.5)*0.1));
        }
        stormGeo.setAttribute('position', new THREE.Float32BufferAttribute(stormPositions, 3));
        const stormMat = new THREE.PointsMaterial({color: 0xff4400, size: 0.1, blending: THREE.AdditiveBlending, transparent: true});
        const storm = new THREE.Points(stormGeo, stormMat);
        storm.userData.velocities = velocities;
        group.add(storm);
         if (orbMode === OrbMode.ChaoticNucleus) {
            const shardGeo = new THREE.TetrahedronGeometry(1.5, 0);
            for(let i=0; i < 10; i++){
                const shardMat = new THREE.MeshBasicMaterial({color: 0xffffff, wireframe: true, transparent: true, opacity: 0.3});
                const shard = new THREE.Mesh(shardGeo.clone(), shardMat);
                shard.position.set((Math.random()-0.5)*8, (Math.random()-0.5)*8, (Math.random()-0.5)*8);
                shard.userData.rotSpeed = { x: (Math.random()-0.5)*0.02, y: (Math.random()-0.5)*0.02 };
                group.add(shard);
            }
        }
        break;
      case OrbMode.AethericWeave:
          addInvisibleCore();
          const numStrands = IS_MOBILE ? 5 : 15;
          const tubularSegments = IS_MOBILE ? 80 : 200;
          for(let i=0; i<numStrands; i++) {
              const strandGeo = new THREE.TorusKnotGeometry(6, 0.1, tubularSegments, 16, 2 + Math.floor(Math.random()*3), 3 + Math.floor(Math.random()*4));
              const strandMat = createShaderMaterial({ uTime: {value: 0}, uColor1: {value: new THREE.Color(0x8800ff)}, uColor2: {value: new THREE.Color(0x00ffff)} });
              const strand = new THREE.Mesh(strandGeo, strandMat);
              strand.rotation.set(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);
              group.add(strand);
          }
          break;
      case OrbMode.StarlightConductor:
          const starGeo = new THREE.SphereGeometry(3, IS_MOBILE ? 16 : 32, IS_MOBILE ? 16 : 32);
          const starMat = new THREE.MeshBasicMaterial({color: 0xffffaa, transparent: true, opacity: 0.9});
          const star = new THREE.Mesh(starGeo, starMat);
          star.name = 'core_orb';
          group.add(star);
          const starfieldGeo = new THREE.BufferGeometry();
          const starfieldPos = [];
          const numStarfield = IS_MOBILE ? 500 : 2000;
          for (let i = 0; i < numStarfield; i++) {
              starfieldPos.push((Math.random() - 0.5) * 50, (Math.random() - 0.5) * 50, (Math.random() - 0.5) * 50);
          }
          starfieldGeo.setAttribute('position', new THREE.Float32BufferAttribute(starfieldPos, 3));
          const starfieldMat = new THREE.PointsMaterial({color: 0xffffff, size: 0.08});
          const starfield = new THREE.Points(starfieldGeo, starfieldMat);
          group.add(starfield);
          break;
      case OrbMode.VoidShell:
          const shellGeo = new THREE.SphereGeometry(7, IS_MOBILE ? 24 : 64, IS_MOBILE ? 24 : 64);
          const shellMat = new THREE.MeshStandardMaterial({color: 0x111111, metalness: 0.9, roughness: 0.1, transparent: true, opacity: 0.3, side: THREE.BackSide});
          const shell = new THREE.Mesh(shellGeo, shellMat);
          shell.name = 'core_orb';
          group.add(shell);
          const voidParticleGeo = new THREE.BufferGeometry();
          const voidParticlePos = [];
          const numVoidParticles = IS_MOBILE ? 100 : 300;
          for (let i = 0; i < numVoidParticles; i++) {
              voidParticlePos.push((Math.random() - 0.5) * 13, (Math.random() - 0.5) * 13, (Math.random() - 0.5) * 13);
          }
          voidParticleGeo.setAttribute('position', new THREE.Float32BufferAttribute(voidParticlePos, 3));
          const voidParticleMat = new THREE.PointsMaterial({color: 0x333333, size: 0.05, transparent: true, opacity: 0.5});
          const voidParticles = new THREE.Points(voidParticleGeo, voidParticleMat);
          group.add(voidParticles);
          break;
      case OrbMode.BioLattice:
          addInvisibleCore();
          const nodeGeo = new THREE.SphereGeometry(0.2, IS_MOBILE ? 8 : 12, IS_MOBILE ? 8 : 12);
          const positions = [];
          const latticeSize = IS_MOBILE ? 15 : 40;
          for(let i=0; i<latticeSize; i++) {
              positions.push(new THREE.Vector3((Math.random()-0.5)*15, (Math.random()-0.5)*15, (Math.random()-0.5)*15));
              const nodeMat = new THREE.MeshBasicMaterial({color: 0x00ff88, transparent: true, opacity: 0.8});
              const node = new THREE.Mesh(nodeGeo, nodeMat);
              node.position.copy(positions[i]);
              node.userData.isLatticeNode = true;
              node.userData.latticeIndex = i;
              group.add(node);
          }
          const links: { nodeI: THREE.Mesh, nodeJ: THREE.Mesh }[] = [];
          const segmentPoints: THREE.Vector3[] = [];
          const nodesInGroup = group.children.filter(c => c.userData.isLatticeNode) as THREE.Mesh[];

          for(let i=0; i<latticeSize; i++) {
              for(let j=i+1; j<latticeSize; j++) {
                  if(positions[i].distanceTo(positions[j]) < 4.5) {
                      const nodeI = nodesInGroup.find(n => n.userData.latticeIndex === i);
                      const nodeJ = nodesInGroup.find(n => n.userData.latticeIndex === j);
                      if (nodeI && nodeJ) {
                          links.push({ nodeI, nodeJ });
                          segmentPoints.push(nodeI.position, nodeJ.position);
                      }
                  }
              }
          }
          if (segmentPoints.length > 0) {
              const lineGeo = new THREE.BufferGeometry().setFromPoints(segmentPoints);
              const lineMat = new THREE.LineBasicMaterial({color: 0x00ff88, transparent: true, opacity: 0.2});
              const latticeLinesObj = new THREE.LineSegments(lineGeo, lineMat);
              latticeLinesObj.name = 'lattice_lines';
              latticeLinesObj.userData.isLatticeLineSegments = true;
              latticeLinesObj.userData.links = links;
              group.add(latticeLinesObj);
          }
          break;
      case OrbMode.ResonantSpire:
          const spireContainer = new THREE.Group();
          const spireGeo = new THREE.CylinderGeometry(0, 2.5, 12, IS_MOBILE ? 4 : 6);
          const spireMat = new THREE.MeshStandardMaterial({color: 0x88aaff, metalness: 0.3, roughness: 0.2, transparent: true, opacity: 0.8});
          const spire = new THREE.Mesh(spireGeo, spireMat);
          spire.name = 'core_orb';
          spireContainer.add(spire);

          const tipGeo = new THREE.SphereGeometry(0.5, IS_MOBILE ? 8 : 16, IS_MOBILE ? 8 : 16);
          const tipMat = new THREE.MeshBasicMaterial({color: 0xffffff});
          const tip = new THREE.Mesh(tipGeo, tipMat);
          tip.position.y = 6;
          spireContainer.add(tip);

          // Add resonant rings
          const ringGeo = new THREE.TorusGeometry(4, 0.1, 8, IS_MOBILE ? 24 : 48);
          for(let i=0; i<3; i++){
              const ringMat = new THREE.MeshBasicMaterial({
                  color: new THREE.Color().setHSL(0.6 + i*0.1, 0.9, 0.7),
              });
              const ring = new THREE.Mesh(ringGeo.clone(), ringMat);
              ring.position.y = -4 + i * 3;
              ring.rotation.x = Math.PI / 2;
              ring.scale.setScalar(1 - i * 0.1);
              ring.userData.rotationSpeed = 0.01 + i * 0.005;
              spireContainer.add(ring);
          }
          group.add(spireContainer);
          break;
      case OrbMode.TemporalRift:
          addInvisibleCore();
          const riftPlanesCount = IS_MOBILE ? 2 : 5;
          const riftResolution = IS_MOBILE ? 12 : 32;
          for(let i=0; i<riftPlanesCount; i++) {
              const riftGeo = new THREE.PlaneGeometry(15, 15, riftResolution, riftResolution);
              const riftMat = createShaderMaterial({ uTime: {value: 0}, uColor1: {value: new THREE.Color().setHSL(Math.random(), 0.7, 0.5)}, uColor2: {value: new THREE.Color().setHSL(Math.random(), 0.7, 0.5)} });
              const riftPlane = new THREE.Mesh(riftGeo, riftMat);
              riftPlane.position.set((Math.random()-0.5)*3, (Math.random()-0.5)*3, (Math.random()-0.5)*3);
              riftPlane.rotation.set(Math.random()*Math.PI, Math.random()*Math.PI, Math.random()*Math.PI);
              group.add(riftPlane);
          }
          break;
      case OrbMode.HolographicCore:
          // Retest #14 diagnosis (2026-11-23): the default mode had NO
          // case in this switch, so the mode group stayed empty and the
          // centre was the shader torus's black hollow interior by
          // design. The bright sphere (radius 1.5) sits inside the torus
          // ring (radius 2.8) — a solid bright core with the ring around
          // it — and it is the raycastable 'core_orb' the click handler
          // looks for. Without this case the fix never ran in the mode
          // the app opens in.
          addInvisibleCore();
          break;
    }
  }, [orbMode, systemState.entropy]);

  useEffect(() => {
    if (recenterTrigger > 0 && controlsRef.current && cameraRef.current) {
        focusedNodeIdRef.current = null;
        setFollowedNodeId(null);
        // Retest #17 (2026-11-24): same ownership rule as Focus NVK —
        // kill any in-flight camera tween first.
        gsap.killTweensOf(cameraRef.current.position);
        gsap.killTweensOf(controlsRef.current.target);
        isTransitioningRef.current = true;
        gsap.to(cameraRef.current.position, {
            x: 0,
            y: 0,
            z: 25,
            duration: 1.5,
            ease: "expo.inOut"
        });
        gsap.to(controlsRef.current.target, {
            x: 0,
            y: 0,
            z: 0,
            duration: 1.5,
            ease: "expo.inOut",
            onUpdate: () => controlsRef.current?.update(),
            onComplete: () => { isTransitioningRef.current = false; }
        });
    }
  }, [recenterTrigger]);

  // N4: label for the "Following" chip.
  const followedNode = followedNodeId ? clusterNodes.find((n) => n.id === followedNodeId) : undefined;
  const followedLabel = followedNode?.label || (followedNode ? panels.find((p) => p.id === followedNode.panelId)?.name : undefined) || followedNodeId || '';

  if (rendererError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-950 text-slate-100 p-8 text-center">
        <div className="max-w-md space-y-6">
          {/* CSS orb fallback (mobile-first redesign, 2026-11-27): the
              screen is never an empty black void. When the WebGL canvas
              is black or the context is lost, NVK is still visibly
              present as a glowing orb while the user retries. */}
          {/* The face stays even when the 3D context is lost. */}
          <div className="flex items-center justify-center">
            <NvkAvatarFace mode="still" />
          </div>
          <h2 className="text-2xl font-cinzel font-bold text-rose-400">3D Engine Context Lost</h2>
          <p className="text-slate-400 font-mono text-sm leading-relaxed">
            The browser has reached its WebGL limit or encountered a GPU error. 
            This often happens when too many 3D panels are open simultaneously.
          </p>
          <div className="space-y-3">
            <p className="text-xs text-slate-500 uppercase tracking-widest">Recommended Actions:</p>
            <ul className="text-xs text-slate-400 space-y-1 list-disc list-inside text-left inline-block">
              <li>Close some active 3D panels</li>
              <li>Check if other browser tabs are using WebGL</li>
              <li>Ensure your GPU drivers are up to date</li>
            </ul>
          </div>
          <button 
            onClick={() => {
                setRendererError(false);
                setRetryCount(prev => prev + 1);
            }}
            className="px-6 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-mono text-sm transition-[color,background-color,border-color,text-decoration-color,fill,stroke,box-shadow] shadow-lg hover:shadow-emerald-500/20"
          >
            RETRY INITIALIZATION
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Round 7 (Dec 8, 2026, live failure #1): deterministic 2D
          glow underlay behind the WebGL canvas — pure CSS, no WebGL.
          Same role as in Split: it deepens the green through the
          orb's translucent edges, and it IS the orb when the canvas
          is black or transparent. */}
      <CssOrbGlow />
      <div ref={mountRef} id="codex-orb-canvas-container" className="absolute inset-0 z-10 pointer-events-auto touch-none" />

      {/* NVK avatar face (Dec 8, 2026): the avatar IS the face of the
          OS. Procedural CSS motion for idle/working; the still image
          when its WebP is deployed, the procedural SVG face when it
          404s (Phase 2). It sits in the middle of the glowing green
          core — face + body read as one living AI.
          Pointer-events-none so stage taps still reach the canvas.
          Dec 8, 2026 (live failure #5): the face is z-20, ABOVE the
          open node panels (portaled into the z-10 orb layer) — in
          narrow layout it sat over System Monitor content. While any
          panel is open the face hides; it returns when the last panel
          closes. The face is the orb's identity, not a cover. */}
      {openNodeIds.length === 0 && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none">
          <NvkAvatarFace size={isMobile ? 'mini' : 'stage'} mode={avatarModeForOrbState(nvkOrbState)} />
        </div>
      )}

      {/* Silent-black fallback (phone fix, 2026-11-27): when the watchdog
          finds the canvas black, NVK is still visibly present as a
          glowing CSS orb — no "Context Lost" heading, the context is not
          lost. Pointer-events-none except RETRY, so stage taps still
          reach the canvas. */}
      {blackFallback && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/85 text-center p-8 pointer-events-none">
          {/* The face stays even when 3D is down — the avatar is NVK,
              the shader orb is only its body. Round 7 (Dec 8, 2026,
              live failure #1): the fallback used to show only the
              face + text — no orb. The deterministic CSS glow is the
              orb when WebGL is dead. */}
          <div className="relative w-[min(38vmin,220px)] h-[min(38vmin,220px)] flex items-center justify-center">
            <CssOrbGlow />
            <NvkAvatarFace mode={avatarModeForOrbState(nvkOrbState)} />
          </div>
          <p className="text-slate-400 font-mono text-[11px] mt-6 leading-relaxed max-w-xs">
            3D preview unavailable on this device — showing the NVK orb.
          </p>
          {blackFallbackReason && (
            <p className="text-slate-500 font-mono text-[10px] mt-2 leading-relaxed max-w-xs">
              Reason: {blackFallbackReason}
            </p>
          )}
          <button
            onClick={() => {
              // RETRY: hide the fallback and reveal the live canvas
              // underneath. No re-initialization happens here on
              // purpose — the stage was never re-created on RETRY (the
              // phone retest proved the scene renders while the retired
              // sampler reported black), so RETRY only uncovers it. A
              // real failure (shader error, context loss) re-fires its
              // own hook if it is still present.
              setBlackFallbackReason(null);
              setBlackFallback(false);
            }}
            className="pointer-events-auto mt-5 px-6 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-mono text-sm transition-[color,background-color,border-color,text-decoration-color,fill,stroke,box-shadow] shadow-lg hover:shadow-emerald-500/20"
          >
            RETRY 3D
          </button>
        </div>
      )}
      
      {/* 3D Navigation Controls HUD (Zoom, Focus NVK, Recenter) */}
      {/* Phone fix (2026-11-27): bottom-right put the HUD behind the
          expanded NVK panel on phones (z-1095 sheet covers it) — on
          phones it sits top-left of the stage instead, clear of the
          panel and of the Lattice capsule (top-right). Desktop unchanged.
          Round-2 phone fix (2026-11-27): top-left alone was not enough —
          the HUD is z-500 inside the stage while the console sheet is
          fixed z-1095, so the sheet still painted over it and ate its
          taps. On phones the HUD is z-1100: above the console, below
          the header (1200). Desktop keeps z-500.
          Round-3 (2026-11-27): the HUD column is tall enough to cover
          the expanded console's header and chips, so while the console
          is expanded on phones the HUD hides entirely — the console's
          own "−" button is the way back.
          Round-3 fix (2026-11-27): hiding the HUD also hid Focus NVK,
          the only focus control — so the console header now carries its
          own Focus button, which dispatches 'nvk-focus-orb' and runs
          the same routine as the HUD button below. */}
      <div className={`absolute flex flex-col gap-2 select-none pointer-events-auto ${IS_MOBILE ? (consoleExpanded ? 'hidden' : 'z-[1100] left-3 top-16') : 'z-[500] bottom-24 right-4'}`}>
        <button
          onClick={(e) => {
            e.stopPropagation();
            // N8: damped target-distance zoom on the same clamped camera
            // the wheel uses — no gsap camera tween.
            zoomBy(0.75);
          }}
          className="w-10 h-10 rounded-xl bg-slate-950/85 border border-cyan-500/30 hover:border-cyan-400 text-cyan-400 flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate] shadow-[0_0_15px_rgba(0,255,255,0.2)] active:scale-95"
          title="Zoom In 3D Space"
        >
          <i className="ri-zoom-in-line text-lg"></i>
        </button>

        <button
          onClick={(e) => {
            e.stopPropagation();
            // N8: damped target-distance zoom on the same clamped camera
            // the wheel uses — no gsap camera tween.
            zoomBy(1.33);
          }}
          className="w-10 h-10 rounded-xl bg-slate-950/85 border border-cyan-500/30 hover:border-cyan-400 text-cyan-400 flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate] shadow-[0_0_15px_rgba(0,255,255,0.2)] active:scale-95"
          title="Zoom Out 3D Space"
        >
          <i className="ri-zoom-out-line text-lg"></i>
        </button>

        <button
          onClick={(e) => {
            e.stopPropagation();
            // One routine, two triggers — focusNvk above (also run from
            // the console header's Focus button via 'nvk-focus-orb').
            focusNvk();
          }}
          className="w-10 h-10 rounded-xl bg-slate-950/85 border border-emerald-500/40 hover:border-emerald-400 text-emerald-400 flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate] shadow-[0_0_20px_rgba(16,185,129,0.3)] active:scale-95"
          title="Focus NVK"
        >
          <i className="ri-focus-3-line text-xl"></i>
        </button>

        <button
          onClick={(e) => {
            e.stopPropagation();
            if (cameraRef.current && controlsRef.current) {
              focusedNodeIdRef.current = null;
              setFollowedNodeId(null);
              // Retest #17 (2026-11-24): same ownership rule as Focus
              // NVK — kill any in-flight camera tween first, so a stray
              // or superseded tween cannot outlive this one and drag the
              // camera back to a panel node.
              gsap.killTweensOf(cameraRef.current.position);
              gsap.killTweensOf(controlsRef.current.target);
              isTransitioningRef.current = true;
              gsap.to(cameraRef.current.position, { x: 0, y: 0, z: 25, duration: 1, ease: 'power2.inOut' });
              gsap.to(controlsRef.current.target, { x: 0, y: 0, z: 0, duration: 1, ease: 'power2.inOut', onUpdate: () => controlsRef.current?.update(), onComplete: () => { isTransitioningRef.current = false; } });
              // Phone fix (2026-11-27): same as Focus NVK — collapse the
              // expanded mobile console sheet so the reset orb is visible.
              if (IS_MOBILE) window.dispatchEvent(new CustomEvent('nvk-collapse-console'));
            }
          }}
          className="w-10 h-10 rounded-xl bg-slate-950/85 border border-cyan-500/30 hover:border-cyan-400 text-cyan-400 flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate] shadow-[0_0_15px_rgba(0,255,255,0.2)] active:scale-95"
          title="Reset Viewport"
        >
          <i className="ri-refresh-line text-lg"></i>
        </button>

        {/* N3: visible auto-recenter toggle — rendered only when the parent
            owns the toggle (onToggleAutoRecenter provided). */}
        {onToggleAutoRecenter && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleAutoRecenter();
            }}
            className={`w-10 h-10 rounded-xl bg-slate-950/85 border flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate] shadow-[0_0_15px_rgba(0,255,255,0.2)] active:scale-95 ${autoRecenter ? 'border-emerald-500/60 text-emerald-400' : 'border-slate-600/40 text-slate-500'}`}
            title={autoRecenter ? 'Auto-recenter: ON — camera returns home after 30s idle' : 'Auto-recenter: OFF — camera stays where you leave it'}
            aria-pressed={autoRecenter}
          >
            <i className="ri-home-line text-lg"></i>
          </button>
        )}
      </div>

      {/* N4: "Following" chip — appears after a one-shot focus fly-to,
          releases follow without touching the camera. */}
      {followedNodeId && (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[500] flex items-center gap-2 rounded-full bg-slate-950/85 border border-amber-500/40 px-3 py-1.5 backdrop-blur-md select-none pointer-events-auto">
          <span className="text-xs font-mono text-amber-300">Following: {followedLabel}</span>
          <button
            onClick={(e) => {
              e.stopPropagation();
              focusedNodeIdRef.current = null;
              setFollowedNodeId(null);
            }}
            className="text-slate-400 hover:text-white text-sm leading-none"
            title="Release follow"
            aria-label="Release follow"
          >
            ✕
          </button>
        </div>
      )}

      {Object.entries(panelContainers).map(([nodeId, container]) => 
        createPortal(getPanelContent(nodeId), container, nodeId)
      )}
    </>
  );
};

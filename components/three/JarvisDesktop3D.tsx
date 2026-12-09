import React, { Suspense, useState, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, Stars, PerspectiveCamera, Environment, ContactShadows, Float, Html, Grid } from '@react-three/drei';
import { AgentCore } from './AgentCore';
import { CssOrbGlow } from '../visuals/CssOrbGlow';
import * as THREE from 'three';
import { AgentCoreState, GlyphInstance, GlyphToolDefinition } from '../../types';
import { NVKSpaceBridge } from '../../integration/spaceBridge';
import { useSystemState } from '../../context/SystemContext';
import { reportOrbFps, ORB_QUALITY_CONFIGS, type OrbQuality } from '../../services/orbPerformance';

interface JarvisDesktop3DProps {
  agentState: AgentCoreState;
  activeGlyphs: GlyphInstance[];
  selectedGlyphId?: string;
  onGlyphClick?: (id: string) => void;
  onCloseGlyph?: (id: string) => void;
  onExtrudeGlyph?: (glyph: GlyphInstance) => void;
  setBridge?: (bridge: NVKSpaceBridge) => void;
  onOrbClick?: () => void;
}

const OrbitingGlyph: React.FC<{
  glyph: GlyphInstance;
  index: number;
  total: number;
  isFocused: boolean;
  onClick: () => void;
}> = ({ glyph, index, total, isFocused, onClick }) => {
  const meshRef = useRef<THREE.Group>(null);
  const orbitRadius = isFocused ? 5 : 8;
  const orbitSpeed = 0.2 + (index * 0.05);
  
  useFrame((state) => {
    if (meshRef.current && !isFocused) {
      const t = state.clock.getElapsedTime() * orbitSpeed;
      const angle = (index / total) * Math.PI * 2 + t;
      meshRef.current.position.x = Math.cos(angle) * orbitRadius;
      meshRef.current.position.z = Math.sin(angle) * orbitRadius;
      meshRef.current.position.y = Math.sin(t * 0.5) * 1.5;
      meshRef.current.rotation.y += 0.01;
    } else if (meshRef.current && isFocused) {
      // Smoothly move to front center
      meshRef.current.position.lerp(new THREE.Vector3(0, 0, 8), 0.1);
      meshRef.current.rotation.y = Math.sin(state.clock.getElapsedTime() * 0.5) * 0.2;
    }
  });

  return (
    <group ref={meshRef} onClick={(e) => { e.stopPropagation(); onClick(); }}>
      <Float speed={2} rotationIntensity={0.5} floatIntensity={1}>
        <mesh>
          <icosahedronGeometry args={[0.5, 1]} />
          <meshStandardMaterial 
            color={glyph.color} 
            emissive={glyph.color} 
            emissiveIntensity={isFocused ? 2 : 0.5}
            transparent
            opacity={0.8}
            wireframe
          />
        </mesh>
        
        {/* Holographic Label */}
        <Html position={[0, 0.8, 0]} center distanceFactor={10}>
          <div className={`px-2 py-1 rounded border backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate] duration-500 cursor-pointer ${isFocused ? 'scale-125 border-cyan-400 bg-cyan-950/40' : 'border-white/10 bg-black/40'}`}>
            <span className={`text-[10px] font-mono whitespace-nowrap uppercase tracking-widest ${isFocused ? 'text-cyan-400' : 'text-white/60'}`}>
              {glyph.name}
            </span>
          </div>
        </Html>

        {isFocused && (
          <Html position={[0, -1.5, 0]} center distanceFactor={12}>
             <div className="w-[88vw] sm:w-[420px] max-h-[280px] sm:max-h-[340px] bg-slate-950/95 border border-cyan-500/40 rounded-xl shadow-2xl p-3 sm:p-4 overflow-hidden relative group">
                <div className="flex justify-between items-center mb-2 pb-1.5 border-b border-white/10">
                   <span className="text-[10px] font-mono text-cyan-400 uppercase tracking-widest truncate">{glyph.name} // NODE_ALPHA</span>
                   <button onClick={(e) => { e.stopPropagation(); onClick(); }} className="w-11 h-11 -m-3 rounded-full bg-slate-800 hover:bg-rose-500/80 text-white/70 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0" aria-label="Close node">
                      <i className="ri-close-line text-xs font-bold"></i>
                   </button>
                </div>
                <div className="h-[200px] sm:h-[260px] overflow-y-auto custom-scrollbar text-xs">
                   {glyph.content || <div className="text-slate-500 italic p-4 text-center font-mono text-[10px]">Neural data stream initializing...</div>}
                </div>
             </div>
          </Html>
        )}
      </Float>
    </group>
  );
};

const PerformanceScaler: React.FC<{
  onFpsUpdate: (fps: number) => void;
  onDprUpdate: (dpr: number) => void;
  initialDpr: number;
}> = ({ onFpsUpdate, onDprUpdate, initialDpr }) => {
  const lastTime = useRef(performance.now());
  const frames = useRef(0);
  const accumulatedTime = useRef(0);
  const currentDpr = useRef(initialDpr);
  const lastScaleTime = useRef(performance.now());

  useFrame(() => {
    const now = performance.now();
    const delta = now - lastTime.current;
    lastTime.current = now;

    frames.current++;
    accumulatedTime.current += delta;

    // Calculate FPS every 30 frames (approx. 0.5s at 60fps)
    if (frames.current >= 30) {
      // Round 12 (Dec 9, 2026, live failure — split core glow):
      // `fps` used to be declared INSIDE the stall-guard block below,
      // but the DPR branch underneath read it OUTSIDE that block —
      // a ReferenceError ("fps is not defined") thrown from the render
      // loop on every 30-frame window after the first 3s, live in the
      // round-11 build. The DPR branch never ran (and the frame's
      // render was skipped). `fps` is hoisted to this block and the
      // DPR branch only runs when a valid window was measured, so a
      // stalled window still feeds no bogus 0 to the guard.
      let fps: number | null = null;
      // Dec 8, 2026 (live failure #1): a stalled window — tab
      // backgrounded, first paint, shader compile — stretches to
      // seconds and reports as 0–9 FPS. A stall is not a frame rate:
      // skip the window instead of feeding a bogus 0 to the guard and
      // the badge (the wild 9/60/6/8/0/7 swings the live test saw).
      if (accumulatedTime.current > 0 && accumulatedTime.current <= 3000) {
        const fpsValue = Math.round((frames.current * 1000) / accumulatedTime.current);
        fps = Math.min(120, Math.max(0, fpsValue));
        onFpsUpdate(fps);
      }

      frames.current = 0;
      accumulatedTime.current = 0;

      // Adjust dpr based on FPS performance every 3 seconds to avoid visual jittering
      // Round 5: the floor is 0.75, not 0.6 — the guard's minimal
      // config floors DPR at 0.75 so the core keeps its glow; a
      // scaler step to 0.6 would undercut it and alias the streams
      // into a flat wash.
      if (fps !== null && now - lastScaleTime.current > 3000) {
        if (fps < 50) {
          // Frame rate is dropping below 50 FPS: scale down quality
          if (currentDpr.current > 0.75) {
            const nextDpr = parseFloat((currentDpr.current - 0.15).toFixed(2));
            currentDpr.current = Math.max(0.75, nextDpr);
            onDprUpdate(currentDpr.current);
            lastScaleTime.current = now;
          }
        } else if (fps > 58) {
          // Perfect frame rate: scale up quality to increase fidelity, up to 1.5
          if (currentDpr.current < 1.5) {
            const nextDpr = parseFloat((currentDpr.current + 0.1).toFixed(2));
            currentDpr.current = Math.min(1.5, nextDpr);
            onDprUpdate(currentDpr.current);
            lastScaleTime.current = now;
          }
        }
      }
    }
  });

  return null;
};

const CanvasResizeHandler: React.FC = () => {
  const { camera, gl, size } = useThree();
  useEffect(() => {
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.aspect = size.width / size.height;
      camera.updateProjectionMatrix();
    }
    gl.setSize(size.width, size.height);
  }, [size, camera, gl]);
  return null;
};

/**
 * Round 5 correction — this component IS the render loop, not a
 * duplicate of one. A useFrame subscriber with a positive render
 * priority takes over rendering from React Three Fiber (frameloop
 * "always" does NOT also render when a priority-1 subscriber exists),
 * so there is exactly one render per frame here. Do NOT "fix" it by
 * removing this call: the scene would still render once per frame
 * via R3F, but the 1 Hz background throttle (tab hidden) would be
 * lost. The real FPS cost is the scene itself (Environment preset,
 * Stars, particles), addressed by the guard quality wiring, not by
 * this component.
 */
const ThrottledRenderer: React.FC<{ isTabVisible: boolean }> = ({ isTabVisible }) => {
  const lastRenderTime = useRef(0);

  useFrame((state) => {
    const now = performance.now();
    
    if (!isTabVisible) {
      // Out of focus: dynamically reduce the render frequency to 1 frame per 1000ms (1 Hz) to drastically optimize GPU/CPU cycles
      if (now - lastRenderTime.current < 1000) {
        return;
      }
    }
    
    lastRenderTime.current = now;
    state.gl.render(state.scene, state.camera);
  }, 1);

  return null;
};
const CameraController: React.FC<{
  targetDistance: number;
  setTargetDistance: React.Dispatch<React.SetStateAction<number>>;
  resetTrigger: boolean;
  setResetTrigger: React.Dispatch<React.SetStateAction<boolean>>;
  controlsRef: React.RefObject<any>;
  isMobile: boolean;
}> = ({ targetDistance, setTargetDistance, resetTrigger, setResetTrigger, controlsRef, isMobile }) => {
  const { camera } = useThree();

  useFrame(() => {
    if (!controlsRef.current) return;
    const controls = controlsRef.current;
    const target = controls.target;

    // 1. Smoothly handle Reset
    if (resetTrigger) {
      // Round 12 (Dec 9, 2026, live failure — split core glow): the
      // mobile reset distance is 16, not 25 — the mobile camera sits
      // at 16 (see the PerspectiveCamera below).
      const defaultPos = new THREE.Vector3(0, 0, isMobile ? 16 : 20);
      const defaultTarget = new THREE.Vector3(0, 0, 0);

      camera.position.lerp(defaultPos, 0.08);
      controls.target.lerp(defaultTarget, 0.08);
      controls.update();

      // Stop once we are very close to default
      if (camera.position.distanceTo(defaultPos) < 0.1 && controls.target.distanceTo(defaultTarget) < 0.1) {
        camera.position.copy(defaultPos);
        controls.target.copy(defaultTarget);
        setResetTrigger(false);
        // Sync targetDistance with current distance
        const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
        setTargetDistance(dir.length());
      }
      return;
    }

    // 2. Smoothly handle Zoom
    const dir = new THREE.Vector3().subVectors(camera.position, target);
    const currentDist = dir.length();
    
    // If the difference between target distance and current distance is notable, lerp it!
    if (Math.abs(currentDist - targetDistance) > 0.05) {
      const lerpedDist = THREE.MathUtils.lerp(currentDist, targetDistance, 0.12);
      dir.normalize().multiplyScalar(lerpedDist);
      camera.position.copy(target).add(dir);
      controls.update();
    }
  });

  return null;
};

export const JarvisDesktop3D: React.FC<JarvisDesktop3DProps> = ({ 
  agentState,
  activeGlyphs,
  selectedGlyphId,
  onGlyphClick,
  onExtrudeGlyph,
  setBridge,
  onOrbClick
}) => {
  const sceneRef = useRef<THREE.Scene>(null);
  const coreRef = useRef<any>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const { isMobile, performanceTier } = useSystemState();
  const bridgeCreated = useRef(false);

  const [webglSupported, setWebglSupported] = useState<boolean | null>(null);
  const [webglError, setWebglError] = useState<string>('');
  const [isTabVisible, setIsTabVisible] = useState(true);

  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsTabVisible(document.visibilityState === 'visible');
    };
    const handleFocus = () => setIsTabVisible(true);
    const handleBlur = () => setIsTabVisible(false);

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('blur', handleBlur);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  useEffect(() => {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (!gl) {
        setWebglSupported(false);
        setWebglError('WebGL rendering context could not be acquired. Hardware acceleration might be disabled or your browser/device GPU is unsupported.');
      } else {
        setWebglSupported(true);
      }
    } catch (err: any) {
      setWebglSupported(false);
      setWebglError(err?.message || 'WebGL check threw an unexpected exception.');
    }
  }, []);

  useEffect(() => {
    if (!containerRef.current) return;
    const observer = new ResizeObserver(() => {
      // Container resized, keeps WebGL viewport synced without re-initialization
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  // Dynamic performance scaling states
  const [localPerformanceTier, setLocalPerformanceTier] = useState<'low' | 'high'>(performanceTier === 'low' ? 'low' : 'high');
  const [dpr, setDpr] = useState<number>(performanceTier === 'low' ? 0.75 : 1.0);
  const [fps, setFps] = useState<number>(60);
  // #33 + #48 (Dec 8, 2026): the orb guard. The PerformanceScaler's
  // FPS windows feed reportOrbFps; two windows under 15 FPS step the
  // quality down (bloom/particles/DPR cut) and the monitor says so.
  // The guard's DPR is authoritative while degraded — the scaler's
  // own DPR steps only run at full quality.
  const [perfQuality, setPerfQuality] = useState<OrbQuality>('full');
  // Dec 8, 2026 (live failure #1): the badge showed raw 30-frame
  // windows (9, 60, 6, 8, 0, 7) — a single slow window is noise, not
  // the frame rate. An exponential moving average (α = 0.5) smooths
  // the display AND the guard feed; sustained low FPS still steps
  // down, a one-window dip does not.
  const fpsEmaRef = useRef<number | null>(null);
  const handleFpsUpdate = (nextFps: number) => {
    const smoothed = fpsEmaRef.current === null ? nextFps : Math.round(fpsEmaRef.current * 0.5 + nextFps * 0.5);
    fpsEmaRef.current = smoothed;
    setFps(smoothed);
    const state = reportOrbFps(smoothed);
    if (state.quality !== perfQuality) {
      setPerfQuality(state.quality);
      const cfg = ORB_QUALITY_CONFIGS[state.quality];
      setDpr(cfg.dpr);
      setLocalPerformanceTier(state.quality === 'full' ? 'high' : 'low');
    }
  };
  // Visual/UX round (2026-11-27): the FPS/DPR/TIER chip is real telemetry
  // but it read as debug chrome on the hero stage — collapsed to one dot
  // + FPS, tap to expand the details.
  const [showPerfDetails, setShowPerfDetails] = useState(false);

  // Smooth zoom and reset states
  const controlsRef = useRef<any>(null);
  const lastKnownDistance = useRef<number>(isMobile ? 16 : 20);
  const [targetDistance, setTargetDistance] = useState<number>(isMobile ? 16 : 20);
  const [resetTrigger, setResetTrigger] = useState<boolean>(false);

  // Sync with initial system performance tier changes
  useEffect(() => {
    setLocalPerformanceTier(performanceTier === 'low' ? 'low' : 'high');
    setDpr(performanceTier === 'low' ? 0.75 : 1.0);
    setTargetDistance(isMobile ? 16 : 20);
  }, [performanceTier, isMobile]);

  const handleDprUpdate = (newDpr: number) => {
    // Round 5: the guard's DPR is authoritative while degraded.
    // The PerformanceScaler keeps firing its own DPR steps on low
    // FPS — without this gate it overrode the guard's minimal DPR
    // (0.75) with its own steps down toward 0.6, undercutting the
    // glow floor the guard is supposed to hold.
    if (perfQuality !== 'full') return;
    setDpr(newDpr);
    // If resolution falls below 1.0x dpr, automatically turn off heavy visual components to keep frame rate high
    if (newDpr < 1.0 && localPerformanceTier === 'high') {
      setLocalPerformanceTier('low');
    } else if (newDpr >= 1.0 && localPerformanceTier === 'low' && performanceTier !== 'low') {
      setLocalPerformanceTier('high');
    }
  };

  // Use a ref to keep track of the latest props without triggering effect re-runs
  const latestProps = useRef({ agentState, activeGlyphs, selectedGlyphId, onExtrudeGlyph });
  useEffect(() => {
    latestProps.current = { agentState, activeGlyphs, selectedGlyphId, onExtrudeGlyph };
  });

  useEffect(() => {
    if (sceneRef.current && setBridge && !bridgeCreated.current) {
      // Mocked agent core controls for the bridge
      const agentCoreControls = {
        get state() { return latestProps.current.agentState },
        setCoreState: (s: any) => console.log(`[CORE] Forced State Change: ${s}`)
      };

      const glyphControls = {
        extrudeGlyph: (def: GlyphToolDefinition) => {
          const id = `glyph-${Date.now()}`;
          const newGlyph: GlyphInstance = {
            id,
            name: def.name,
            color: def.color || '#00E5FF',
            type: 'glyph',
            toolDefinition: def
          };
          latestProps.current.onExtrudeGlyph?.(newGlyph);
          return id;
        },
        getAllGlyphs: () => latestProps.current.activeGlyphs,
        getFocusedGlyphs: () => latestProps.current.activeGlyphs.filter(g => g.id === latestProps.current.selectedGlyphId)
      };

      const bridge = new NVKSpaceBridge(sceneRef.current, agentCoreControls, glyphControls);
      setBridge(bridge);
      bridgeCreated.current = true;
    }
  }, [sceneRef.current, !!setBridge]); // Minimal dependencies to prevent loops

  if (webglSupported === false) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 p-6 text-center select-none font-mono">
        <div className="max-w-md w-full bg-slate-900/90 border border-rose-500/30 rounded-2xl p-6 backdrop-blur-xl shadow-[0_0_30px_rgba(244,63,94,0.15)]">
          <div className="w-16 h-16 rounded-full border border-rose-500/20 bg-rose-500/5 flex items-center justify-center mb-6 mx-auto animate-pulse">
            <i className="ri-error-warning-line text-rose-400 text-3xl"></i>
          </div>
          <h2 className="text-xs uppercase tracking-widest text-rose-400 font-bold mb-2">
            NVK-OS // WebGL Initialization Fault
          </h2>
          <div className="h-px bg-rose-500/20 my-4 w-full" />
          <p className="text-slate-400 text-[10px] uppercase leading-relaxed text-left mb-4 bg-black/40 border border-white/5 rounded px-3 py-2.5">
            Diagnostics: {webglError || 'Hardware context unavailable. WebGL context acquisition returned null.'}
          </p>
          <div className="text-slate-500 text-[9px] text-left uppercase space-y-2 leading-relaxed">
            <div className="text-rose-400/80 font-bold mb-1">// TROUBLESHOOTING CHECKLIST:</div>
            <div>1. Ensure "Use graphics acceleration when available" is enabled in browser system settings.</div>
            <div>2. Visit chrome://flags and search for "Override software rendering list" (toggle to enabled).</div>
            <div>3. Check if your device GPU driver is updated to the latest stable release.</div>
          </div>
          
          <div className="mt-6 flex flex-col gap-2">
            <button 
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 font-bold uppercase tracking-widest text-[9px] rounded-lg transition-colors cursor-pointer"
            >
              Retry Initialization
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div 
      ref={containerRef}
      className="absolute inset-0 z-0 bg-slate-950 select-none pointer-events-auto"
      onDoubleClick={(e) => {
        const target = e.target as HTMLElement;
        if (target.tagName === 'CANVAS' || target.classList.contains('bg-slate-950')) {
          setResetTrigger(true);
        }
      }}
    >
      {/* Round 7 (Dec 8, 2026, live failure #1): deterministic 2D
          glow underlay — pure CSS, no WebGL. When the shader orb
          renders it shows through the translucent edges and deepens
          the green; when the canvas is black/transparent the CSS orb
          IS the orb. The face sits above it. */}
      <CssOrbGlow />
      {/* High-Tech Diagnostic HUD for performance scaling telemetry —
          collapsed to a dot + FPS by default (tap to expand DPR/TIER). */}
      <button
        onClick={(e) => { e.stopPropagation(); setShowPerfDetails(v => !v); }}
        title={showPerfDetails ? 'Hide performance details' : 'Show performance details'}
        aria-expanded={showPerfDetails}
        className="absolute top-[68px] left-4 z-10 font-mono tabular-nums text-[10px] text-cyan-400/80 bg-slate-950/80 border border-cyan-500/20 rounded px-2.5 py-1.5 backdrop-blur-md shadow-[0_0_15px_rgba(6,182,212,0.15)] flex items-center gap-3 select-none transition-colors duration-300 hover:text-cyan-400 hover:border-cyan-500/40 min-h-[44px] cursor-pointer"
      >
        <div className="flex items-center gap-1.5">
          <span className={`w-1.5 h-1.5 rounded-full ${fps >= 55 ? 'bg-emerald-500 animate-pulse' : fps >= 40 ? 'bg-amber-500 animate-pulse' : 'bg-rose-500 animate-pulse'}`} />
          <span>{fps} FPS</span>
        </div>
        {showPerfDetails && (
          <>
            <div className="w-px h-3 bg-white/10" />
            <div>DPR: {dpr.toFixed(2)}x</div>
            <div className="w-px h-3 bg-white/10" />
            <div className="uppercase">TIER: {localPerformanceTier}</div>
            {perfQuality !== 'full' && (
              <>
                <div className="w-px h-3 bg-white/10" />
                <div className="uppercase text-amber-400">Reduced: {perfQuality} (FPS &lt; 15)</div>
              </>
            )}
          </>
        )}
      </button>

      {/* 3D Navigation Control Pad */}
      <div className="absolute bottom-24 right-4 z-10 flex flex-col gap-2.5 select-none md:bottom-28">
        <button 
          onClick={(e) => {
            e.stopPropagation();
            setTargetDistance(prev => Math.max(8, prev - 4));
          }}
          className="w-11 h-11 rounded-lg bg-slate-950/85 border border-cyan-500/20 hover:border-cyan-400/60 text-cyan-400/80 hover:text-cyan-300 flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate,box-shadow] duration-200 hover:shadow-[0_0_12px_rgba(6,182,212,0.25)] active:scale-95 shadow-lg"
          title="Zoom In"
        >
          <i className="ri-add-line text-lg"></i>
        </button>
        <button 
          onClick={(e) => {
            e.stopPropagation();
            setTargetDistance(prev => Math.min(isMobile ? 55 : 35, prev + 4));
          }}
          className="w-11 h-11 rounded-lg bg-slate-950/85 border border-cyan-500/20 hover:border-cyan-400/60 text-cyan-400/80 hover:text-cyan-300 flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate,box-shadow] duration-200 hover:shadow-[0_0_12px_rgba(6,182,212,0.25)] active:scale-95 shadow-lg"
          title="Zoom Out"
        >
          <i className="ri-subtract-line text-lg"></i>
        </button>
        <button 
          onClick={(e) => {
            e.stopPropagation();
            setResetTrigger(true);
          }}
          className="w-11 h-11 rounded-lg bg-slate-950/85 border border-cyan-500/20 hover:border-cyan-400/60 text-cyan-400/80 hover:text-cyan-300 flex items-center justify-center backdrop-blur-md transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate,box-shadow] duration-200 hover:shadow-[0_0_12px_rgba(6,182,212,0.25)] active:scale-95 shadow-lg"
          title="Reset Viewport"
        >
          <i className="ri-refresh-line text-base"></i>
        </button>
      </div>

      {/* Vignette: darkens the stage edges so the orb and glyphs read
          against depth. pointer-events-none — the canvas keeps every tap. */}
      <div className="absolute inset-0 z-[5] pointer-events-none" style={{ background: 'radial-gradient(ellipse at center, transparent 52%, rgba(2, 6, 23, 0.6) 100%)' }} aria-hidden="true" />

      {/* Round 9 (Dec 8, 2026, live failure #1): the canvas MUST be
          transparent — the deterministic CSS orb (CssOrbGlow) is the
          orb whenever the scene draws nothing, and an opaque black
          canvas over it is exactly the "large flat black disc" the
          live test saw. alpha:true + clear alpha 0 (r3f default clear
          alpha with alpha:true) + a transparent wrapper: the CSS glow
          shows through every empty pixel. */}
      <Canvas shadows={false} dpr={dpr} gl={{ alpha: true, antialias: true }} style={{ background: 'transparent' }} onCreated={({ scene }) => { (sceneRef.current as any) = scene; }}>
        <PerspectiveCamera makeDefault position={[0, 0, isMobile ? 16 : 20]} fov={isMobile ? 65 : 50} />
        <OrbitControls 
          ref={controlsRef}
          enableRotate={true}
          enablePan={false} 
          enableZoom={true} 
          minDistance={8} 
          maxDistance={isMobile ? 55 : 35}
          enableDamping={true}
          dampingFactor={0.08}
          rotateSpeed={isMobile ? 1.4 : 0.9}
          zoomSpeed={isMobile ? 1.5 : 1.1}
          onChange={() => {
            if (controlsRef.current && !resetTrigger) {
              const controls = controlsRef.current;
              const dir = new THREE.Vector3().subVectors(controls.object.position, controls.target);
              const dist = dir.length();
              lastKnownDistance.current = dist;
              setTargetDistance(dist);
            }
          }}
        />

        <Suspense fallback={<Html center><div className="text-white">Loading 3D...</div></Html>}>
          <PerformanceScaler 
            onFpsUpdate={handleFpsUpdate} 
            onDprUpdate={handleDprUpdate} 
            initialDpr={performanceTier === 'low' ? 0.75 : 1.0}
          />
          <CanvasResizeHandler />
          <ThrottledRenderer isTabVisible={isTabVisible} />
          <CameraController 
            targetDistance={targetDistance}
            setTargetDistance={setTargetDistance}
            resetTrigger={resetTrigger}
            setResetTrigger={setResetTrigger}
            controlsRef={controlsRef}
            isMobile={isMobile}
          />
          {/* Visual round (2026-11-27): fog + a faint grid floor give the
              stage depth — the orb reads against space, not a black box. */}
          <fog attach="fog" args={['#020617', 18, 55]} />
          <Stars radius={100} depth={50} count={localPerformanceTier === 'low' ? 150 : 1500} factor={4} saturation={0} fade speed={1} />
          {localPerformanceTier !== 'low' ? (
            <Environment preset="city" />
          ) : (
            <directionalLight intensity={1.5} position={[10, 10, 10]} />
          )}
          <ambientLight intensity={1.2} />
          <directionalLight intensity={2.5} position={[15, 25, 15]} color="#ffffff" />
          <pointLight position={[0, 0, 0]} intensity={6.0} color="#00ffb3" distance={15} />
          
          {/* The orb is the product's face — it must be unmissable in the
              default Split view. Retest #13 (2026-11-23): the stage is
              only 32vh tall and the camera sits at distance 20, so the
              default size-1.0 orb was a ~35px dot the tester could not
              see or click. Size 2.5 makes it ~60-95px in the stage
              (diameter 5 units at distance 20, fov 50 — 27% of stage
              height), clearly visible and clickable, while staying
              well inside the glyph orbit (radius 8). Phase 2 (Dec 8,
              2026): this only holds because AgentCore scales
              pulse-only now — the old `size * pulse` scale made the
              effective radius size^2 (6.25), ~67% of stage height,
              and buried the shells/rings/particles. See agentCoreRadii.
              Round 12 (Dec 9, 2026, live failure — split core glow):
              the desktop numbers above never held on a phone. Mobile
              runs distance 25, fov 65, so the same size-2.5 core was
              5 / (2*25*tan(32.5°)) = 15.7% of the stage — ~45px in a
              288px stage — and the 44px face (App.tsx, fixed 'mini')
              covered 98% of its diameter: the live test saw a small
              black face disc with a faint green rim, not an orb. The
              immersive orb is 26% of a full-screen viewport; the
              split core must be comparably present in its own stage.
              Mobile now runs size 4.0 at distance 16: diameter 8 /
              (2*16*tan(32.5°)) = 39% of stage height (~113px in a
              288px stage), the 44px face covers 39% of it (a centre
              mark, like immersive), and the outer ring (1.78*4 = 7.1)
              stays inside the glyph orbit (radius 8). Desktop keeps
              size 2.5 at distance 20 (27%, ~97px) — the proportion
              that already matches immersive. */}
          <AgentCore state={agentState} size={isMobile ? 4.0 : 2.5} onOrbClick={onOrbClick} quality={perfQuality} />

          {activeGlyphs.map((glyph, index) => (
            <OrbitingGlyph 
              key={glyph.id}
              glyph={glyph}
              index={index}
              total={activeGlyphs.length}
              isFocused={selectedGlyphId === glyph.id}
              onClick={() => onGlyphClick?.(glyph.id)}
            />
          ))}

          {localPerformanceTier !== 'low' && (
            <ContactShadows position={[0, -10, 0]} opacity={0.4} scale={40} blur={2} far={15} />
          )}
          <Grid
            position={[0, -10, 0]}
            args={[40, 40]}
            cellSize={1}
            cellThickness={0.6}
            cellColor="#0e7490"
            sectionSize={5}
            sectionThickness={1}
            sectionColor="#22d3ee"
            fadeDistance={45}
            fadeStrength={2}
            infiniteGrid
          />
        </Suspense>
      </Canvas>
    </div>
  );
};

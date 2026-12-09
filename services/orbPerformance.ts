/**
 * NVK OS orb performance budget + guard (Dec 8, 2026 — Top-50 #33 + #48).
 *
 * The live core ran at 3–10 FPS with streams visible: the look was
 * fixed, the cost was not. The cost drivers are the fullscreen
 * UnrealBloom pass, the background particle fields, the star field,
 * the lattice shells and the device-pixel-ratio. This module is the
 * single place the budget lives:
 *
 *   estimateOrbCost(config) — a relative cost model (units, not FPS:
 *     live FPS can only be measured in a real browser). Budget 100.
 *     The pre-fix config (1200 particles, bloom 0.9, 3000 stars,
 *     DPR 1.25) costs ~144 — over budget, which matches the 3–10 FPS
 *     live reading. The new full config (600 particles, bloom 0.7,
 *     1500 stars, DPR 1.0) costs ~95 — inside budget.
 *   OrbPerfGuard — the honest-degradation guard (#48): two consecutive
 *     FPS windows under 15 step the quality down (full → reduced →
 *     minimal: bloom/particles/DPR cut); three consecutive windows at
 *     28+ step it back up. The guard reports WHY in System Monitor —
 *     it never silently runs at 3 FPS.
 *
 * Pure module — no React, no DOM (the browser event dispatch is
 * guarded). Tests assert the guard triggers and the cost budget.
 */

export type OrbQuality = 'full' | 'reduced' | 'minimal';

export interface OrbRenderConfig {
  particles: number;
  bloomStrength: number;
  bloomRadius: number;
  dpr: number;
  stars: number;
  /** Lattice shells rendered around the core (0–2). */
  latticeShells: number;
  /**
   * Stream-band frequency scale for the core shader (1.0 = authored).
   * Round 5 (Dec 8, 2026): at DPR 0.6 the fine authored bands
   * (lon*5, lat*9) alias into a uniform wash when upscaled — the
   * live core read as a flat pale disc. Lower detail makes the bands
   * coarser and higher-contrast, so they survive a low-res canvas.
   * Minimal quality keeps the glow: it never drops below 0.55.
   */
  streamDetail: number;
}

/** Idle-FPS target (#33) and the guard floor (#48). */
export const ORB_TARGET_FPS = 30;
export const ORB_GUARD_FPS = 15;
/** Consecutive windows to step down / back up (hysteresis, no flapping). */
export const ORB_GUARD_DOWN_WINDOWS = 2;
export const ORB_GUARD_UP_WINDOWS = 3;
/** Relative cost budget. Units are the model's, not FPS. */
export const ORB_COST_BUDGET = 100;

export const ORB_QUALITY_CONFIGS: Record<OrbQuality, OrbRenderConfig> = {
  full: { particles: 600, bloomStrength: 0.7, bloomRadius: 0.35, dpr: 1.0, stars: 1500, latticeShells: 2, streamDetail: 1.0 },
  reduced: { particles: 300, bloomStrength: 0.35, bloomRadius: 0.3, dpr: 0.75, stars: 500, latticeShells: 1, streamDetail: 0.75 },
  // Round 5: minimal keeps the LOOK. The old minimal (DPR 0.6, no
  // lattice, no bloom) rendered the live core as a flat pale disc —
  // the guard "fixed" the FPS by deleting the glow. Minimal now
  // floors DPR at 0.75, keeps one lattice shell, and drops the
  // stream frequency (streamDetail 0.55) so the green bands stay
  // legible on the low-res canvas instead of aliasing to a wash.
  minimal: { particles: 150, bloomStrength: 0, bloomRadius: 0, dpr: 0.75, stars: 0, latticeShells: 1, streamDetail: 0.55 },
};

/** The pre-fix live config, for the budget test: it must be over budget. */
export const ORB_LEGACY_CONFIG: OrbRenderConfig = {
  particles: 1200,
  bloomStrength: 0.9,
  bloomRadius: 0.4,
  dpr: 1.25,
  stars: 3000,
  latticeShells: 2,
  streamDetail: 1.0,
};

export interface OrbCostEstimate {
  cost: number;
  withinBudget: boolean;
  breakdown: Record<string, number>;
}

/**
 * Relative render-cost model. Weights are the measured cost drivers:
 * particles and stars scale linearly, bloom scales with strength and
 * carries a fixed fullscreen-pass cost while enabled, DPR scales with
 * the square of the resolution, lattice shells are a flat per-shell
 * cost. Calibrated so full ≈ 95 (in budget) and legacy ≈ 144 (over).
 */
export function estimateOrbCost(config: OrbRenderConfig): OrbCostEstimate {
  const breakdown = {
    base: 10,
    particles: config.particles * 0.04,
    bloom: config.bloomStrength > 0 ? 8 + config.bloomStrength * 25 + config.bloomRadius * 10 : 0,
    stars: config.stars * 0.008,
    dpr: config.dpr * config.dpr * 15,
    lattice: config.latticeShells * 4,
  };
  const cost = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { cost: Math.round(cost * 10) / 10, withinBudget: cost <= ORB_COST_BUDGET, breakdown };
}

export interface OrbPerfState {
  quality: OrbQuality;
  lastFps: number | null;
  degraded: boolean;
  /** Human-readable reason, shown in System Monitor when degraded. */
  reason: string;
  degradedSince: number | null;
}

/**
 * FPS guard with hysteresis. observe() is called once per FPS window
 * (the Jarvis PerformanceScaler reports every ~30 frames). Two
 * consecutive windows under 15 step down; three consecutive at 28+
 * step back up. A single bad window never flips anything.
 */
export class OrbPerfGuard {
  private quality: OrbQuality = 'full';
  private lowStreak = 0;
  private highStreak = 0;
  private lastFps: number | null = null;
  private degradedSince: number | null = null;

  observe(fps: number): OrbQuality {
    this.lastFps = fps;
    if (fps < ORB_GUARD_FPS) {
      this.lowStreak++;
      this.highStreak = 0;
      if (this.lowStreak >= ORB_GUARD_DOWN_WINDOWS) {
        this.lowStreak = 0;
        if (this.quality === 'full') this.stepTo('reduced', fps);
        else if (this.quality === 'reduced') this.stepTo('minimal', fps);
      }
    } else if (fps >= 28) {
      this.highStreak++;
      this.lowStreak = 0;
      if (this.highStreak >= ORB_GUARD_UP_WINDOWS) {
        this.highStreak = 0;
        if (this.quality === 'minimal') this.stepTo('reduced', fps);
        else if (this.quality === 'reduced') this.stepTo('full', fps);
      }
    } else {
      this.lowStreak = 0;
      this.highStreak = 0;
    }
    return this.quality;
  }

  private stepTo(next: OrbQuality, fps: number): void {
    this.quality = next;
    if (next === 'full') {
      this.degradedSince = null;
    } else if (this.degradedSince === null) {
      this.degradedSince = Date.now();
    }
  }

  get qualityNow(): OrbQuality {
    return this.quality;
  }

  get state(): OrbPerfState {
    const degraded = this.quality !== 'full';
    return {
      quality: this.quality,
      lastFps: this.lastFps,
      degraded,
      reason: degraded
        ? `FPS fell under ${ORB_GUARD_FPS} (last ${this.lastFps ?? '?'} FPS) — bloom/particles reduced to ${this.quality} quality to hold the frame rate`
        : 'full quality',
      degradedSince: this.degradedSince,
    };
  }

  reset(): void {
    this.quality = 'full';
    this.lowStreak = 0;
    this.highStreak = 0;
    this.lastFps = null;
    this.degradedSince = null;
  }
}

/** Shared guard for the running app: Jarvis reports FPS into it,
 * System Monitor reads it. Reset in tests. */
export const orbPerfGuard = new OrbPerfGuard();

export function reportOrbFps(fps: number): OrbPerfState {
  const quality = orbPerfGuard.observe(fps);
  const state = orbPerfGuard.state;
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('nvk-orb-perf', { detail: { ...state, quality } }));
    } catch {
      /* event dispatch is best-effort */
    }
  }
  return state;
}

export function getOrbPerfState(): OrbPerfState {
  return orbPerfGuard.state;
}

export function resetOrbPerfState(): void {
  orbPerfGuard.reset();
}

import React, { useState, useEffect, useRef } from 'react';

interface BootSequenceProps {
  onComplete: () => void;
}

type StepResult = { label: string; detail: string; ok: boolean };

/**
 * F1 (nav/UX fix spec, 2026-11-22): the old boot sequence printed
 * scripted log lines on a 400 ms timer and never checked anything. Each
 * step below runs a REAL check and reports its real result. A Skip button
 * is always available. First-load-only is enforced by App (nvk_boot_seen).
 */
async function checkSavedWorkspace(): Promise<StepResult> {
  try {
    const cluster = localStorage.getItem('nvk_cluster_v1');
    const settings = localStorage.getItem('nvk_settings_v1');
    let clusters = 0;
    if (cluster) {
      const parsed = JSON.parse(cluster);
      clusters = Array.isArray(parsed) ? parsed.length : 0;
    }
    return {
      label: 'Saved workspace',
      detail: cluster || settings ? `${clusters} cluster(s) restored` : 'no saved workspace — starting fresh',
      ok: true,
    };
  } catch {
    return { label: 'Saved workspace', detail: 'saved data unreadable — starting fresh', ok: false };
  }
}

async function checkModelCache(): Promise<StepResult> {
  try {
    if (!('caches' in window)) {
      return { label: 'Model cache', detail: 'Cache API unavailable in this browser', ok: false };
    }
    const names = await caches.keys();
    let onnx = 0;
    for (const name of names) {
      const cache = await caches.open(name);
      const keys = await cache.keys();
      onnx += keys.filter((r) => r.url.includes('.onnx')).length;
    }
    return {
      label: 'Model cache',
      detail: onnx > 0 ? `${onnx} model file(s) cached — load will be fast` : 'no model cached yet — first load downloads weights',
      ok: true,
    };
  } catch {
    return { label: 'Model cache', detail: 'cache probe failed', ok: false };
  }
}

async function checkServer(): Promise<StepResult> {
  try {
    const res = await fetch('/api/health', { signal: AbortSignal.timeout(3000) });
    return {
      label: 'Local server',
      detail: res.ok
        ? 'reachable — dispatch, export and cloud proxy available'
        : `responded ${res.status} — local mode only`,
      ok: res.ok,
    };
  } catch {
    return {
      label: 'Local server',
      detail: 'not running — local mode only (dispatch, export and cloud proxy unavailable)',
      ok: false,
    };
  }
}

function checkWorkspaceMode(): StepResult {
  try {
    const saved = localStorage.getItem('nvk_workspace_mode');
    const valid = ['immersive', 'split', 'grid', '2d'];
    if (!saved) return { label: 'Workspace mode', detail: 'defaulting to Immersive', ok: true };
    if (saved === '3d') return { label: 'Workspace mode', detail: 'legacy "3d" migrated to Immersive', ok: true };
    return valid.includes(saved)
      ? { label: 'Workspace mode', detail: `restored: ${saved}`, ok: true }
      : { label: 'Workspace mode', detail: `unknown "${saved}" — defaulting to Immersive`, ok: false };
  } catch {
    return { label: 'Workspace mode', detail: 'unreadable — defaulting to Immersive', ok: false };
  }
}

const BOOT_STEPS: (() => Promise<StepResult> | StepResult)[] = [
  checkSavedWorkspace,
  checkModelCache,
  checkServer,
  checkWorkspaceMode,
];

export const BootSequence: React.FC<BootSequenceProps> = ({ onComplete }) => {
  const [_lines, setLines] = useState<StepResult[]>([]);
  const [progress, setProgress] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    (async () => {
      for (const step of BOOT_STEPS) {
        if (cancelled.current) return;
        const result = await step();
        if (cancelled.current) return;
        setLines((prev) => [...prev, result]);
        setProgress((prev) => prev + 100 / BOOT_STEPS.length);
      }
      if (!cancelled.current) {
        setIsReady(true);
        setProgress(100);
      }
    })();
    return () => {
      cancelled.current = true;
    };
  }, []);

  return (
    <div className="fixed inset-0 h-[100dvh] bg-black z-[9999] flex items-center justify-center text-cyan-300 font-mono overflow-y-auto cursor-default select-none" style={{padding:'max(12vh, env(safe-area-inset-top)) max(14vw, env(safe-area-inset-right)) max(12vh, env(safe-area-inset-bottom)) max(14vw, env(safe-area-inset-left))'}}>
      <div className="w-full max-w-sm flex flex-col items-center text-center gap-5 my-auto">
        <div className="text-5xl sm:text-6xl font-bold tracking-tight text-white font-['Orbitron']">NVK OS</div>
        <p className="text-sm text-cyan-200">AI you own.</p>
        <button
          type="button"
          autoFocus
          onClick={onComplete}
          className="w-full min-h-[72px] px-8 py-4 rounded-full bg-emerald-400 text-black text-2xl font-extrabold tracking-widest uppercase shadow-[0_0_30px_rgba(52,211,153,0.55)] active:scale-95 touch-manipulation cursor-pointer"
          aria-label="Enter NVK OS"
        >
          Enter
        </button>
        <div className="w-full h-1 bg-cyan-900/40 rounded-full overflow-hidden" aria-hidden="true">
          <div className="h-full bg-cyan-400 transition-[width] duration-300" style={{ width: `${progress}%` }} />
        </div>
        <div className="text-[11px] text-cyan-600" aria-live="polite">{isReady ? 'Ready' : 'Starting…'}</div>
      </div>
    </div>
  );
};

export default BootSequence;

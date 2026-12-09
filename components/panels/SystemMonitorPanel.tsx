import React, { useEffect, useState } from 'react';
import { useLocalLLM } from '../../context/LocalLLMContext';
import { taskEngine } from '../../services/TaskEngine';
import { probeSystemHealth, type HealthProbeResult, type SystemHealth } from '../../services/systemHealth';
import { getOrbPerfState, type OrbPerfState } from '../../services/orbPerformance';
import { NVKTask } from '../../types';
import { Cpu, MemoryStick, Activity, CheckCircle2, CircleDashed, Terminal, HardDrive } from 'lucide-react';

/** One probed row: the status is measured, never hardcoded. */
function statusClass(status: HealthProbeResult['status']): string {
  switch (status) {
    case 'CONNECTED':
      return 'text-emerald-400';
    case 'DEGRADED':
      return 'text-amber-400';
    case 'UNAVAILABLE':
      return 'text-rose-400';
    case 'CHECKING':
    default:
      return 'text-slate-500';
  }
}

const CHECKING: HealthProbeResult = { status: 'CHECKING', detail: 'probing…' };

export const SystemMonitorPanel: React.FC = () => {
  const { isModelLoaded, isLoading, loadProgress, selectedModel, loadStatus, loadModel, selectedProvider, isCloudMode, setIsCloudMode, freeCloudEnabled, error: loadError } = useLocalLLM();
  // Round 5 (#47 fix): loading keys off isLoading, which the context
  // sets at the tap — the old `loadProgress > 0` test showed nothing
  // for the first ~20s (no progress callback had fired yet) and the
  // tap looked dead. Failure shows the NAMED error (WebGPU vs
  // network vs cache), not the bare "(Error)" the live test saw.
  const loading = !isModelLoaded && isLoading;
  const loadFailed = !isModelLoaded && !isLoading && loadStatus === 'Error';
  // Round 7 (Dec 8, 2026, live failure #5): the list used to init to
  // [] and only fill on the 1s poll — right after a reload the panel
  // flashed "No tasks executed in this session" before the persisted
  // list hydrated, a false empty state. The engine constructor reads
  // the localStorage boot cache synchronously, so init from it; the
  // empty text only shows once the IndexedDB merge has finished.
  const [tasks, setTasks] = useState<NVKTask[]>(() => [...taskEngine.getAllTasks()].sort((a, b) => b.startTime - a.startTime));
  const [tasksHydrated, setTasksHydrated] = useState(() => taskEngine.isHydrated());
  // Dec 8, 2026 (Phase 2): these three rows used to be hardcoded
  // CONNECTED — on the static Pages deploy there is no backend at
  // all. They are now real runtime probes (services/systemHealth):
  // CONNECTED only when the probe succeeds, DEGRADED when the
  // capability is partial, UNAVAILABLE where nothing exists.
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [lastChecked, setLastChecked] = useState<number | null>(null);
  // #48 (Dec 8, 2026): the orb performance guard state — read from the
  // shared guard the Split stage feeds. When degraded the monitor says
  // WHY (FPS under 15, bloom/particles reduced), never silently 3 FPS.
  const [perfState, setPerfState] = useState<OrbPerfState>(() => getOrbPerfState());

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const h = await probeSystemHealth();
        if (!cancelled) {
          setHealth(h);
          setLastChecked(Date.now());
        }
      } catch {
        if (!cancelled) setHealth(null);
      }
    };
    run();
    const interval = setInterval(run, 30_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);
  
  useEffect(() => {
    // Poll tasks for now as a simple monitor refresh
    const interval = setInterval(() => {
      setTasks([...taskEngine.getAllTasks()].sort((a, b) => b.startTime - a.startTime));
      setTasksHydrated(taskEngine.isHydrated());
      setPerfState(getOrbPerfState());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const fs = health?.filesystem ?? CHECKING;
  const term = health?.terminal ?? CHECKING;
  const gw = health?.proxyFetch ?? CHECKING;

  return (
    <div className="flex flex-col h-full bg-slate-900/90 text-cyan-50 font-mono p-6 gap-6 overflow-y-auto custom-scrollbar-none">
      
      <div className="flex flex-col gap-2 border-b border-cyan-800/50 pb-4">
        <h2 className="text-xl font-bold text-cyan-400 uppercase tracking-widest flex items-center gap-2">
          <Activity className="w-5 h-5" /> NVK System Monitor
        </h2>
        <p className="text-xs text-cyan-600/80">Local Core Telemetry & Task Execution Tracker</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {/* ML Engine Status */}
        <div className="bg-slate-950/50 border border-cyan-900/30 rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm text-cyan-300 font-bold uppercase tracking-wider">
            <Cpu className="w-4 h-4" /> Intelligence Core
          </div>
          <div className="text-xs text-slate-400 space-y-2">
            <div className="flex justify-between"><span>Provider:</span> <span className="text-emerald-400">{selectedProvider.toUpperCase()}</span></div>
            <div className="flex justify-between"><span>Model:</span> <span className="text-cyan-400">{selectedModel || 'None'}</span></div>
            <div className="flex justify-between"><span>Status:</span> 
              <span className={isModelLoaded ? "text-emerald-400" : "text-amber-400"}>
                {isModelLoaded ? 'ONLINE' : (isLoading ? `LOADING (${Math.round(loadProgress)}%)` : 'OFFLINE — not downloaded')}
              </span>
            </div>
            {/* #47 (Dec 8, 2026): "OFFLINE — not downloaded" read as "the
                AI is broken" — it is a one-tap action, not a dead label.
                Load gemma-3-1b (the selected model) here, with the live
                download progress the WebLLM loader already reports
                (loadProgress / loadStatus). While loading the button
                becomes the progress bar; on error it says so and offers
                a retry. The free cloud gateway above is the working
                brain until the local model finishes loading. */}
            {!isModelLoaded && (
              <div className="pt-1">
                {loading ? (
                  <div>
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span className="truncate">{loadStatus || 'Loading…'}</span>
                      <span className="text-cyan-400">{Math.round(loadProgress)}%</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-cyan-400 rounded-full" style={{ width: `${Math.max(0, Math.min(100, loadProgress))}%` }} />
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => { setIsCloudMode(false); void loadModel(); }}
                    className="w-full px-3 py-1.5 rounded-lg bg-emerald-500 text-black text-xs font-bold hover:bg-emerald-400"
                  >
                    Load local model ({selectedModel || 'gemma-3-1b-it-q4f16_1-MLC'})
                  </button>
                )}
                {loadFailed && (
                  <div className="mt-1 text-[10px] text-rose-400 leading-relaxed">
                    Load failed — {loadError?.message || loadStatus}. Tap Load again to retry — the free cloud gateway still answers meanwhile.
                  </div>
                )}
                {!loading && !loadFailed && (
                  <div className="mt-1 text-[10px] text-slate-500 leading-relaxed">
                    One tap downloads the local model (gemma-3-1b) with progress shown here. Until then the free cloud gateway answers.
                  </div>
                )}
              </div>
            )}
            {/* Dec 8, 2026 (live failure: the monitor read as "AI is dead"):
                "Cloud Mode" above is the provider-key cloud toggle (off by
                default) — it is NOT the free cloud gateway, which is ON by
                default and is the working brain whenever no local model is
                loaded. Show it, so a fresh visitor sees the gateway is
                live instead of concluding nothing works. The local model
                stays OFFLINE until its weights are downloaded (tap Load) —
                that is expected on a fresh browser, not a failure. The
                gateway row below is the MEASURED reachability probe, not
                the setting: ACTIVE here means the worker answered. */}
            <div className="flex justify-between"><span>Free cloud gateway:</span> <span className={freeCloudEnabled ? statusClass(gw.status) : 'text-slate-500'}>{!freeCloudEnabled ? 'INACTIVE' : gw.status === 'CHECKING' ? 'CHECKING…' : gw.status}</span></div>
            <div className="flex justify-between"><span>Cloud (key) Mode:</span> <span className={isCloudMode ? "text-amber-400" : "text-slate-500"}>{isCloudMode ? 'ACTIVE' : 'INACTIVE'}</span></div>
          </div>
        </div>

        {/* Runtime Environment — Phase 2 (Dec 8, 2026): these rows
            were hardcoded CONNECTED. They are now real probes
            (services/systemHealth, re-run every 30s): Filesystem
            measures the IndexedDB document store, Terminal measures
            the /api shell backend, Proxy Fetch measures the CODEXA
            gateway. UNAVAILABLE is reported honestly where nothing
            exists on the static deploy. */}
        <div className="bg-slate-950/50 border border-cyan-900/30 rounded-lg p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm text-cyan-300 font-bold uppercase tracking-wider">
            <HardDrive className="w-4 h-4" /> Node Bridge
            {lastChecked !== null && (
              <span className="ml-auto text-[9px] font-normal text-slate-500 normal-case tracking-normal">
                probed {new Date(lastChecked).toLocaleTimeString()}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-400 space-y-2">
            <div className="flex justify-between gap-2"><span>Filesystem:</span> <span className={statusClass(fs.status)} title={fs.detail}>{fs.status === 'CHECKING' ? 'CHECKING…' : fs.status}</span></div>
            <div className="flex justify-between gap-2"><span>Terminal:</span> <span className={statusClass(term.status)} title={term.detail}>{term.status === 'CHECKING' ? 'CHECKING…' : term.status}</span></div>
            <div className="flex justify-between gap-2"><span>Proxy Fetch:</span> <span className={statusClass(gw.status)} title={gw.detail}>{gw.status === 'CHECKING' ? 'CHECKING…' : gw.status}</span></div>
            <div className="flex justify-between"><span>Execution:</span> <span className="text-emerald-400">LOCAL</span></div>
            {/* #48: orb performance guard — full quality is the quiet
                default; a degraded guard is reported with its reason. */}
            <div className="flex justify-between gap-2"><span>Orb performance:</span> <span className={perfState.degraded ? 'text-amber-400' : 'text-emerald-400'} title={perfState.reason}>{perfState.degraded ? `DEGRADED (${perfState.quality})` : `OK — ${perfState.quality}${perfState.lastFps !== null ? `, ${perfState.lastFps} FPS` : ''}`}</span></div>
            {perfState.degraded && (
              <div className="pt-1 text-[10px] text-amber-400/90 leading-relaxed">{perfState.reason}</div>
            )}
            {(fs.status !== 'CONNECTED' || term.status !== 'CONNECTED' || gw.status !== 'CONNECTED') && health !== null && (
              <div className="pt-1 text-[10px] text-slate-500 leading-relaxed">
                {[fs, term, gw].filter((r) => r.status !== 'CONNECTED').map((r) => r.detail).join(' · ')}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3 flex-1 mt-4">
        <h3 className="text-sm font-bold text-cyan-500 uppercase tracking-widest border-b border-cyan-900/50 pb-2">Active Tasks</h3>
        <div className="space-y-3">
          {tasks.length === 0 ? (
            <div className="text-xs text-slate-500 italic">{tasksHydrated ? 'No tasks executed in this session.' : 'Loading tasks…'}</div>
          ) : (
            tasks.map(task => (
              <div key={task.id} className="bg-slate-800/40 border border-cyan-900/40 rounded p-3 text-xs space-y-2">
                <div className="flex justify-between items-start">
                  <div className="font-bold text-slate-200">{task.objective}</div>
                  <div className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                    task.status === 'COMPLETED' ? 'bg-emerald-500/20 text-emerald-400' :
                    task.status === 'FAILED' ? 'bg-rose-500/20 text-rose-400' :
                    task.status === 'RUNNING' ? 'bg-cyan-500/20 text-cyan-400 animate-pulse' :
                    'bg-slate-500/20 text-slate-400'
                  }`}>
                    {task.status}
                  </div>
                </div>
                
                {task.currentAction && (
                  <div className="text-slate-400 flex items-center gap-1">
                    <CircleDashed className="w-3 h-3 animate-spin" /> {task.currentAction}
                  </div>
                )}
                
                {task.evidence && task.evidence.length > 0 && (
                  <div className="mt-2 pt-2 border-t border-cyan-900/30">
                    <div className="text-[10px] text-emerald-500 uppercase font-bold mb-1 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> Evidence Recorded
                    </div>
                    {task.evidence.map((ev, idx) => (
                      <div key={idx} className="text-[10px] text-slate-400 flex gap-2">
                        <span className="text-emerald-600">[{ev.type}]</span>
                        <span>{ev.reference || 'System event'}</span>
                      </div>
                    ))}
                  </div>
                )}

                {task.error && (
                  <div className="mt-2 pt-2 border-t border-rose-900/30 text-rose-400">
                    <span className="font-bold">Error:</span> {task.error}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
      
    </div>
  );
};

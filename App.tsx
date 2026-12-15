
import React, { useState, useCallback, useMemo, useRef, useEffect, Suspense } from 'react';
import { motion, AnimatePresence } from 'motion/react';
// Single source of truth for the app version (defect 9): package.json.
import { version as PACKAGE_VERSION } from './package.json';

const CodexOrbSystem = React.lazy(() =>
  import('./components/CodexOrbSystem').then(m => ({ default: m.CodexOrbSystem }))
);

import { PinnedPanel } from './components/PinnedPanel';
import { RiskTierPanel } from './components/RiskTierPanel';
import { PanelManager } from './components/PanelManager';
import { OrbModeSelector } from './components/ui/OrbModeSelector';
import { PANEL_DEFINITIONS, DOCK_APPS } from './constants';
import { getPresetsForCodexMode, getCodexModeDefinition } from './components/core/CodexModes';
import { GeoMode, OrbMode, CodexModeId, ParticleBackgroundMode, PanelLayout, ClusterType, Cluster, AgentCoreState, GlyphInstance, NVKEvent } from './types';
import { AgentName, HistoricalEventType } from './types';
import { 
  ALL_CANONICAL_AXIOMS, INITIAL_ECHOES, BLOOD_INK_SPECIES_DATA, 
  AXIOM_RITUAL_ELEMENTS, INITIAL_RESONANCE_EFFECTS, AGENT_PROFILES 
} from './constants';
import { generateInitialGrid, generateInitialAgents, performRitualMove, updateCellEntropy, type SimulationGrid } from './lib/simulationUtils';

// Import all panel components
import AxiomReweaverPanel from './components/center-column/AxiomReweaverPanel';
import AgentSimulationGrid from './components/center-column/AgentSimulationGrid';
import BloodInkFloraChamber from './components/panels/BloodInkFloraChamber';
import CodexAxiomViewer from './components/CodexAxiomViewer';
import { CodexAvatarGeneratorPanel } from './components/panels/CodexAvatarGeneratorPanel';
import { InvestorMindMapPanel } from './components/panels/InvestorMindMapPanel';
import { CodexCommunionChamber } from './components/panels/CodexCommunionChamber';
import CodexDreamPanel from './components/panels/CodexDreamPanel';
import CelestialAnomalyWeaverPanel from './components/panels/CelestialAnomalyWeaverPanel';
import CosmicEntropyGeometryGenerator from './components/panels/CosmicEntropyGeometryGenerator';
import CosmicResonanceDashboardPanel from './components/panels/CosmicResonanceDashboardPanel';
import CrystalFormationPanel from './components/panels/CrystalFormationPanel';
import DatachegaResthetPanel from './components/panels/DatachegaResthetPanel';
import DreambloomGenesisPanel from './components/panels/DreambloomGenesisPanel';
import EchoCreationCanvas from './components/EchoCreationCanvas';
import { EchoScribePanel } from './components/EchoScribePanel';
import EmeraldTabletDecryptionPanel from './components/panels/EmeraldTabletDecryptionPanel';
import EmergentLogicWeb from './components/visuals/EmergentLogicWeb';
import EntropicHeartPanel from './components/panels/EntropicHeartPanel';
import EntropyDiagnosticsPanel from './components/panels/EntropyDiagnosticsPanel';
import EntropyDimensionDiagramPanel from './components/panels/EntropyDimensionDiagramPanel';
import ExoticMechanismsPanel from './components/panels/ExoticMechanismsPanel';
import FlowerOfLifeEntropyExplorer from './components/panels/FlowerOfLifeEntropyExplorer';
import GlyphAtlasGrid from './components/panels/GlyphAtlasGrid';
import GlyphComposerPanel from './components/panels/GlyphComposerPanel';
import GlyphMutationTreePanel from './components/center-column/GlyphMutationTreePanel';
import GlyphVisualizationPanel from './components/panels/GlyphVisualizationPanel';
import HarmonicCorePanel from './components/panels/HarmonicCorePanel';
import HarmonicScribePanel from './components/panels/HarmonicScribePanel';
import { HolographicPersonaProjector } from './components/panels/HolographicPersonaProjector';
import KindnessPanel from './components/panels/KindnessPanel';
import LIFEPanel from './components/panels/LIFEPanel';
import MutationLoomPanel from './components/panels/MutationLoomPanel';
import NegentropicBloomVisualizer from './components/panels/NegentropicBloomVisualizer';
import NegentropicResonanceFieldPanel from './components/panels/NegentropicResonanceFieldPanel';
import PeptideSimulationPanel from './components/panels/PeptideSimulationPanel';
import ResonanceEnginePanel from './components/panels/ResonanceEnginePanel';
import { RitualCanvasContainer } from './components/RitualCanvasContainer';
import SeekerAuraDisplay from './components/visuals/SeekerAuraDisplay';
import ShatterpointTracePanel from './components/panels/ShatterpointTracePanel';
import SigilBloomVariantPanel from './components/panels/SigilBloomVariantPanel';
import TabletOfThePhoenixPanel from './components/panels/TabletOfThePhoenixPanel';
import TemporalOperationsConsolePanel from './components/panels/TemporalOperationsConsolePanel';
import TemporalResonanceLogPanel from './components/panels/TemporalResonanceLogPanel';
import TemporalSpiralVisualizer from './components/visuals/TemporalSpiralVisualizer';
import TraitGateLock from './components/right-column/TraitGateLock';
import TraitGatePanel from './components/center-column/TraitGatePanel';
import TreeOfLifeVisualizer from './components/visuals/TreeOfLifeVisualizer';
import TriObeliskHarmonyMatrix from './components/panels/TriObeliskHarmonyMatrix';
import { ResonanceField } from './components/ResonanceField';
import { ResonanceVisualizerPanel } from './components/ResonanceVisualizerPanel';
import SpiralThreadMapTest from './components/SpiralThreadMapTest';
import AdvancedReasoningPanel from './components/panels/AdvancedReasoningPanel';
import MediaStudioPanel from './components/panels/MediaStudioPanel';
import ModelOrchestratorPanel from './components/panels/ModelOrchestratorPanel';
import OperationsDashboardPanel from './components/panels/OperationsDashboardPanel';
import EthicalFrameworkPanel from './components/panels/EthicalFrameworkPanel';
import SystemHealthPanel from './components/panels/SystemHealthPanel';
import { SystemMonitorPanel } from './components/panels/SystemMonitorPanel';
import IntegrationHubPanel from './components/panels/IntegrationHubPanel';
import CommandBridgePanel from './components/panels/CommandBridgePanel';
import NexusTerminal from './components/panels/NexusTerminal';
import { CodexObeliskPanel } from './components/panels/CodexObeliskPanel'; 
import PricingPage from './components/PricingPage';
import ClockTimerPanel from './components/panels/ClockTimerPanel';
import MapsPanel from './components/panels/MapsPanel';
import FileSystemPanel from './components/panels/FileSystemPanel';
import GlyphPanel from './components/panels/GlyphPanel';
import ClusterConfigPanel from './components/panels/ClusterConfigPanel';
import NVKVoiceOrchestratorPanel from './components/panels/NVKVoiceOrchestratorPanel';
import { DocumentWorkspace } from './components/panels/DocumentWorkspace';
import { AppPreviewPanel } from './components/panels/AppPreviewPanel';
import { NvkAvatarFace } from './components/visuals/NvkAvatarFace';
import { WorkflowWorkspace } from './components/panels/WorkflowWorkspace';
import { SubAgentConstellation } from './components/panels/SubAgentConstellation';
import { NVKCommandLayer } from './components/spatial/NVKCommandLayer';
import { useOsPanelBus, registerOsPanelBridge, setOsOpenPanelIds, isOsPanelDead, DEAD_PANEL_REASONS, getFlowerAccentHue } from './lib/stores/osPanelBusStore';
import { mapRuntimeStateToOrbState, mapServicesEventToOrbState } from './lib/orbStateMapping';
import { attachWorkspaceState } from './lib/workspaceState';
import type { NVKOrbState, NVKWorkflow, NVKActivityStep, ProcessedNVKIntent, WorkspaceMode, SubAgent } from './types';
import { eventBus } from './services/EventBus';
import { nvkEventBus } from './src/nvk/events/NVKEventBus';
import { OsRelayClient } from './services/relayAdapter';
import { nvkRuntime } from './src/nvk/runtime/NVKRuntime';
import { attachRuntimeObserver } from './src/nvk/runtime/RuntimeObserver';
import { loadRelayToken, saveRelayToken, clearRelayToken, buildRelayStatus, RELAY_DESKTOP_ID } from './services/relaySettings';

import { SystemStateProvider, type SystemStateContextType } from './context/SystemContext';
import { useEcho } from './context/EchoContext';
import { useLocalLLM } from './context/LocalLLMContext';
import { VoiceEngine } from './lib/whisper/VoiceEngine';
import { voiceProfiles } from './lib/whisper/VoiceRegistry';
import PanelLauncher from './components/panels/PanelLauncher';
import NexusBrowser from './components/panels/NexusBrowser';
import { Dock } from './components/Dock';
import { Header } from './components/Header';
import { OmniSearchModal } from './components/ui/OmniSearchModal';
import { BootSequence } from './components/core/BootSequence'; 
import Watermark from './components/ui/Watermark'; 
import { GlobalControlHub } from './components/GlobalControlHub';
import { TutorialOverlay } from './components/TutorialOverlay';
import { AuthGateway } from './components/ui/AuthGateway';
import { CyberSynth } from './lib/soundEffects';

const JarvisDesktop3D = React.lazy(() =>
  import('./components/three/JarvisDesktop3D').then(m => ({ default: m.JarvisDesktop3D }))
);

const Cyber3DLoader: React.FC = () => (
  <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 backdrop-blur-sm z-20 pointer-events-none">
    <div className="w-10 h-10 rounded-full border-2 border-cyan-500/20 border-t-cyan-400 animate-spin mb-3"></div>
    <span className="text-[10px] font-mono text-cyan-300 uppercase tracking-widest animate-pulse font-semibold">
      Hydrating 3D Lattice...
    </span>
  </div>
);

import { NVKSpaceBridge } from './integration/spaceBridge';
import { Workspace2D } from './components/spatial/Workspace2D';
import type { WorkspaceConfig } from './components/spatial/Workspace2D';
import { SettingsPanel } from './components/panels/SettingsPanel';
import { useIsMobile } from './lib/useIsMobile';
import { resolveWorkspaceMode, effectiveWorkspaceMode as resolveEffectiveWorkspaceMode } from './lib/mobileWorkspace';
import AshfallEffect from './components/visuals/AshfallEffect';

class ThreeErrorBoundary extends React.Component<
  { fallback: React.ReactNode; onError?: () => void; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: any) {
    console.error("Three.js/Canvas crash detected:", error);
    if (this.props.onError) {
      this.props.onError();
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback;
    }
    return this.props.children;
  }
}

const CLUSTER_STORAGE_KEY = 'nvk_cluster_v1';

// P10: the default cluster (used on first load and by Reset Workspace).
const DEFAULT_CLUSTERS: Cluster[] = [
  {
    id: 'default-cluster',
    name: 'Main Workspace',
    type: ClusterType.Standard,
    nodes: [],
    openNodeIds: [],
    pinnedPanelIds: [],
    layout: PanelLayout.TAB_BROWSER,
    orbMode: OrbMode.HolographicCore,
    particleMode: ParticleBackgroundMode.Orbital,
    nodeAnimationSpeed: 0.5,
    masterPanelSize: 1.0,
    nodeSpacing: 1.0,
    nodeFlow: 0.5,
    panelOpacity: 0.8,
    torusFactor: 1.8,
    flowFactor: 4.0,
    gridFactor: 2.2,
    scanlineFactor: 0.12
  }
];

// P10: restore the persisted cluster layout (nodes, positions, pinned,
// tiles) on load; fall back to the default cluster when nothing valid
// was saved.
function loadPersistedClusters(fallback: Cluster[]): Cluster[] {
  try {
    const saved = localStorage.getItem(CLUSTER_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every(c => c && typeof c.id === 'string' && Array.isArray(c.nodes) && Array.isArray(c.openNodeIds) && Array.isArray(c.pinnedPanelIds))) {
        return parsed as Cluster[];
      }
    }
  } catch {}
  return fallback;
}

// R11-3: does the persisted default cluster have open or pinned panels?
// Read straight from localStorage (the workspaceMode initializer runs
// before the clusters state is declared, so it cannot read it). The
// active cluster id always starts as 'default-cluster' on a fresh load.
function persistedClusterHasOpenPanels(): boolean {
  try {
    const saved = localStorage.getItem(CLUSTER_STORAGE_KEY);
    if (!saved) return false;
    const parsed = JSON.parse(saved);
    if (!Array.isArray(parsed) || parsed.length === 0) return false;
    const active = parsed.find((c: any) => c && c.id === 'default-cluster') || parsed[0];
    if (!active) return false;
    return (Array.isArray(active.openNodeIds) && active.openNodeIds.length > 0)
      || (Array.isArray(active.pinnedPanelIds) && active.pinnedPanelIds.length > 0);
  } catch { return false; }
}

// R12-1 (Dec 9, 2026, live failure #7 — workspace mode does not
// persist across reload): the mode itself is persisted in
// 'nvk_workspace_mode', but the flag below is what makes an explicit
// pick SURVIVE a reload. The reset had three stacked causes: (1)
// resolveWorkspaceMode returns 'immersive' for ANY phone load,
// discarding the saved mode in the initializer; (2) userChoseMode —
// the only thing that lets the render-time effective mode honour a
// pick on a phone — is in-memory state, initialised false on every
// load; (3) the persist effect then wrote the forced 'immersive'
// back to localStorage, destroying the saved choice for good.
// The flag is set ONLY by chooseWorkspaceMode (the user-initiated
// path: Header, SettingsPanel, dispatcher 'setMode', Workspace2D's
// own control, keyboard toggle). The crash-cascade paths keep the
// raw setter, so a crash-saved '2d' never sets it. Read straight
// from localStorage (same pattern as persistedClusterHasOpenPanels):
// the initializers run before any state exists.
const WORKSPACE_MODE_CHOSEN_KEY = 'nvk_workspace_mode_chosen';
function readWorkspaceModeChosen(): boolean {
  try {
    return localStorage.getItem(WORKSPACE_MODE_CHOSEN_KEY) === '1';
  } catch { return false; }
}

export const App: React.FC = () => {
  // N3 follow-up (2026-11-22): auto-recenter defaults OFF — the camera
  // never drifts away from a panel the user is reading unless they turn
  // it on. The orb HUD toggle (visible once onToggleAutoRecenter is
  // passed) owns the switch; App only holds the state.
  const [autoRecenter, setAutoRecenter] = useState(false);
  const [nodeInfo, setNodeInfo] = useState<{axiom: string, role: string} | null>(null);
  // F1: the boot sequence runs on first load only. systemBooted starts true
  // on return visits (nvk_boot_seen set), false on first load.
  const [systemBooted, setSystemBooted] = useState(() => {
    try { return !!localStorage.getItem('nvk_boot_seen'); } catch { return true; }
  });
  // F2: first-run tour, opened by handleBootSystem on first load and by
  // the Help menu afterwards.
  const [showTutorial, setShowTutorial] = useState(false);
  // S1: Ashfall overlay is real state — the Header toggle drives it.
  const [showAshfall, setShowAshfall] = useState(false);
  // S5: one mobile breakpoint source (shared useIsMobile hook, <768px).
  const isMobile = useIsMobile();
  const [performanceTier, setPerformanceTier] = useState<'low' | 'high'>(() => {
    if (typeof window !== 'undefined') {
      const mobile = window.innerWidth < 768 || /Mobi|Android/i.test(navigator.userAgent);
      return mobile ? 'low' : 'high';
    }
    return 'high';
  });
  // N9: one WorkspaceMode union. '3d' is gone — a legacy saved value
  // migrates to 'immersive'; anything unknown falls back to 'immersive'.
  // R11-3: a reload must open on the orb, not on the panels. A saved
  // grid/2d mode with persisted open panels restores the panels front
  // and centre with no orb in view (retest #11: 3D DESK + the duplicated
  // Nexus panel + chat console, orb nowhere). So when the persisted
  // cluster has open/pinned panels and the saved mode is grid or 2d
  // (the modes with no orb stage), start in immersive instead. The
  // open/pinned panels themselves are untouched — only the first thing
  // seen changes. Split keeps its 3D stage on top, so it is not forced.
  // Mobile-first redesign (2026-11-27): the mode resolution lives in
  // lib/mobileWorkspace.resolveWorkspaceMode — a phone always opens
  // immersive (the saved mode is the desktop mode, preserved).
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => {
    try {
      const saved = localStorage.getItem('nvk_workspace_mode');
      // R12-1 (Dec 9, 2026, live failure #7): an explicit user pick
      // wins over the mobile-first rule below — resolveWorkspaceMode
      // returns 'immersive' for ANY phone load, which discarded the
      // saved mode on every reload (and the persist effect then
      // overwrote it). '2d' is excluded: it is never a user pick
      // (crash cascade only, raw setter), so a crash-saved '2d'
      // still opens immersive on the next phone load, as designed.
      // Legacy '3d' and unknown values still fall through to the
      // migration/default below, and a non-explicit save still goes
      // through the old rules (first-visit default immersive; R11-3
      // grid/2d-with-panels -> immersive).
      if (
        readWorkspaceModeChosen() &&
        (saved === 'immersive' || saved === 'split' || saved === 'grid')
      ) {
        return saved;
      }
      return resolveWorkspaceMode(isMobile, saved, persistedClusterHasOpenPanels());
    } catch {}
    return 'immersive';
  });
  // Mobile-first redesign (2026-11-27): the RENDERED mode. The
  // persisted state above stays the desktop value; on a phone every
  // mode except the explicit '2d' renders immersive. '2d' is reachable
  // at runtime only (WebGL crash cascade) so a dead GPU can still
  // reach the desk. See lib/mobileWorkspace.effectiveWorkspaceMode.
  //
  // Round 7 (Dec 8, 2026, live failure #4): the old rule forced
  // immersive at render time on ANY viewport under 768px, so tapping
  // "3D Split" on a phone did nothing — the menu kept highlighting
  // "3D Universe" and the Split tab bar (App Preview / File System /
  // Document / Workflow) was unreachable. The first load still opens
  // immersive on a phone; but once the user explicitly picks a mode,
  // `userChoseMode` flips true and the pick wins. chooseWorkspaceMode
  // is the ONLY user-initiated mode path (Header, SettingsPanel, the
  // dispatcher 'setMode' command, Workspace2D's own control); the
  // crash-cascade paths keep the raw setter so a dead GPU still
  // reaches the desk.
  // R12-1 (Dec 9, 2026, live failure #7): userChoseMode used to be
  // in-memory only (false on every load), so the render-time
  // effective mode forced immersive on a phone after every reload
  // even when the saved mode was the user's pick. It now initialises
  // from the persisted explicit-choice flag, so a reload honours
  // the pick the user made in a previous session.
  const [userChoseMode, setUserChoseMode] = useState(() => readWorkspaceModeChosen());
  const chooseWorkspaceMode = useCallback((mode: WorkspaceMode | ((prev: WorkspaceMode) => WorkspaceMode)) => {
    setUserChoseMode(true);
    // R12-1: persist the explicit choice itself — without this the
    // flag above reads false on the next load and the pick is lost.
    try {
      localStorage.setItem(WORKSPACE_MODE_CHOSEN_KEY, '1');
    } catch { /* storage unavailable — the pick still works this session */ }
    setWorkspaceMode(mode);
  }, []);
  const effectiveWorkspaceMode = resolveEffectiveWorkspaceMode(isMobile, workspaceMode, userChoseMode);
  const [active2dNodeId, setActive2dNodeId] = useState<string | null>(null);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  // Voice listening toggle (N7: orb click toggles it; Esc stops it; passed
  // to the 3D scene as isLiveActive and to NVKCommandLayer). Was referenced
  // at 9 use sites but never declared — uncaught ReferenceError on render.
  const [isVoiceActive, setIsVoiceActive] = useState(false);

  // Drag and drop states
  const [isDragging, setIsDragging] = useState(false);
  const [isOverCore, setIsOverCore] = useState(false);
  const [desktopShortcuts, setDesktopShortcuts] = useState<Array<{ name: string; size: number; x: number; y: number }>>([
    { name: 'system_core.bin', size: 5242880, x: 50, y: 120 },
    { name: 'axiom_definitions.json', size: 45000, x: 50, y: 220 },
    { name: 'nebula_vision.jpg', size: 512000, x: 50, y: 320 }
  ]);

  useEffect(() => {
    const handleDragStartEvent = (e: Event) => {
      const customEvent = e as CustomEvent<any>;
      setIsDragging(true);
      setIsOverCore(false);
    };
    
    const handleDragEndEvent = () => {
      setIsDragging(false);
      setIsOverCore(false);
    };
    
    window.addEventListener('nvk-drag-start', handleDragStartEvent);
    window.addEventListener('nvk-drag-end', handleDragEndEvent);
    
    return () => {
      window.removeEventListener('nvk-drag-start', handleDragStartEvent);
      window.removeEventListener('nvk-drag-end', handleDragEndEvent);
    };
  }, []);

  const handleDropOnCore = (item: any) => {
    CyberSynth.playClick();
    addEchoMessage(AgentName.SystemControl, `Synthesizing logical binding path for dropped artifact [${item.name}]...`, 'text-cyan-400');
    
    const analyzeEvent = new CustomEvent('nvk-core-analyze-file', {
      detail: item
    });
    window.dispatchEvent(analyzeEvent);
  };

  const handleGlobalDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    setIsOverCore(false);
    
    try {
      const dataStr = e.dataTransfer.getData('text/plain');
      if (!dataStr) return;
      
      const item = JSON.parse(dataStr);
      
      const centerX = window.innerWidth / 2;
      const centerY = window.innerHeight / 2;
      const dist = Math.hypot(e.clientX - centerX, e.clientY - centerY);
      
      if (dist < 160) {
        handleDropOnCore(item);
      } else {
        const x = Math.min(window.innerWidth - 100, Math.max(20, e.clientX - 40));
        const y = Math.min(window.innerHeight - 100, Math.max(80, e.clientY - 40));
        
        setDesktopShortcuts(prev => {
          const existingIdx = prev.findIndex(s => s.name === item.name);
          if (existingIdx >= 0) {
            const next = [...prev];
            next[existingIdx] = { ...next[existingIdx], x, y };
            return next;
          } else {
            return [...prev, { name: item.name, size: item.size || 0, x, y }];
          }
        });
        
        addEchoMessage(AgentName.SystemControl, `Shortcut created: ${item.name} placed at desk coordinates [X:${Math.round(x)}, Y:${Math.round(y)}]`, 'text-emerald-400');
        CyberSynth.playClick();
      }
    } catch (err) {
      console.warn("Global drop parsing error:", err);
    }
  };

  // Suppress harmless Vite HMR/WebSocket closed connection warnings originating from sandboxed runtime environment
  useEffect(() => {
    const handleErrorSuppress = (e: ErrorEvent) => {
      const msg = e.message || '';
      if (
        msg.includes('WebSocket') || 
        msg.includes('websocket') || 
        msg.includes('HMR') || 
        (e.filename && e.filename.includes('vite'))
      ) {
        e.preventDefault();
        console.info("[HMR Connection Suppressed in Sandbox environment]:", msg);
      }
    };

    const handleRejectionSuppress = (e: PromiseRejectionEvent) => {
      const reason = (e.reason && (e.reason.message || e.reason.stack)) || String(e.reason);
      if (
        reason.includes('WebSocket') || 
        reason.includes('websocket') || 
        reason.includes('closed without opened') ||
        reason.includes('vite')
      ) {
        e.preventDefault();
        console.info("[HMR Rejection Suppressed in Sandbox environment]:", reason);
      }
    };

    window.addEventListener('error', handleErrorSuppress);
    window.addEventListener('unhandledrejection', handleRejectionSuppress);
    return () => {
      window.removeEventListener('error', handleErrorSuppress);
      window.removeEventListener('unhandledrejection', handleRejectionSuppress);
    };
  }, []);

  useEffect(() => {
    const checkMobile = () => {
      const mobile = window.innerWidth < 768 || /Mobi|Android/i.test(navigator.userAgent);
      // NOTE 2026-11-23: setIsMobile(mobile) was called here but no such setter
      // exists — isMobile is derived from the shared useIsMobile() hook (line 232,
      // S5 single breakpoint source). The call threw ReferenceError on mount,
      // the same crash class as isVoiceActive. Deleted; performance tier kept.
      // Automatically downgrade performance on mobile or small screens
      setPerformanceTier(mobile ? 'low' : 'high');
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Synchronize workspace mode selection
  useEffect(() => {
    try {
      localStorage.setItem('nvk_workspace_mode', workspaceMode);
    } catch (e) {
      console.warn("Storage write restricted:", e);
    }
  }, [workspaceMode]);
  
  // Cluster Management
  const [clusters, setClusters] = useState<Cluster[]>(() => loadPersistedClusters(DEFAULT_CLUSTERS));
  const [activeClusterId, setActiveClusterId] = useState<string>('default-cluster');
  const [swappingNodeId, setSwappingNodeId] = useState<string | null>(null);
  const [showClusterMenu, setShowClusterMenu] = useState(false);

  const activeCluster = useMemo(() => 
    clusters.find(c => c.id === activeClusterId) || clusters[0],
  [clusters, activeClusterId]);

  // P1: ONE derived active-panel set (open nodes ∪ pinned instances, as
  // panel ids). Dock, PanelManager and the NVK_OS bridge all read this —
  // no more three different sources.
  const activePanelIdList = useMemo(() => {
    const ids = new Set<string>();
    for (const nodeId of activeCluster.openNodeIds) {
      const node = activeCluster.nodes.find(n => n.id === nodeId);
      if (node) ids.add(node.panelId);
      // Legacy swap path stores a bare panel id in openNodeIds.
      else if (PANEL_DEFINITIONS.some(d => d.id === nodeId)) ids.add(nodeId);
    }
    for (const instanceId of activeCluster.pinnedPanelIds) {
      const [panelId, nodeId] = instanceId.split('::');
      const node = nodeId ? activeCluster.nodes.find(n => n.id === nodeId) : undefined;
      ids.add(node ? node.panelId : panelId);
    }
    return [...ids];
  }, [activeCluster]);

  // R10-5: central duplicate guard. Every cluster write normalizes the
  // three identity lists (nodes by id, pinned/open ids exact) so no
  // caller — including a stale-closure double-fire of handleAppClick —
  // can ever append a second copy of a panel. Duplicate pinned ids
  // rendered duplicate PinnedPanels (dup 2/2, 3/3, 4/4 in retest #10).
  const updateActiveCluster = useCallback((updates: Partial<Cluster>) => {
    setClusters(prev => prev.map(c => {
      if (c.id !== activeClusterId) return c;
      const next = { ...c, ...updates };
      if (updates.pinnedPanelIds) next.pinnedPanelIds = [...new Set(updates.pinnedPanelIds)];
      if (updates.openNodeIds) next.openNodeIds = [...new Set(updates.openNodeIds)];
      if (updates.nodes) {
        const seen = new Set<string>();
        next.nodes = updates.nodes.filter(n => {
          if (seen.has(n.id)) return false;
          seen.add(n.id);
          return true;
        });
      }
      return next;
    }));
  }, [activeClusterId]);

  // P10: persist the cluster layout on every change (nodes, positions,
  // pinned, tiles) so the workspace survives a reload.
  useEffect(() => {
    try { localStorage.setItem(CLUSTER_STORAGE_KEY, JSON.stringify(clusters)); } catch {}
  }, [clusters]);

  // S7: one settings store. The 2D desk config lives here, persisted to
  // nvk_settings_v1 (migrated once from the legacy nvk_2d_workspace_config
  // key). The Settings panel edits it; Workspace2D renders it.
  const [deskConfig, setDeskConfig] = useState<WorkspaceConfig>(() => {
    const defaults: WorkspaceConfig = {
      lowLagMode: false,
      theme: 'emerald',
      layoutType: 'tab',
      showOrb: true,
      compactMode: false,
      customTitle: 'NVK 3D OS Workspace',
      panelOpacity: 0.90,
      bgWallpaper: 'grid',
      columnCount: 2,
      relayEnabled: false,
      relayUrl: ''
    };
    try {
      const saved = localStorage.getItem('nvk_settings_v1') || localStorage.getItem('nvk_2d_workspace_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.customTitle === 'NVK OS ECO-LATTICE' || !parsed.customTitle) parsed.customTitle = 'NVK 3D OS Workspace';
        return { ...defaults, ...parsed };
      }
    } catch {}
    return defaults;
  });
  useEffect(() => {
    try { localStorage.setItem('nvk_settings_v1', JSON.stringify(deskConfig)); } catch {}
  }, [deskConfig]);

  // P10/S7: Reset Workspace — clears the persisted layout + settings and
  // restores the default cluster. Called from the Settings panel and the
  // Core Controls modal. (useEcho is destructured here, above this callback,
  // because the reset handler references addEchoMessage in its dep array.)
  const { echoes, addEchoMessage } = useEcho();
  const handleResetWorkspace = useCallback(() => {
    try {
      localStorage.removeItem(CLUSTER_STORAGE_KEY);
      localStorage.removeItem('nvk_settings_v1');
      localStorage.removeItem('nvk_2d_workspace_config');
    } catch {}
    setClusters(DEFAULT_CLUSTERS);
    setActiveClusterId('default-cluster');
    setMinimizedPanelIds([]);
    setMaximizedPanelIds([]);
    setFocusedPanelId(null);
    addEchoMessage(AgentName.SystemControl, 'Workspace reset to defaults.', 'text-cyan-400');
  }, [addEchoMessage]);

  // Dynamic Window Manager / Focus Mode States
  const [minimizedPanelIds, setMinimizedPanelIds] = useState<string[]>([]);
  const [maximizedPanelIds, setMaximizedPanelIds] = useState<string[]>([]);
  const [focusedPanelId, setFocusedPanelId] = useState<string | null>(null);
  // R11-a: first paint — the pinned panels are translucent + blurred, so
  // painting them before the 3D stage's first frame leaves a wide smeared
  // band over the black stage for a few seconds (retest #11). Hold the
  // pinned-panel overlay for 1.2s after mount so the stage paints first.
  // Mitigation, not a cure: there is no scene-ready signal in
  // CodexOrbSystem to gate on precisely. Panels still enter with their
  // spring animation once the gate opens.
  const [panelsReady, setPanelsReady] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setPanelsReady(true), 1200);
    return () => window.clearTimeout(id);
  }, []);
  const [panelZIndices, setPanelZIndices] = useState<Record<string, number>>({});
  const [maxZIndex, setMaxZIndex] = useState(1050);

  const handleToggleMinimize = useCallback((instanceId: string) => {
    setMinimizedPanelIds(prev => {
      if (prev.includes(instanceId)) {
        return prev.filter(id => id !== instanceId);
      } else {
        setMaximizedPanelIds(max => max.filter(id => id !== instanceId));
        return [...prev, instanceId];
      }
    });
  }, []);

  const handleToggleMaximize = useCallback((instanceId: string) => {
    setMaximizedPanelIds(prev => {
      if (prev.includes(instanceId)) {
        return prev.filter(id => id !== instanceId);
      } else {
        setMinimizedPanelIds(min => min.filter(id => id !== instanceId));
        return [...prev, instanceId];
      }
    });
  }, []);

  const handleToggleFocus = useCallback((instanceId: string) => {
    setFocusedPanelId(prev => (prev === instanceId ? null : instanceId));
  }, []);

  const handleBringToFront = useCallback((instanceId: string) => {
    setMaxZIndex(prev => {
      const next = prev + 1;
      setPanelZIndices(indices => ({
        ...indices,
        [instanceId]: next
      }));
      return next;
    });
  }, []);

  const handleMinimizeAll = useCallback(() => {
    setMinimizedPanelIds(activeCluster.pinnedPanelIds);
    setMaximizedPanelIds([]);
    setFocusedPanelId(null);
  }, [activeCluster.pinnedPanelIds]);

  const handleRestoreAll = useCallback(() => {
    setMinimizedPanelIds([]);
    setMaximizedPanelIds([]);
  }, []);

  const handleCloseAll = useCallback(() => {
    updateActiveCluster({ pinnedPanelIds: [], tileLayout: {}, tileMode: null });
    setMinimizedPanelIds([]);
    setMaximizedPanelIds([]);
    setFocusedPanelId(null);
  }, [updateActiveCluster]);

  // P7: tiling is CLUSTER STATE, not DOM writes. The layout (left = tile
  // CENTER — PinnedPanel centers with x: '-50%') is computed from the
  // pinned instances and stored in cluster.tileLayout + tileMode; each
  // PinnedPanel reads its entry as its layout target. Framer-motion
  // animates to the new values; a window resize reflows from state.
  const handleTilePanels = useCallback((mode: 'grid' | 'cols' | 'rows') => {
    const panels = activeCluster.pinnedPanelIds;
    if (panels.length === 0) return;

    setMinimizedPanelIds([]);
    setMaximizedPanelIds([]);
    setFocusedPanelId(null);

    const count = panels.length;
    const workspaceWidth = window.innerWidth;
    const workspaceHeight = window.innerHeight - 140; // 60px header + 80px dock
    const topOffset = 60;
    const layout: Record<string, { left: number; top: number; width: number; height: number }> = {};

    if (mode === 'cols') {
      const colWidth = workspaceWidth / count;
      panels.forEach((id, index) => {
        layout[id] = { left: index * colWidth + 8 + (colWidth - 16) / 2, top: topOffset + 8, width: colWidth - 16, height: workspaceHeight - 16 };
      });
    } else if (mode === 'rows') {
      const rowHeight = workspaceHeight / count;
      panels.forEach((id, index) => {
        layout[id] = { left: workspaceWidth / 2, top: topOffset + index * rowHeight + 8, width: workspaceWidth - 16, height: rowHeight - 16 };
      });
    } else {
      const cols = Math.ceil(Math.sqrt(count));
      const rows = Math.ceil(count / cols);
      const colWidth = workspaceWidth / cols;
      const rowHeight = workspaceHeight / rows;
      panels.forEach((id, index) => {
        const r = Math.floor(index / cols);
        const c = index % cols;
        layout[id] = { left: c * colWidth + 8 + (colWidth - 16) / 2, top: topOffset + r * rowHeight + 8, width: colWidth - 16, height: rowHeight - 16 };
      });
    }
    updateActiveCluster({ tileLayout: layout, tileMode: mode });
  }, [activeCluster.pinnedPanelIds, updateActiveCluster]);

  // P7: reflow the tile layout from state when the window resizes.
  useEffect(() => {
    if (!activeCluster.tileMode) return;
    const onResize = () => handleTilePanels(activeCluster.tileMode as 'grid' | 'cols' | 'rows');
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeCluster.tileMode, handleTilePanels]);

  // System keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input or textarea
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      // S2: ⌘K / Ctrl+K opens search (the Dock button advertises it).
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen(true);
      } else if (e.key === 'Escape') {
        // A6: Esc stops voice listening as well as closing focus/search.
        if (isVoiceActive) setIsVoiceActive(false);
        if (focusedPanelId) setFocusedPanelId(null);
        if (isSearchOpen) setIsSearchOpen(false);
      } else if (e.altKey && e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        chooseWorkspaceMode(prev => prev === 'immersive' ? '2d' : 'immersive');
      } else if (e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        if (minimizedPanelIds.length > 0) {
          handleRestoreAll();
        } else {
          handleMinimizeAll();
        }
      } else if (e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        handleTilePanels('grid');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [focusedPanelId, minimizedPanelIds.length, handleRestoreAll, handleMinimizeAll, handleTilePanels, isVoiceActive, isSearchOpen]);

  const [isOrbModeSelectorOpen, setIsOrbModeSelectorOpen] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const { generateText, isModelLoaded, selectedModel, loadProgress } = useLocalLLM();

  const spawnAgent = (name: string, task: string, panelId?: string) => {
    // Legacy agent spawning replaced by node creation in cluster
    const id = `agent-${Date.now()}`;
    
    updateActiveCluster({
      nodes: [...activeCluster.nodes, { id, panelId: panelId || 'GlyphPanel', label: name }],
      openNodeIds: [...activeCluster.openNodeIds, id]
    });

    addEchoMessage(AgentName.SystemControl, `Manifesting Service Node: ${name}`, 'text-fuchsia-400');
  };

  const handleSwapPanel = useCallback((nodeId: string) => {
    setSwappingNodeId(nodeId);
  }, []);

  const handlePerformSwap = useCallback((newPanelId: string) => {
    if (!swappingNodeId) return;

    // P6: never swap to a blocked panel.
    const def = PANEL_DEFINITIONS.find(p => p.id === newPanelId);
    if (def?.availability && def.availability.status !== 'available') return;

    setClusters(prev => prev.map(c => {
      if (c.id === activeClusterId) {
        const openNodeIds = c.openNodeIds.map(id => id === swappingNodeId ? newPanelId : id);
        return { ...c, openNodeIds };
      }
      return c;
    }));

    setSwappingNodeId(null);
  }, [swappingNodeId, activeClusterId]);

  const handleSynthesize = useCallback(async () => {
    if (activeCluster.openNodeIds.length === 0) {
      addEchoMessage(AgentName.SystemControl, 'No open panels to synthesize.', 'text-yellow-400');
      return;
    }
    setIsSynthesizing(true);
    addEchoMessage(AgentName.SystemControl, `Initiating Intelligence Synthesis across ${activeCluster.name} nodes...`, 'text-cyan-400');
    
    try {
      const panelNames = activeCluster.openNodeIds.map(id => PANEL_DEFINITIONS.find(p => p.id === id)?.name || id).join(', ');
      const prompt = `Synthesize the connections and potential emergent properties between the following active system nodes in the ${activeCluster.name} cluster: ${panelNames}. Provide a concise, high-level tactical brief.`;
      
      const response = await generateText(prompt, 'You are the NVK Core, the central intelligence of the NVK OS. Provide highly professional, analytical, and concise synthesis of business operations nodes.', 0.7, 500);

      // Defect 4: generateText returns null (no model / failed inference).
      // Render that honestly — never print "null" or a canned answer.
      if (response === null) {
        addEchoMessage(AgentName.SystemCore, 'Synthesis unavailable: no model loaded or generation failed. Load a local model first.', 'text-red-400');
        return;
      }
      addEchoMessage(AgentName.SystemCore, `Synthesis Complete [${activeCluster.name}]:\n${response}`, 'text-green-400');
    } catch (error) {
      console.error('Synthesis failed:', error);
      addEchoMessage(AgentName.SystemCore, 'Synthesis failed. Core error.', 'text-red-400');
    } finally {
      setIsSynthesizing(false);
    }
  }, [activeCluster, generateText, addEchoMessage]);

  const handleCloseAllPanels = useCallback(() => {
    // P7: closing everything clears the tile layout too.
    updateActiveCluster({ openNodeIds: [], pinnedPanelIds: [], tileLayout: {}, tileMode: null });
    setMinimizedPanelIds([]);
    setMaximizedPanelIds([]);
    setFocusedPanelId(null);
    addEchoMessage(AgentName.SystemControl, 'All neural panels collapsed.', 'text-red-400');
  }, [updateActiveCluster, addEchoMessage]);

  // P9: Open All is capped at 8 — opening every node at once kills the
  // layout and the frame rate.
  const handleOpenAllPanels = useCallback(() => {
    const allNodeIds = activeCluster.nodes.map(n => n.id);
    const capped = allNodeIds.slice(0, 8);
    updateActiveCluster({ openNodeIds: capped });
    addEchoMessage(AgentName.SystemControl, allNodeIds.length > 8 ? `Opened 8 of ${allNodeIds.length} panels (Open All cap).` : 'All neural panels expanded.', 'text-emerald-400');
  }, [activeCluster.nodes, updateActiveCluster, addEchoMessage]);

  const handleActivateCodexMode = useCallback((modeId: CodexModeId) => {
    setCurrentCodexModeId(modeId);
    
    const preset = getPresetsForCodexMode(modeId);
    if (preset) {
      // Build nodes for the preset panels if they don't exist
      const newNodes = preset.presetPanelIds.map(panelId => {
        const panelDef = PANEL_DEFINITIONS.find(p => p.id === panelId);
        const name = panelDef ? panelDef.name : panelId;
        const nodeId = `${activeCluster.id}-${panelId.toLowerCase()}`;
        return {
          id: nodeId,
          panelId,
          label: name,
        };
      });

      const newOpenNodeIds = newNodes.map(n => n.id);

      // Reset minimized and maximized panel layouts to prevent stale bounds
      setMinimizedPanelIds([]);
      setMaximizedPanelIds([]);
      setFocusedPanelId(null);

      // Apply the preset to the active cluster
      updateActiveCluster({
        orbMode: preset.orbMode,
        particleMode: preset.particleMode,
        layout: preset.layout,
        nodeAnimationSpeed: preset.nodeAnimationSpeed,
        nodes: newNodes,
        openNodeIds: newOpenNodeIds,
      });

      // Synchronize local background particle state
      setParticleMode(preset.particleMode);

      const modeDef = getCodexModeDefinition(modeId);
      addEchoMessage(
        AgentName.CodexModeEngine,
        `CORE ALIGNMENT ACTIVE: Switched to ${modeDef?.name || modeId}. System core synchronized to: ${preset.orbMode} orb with ${preset.particleMode} topology. Mounted ${preset.presetPanelIds.length} preset workspace nodes.`,
        'text-sky-300'
      );
    }
  }, [activeCluster.id, updateActiveCluster, addEchoMessage]);

  const [particleMode, setParticleMode] = useState<ParticleBackgroundMode>(ParticleBackgroundMode.Orbital);
  const [isParticleSelectorOpen, setIsParticleSelectorOpen] = useState(false);
  // N5: the flight-nav plumbing is deleted — FlightController was never
  // mounted, and navigationInput/flightInput/recenterTrigger were
  // write-only state passed to a dead flight path.
  const invokeGemini = async () => ""; const generateImage = async () => ""; const isGenerating = false;
  const voiceEngine = useMemo(() => new VoiceEngine(), []);

  // --- Comprehensive Mock Application State ---
  const [axioms, setAxioms] = useState<Axiom[]>(ALL_CANONICAL_AXIOMS);
  const [currentEntropy, setCurrentEntropy] = useState(0.35); 
  const [masterEntropyOverride, setMasterEntropyOverride] = useState(0); 
  const [masterNegentropyLevel, setMasterNegentropyLevel] = useState(5); 
  const [glyphMutationNodes, setGlyphMutationNodes] = useState<GlyphMutationNode[]>([]);
  const [rewovenGlyphs, setRewovenGlyphs] = useState<RewovenGlyph[]>([]);
  const [agentGrid, setAgentGrid] = useState<{grid: SimulationGrid, agents: AgentNode[]}>({grid: [], agents: []});
  const [activeSpecies, setActiveSpecies] = useState<BloodInkSpeciesName | null>(null);
  const [currentCodexModeId, setCurrentCodexModeId] = useState<CodexModeId>(CodexModeId.ORIGIN_STATE);
  const [codexMode, setCodexMode] = useState<CodexModeDefinition | undefined>(undefined);

  useEffect(() => {
    const def = getCodexModeDefinition(currentCodexModeId);
    setCodexMode(def);
  }, [currentCodexModeId]);
  const [seekerTraits, setSeekerTraits] = useState<string[]>(['Dreamwalker']);
  const [latestWitnessMessage, setLatestWitnessMessage] = useState<EchoMessage | null>(null);
  const [currentGeoMode, setCurrentGeoMode] = useState<GeoMode>(GeoMode.Recursive);
  const [currentDisplayMode, setCurrentDisplayMode] = useState<PanelDisplayMode>(GeoMode.Recursive); 
  const [threadCoilSegments, setThreadCoilSegments] = useState<ThreadcoilSegment[]>([]);
  const [traitGates, setTraitGates] = useState<TraitGate[]>([]);
  const [harmonicCoreState, setHarmonicCoreState] = useState({lambdaValue: 0.98, status: 'Stable', eleganceIndex: 0.85});
  const [sigilVariants, setSigilVariants] = useState<SigilVariant[]>([]);
  const [selectedSigilVariantId, setSelectedSigilVariantId] = useState<string | null>(null);
  const [mutationLoomState, setMutationLoomState] = useState<MutationLoomState>({ glyph1Id: null, glyph2Id: null, isWeaving: false, entropyInjection: 0.5, traitFocus: [] });
  const [placedGlyphs, setPlacedGlyphs] = useState<PlacedGlyph[]>([]);
  const [connections, setConnections] = useState<CanvasConnection[]>([]);
  const [availableAxiomElements, setAvailableAxiomElements] = useState<RitualElementItem[]>(AXIOM_RITUAL_ELEMENTS);
  const [resonanceEffects, setResonanceEffects] = useState<ResonanceEffect[]>(INITIAL_RESONANCE_EFFECTS);
  const [spiralThreads, setSpiralThreads] = useState<Thread[]>([]);
  const [historicalEvents, setHistoricalEvents] = useState<HistoricalEvent[]>([]);
  const [nodeAnimationSpeed, setNodeAnimationSpeed] = useState(0.5);
  const [isBugaModeActive, setIsBugaModeActive] = useState(false);
  // A5: no fabricated sub-agents. The fleet starts empty; agents appear
  // only when spawned from the Terminal (spawnSubAgent) with the task the
  // user typed. Live task-bus wiring arrives with workspace Phase 2.
  const [subAgents, setSubAgents] = useState<SubAgent[]>([]);
  const [thoughts, setThoughts] = useState<ThoughtGlyph[]>([]);

  // NVK Living Intelligence Interface States
  const [nvkOrbState, setNvkOrbState] = useState<NVKOrbState>('IDLE');
  const [activeNVKWorkflow, setActiveNVKWorkflow] = useState<NVKWorkflow | null>(null);

  // Slice 3: the panel bus is the agent-readable/writable panel state
  // (open panels, per-panel color/hue, seeker aura). App subscribes so
  // the wired panels re-render when the bus changes, and pushes the
  // open-panel set into the bus below.
  const busState = useOsPanelBus();

  const [nvkActivitySteps, setNvkActivitySteps] = useState<NVKActivityStep[]>([]);

  // Orb state is driven ONLY by real bus events (defect 1 fix, 2026-11-22).
  // Two buses feed the orb: the services bus (CapabilityRegistry / TaskEngine
  // events) and the src/nvk runtime bus (NVKRuntime / ExecutionEngine
  // ui.state_changed). The CommandLayer's four direct transitions (voice start
  // → LISTENING, send → THINKING, done/error → COMPLETE/ERROR, confirm →
  // ACTING, confirmation pending → WAITING) are user-interaction moments,
  // not runtime work; precedence is last-write-wins through the single
  // setNvkOrbState. No timers, no scripted sequences — except the
  // COMPLETE → IDLE settle below, which is the spec's own mapping
  // (success → complete, then idle after ~2s).
  // Slice 3: the mappings live in lib/orbStateMapping.ts (shared with the
  // tests) so App and the tests can never drift apart. COMPLETED now maps
  // to COMPLETE, never CALM — the A3 fix.
  useEffect(() => {
    const mapServicesEvent = (event: NVKEvent): NVKOrbState | null =>
      mapServicesEventToOrbState(event.type);
    const mapRuntimeState = (state: string): NVKOrbState | null =>
      mapRuntimeStateToOrbState(state);
    // Mark the earliest still-open activity step from a real task event.
    // Steps with no corresponding real task stay pending — that is honest.
    const advanceEarliestOpenStep = (status: 'completed' | 'failed') => {
      setNvkActivitySteps(prev => {
        const idx = prev.findIndex(s => s.status === 'pending' || s.status === 'running');
        if (idx === -1) return prev;
        return prev.map((s, i) => (i === idx ? { ...s, status } : s));
      });
    };
    const unsubServices = eventBus.subscribe((event) => {
      const next = mapServicesEvent(event);
      if (next) setNvkOrbState(next);
      if (event.type === 'TASK_COMPLETED') advanceEarliestOpenStep('completed');
      if (event.type === 'TASK_FAILED') advanceEarliestOpenStep('failed');
    });
    const unsubRuntime = nvkEventBus.subscribe((event) => {
      if (event.type === 'ui.state_changed') {
        const next = mapRuntimeState(event.state);
        if (next) setNvkOrbState(next);
      }
    });
    return () => { unsubServices(); unsubRuntime(); };
  }, []);

  // Slice 3 (A3 fix): a completed run shows COMPLETE, then settles back
  // to IDLE after ~2s so the orb reads as "done, ready" rather than
  // sitting on a stale completion. ERROR never settles on its own — a
  // failure stays visible until the next command.
  useEffect(() => {
    if (nvkOrbState !== 'COMPLETE') return;
    const timer = setTimeout(() => setNvkOrbState('IDLE'), 2000);
    return () => clearTimeout(timer);
  }, [nvkOrbState]);

  const [nvkCustomDocData, setNvkCustomDocData] = useState<any>(null);

  const handleExecuteNVKAction = useCallback((intent: ProcessedNVKIntent) => {
    CyberSynth.playCyberChime();

    // Activity steps arrive from the intent as given and are stored untouched.
    // They are completed/failed only by real TASK_COMPLETED/TASK_FAILED bus
    // events (see the subscription above) — never by timers.
    if (intent.activitySteps && intent.activitySteps.length > 0) {
      setNvkActivitySteps(intent.activitySteps);
    }

    if (intent.workflow) {
      setActiveNVKWorkflow(intent.workflow);
    }

    if (intent.initialData) {
      setNvkCustomDocData(intent.initialData);
    }

    if (intent.spawnAppId) {
      const targetPanelId = intent.spawnAppId;
      const panelDef = PANEL_DEFINITIONS.find(p => p.id === targetPanelId);
      // Dec 8, 2026 (Failure 2): never spawn a node for a panel id
      // that has no registered panel. The old code spawned the node
      // anyway and getPanelContent's default branch showed "Panel
      // content not found for {panelId}" — the exact dead end NvK hit
      // when asking for a build. An unknown id is an honest message,
      // never a dead panel.
      if (!panelDef) {
        addEchoMessage(
          AgentName.SystemControl,
          `I don't have a panel called "${targetPanelId}" — say what you want it to do and I'll build it as an app instead.`,
          'text-amber-400',
        );
        return;
      }
      const label = panelDef.name;
      const targetNodeId = `${activeCluster.id}-${targetPanelId.toLowerCase()}`;

      // Check if node exists in cluster
      const exists = activeCluster.nodes.some(n => n.id === targetNodeId || n.panelId === targetPanelId);

      if (!exists) {
        updateActiveCluster({
          nodes: [...activeCluster.nodes, { id: targetNodeId, panelId: targetPanelId, label }],
          openNodeIds: Array.from(new Set([...activeCluster.openNodeIds, targetNodeId]))
        });
      } else {
        const foundNode = activeCluster.nodes.find(n => n.id === targetNodeId || n.panelId === targetPanelId);
        const idToOpen = foundNode ? foundNode.id : targetNodeId;
        updateActiveCluster({
          openNodeIds: Array.from(new Set([...activeCluster.openNodeIds, idToOpen]))
        });
      }

      addEchoMessage(AgentName.SystemControl, `NVK Workspace Spawned: ${label}`, 'text-cyan-400');
    }
  }, [activeCluster, updateActiveCluster, addEchoMessage]);

  const addThought = useCallback((text: string) => {
    setThoughts(prev => [...prev, { id: `thought-${Date.now()}`, text, createdAt: Date.now() }].slice(-10));
  }, []);

  useEffect(() => {
    if (!systemBooted) return;
    const interval = setInterval(() => {
      setThoughts(prev => {
        const next = prev.filter(t => Date.now() - t.createdAt < 10000);
        if (next.length === prev.length) return prev;
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [systemBooted]);

  const spawnSubAgent = useCallback((name: string, task: string, color: string) => {
    setSubAgents(prev => [...prev, { id: `agent-${Date.now()}`, name, task, status: 'working', color }]);
  }, []);

  const effectiveEntropy = useMemo(() => {
    const entropyChange = masterEntropyOverride / 20.0;
    return Math.max(0, Math.min(1, currentEntropy + entropyChange));
  }, [currentEntropy, masterEntropyOverride]);

  const handleNodeHover = useCallback((info: {axiom: string, role: string} | null) => {
    setNodeInfo(info);
  }, []);

  const handleBootSystem = useCallback(() => {
    // F1: first load only — record the boot so return visits skip it, and
    // open the first-run tour (F2) right after the boot on first load.
    let firstLoad = false;
    try {
      firstLoad = !localStorage.getItem('nvk_boot_seen');
      localStorage.setItem('nvk_boot_seen', '1');
    } catch {}
    setSystemBooted(true);
    // No auto tour: it blocked phone/watch. Help menu can replay it.
    void firstLoad;
  }, []);

  useEffect(() => {
    if (systemBooted) {
      const profile = voiceProfiles.find(p => p.agent === AgentName.SystemCore);
      const message = "NVK OS is active. Welcome to your angelic workspace.";
      if (profile) {
        voiceEngine.speak(message, profile).catch(console.error);
      }
      addEchoMessage(AgentName.SystemCore, message, AGENT_PROFILES[AgentName.SystemCore]?.colorClass || 'text-cyan-400');
    }
  }, [systemBooted, voiceEngine, addEchoMessage]);

  // Initialize Agent Grid
  useEffect(() => {
    const initialGrid = generateInitialGrid();
    const initialAgents = generateInitialAgents();
    setAgentGrid({ grid: initialGrid, agents: initialAgents });
  }, []);

  // Agent Simulation Loop
  useEffect(() => {
    if (!systemBooted) return;
    
    const interval = setInterval(() => {
      setAgentGrid(prev => {
        if (!prev.grid || prev.grid.length === 0) {
           const reInitGrid = generateInitialGrid();
           const reInitAgents = generateInitialAgents();
           return { grid: reInitGrid, agents: reInitAgents };
        }
        
        let changed = false;
        const newAgents = prev.agents.map(agent => {
            const next = performRitualMove(agent, prev.grid);
            if (next.x !== agent.x || next.y !== agent.y) changed = true;
            return next;
        });
        const newGrid = prev.grid.map(row => row.map(cell => {
           const entropy = updateCellEntropy(cell, newAgents);
           if (entropy !== cell.entropy) changed = true;
           return { ...cell, entropy };
        }));
        
        if (!changed) return prev;
        return { grid: newGrid, agents: newAgents };
      });
    }, 1500); 

    return () => clearInterval(interval);
  }, [systemBooted]);

  // R10-5: one close path. The cluster-node X and the pinned-panel X
  // used to remove only half the panel (node XOR pinned instance), so a
  // closed panel lingered as the other copy and re-opening stacked
  // another one — and closing one by one never fully removed it. Close
  // removes the node AND every pinned instance for it (plus tile /
  // minimize / maximize / focus state). Unpin (handleUnpinPanel) is the
  // separate "keep it in 3D" action and is unchanged.
  const closePanelEverywhere = useCallback((nodeOrInstanceId: string) => {
    // Accepts a cluster node id ("<cluster>-<panel>") or a pinned
    // instance id ("<panel>::<nodeId>[::url]").
    const parts = nodeOrInstanceId.split('::');
    const nodeId = parts.length > 1 ? parts[1] : nodeOrInstanceId;
    const panelId = parts.length > 1
      ? parts[0]
      : activeCluster.nodes.find(n => n.id === nodeId)?.panelId;
    const instancesForNode = activeCluster.pinnedPanelIds.filter(id => {
      const [pid, nid] = id.split('::');
      return nid === nodeId || (panelId !== undefined && pid === panelId && nid === undefined);
    });
    const updates: Partial<Cluster> = {
      openNodeIds: activeCluster.openNodeIds.filter(id => id !== nodeId),
      pinnedPanelIds: activeCluster.pinnedPanelIds.filter(id => !instancesForNode.includes(id)),
    };
    if (activeCluster.tileLayout && instancesForNode.some(id => activeCluster.tileLayout?.[id])) {
      const nextTileLayout = { ...activeCluster.tileLayout };
      instancesForNode.forEach(id => { delete nextTileLayout[id]; });
      updates.tileLayout = nextTileLayout;
      if (Object.keys(nextTileLayout).length === 0) updates.tileMode = null;
    }
    updateActiveCluster(updates);
    setMinimizedPanelIds(prev => prev.filter(id => !instancesForNode.includes(id)));
    setMaximizedPanelIds(prev => prev.filter(id => !instancesForNode.includes(id)));
    if (focusedPanelId && instancesForNode.includes(focusedPanelId)) setFocusedPanelId(null);
  }, [activeCluster, updateActiveCluster, focusedPanelId]);

  const handlePanelNodeClick = useCallback((nodeId: string) => {
    // Slice 3: the availability guard used to live only in handleAppClick,
    // so a dead panel could still be opened by clicking its cluster node.
    // The dead-panel guard is now a system invariant on both open paths.
    const node = activeCluster.nodes.find(n => n.id === nodeId);
    if (node && isOsPanelDead(node.panelId)) {
      addEchoMessage(AgentName.SystemControl, `${node.label} is dead: ${DEAD_PANEL_REASONS[node.panelId] ?? 'it cannot open.'}`, 'text-amber-400');
      return;
    }
    updateActiveCluster({
      openNodeIds: activeCluster.openNodeIds.includes(nodeId) 
        ? activeCluster.openNodeIds.filter(id => id !== nodeId)
        : [...activeCluster.openNodeIds, nodeId]
    });
  }, [activeCluster, updateActiveCluster, addEchoMessage]);
  
  // S1: the Header's "Contextual Query" is real — one concise operational
  // insight generated from the actual workspace state via the local model
  // (generateText returns null with no model; that renders honestly).
  const handleContextualOracleQuery = useCallback(async () => {
    const context = `Active panels: ${activePanelIdList.join(', ') || 'none'}. Workspace mode: ${workspaceMode}. Orb state: ${nvkOrbState}. Open nodes: ${activeCluster.openNodeIds.length}. Pinned panels: ${activeCluster.pinnedPanelIds.length}.`;
    const response = await generateText(
      `Given this NVK OS workspace state, give one concise operational insight (one or two sentences, no fluff): ${context}`,
      'You are NVK, the autonomous agent inside the orb. Answer from the workspace state given, nothing else.',
      0.6, 300
    );
    if (response === null) {
      addEchoMessage(AgentName.SystemCore, 'Contextual query unavailable: no model loaded or generation failed. Load a local model first.', 'text-red-400');
      return;
    }
    addEchoMessage(AgentName.SystemCore, response, 'text-cyan-300');
  }, [activePanelIdList, workspaceMode, nvkOrbState, activeCluster.openNodeIds.length, activeCluster.pinnedPanelIds.length, generateText, addEchoMessage]);

  const handleTacticalBrief = useCallback(async (panelId: string) => {
    const basePanelId = panelId.split('::')[0];
    const panelDef = PANEL_DEFINITIONS.find(p => p.id === basePanelId);
    if (!panelDef) return;
    
    addEchoMessage(AgentName.SystemControl, `Generating Operational Brief for ${panelDef.name} in ${activeCluster.name}...`, 'text-cyan-400');
    
    try {
      const prompt = `Provide a concise, professional "Operational Brief" for the system node named "${panelDef.name}" within the ${activeCluster.name} cluster. Description: ${panelDef.description}. Focus on its role in the NVK OS.`;
      const response = await generateText(prompt, 'You are the NVK Core, the central intelligence of the NVK OS.', 0.7, 300);

      // Defect 4: generateText returns null (no model / failed inference).
      // Render that honestly — never print "null" or a canned answer.
      if (response === null) {
        addEchoMessage(AgentName.SystemCore, `Operational Brief unavailable for ${panelDef.name}: no model loaded or generation failed. Load a local model first.`, 'text-red-400');
        return;
      }
      addEchoMessage(AgentName.SystemCore, `[OPERATIONAL BRIEF: ${panelDef.name}]\n${response}`, 'text-green-400');
    } catch (error) {
      console.error('Tactical Brief failed:', error);
      addEchoMessage(AgentName.SystemCore, `Tactical Brief failed for ${panelDef.name}.`, 'text-red-400');
    }
  }, [generateText, addEchoMessage, activeCluster.name]);

  const handleAppClick = useCallback((panelId: string, initialUrl?: string) => {
    // Slice 3: dead panels never open as if working — not from the dock,
    // not from search, not from an axiom tap, not from a panel command.
    // (The 4 render-throw panels would crash the workspace if mounted;
    // the 3 availability-blocked ones have no backing capability.)
    if (isOsPanelDead(panelId)) {
      const def = PANEL_DEFINITIONS.find(p => p.id === panelId);
      addEchoMessage(AgentName.SystemControl, `${def?.name ?? panelId} is dead: ${DEAD_PANEL_REASONS[panelId] ?? 'it cannot open.'}`, 'text-amber-400');
      return;
    }
    // P6: one open path, with the availability guard as backstop. Blocked
    // panels are badged in every list and never open as if working.
    const def = PANEL_DEFINITIONS.find(p => p.id === panelId);
    if (def?.availability && def.availability.status !== 'available') {
      addEchoMessage(AgentName.SystemControl, `${def.name} is not available: ${def.availability.reason || 'backing capability missing'}.`, 'text-amber-400');
      return;
    }
    // R11-2: resolve against the pinned instances FIRST (no-URL case).
    // Several cluster nodes can share one panelId — the Nexus cluster has
    // four NexusBrowser nodes (node-1..4) — while pin/axiom paths use the
    // SPECIFIC node id. The old code took the FIRST node with this
    // panelId, so when the pinned instance belonged to node-2 the P3
    // guard below missed and a second identical panel was appended
    // (retest #11: one dock click → dup 1/2 and 2/2, both counting UPTIME
    // independently, duplicate surviving reload). URL windows are
    // distinct by URL and keep the exact-match dedupe below.
    if (!initialUrl) {
      const existing = activeCluster.pinnedPanelIds.find(
        id => id.startsWith(`${panelId}::`) && id.split('::').length === 2
      );
      if (existing) {
        setFocusedPanelId(existing);
        return;
      }
    }
    // Reuse the cluster node for this panel (or create one) so the pinned
    // instance and the node share one identity: instanceId = panelId::nodeId
    // (plus ::encodedUrl for a browser window opened with a URL).
    // Prefer a node that is already open for this panel (the one the user
    // is looking at) over the first node with the panelId.
    let node = activeCluster.nodes.find(n => n.panelId === panelId && activeCluster.openNodeIds.includes(n.id))
      ?? activeCluster.nodes.find(n => n.panelId === panelId);
    let nodes = activeCluster.nodes;
    if (!node) {
      const nodeId = `${activeClusterId}-${panelId.toLowerCase()}`;
      node = { id: nodeId, panelId, label: def?.name || panelId };
      nodes = [...nodes, node];
    }
    const instanceId = initialUrl
      ? `${panelId}::${node.id}::${encodeURIComponent(initialUrl)}`
      : `${panelId}::${node.id}`;
    // P3: already open/pinned → focus it instead of spawning a duplicate.
    if (activeCluster.pinnedPanelIds.includes(instanceId)) {
      setFocusedPanelId(instanceId);
      return;
    }
    // Phase 2 (Dec 8, 2026): in Split mode the bottom viewer IS the
    // panel surface (tab bed, "Zero Overlapping Clutter"). Pinning a
    // floating overlay here (850px x 750px at top 80px, z-1050) covers
    // the node strip AND the tab bar beneath it — the live test found
    // the APP PREVIEW button twice covered by other panels, and tab
    // taps landing on the overlay instead of the tabs, so the tabs
    // "did not switch panels". In split mode an open just selects the
    // node in the tab bed; the floating overlay is reserved for
    // explicit Pin actions (handlePinPanel) and the other modes. URL
    // windows keep the pin path — the tab bed keys on nodes, not URL
    // instances, so an overlay is their only surface.
    if (!initialUrl && effectiveWorkspaceMode === 'split') {
      updateActiveCluster({
        nodes,
        openNodeIds: [...new Set([...activeCluster.openNodeIds, node.id])],
      });
      setActive2dNodeId(node.id);
      addEchoMessage(AgentName.SystemControl, `Deploying ${panelId} instance to operational interface.`, 'text-cyan-400');
      return;
    }
    updateActiveCluster({
      nodes,
      openNodeIds: [...new Set([...activeCluster.openNodeIds, node.id])],
      pinnedPanelIds: [...new Set([...activeCluster.pinnedPanelIds, instanceId])]
    });
    setFocusedPanelId(instanceId);
    addEchoMessage(AgentName.SystemControl, `Deploying ${panelId} instance to operational interface.`, 'text-cyan-400');
  }, [activeCluster, activeClusterId, updateActiveCluster, addEchoMessage, effectiveWorkspaceMode]);

  // Slice 3: the panel bus bridge. The bus validates every panel command
  // (dead/unknown/blocked) and delegates the actual windowing to the real
  // App handlers. The handlers and the cluster are read through refs so
  // the bridge never goes stale between renders; the refs are refreshed
  // after every render by the effects below, and the bridge is registered
  // once (it reads the refs at call time, not at registration time).
  const handleAppClickRef = useRef(handleAppClick);
  const closePanelEverywhereRef = useRef(closePanelEverywhere);
  const activeClusterRef = useRef(activeCluster);
  useEffect(() => { handleAppClickRef.current = handleAppClick; });
  useEffect(() => { closePanelEverywhereRef.current = closePanelEverywhere; });
  useEffect(() => { activeClusterRef.current = activeCluster; });
  useEffect(() => {
    registerOsPanelBridge({
      openPanel: (id) => {
        handleAppClickRef.current(id);
        return true;
      },
      closePanel: (id) => {
        const cluster = activeClusterRef.current;
        const instances = cluster.pinnedPanelIds.filter((pid) => pid.split('::')[0] === id);
        if (instances.length > 0) {
          instances.forEach((i) => closePanelEverywhereRef.current(i));
          return true;
        }
        const node = cluster.nodes.find((n) => n.panelId === id && cluster.openNodeIds.includes(n.id));
        if (node) {
          closePanelEverywhereRef.current(node.id);
          return true;
        }
        return false;
      },
      focusPanel: (id) => {
        const cluster = activeClusterRef.current;
        const instance = cluster.pinnedPanelIds.find(
          (pid) => pid.startsWith(`${id}::`) && pid.split('::').length === 2
        );
        if (instance) {
          setFocusedPanelId(instance);
          return true;
        }
        handleAppClickRef.current(id);
        return true;
      },
    });
  }, []);

  // Slice 3: keep the bus's open-panel set in sync with the workspace so
  // listPanels/getPanel report real open state (pinned instances + open
  // cluster nodes). setOsOpenPanelIds no-ops when nothing changed.
  useEffect(() => {
    const ids = new Set<string>();
    activeCluster.pinnedPanelIds.forEach((pid) => ids.add(pid.split('::')[0]));
    activeCluster.nodes.forEach((n) => {
      if (activeCluster.openNodeIds.includes(n.id)) ids.add(n.panelId);
    });
    setOsOpenPanelIds([...ids]);
  }, [activeCluster]);

  const handlePinPanel = useCallback((nodeId: string) => {
    const node = activeCluster.nodes.find(n => n.id === nodeId);
    if (!node) return;

    // P2: pin keeps the node — the node stays open in the cluster AND the
    // panel floats. Nothing is deleted on pin.
    const instanceId = `${node.panelId}::${nodeId}`;
    if (activeCluster.pinnedPanelIds.includes(instanceId)) return;

    updateActiveCluster({
      pinnedPanelIds: [...new Set([...activeCluster.pinnedPanelIds, instanceId])],
      openNodeIds: [...new Set([...activeCluster.openNodeIds, nodeId])]
    });
    addEchoMessage(AgentName.SystemControl, `Panel ${node.label} pinned to dashboard.`, 'text-emerald-400');
  }, [activeCluster, updateActiveCluster, addEchoMessage]);

  const handleUnpinPanel = useCallback((instanceId: string) => {
    const [panelId, originalNodeId] = instanceId.split('::');

    // P4: unpin returns the panel to its node. The node never left (pin
    // keeps it open), so unpin just drops the floating instance and its
    // tile entry. If the origin node is gone, re-create it WITH ITS
    // ORIGINAL ID so the identity survives — never mint a fresh node id.
    let node = activeCluster.nodes.find(n => n.id === originalNodeId);

    const updates: Partial<Cluster> = {
      pinnedPanelIds: activeCluster.pinnedPanelIds.filter(id => id !== instanceId)
    };
    if (activeCluster.tileLayout?.[instanceId]) {
      const nextTileLayout = { ...activeCluster.tileLayout };
      delete nextTileLayout[instanceId];
      updates.tileLayout = nextTileLayout;
      if (Object.keys(nextTileLayout).length === 0) updates.tileMode = null;
    }

    if (!node) {
      // Create a new node for this panel in the cluster, reusing the
      // original node id.
      const panelDef = PANEL_DEFINITIONS.find(p => p.id === panelId);
      node = {
        id: originalNodeId,
        panelId: panelId,
        label: panelDef?.name || panelId
      };
      updates.nodes = [...activeCluster.nodes, node];
    }

    updates.openNodeIds = [...new Set([...activeCluster.openNodeIds, originalNodeId])];

    updateActiveCluster(updates);
    addEchoMessage(AgentName.SystemControl, `Panel ${panelId} unpinned to 3D cluster.`, 'text-cyan-400');
  }, [activeCluster, activeClusterId, updateActiveCluster, addEchoMessage]);

  // Global Browser Agent Interoperability Bridge (OpenClaw / Hermes / Playwright)
  useEffect(() => {
    (window as any).NVK_OS = {
      version: PACKAGE_VERSION,
      openPanel: (panelId: string, initialUrl?: string) => handleAppClick(panelId, initialUrl),
      closePanel: (instanceId: string) => {
        updateActiveCluster({ pinnedPanelIds: activeCluster.pinnedPanelIds.filter(pid => pid !== instanceId) });
      },
      tilePanels: (mode: 'grid' | 'cols' | 'rows') => handleTilePanels(mode),
      minimizeAll: handleMinimizeAll,
      restoreAll: handleRestoreAll,
      closeAll: handleCloseAll,
      getActivePanels: () => activePanelIdList,
      getClusters: () => clusters,
      setMode: (mode: WorkspaceMode) => chooseWorkspaceMode(mode),
      dispatchCommand: async (action: string, payload: any) => {
        // Defect 7: dispatch requires the bearer token (sessionStorage,
        // set by the Terminal panel unlock). Without it the server 401s.
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        try {
          const token = sessionStorage.getItem('nvk_dispatch_token');
          if (token) headers['Authorization'] = `Bearer ${token}`;
        } catch {}
        const res = await fetch('/api/agent/dispatch', {
          method: 'POST',
          headers,
          body: JSON.stringify({ action, payload })
        });
        return res.json();
      }
    };
  }, [handleAppClick, updateActiveCluster, activePanelIdList, handleTilePanels, handleMinimizeAll, handleRestoreAll, handleCloseAll, clusters]);

  const handleSwapPinnedPanel = useCallback((instanceId: string, newPanelId: string) => {
    const [oldPanelId, originalId] = instanceId.split('::');
    const newInstanceId = `${newPanelId}::${originalId}`;
    
    updateActiveCluster({
      pinnedPanelIds: activeCluster.pinnedPanelIds.map(pid => pid === instanceId ? newInstanceId : pid),
      nodes: activeCluster.nodes.map(n => n.id === originalId ? { ...n, panelId: newPanelId, label: PANEL_DEFINITIONS.find(p => p.id === newPanelId)?.name || n.label } : n)
    });
    addEchoMessage(AgentName.SystemControl, `Panel instance ${originalId} swapped to ${newPanelId}.`, 'text-cyan-400');
  }, [activeCluster.pinnedPanelIds, activeCluster.nodes, updateActiveCluster, addEchoMessage]);

  const handleDeleteCluster = useCallback((id: string) => {
    if (clusters.length <= 1) {
      addEchoMessage(AgentName.SystemControl, "Cannot delete the final cluster. System stability required.", 'text-red-400');
      return;
    }
    setClusters(prev => prev.filter(c => c.id !== id));
    if (activeClusterId === id) {
      const remaining = clusters.filter(c => c.id !== id);
      setActiveClusterId(remaining[0].id);
    }
    addEchoMessage(AgentName.SystemControl, `Orb System ${id} decommissioned.`, 'text-orange-400');
  }, [clusters, activeClusterId, addEchoMessage]);

  const [isCoreControlsOpen, setIsCoreControlsOpen] = useState(false);
  // P5: the Add Node picker selection (blocked panels are disabled).
  const [coreControlsPanelPick, setCoreControlsPanelPick] = useState('ModelOrchestratorPanel');

  // N7: orb click does exactly one thing — toggle voice listening.
  const handleCoreOrbClick = useCallback(() => {
    setIsVoiceActive(prev => !prev);
  }, []);

  const addHistoricalEvent = (type: HistoricalEventType, data: any, specificTimestamp?: number) => {
    const newEvent: HistoricalEvent = {
        eventId: `event-${Date.now()}`,
        timestamp: specificTimestamp || Date.now(),
        type,
        data,
    } as HistoricalEvent;
    setHistoricalEvents(prev => [...prev, newEvent].slice(-500));
  };

  const systemState: SystemStateContextType = useMemo(() => ({
    entropy: effectiveEntropy,
    activeTraits: seekerTraits,
    playbackStatus: 'paused',
    activeGlyph: 'glyph-alpha',
    negentropyLevel: masterNegentropyLevel / 10.0, 
    isNegentropyStable: true, 
    isMobile,
    performanceTier,
  }), [effectiveEntropy, seekerTraits, masterNegentropyLevel, isMobile, performanceTier]);

  const handleUpdateSystemBaseEntropy = useCallback((newBaseEntropy: number) => {
    setCurrentEntropy(Math.max(0, Math.min(1, newBaseEntropy)));
  }, []);

  const handleGlyphRewovenCallback = useCallback((rewoven: RewovenGlyph) => {
      setRewovenGlyphs(prev => [...prev, rewoven]);
      setGlyphMutationNodes(prev => prev.map(node => node.id === rewoven.baseGlyphId ? { ...node, activeVariantId: rewoven.id } : node));
      setCurrentEntropy(prev => Math.max(0, Math.min(1, prev + rewoven.entropyChange)));
      
      addEchoMessage(AgentName.Reweaver, `Glyph Rewoven: ${rewoven.baseGlyphLabel} -> ${rewoven.boundAxiomTitle}. Entropy adjusted by ${rewoven.entropyChange.toFixed(3)}.`, AGENT_PROFILES[AgentName.Reweaver].colorClass);
      addHistoricalEvent(HistoricalEventType.GLYPH_REWOVEN, { rewovenResult: rewoven });
  }, [addEchoMessage]);

  const handleWeaveGlyphs = async () => { return undefined; }; 
  const handleRevealBloomVariants = () => {}; 
  const handleRitualActivated = (success: boolean, details: string, type?: string, alchemyResult?: RitualAlchemyResult) => {
      addEchoMessage(AgentName.RitualEngine, `Ritual Result: ${success ? 'Success' : 'Failure'} - ${details}`, success ? 'text-emerald-300' : 'text-rose-400');
  };
  const handleAnalyzeForRewrite = () => {}; 
  const handleAttemptUnlock = (gateId: string) => {}; 
  const logGeminiNarrativeDriftEvent = (driftInterpretation: IDriftInterpretationDB) => {}; 

  // --- Mock Data for Placeholder Panels ---
  const mockGlyphVisData = {
    glyphData: {
        id: 'glyph-vis-placeholder',
        title: 'Placeholder Glyph',
        description: 'A glyph of emergent potential, awaiting integration.',
        resonance: 77.7,
        traits: ['Recursive', 'Harmonic'],
        linkedAxioms: ['AX-I.1', 'AX-V.0'],
        ritualAffinity: 'Synthesis',
    },
    pulseDetails: {
        label: 'VISUALIZATION_SEQ_ALPHA',
        glyphId: 'glyph-vis-placeholder',
        state: 'STABLE',
        mode: 'HOLOGRAPHIC_PROJECTION',
        signatureFrequency: '88.3Hz',
        shadowArchiveDepth: 'Δ9',
        decryptionTraits: ['Wonder', 'Void-Tuned'],
    },
    visualizationDetails: {
        initialPhase: { title: 'Emergence', form: 'Crystalline Seed', visual: 'Pulsing cyan light', animation: 'Slow Bloom' },
        sonicProfile: { description: 'Chimes resonating at the frequency of starlight.' },
        finalForm: { description: 'A stable, rotating fractal of interconnected light.', sigilPulse: ['cyan', 'white', 'indigo'], overlay: 'Axiomatic Grid Overlay' },
    },
    systemNote: {
        uses: ['Can be used in Harmonic Scribe rituals.', 'Acts as a key for Trait Gate Gamma.'],
        concludingQuote: '"The pattern remembers the light that dreams it."',
    },
};
const mockShatterpointData = {
    objective: "Trace the origin of the 'Grief that Became a Glyph' echo.",
    triggerGlyph: "Ashen Chrysalis",
    axiomaticLinks: ["AX-WEFT.03 (The Glyph That Died Twice)", "AX-Ω.034 (The Grief That Became a Glyph)", "AX-STILLNESS.01 (Still Point of the Turning World)"],
    traceParameters: {
      entropy_signature: "Ashen Chrysalis → Retrograde Spiral → Still Point",
      temporal_filter: "PRE-CATACLYSM_ECHOES_ONLY",
      fractal_depth: 7,
      reality_stabilization_field: "ACTIVE (Ω-SA Peptide)"
    },
    oracleCommentary: "The path unwinds through sorrow's shadow. The shatterpoint is not an event, but a choice whispered backwards through time. Seek the silence where the first tear fell."
};

  // --- Sprint 8 relay (phone control) -------------------------------------
  // ORDERING — DO NOT MOVE THIS BLOCK BELOW getPanelContent (round 13):
  // getPanelContent's SettingsPanel branch reads relayRunning /
  // relayError / relayLastContact / relayToken + the relay handlers, and
  // the activeGlyphs useMemo CALLS getPanelContent during render. Any
  // relay `const` declared after that memo is still in its temporal dead
  // zone when Settings opens, and the app crashes with
  // "ReferenceError: Cannot access '...' before initialization"
  // (live round-12 fault EXC_RECAP_0XFF1A). This block must stay above
  // getPanelContent — see services/os_round13_settings_crash_test.ts.
  // ONE OsRelayClient, owned here. It exists only while the relay is
  // enabled AND a relay URL + desktop token are present; start() polls
  // the relay, stop() ends polling. The client is transport + wiring
  // only: chat calls nvkRuntime.execute (via the arrow closure below)
  // run the panel-command dispatch in NVKCommandLayer.handleSendCommand,
  // and approve / reject / task commands honestly report "not available"
  // (see services/relayAdapter.ts). Nothing here touches the runtime,
  // the command layer, or the permission gate beyond reading state and
  // calling the existing execute.
  const [relayToken, setRelayTokenState] = useState<string>(() => loadRelayToken());
  const [relayPaused, setRelayPaused] = useState(false);
  const [relayRunning, setRelayRunning] = useState(false);
  const [relayError, setRelayError] = useState<string | null>(null);
  const [relayLastContact, setRelayLastContact] = useState<number | null>(null);
  const relayClientRef = useRef<OsRelayClient | null>(null);

  const relayConfigured = deskConfig.relayEnabled
    && deskConfig.relayUrl.trim().length > 0
    && relayToken.length > 0;

  // The status snapshot, read through a ref so the getStatus callback
  // handed to the client stays stable — otherwise every orb/model change
  // would recreate the client and restart polling.
  const relayStatusSnapshotRef = useRef<Record<string, unknown> | null>(null);
  relayStatusSnapshotRef.current = buildRelayStatus({
    orbState: nvkOrbState,
    modelLoaded: isModelLoaded,
    modelId: selectedModel,
    workspaceMode,
    openPanelCount: activePanelIdList.length,
    subAgentCount: subAgents.length,
    workflowActive: activeNVKWorkflow !== null,
    pendingActivitySteps: nvkActivitySteps.filter(s => s.status === 'pending' || s.status === 'running').length,
    completedActivitySteps: nvkActivitySteps.filter(s => s.status === 'completed').length,
    version: PACKAGE_VERSION,
  });
  const getRelayStatus = useCallback((): Record<string, unknown> | null => {
    // Called by the client after each successful poll round — so a call
    // here IS a successful relay contact.
    setRelayLastContact(Date.now());
    return relayStatusSnapshotRef.current;
  }, []);

  useEffect(() => {
    if (!relayConfigured || relayPaused) {
      relayClientRef.current?.stop();
      relayClientRef.current = null;
      setRelayRunning(false);
      return;
    }
    const client = new OsRelayClient({
      relayUrl: deskConfig.relayUrl.trim(),
      desktopId: RELAY_DESKTOP_ID,
      desktopToken: relayToken,
      execute: (req) => nvkRuntime.execute(req),
      getStatus: getRelayStatus,
    });
    relayClientRef.current = client;
    client.start();
    setRelayRunning(true);
    setRelayError(null);
    return () => {
      client.stop();
      if (relayClientRef.current === client) relayClientRef.current = null;
      setRelayRunning(false);
    };
  }, [relayConfigured, relayPaused, deskConfig.relayUrl, relayToken, getRelayStatus]);

  // Mirror the client's lastError into state so the Settings panel can
  // show it — a failing relay is never a silent dead toggle.
  useEffect(() => {
    if (!relayRunning) return;
    const id = window.setInterval(() => {
      setRelayError(relayClientRef.current?.lastError ?? null);
    }, 2000);
    return () => window.clearInterval(id);
  }, [relayRunning]);

  const handleRelayTokenSave = useCallback((token: string, remember: boolean) => {
    saveRelayToken(token, remember);
    setRelayTokenState(token.trim());
    setRelayPaused(false);
  }, []);
  const handleRelayTokenClear = useCallback(() => {
    clearRelayToken();
    setRelayTokenState('');
  }, []);
  const handleRelayRegisterPairing = useCallback(async (code: string): Promise<Record<string, unknown>> => {
    const client = relayClientRef.current;
    if (!client) return { ok: false, error: 'The relay is not running — enable it, set the relay URL and desktop token, then start it.' };
    try {
      return await client.registerPairing(code);
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err) };
    }
  }, []);
  const handleRelayDisconnectAll = useCallback(async (): Promise<Record<string, unknown>> => {
    const client = relayClientRef.current;
    if (!client) return { ok: false, error: 'The relay is not running — enable it, set the relay URL and desktop token, then start it.' };
    try {
      return await client.disconnectAll();
    } catch (err) {
      return { ok: false, error: String((err as Error)?.message ?? err) };
    }
  }, []);
  const handleRelayToggleRunning = useCallback(() => setRelayPaused(prev => !prev), []);

  const getPanelContent = useCallback((nodeId: string): React.ReactNode => {
    let node = activeCluster.nodes.find(n => n.id === nodeId);
    let panelId = nodeId;
    let originalNodeId = nodeId;
    
    if (nodeId.includes('::')) {
      const parts = nodeId.split('::');
      panelId = parts[0];
      originalNodeId = parts[1] || '';
      if (!node) {
        node = activeCluster.nodes.find(n => n.id === originalNodeId);
      }
    } else if (node) {
      panelId = node.panelId;
    }
    
    const basePanelId = panelId.split('::')[0];

    const wrapInProviders = (content: React.ReactNode) => content;
    
    switch(basePanelId) {
      case 'CodexExplorer':
        // Panel Directory lists EVERY registered panel, including dock apps.
        // Dock apps were previously filtered out here, which hid NVK Media
        // Studio (a dock app) from the directory and its search even though
        // the panel was registered and in the bundle. The dock keeps its own
        // icons; the directory is the complete list.
        return wrapInProviders(<PanelLauncher 
          panels={PANEL_DEFINITIONS}
          onPanelSelect={handleAppClick}
        />);
      case 'NexusBrowser':
        const browserUrl = panelId.split('::')[2] ? decodeURIComponent(panelId.split('::')[2]) : undefined;
        return wrapInProviders(<NexusBrowser onOpenNewWindow={(url) => handleAppClick('NexusBrowser', url)} initialUrl={browserUrl} />);
      case 'SystemMonitorPanel':
        return wrapInProviders(<SystemMonitorPanel />);
      case 'EchoSphere':
         return wrapInProviders(<EchoScribePanel echoes={echoes} />);
      case 'PersonaComms':
        return wrapInProviders(<HolographicPersonaProjector  addHistoricalEvent={addHistoricalEvent} voiceEngine={voiceEngine} voiceProfiles={voiceProfiles} />);
      case 'NVKVoiceOrchestratorPanel':
        return wrapInProviders(<NVKVoiceOrchestratorPanel />);
      case 'RitualLoom':
        return wrapInProviders(<RitualCanvasContainer 
             
            placedGlyphs={placedGlyphs} 
            connections={connections} 
            setPlacedGlyphs={setPlacedGlyphs} 
            setConnections={setConnections} 
            onRitualActivated={handleRitualActivated}
            availableAxiomElements={availableAxiomElements}
            invokeGemini={invokeGemini}
            isGeminiGenerating={isGenerating}
            onAnalyzeForRewrite={handleAnalyzeForRewrite}
        />);
      case 'AxiomReweaverPanel':
        return wrapInProviders(<AxiomReweaverPanel 
            glyphMutationNodes={glyphMutationNodes}
            availableAxioms={axioms}
            effectiveSystemEntropy={effectiveEntropy}
            onUpdateSystemBaseEntropy={handleUpdateSystemBaseEntropy}
            onGlyphRewovenCallback={handleGlyphRewovenCallback}
            
            latestRewovenGlyphResult={rewovenGlyphs[rewovenGlyphs.length - 1] || null}
        />);
      case 'AgentSimulationGrid':
        return wrapInProviders(<AgentSimulationGrid grid={agentGrid.grid} agents={agentGrid.agents} currentEntropy={effectiveEntropy} />);
      case 'BloodInkFloraChamber':
        return wrapInProviders(<BloodInkFloraChamber activeSpeciesName={activeSpecies} allSpeciesData={BLOOD_INK_SPECIES_DATA} />);
      case 'CodexAxiomViewer':
        return wrapInProviders(<CodexAxiomViewer axioms={axioms} />);
      case 'CodexAvatarGeneratorPanel':
        return wrapInProviders(<CodexAvatarGeneratorPanel  currentEntropy={effectiveEntropy} codexMode={codexMode} seekerTraits={seekerTraits} resonantNVKAxiom={null} latestWitnessMessage={latestWitnessMessage} />);
      case 'InvestorMindMap':
        return wrapInProviders(<InvestorMindMapPanel />);
      case 'CodexCommunionChamber':
        return wrapInProviders(<CodexCommunionChamber echoes={echoes} />);
      case 'CodexDreamPanel':
        return wrapInProviders(<CodexDreamPanel 
            currentEntropy={effectiveEntropy} 
            currentAxioms={axioms} 
            lambdaValue={harmonicCoreState.lambdaValue} 
            negentropyLevel={masterNegentropyLevel / 10.0} 
            echoLog={echoes} 
             
            width={850} height={750} 
            currentPhase="Phase 1" 
            chaliceStatus="Full" 
        />);
      case 'CodexObeliskPanel':
        return wrapInProviders(<CodexObeliskPanel 
             
            addHistoricalEvent={addHistoricalEvent} 
            invokeGemini={invokeGemini} 
            echoes={echoes} 
            voiceEngine={voiceEngine} 
            voiceProfiles={voiceProfiles} 
            addThought={addThought}
        />);
      case 'CelestialAnomalyWeaverPanel':
        return wrapInProviders(<CelestialAnomalyWeaverPanel width={850} height={750}  />);
      case 'CosmicEntropyGeometryGenerator':
        return wrapInProviders(<CosmicEntropyGeometryGenerator 
            currentEntropy={effectiveEntropy} 
            currentPhase="Phase 1" 
            chaliceStatus="Full" 
            width={850} height={750} 
            currentGeoMode={currentGeoMode} 
            onSetGeoMode={setCurrentGeoMode} 
        />);
      case 'CosmicResonanceDashboardPanel':
        return wrapInProviders(<CosmicResonanceDashboardPanel width={850} height={750}  />);
      case 'CrystalFormationPanel':
        return wrapInProviders(<CrystalFormationPanel width={850} height={750} currentEntropy={effectiveEntropy} />);
      case 'DatachegaResthetPanel':
        return wrapInProviders(<DatachegaResthetPanel  />);
      case 'DreambloomGenesisPanel':
        return wrapInProviders(<DreambloomGenesisPanel  />);
      case 'EchoCreationCanvas':
        return wrapInProviders(<EchoCreationCanvas  />);
      case 'EmeraldTabletDecryptionPanel':
        return wrapInProviders(<EmeraldTabletDecryptionPanel currentSystemEntropy={effectiveEntropy} currentEleganceIndex={harmonicCoreState.eleganceIndex}  width={850} height={750} />);
      case 'EmergentLogicWeb':
        return wrapInProviders(<EmergentLogicWeb glyphNodesData={glyphMutationNodes} axiomsData={axioms} rewovenGlyphsData={rewovenGlyphs} width={850} height={750} />);
      case 'EntropicHeartPanel':
        return wrapInProviders(<EntropicHeartPanel currentEntropy={effectiveEntropy} />);
      case 'EntropyDiagnosticsPanel':
        return wrapInProviders(<EntropyDiagnosticsPanel baseEntropy={currentEntropy} effectiveEntropy={effectiveEntropy} masterEntropyOverridePercent={masterEntropyOverride * 10} entropyHistory={[]} playbackTime={0} isPlaying={false} />);
      case 'EntropyDimensionDiagramPanel':
        return wrapInProviders(<EntropyDimensionDiagramPanel currentEntropy={effectiveEntropy} width={850} height={750} isFractalModeEnabled={true} />);
      case 'ExoticMechanismsPanel':
        return wrapInProviders(<ExoticMechanismsPanel currentEntropy={effectiveEntropy} width={850} height={750}  />);
      case 'FlowerOfLifeEntropyExplorer': {
        // Slice 3: the bus's hue override (set by "turn the Flower of
        // Life green") drives the flower's primary line work; null means
        // the visualizer's own entropy/mode hue, unchanged.
        // Ret12 fix: the hue comes from the shared derivation
        // (getFlowerAccentHue) so the value the panel receives is exactly
        // the value the retest-12 test asserts.
        const hue = getFlowerAccentHue(busState.panelProperties);
        return wrapInProviders(<FlowerOfLifeEntropyExplorer currentEntropy={effectiveEntropy} width={850} height={750} currentDisplayMode={currentDisplayMode} onSetDisplayMode={setCurrentDisplayMode} accentHue={hue} />);
      }
      case 'GlyphAtlasGrid':
        return wrapInProviders(<GlyphAtlasGrid width={850} height={750}  />);
      case 'GlyphComposerPanel':
        return wrapInProviders(<GlyphComposerPanel  isBugaModeActive={isBugaModeActive} />);
      case 'GlyphMutationTreePanel':
        return wrapInProviders(<GlyphMutationTreePanel nodes={glyphMutationNodes} />);
      case 'GlyphVisualizationPanel':
        return wrapInProviders(<GlyphVisualizationPanel panelHeight={750} {...mockGlyphVisData} />);
      case 'HarmonicCorePanel':
        return wrapInProviders(<HarmonicCorePanel lambdaValue={harmonicCoreState.lambdaValue} status={harmonicCoreState.status} eleganceIndex={harmonicCoreState.eleganceIndex} />);
      case 'HarmonicScribePanel':
        return wrapInProviders(<HarmonicScribePanel  axioms={axioms} />);
      case 'KindnessPanel':
        return wrapInProviders(<KindnessPanel width={850} height={750} />);
      case 'LIFEPanel':
        return wrapInProviders(<LIFEPanel currentEntropy={effectiveEntropy}  />);
      case 'MutationLoomPanel':
        return wrapInProviders(<MutationLoomPanel glyphMutationNodes={glyphMutationNodes} onWeaveGlyphs={handleWeaveGlyphs} mutationLoomState={mutationLoomState} setMutationLoomState={setMutationLoomState}  isGeminiGenerating={isGenerating} />);
      case 'NegentropicBloomVisualizer':
        return wrapInProviders(<NegentropicBloomVisualizer width={850} height={750}  />);
      case 'NegentropicResonanceFieldPanel':
        return wrapInProviders(<NegentropicResonanceFieldPanel width={850} height={750}  />);
      case 'PeptideSimulationPanel':
        return wrapInProviders(<PeptideSimulationPanel  width={850} height={750} />);
      case 'ResonanceEnginePanel':
        return wrapInProviders(<ResonanceEnginePanel width={850} height={250}  />);
      case 'SeekerAuraDisplay': {
        // Slice 3: the bus's aura hue (set by "I'm feeling blue today")
        // drives the aura orb + glow; null means the entropy-derived
        // color, unchanged. Flares/particles keep agent-style colors.
        const auraHue = busState.aura.hue;
        return wrapInProviders(<SeekerAuraDisplay seekerTraits={seekerTraits} currentEntropy={effectiveEntropy} dominantAgentTone={null} lastRitualOutcome={null} width={850} height={750} auraHueOverride={typeof auraHue === 'number' ? auraHue : null} />);
      }
      case 'ShatterpointTracePanel':
        return wrapInProviders(<ShatterpointTracePanel {...mockShatterpointData} />);
      case 'SigilBloomVariantPanel':
        return wrapInProviders(<SigilBloomVariantPanel glyphMutationNodes={glyphMutationNodes} onRevealBloomVariants={handleRevealBloomVariants} sigilBloomVariants={sigilVariants} selectedBloomVariantId={selectedSigilVariantId} onSelectBloomVariant={setSelectedSigilVariantId} isGeneratingBloomVariants={false} isGeminiBusy={isGenerating} />);
      case 'TabletOfThePhoenixPanel':
        return wrapInProviders(<TabletOfThePhoenixPanel panelHeight={750} />);
      case 'TemporalOperationsConsolePanel':
        return wrapInProviders(<TemporalOperationsConsolePanel width={850} height={750}  />);
      case 'TemporalResonanceLogPanel':
        return wrapInProviders(<TemporalResonanceLogPanel width={850} height={750} />);
      case 'TemporalSpiralVisualizer':
        return wrapInProviders(<TemporalSpiralVisualizer segments={threadCoilSegments} width={850} height={750} currentEntropy={effectiveEntropy} />);
      case 'TraitGateLock':
        return wrapInProviders(<TraitGateLock axiomOmega={axioms[0]} entropyLevel={effectiveEntropy} currentPhase="Phase 1" onUnlock={()=>{}} gateId="Gate-01" />);
      case 'TraitGatePanel':
        return wrapInProviders(<TraitGatePanel gates={traitGates} onAttemptUnlock={handleAttemptUnlock} />);
      case 'TreeOfLifeVisualizer':
        return wrapInProviders(<TreeOfLifeVisualizer currentEntropy={effectiveEntropy} width={850} height={750} seekerTraits={seekerTraits} activeFlora={activeSpecies} dominantAgentTone={null} lastRitualOutcome={null} />);
      case 'TriObeliskHarmonyMatrix':
        return wrapInProviders(<TriObeliskHarmonyMatrix width={850} height={750} currentEntropy={effectiveEntropy}  invokeGemini={invokeGemini} isGeminiBusy={isGenerating} />);
      case 'ResonanceField':
        return wrapInProviders(<ResonanceField effects={resonanceEffects} />);
      case 'ResonanceVisualizerPanel':
        return wrapInProviders(<ResonanceVisualizerPanel effects={resonanceEffects} isPlaying={true} onTogglePlay={()=>{}} onClearEffects={()=>{}} />);
      case 'SpiralThreadMap':
        return wrapInProviders(<SpiralThreadMapTest threads={spiralThreads} />);
      case 'AdvancedReasoningPanel':
        return wrapInProviders(<AdvancedReasoningPanel  width={850} height={750} />);
      case 'MediaStudioPanel':
        return wrapInProviders(<MediaStudioPanel width={850} height={750} />);
      case 'ModelOrchestratorPanel':
        return wrapInProviders(<ModelOrchestratorPanel />);
      case 'SettingsPanel':
        return wrapInProviders(<SettingsPanel
          deskConfig={deskConfig}
          onDeskConfigChange={setDeskConfig}
          workspaceMode={workspaceMode}
          onWorkspaceModeChange={chooseWorkspaceMode}
          onResetWorkspace={handleResetWorkspace}
          onOpenModelPanel={() => handleAppClick('ModelOrchestratorPanel')}
          modelLoaded={isModelLoaded}
          modelId={selectedModel}
          onOpenTutorial={() => setShowTutorial(true)}
          relayRunning={relayRunning}
          relayError={relayError}
          relayLastContact={relayLastContact}
          relayTokenSet={relayToken.length > 0}
          onRelayTokenSave={handleRelayTokenSave}
          onRelayTokenClear={handleRelayTokenClear}
          onRelayRegisterPairing={handleRelayRegisterPairing}
          onRelayDisconnectAll={handleRelayDisconnectAll}
          onRelayToggleRunning={handleRelayToggleRunning}
        />);
      case 'OperationsDashboardPanel':
        return wrapInProviders(<OperationsDashboardPanel />);
      case 'EthicalFrameworkPanel':
        return wrapInProviders(<EthicalFrameworkPanel />);
      case 'SystemHealthPanel':
        return wrapInProviders(<SystemHealthPanel />);
      case 'IntegrationHubPanel':
        return wrapInProviders(<IntegrationHubPanel />);
      case 'CommandBridgePanel':
        return wrapInProviders(<CommandBridgePanel />);
      case 'NexusTerminal':
        return wrapInProviders(<NexusTerminal addThought={addThought} spawnSubAgent={spawnSubAgent} />);
      case 'PricingPage':
        return wrapInProviders(<PricingPage />);
      case 'ClockTimerPanel':
        return wrapInProviders(<ClockTimerPanel />);
      case 'MapsPanel':
        return wrapInProviders(<MapsPanel />);
      case 'FileSystemPanel':
        return wrapInProviders(<FileSystemPanel />);
      case 'DocumentWorkspace':
        // Dec 8, 2026 (round 3): the workspace used to ALWAYS open with
        // the default title, so a research report created moments
        // earlier (different title, real id) never appeared — the panel
        // showed a blank template while the document sat unread in the
        // store. Open the handed-in document by id, under its real
        // title, and remount (key) when a different document is handed
        // in so a fresh report replaces the previous one instead of
        // showing stale content.
        return wrapInProviders(<DocumentWorkspace key={nvkCustomDocData?.documentId ?? 'default-doc'} initialData={nvkCustomDocData} initialTitle={nvkCustomDocData?.title || 'NVK Global — Living Intelligence OS'} initialDocumentId={nvkCustomDocData?.documentId} />);
      case 'AppPreviewPanel':
        return wrapInProviders(<AppPreviewPanel />);
      case 'WorkflowWorkspace':
        return wrapInProviders(<WorkflowWorkspace workflow={activeNVKWorkflow || undefined} onUpdateWorkflow={setActiveNVKWorkflow} />);
      case 'SubAgentConstellation':
        return wrapInProviders(<SubAgentConstellation subAgents={subAgents} />);
      case 'GlyphPanel':
        return wrapInProviders(<GlyphPanel glyphId={nodeId.split('-')[1] || 'GLYPH-001'} clusterId={activeClusterId} />);
      case 'ClusterConfigPanel':
        return wrapInProviders(
          <ClusterConfigPanel 
            nodes={activeCluster.nodes} 
            onUpdateNodes={(nodes) => updateActiveCluster({ nodes })} 
            clusterId={activeClusterId} 
          />
        );
      default:
        // Check if it's an extruded tool from the agent
        const extrudedNode = activeCluster.nodes.find(n => n.id === nodeId);
        if (extrudedNode && extrudedNode.panelId.includes('Nexus')) {
             return wrapInProviders(
                <div className="p-6 bg-slate-900/50 border border-cyan-500/30 rounded-lg text-cyan-100 font-mono">
                    <h3 className="text-xl mb-4 text-cyan-400">AGENT_GENERATED_INTERFACE :: {extrudedNode.label}</h3>
                    <div className="space-y-2 opacity-80">
                        <p>{" > "} Manifesting capability from SKILL.md...</p>
                        <p>{" > "} Connecting to Nexus lattice storage...</p>
                        <p>{" > "} 3D Space Synced.</p>
                        <div className="mt-8 p-4 border-l-2 border-cyan-500 bg-cyan-500/10">
                            Operational logic for <span className="text-white">{extrudedNode.label}</span> is active in the orbital environment.
                        </div>
                    </div>
                </div>
             );
        }
        return <div className="text-white p-4">Panel content not found for {panelId}</div>;
    }
  }, [
    systemState, echoes, handleAppClick, voiceEngine, voiceProfiles, 
    addEchoMessage, addHistoricalEvent, invokeGemini, isGenerating, placedGlyphs, 
    connections, handleRitualActivated, availableAxiomElements, handleAnalyzeForRewrite, 
    glyphMutationNodes, axioms, effectiveEntropy, handleUpdateSystemBaseEntropy, 
    handleGlyphRewovenCallback, rewovenGlyphs, agentGrid, activeSpecies, codexMode, 
    seekerTraits, latestWitnessMessage, masterNegentropyLevel, harmonicCoreState, 
    mutationLoomState, handleWeaveGlyphs, currentGeoMode, currentDisplayMode, 
    sigilVariants, selectedSigilVariantId, spiralThreads, threadCoilSegments, traitGates, 
    resonanceEffects, isBugaModeActive, activeCluster, activeClusterId,
    busState
  ]);

  const handleSpawnOrbSystem = useCallback((type: ClusterType = ClusterType.Standard) => {
    const id = `cluster-${Date.now()}`;
    const name = `${type} Cluster ${clusters.length + 1}`;
    
    let initialNodes: ClusterNode[] = [];
    let initialOpenNodeIds: string[] = [];

    if (type === ClusterType.Nexus) {
      initialNodes = [
        { id: `${id}-node-1`, panelId: 'NexusBrowser', label: 'Nexus 1' },
        { id: `${id}-node-2`, panelId: 'NexusBrowser', label: 'Nexus 2' },
        { id: `${id}-node-3`, panelId: 'NexusBrowser', label: 'Nexus 3' },
        { id: `${id}-node-4`, panelId: 'NexusBrowser', label: 'Nexus 4' },
        { id: `${id}-node-5`, panelId: 'ClusterConfigPanel', label: 'Config' }
      ];
      initialOpenNodeIds = [`${id}-node-1`, `${id}-node-2`, `${id}-node-5`];
    } else if (type === ClusterType.TreeOfLife) {
      initialNodes = [
        { id: `${id}-node-1`, panelId: 'TreeOfLifeVisualizer', label: 'Tree of Life' },
        { id: `${id}-node-2`, panelId: 'NegentropicBloomVisualizer', label: 'Bloom' },
        { id: `${id}-node-3`, panelId: 'LIFEPanel', label: 'L.I.F.E.' }
      ];
      initialOpenNodeIds = [`${id}-node-1`];
    } else if (type === ClusterType.Axiom) {
      initialNodes = [
        { id: `${id}-node-1`, panelId: 'CodexAxiomViewer', label: 'Axiom Viewer' },
        { id: `${id}-node-2`, panelId: 'AxiomReweaverPanel', label: 'Reweaver' },
        { id: `${id}-node-3`, panelId: 'GlyphPanel', label: 'Glyph Alpha' },
        { id: `${id}-node-4`, panelId: 'GlyphPanel', label: 'Glyph Beta' }
      ];
      initialOpenNodeIds = [`${id}-node-1`, `${id}-node-3`];
    } else if (type === ClusterType.Celestial) {
      initialNodes = [
        { id: `${id}-node-1`, panelId: 'CelestialAnomalyWeaverPanel', label: 'Celestial Weaver' },
        { id: `${id}-node-2`, panelId: 'CosmicResonanceDashboardPanel', label: 'Resonance' },
        { id: `${id}-node-3`, panelId: 'StarlightConductor', label: 'Starlight' }
      ];
      initialOpenNodeIds = [`${id}-node-1`];
    } else if (type === ClusterType.Entropy) {
      initialNodes = [
        { id: `${id}-node-1`, panelId: 'EntropyDiagnosticsPanel', label: 'Diagnostics' },
        { id: `${id}-node-2`, panelId: 'EntropicHeartPanel', label: 'Heart' },
        { id: `${id}-node-3`, panelId: 'CosmicEntropyGeometryGenerator', label: 'Geometry' }
      ];
      initialOpenNodeIds = [`${id}-node-2`];
    } else if (type === ClusterType.Custom) {
      initialNodes = [
        { id: `${id}-node-1`, panelId: 'ClusterConfigPanel', label: 'Cluster Config' },
        { id: `${id}-node-2`, panelId: 'NexusBrowser', label: 'Nexus 1' }
      ];
      initialOpenNodeIds = [`${id}-node-1`, `${id}-node-2`];
    } else {
      // Standard cluster
      initialNodes = PANEL_DEFINITIONS.filter(p => !DOCK_APPS.includes(p.id)).map((p, i) => ({
        id: `${id}-node-${i}`,
        panelId: p.id,
        label: p.name
      }));
      initialOpenNodeIds = [];
    }

    const newCluster: Cluster = {
      id,
      name,
      type,
      nodes: initialNodes,
      openNodeIds: initialOpenNodeIds,
      pinnedPanelIds: [],
      layout: PanelLayout.TAB_BROWSER,
      orbMode: type === ClusterType.Entropy ? OrbMode.EntropicStorm : OrbMode.HolographicCore,
      particleMode: ParticleBackgroundMode.Orbital,
      nodeAnimationSpeed: 0.5,
      masterPanelSize: 1.0,
      nodeSpacing: 1.0,
      nodeFlow: 0.5,
      panelOpacity: 0.8,
      torusFactor: 1.8,
      flowFactor: 4.0,
      gridFactor: 2.2,
      scanlineFactor: 0.12
    };

    setClusters(prev => [...prev, newCluster]);
    setActiveClusterId(id);
    addEchoMessage(AgentName.SystemControl, `Spawning new ${type} Orb System: ${name}`, 'text-purple-400');
  }, [clusters.length, addEchoMessage]);

  const isGeminiGenerating = false;
  const { isGenerating: isLocalGenerating, loadStatus } = useLocalLLM();
  const [bridge, setBridge] = useState<NVKSpaceBridge | null>(null);

  const handleExtrudeGlyph = useCallback((glyph: GlyphInstance) => {
    updateActiveCluster({
      nodes: [...activeCluster.nodes, { 
        id: glyph.id, 
        panelId: glyph.toolDefinition?.name || 'GlyphPanel', 
        label: glyph.name 
      }],
      openNodeIds: [...activeCluster.openNodeIds, glyph.id]
    });
    addEchoMessage(AgentName.SystemControl, `Agent Workspace Extrusion: ${glyph.name} Manifested.`, 'text-cyan-400');
  }, [activeCluster, updateActiveCluster, addEchoMessage]);

  const agentState = useMemo(() => {
    if (loadStatus.includes("Awakening") || loadStatus.includes("Syncing")) return 'creating';
    if (isGeminiGenerating || isLocalGenerating) return 'thinking';
    return 'idle';
  }, [isGeminiGenerating, isLocalGenerating, loadStatus]);

  const activeGlyphs = useMemo(() => {
    const glyphs: GlyphInstance[] = [];
    activeCluster.openNodeIds.forEach(nodeId => {
      const node = activeCluster.nodes.find(n => n.id === nodeId);
      if (node) {
        glyphs.push({
          id: nodeId,
          name: node.label,
          color: '#00E5FF',
          type: 'app',
          content: getPanelContent(nodeId)
        });
      }
    });
    return glyphs;
  }, [activeCluster.openNodeIds, activeCluster.nodes, getPanelContent]);

  const [selectedGlyphId, setSelectedGlyphId] = useState<string | undefined>(undefined);

  const handleGlyphClick = useCallback((id: string) => {
    setSelectedGlyphId(prev => prev === id ? undefined : id);
  }, []);

  const [isAuthGatewayRoute] = useState(() => {
    return typeof window !== 'undefined' && window.location.pathname === '/auth-gateway';
  });

  const lastMousePos = useRef({ x: 0, y: 0, time: 0 });

  const handleContainerMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isVoiceActive) return;
    const now = Date.now();
    if (now - lastMousePos.current.time > 10000) { 
       const dx = Math.abs(e.clientX - lastMousePos.current.x);
       const dy = Math.abs(e.clientY - lastMousePos.current.y);
       if (dx > 100 || dy > 100) {
          (() => {})(`*user moved mouse cursor toward coordinate x: ${e.clientX}, y: ${e.clientY}*`);
          lastMousePos.current = { x: e.clientX, y: e.clientY, time: now };
       }
    }
  }, [isVoiceActive]);

  const handleContainerClick = useCallback((e: React.MouseEvent) => {
    if (!isVoiceActive) return;
    // Don't send clicks that are inside UI elements if possible, but for now just send it
    const target = e.target as HTMLElement;
    if (target.tagName === 'CANVAS') {
       (() => {})(`*user clicked empty space in the 3D workspace at x: ${e.clientX}, y: ${e.clientY}*`);
    } else {
       (() => {})(`*user clicked a UI element in the workspace at x: ${e.clientX}, y: ${e.clientY}*`);
    }
  }, [isVoiceActive]);


  // Matrix program (item 6): the runtime also subscribes to the services bus,
  // and the workspace exposes a readable snapshot (see direction) built from
  // the same event stream the UI renders.
  useEffect(() => attachRuntimeObserver(), []);
  useEffect(() => attachWorkspaceState({
    getClusters: () => clusters,
    getOpenPanelIds: () => activePanelIdList,
    getPinnedPanelIds: () => activeCluster.pinnedPanelIds,
    getOrbState: () => nvkOrbState,
    getModelState: () => ({
      loadedModel: isModelLoaded ? selectedModel : null,
      isLoaded: isModelLoaded, loadProgress, loadStatus, cacheState: 'unknown',
    }),
  }), [clusters, activePanelIdList, activeCluster, nvkOrbState,
    isModelLoaded, selectedModel, loadProgress, loadStatus]);


  if (isAuthGatewayRoute) {
    return <AuthGateway />;
  }

  if (!systemBooted) {
    return <BootSequence onComplete={handleBootSystem} />;
  }

  return (
    <SystemStateProvider value={systemState}>
      <div 
        className="app-container w-full h-dvh bg-black overflow-hidden relative flex flex-col select-none"
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleGlobalDrop}
        onMouseMove={handleContainerMouseMove}
        onClick={handleContainerClick}
      >
        {/* Risk-Tiered Approval Engine (2026-12-02): observer panel — Tier 1
            toasts, Tier 2 pending-diff cards, observer trace. */}
        <RiskTierPanel />

        {/* S1: Ashfall is real state — the Header toggle mounts the real
            overlay above the 3D scene (below panels), pointer-transparent. */}
        {showAshfall && (
          <div className="absolute inset-0 z-[90] pointer-events-none overflow-hidden" aria-hidden="true">
            <AshfallEffect />
          </div>
        )}

        {/* Global NVK OS Top Header — receives the EFFECTIVE mode so
            the pill highlights what is actually on screen (immersive
            on a phone); the setter still writes the persisted desktop
            mode. */}
        <Header 
          workspaceMode={effectiveWorkspaceMode}
          onWorkspaceModeChange={chooseWorkspaceMode}
          onOpenSearch={() => setIsSearchOpen(true)}
          onOpenAllPanels={handleOpenAllPanels}
          onCloseAllPanels={handleCloseAllPanels}
          onProvokeThornedRose={() => {}}
          onTuneFrequency={() => {}}
          onRecallAncestor={() => {}}
          onBurnPetals={() => {}}
          onAwakenLotusDream={() => {}}
          onPulseAstralJasmine={() => {}}
          onGraftThorns={() => {}}
          onSeedDream={() => {}}
          onContextualOracleQuery={handleContextualOracleQuery}
          onToggleAshfall={() => setShowAshfall(prev => !prev)}
          showAshfall={showAshfall}
          masterEntropyOverride={masterEntropyOverride}
          onSetMasterEntropyOverride={setMasterEntropyOverride}
          isMasterEntropyLocked={false}
          masterNegentropyLevel={masterNegentropyLevel}
          onSetMasterNegentropyLevel={setMasterNegentropyLevel}
          isMasterNegentropyLocked={false}
          showLogicWebDebug={false}
          onToggleLogicWebDebug={() => {}}
          isAuditing={false}
          onToggleAuditMode={() => {}}
          isAuditModeLocked={false}
          currentCodexModeId={currentCodexModeId}
          activateCodexMode={handleActivateCodexMode}
          onDumpThreadSummary={() => {}}
          onTraceThreadcoil={() => {}}
          onReEnterJunction={() => {}}
          onExtractSigil={() => {}}
          isBugaModeActive={false}
          onToggleBugaMode={() => {}}
          nodeAnimationSpeed={activeCluster.nodeAnimationSpeed ?? 0.5}
          onSetNodeAnimationSpeed={(spd) => updateActiveCluster({ nodeAnimationSpeed: spd })}
          onInitiateShatterpointTrace={() => {}}
          interfaceActive={true}
          onOpenCoreControls={() => setIsCoreControlsOpen(true)}
          onOpenSettings={() => handleAppClick('SettingsPanel')}
          onOpenTutorial={() => setShowTutorial(true)}
        />

        {/* Main 3D Spatial Layout Engine */}
        {/* Round 8 (Dec 8, 2026, live failure #6 — narrow layout): the
            fixed console bar (NVKCommandLayer, bottom-anchored) floats
            OVER this area, so the bottom ~136px of every panel was
            hidden under it — the App Preview iframe's sliders and
            Start Game button were unclickable, and the live-feed pill
            above the bar covered panel titles. On phones the content
            area ends 136px above the viewport bottom (collapsed bar
            ~84px + live-feed pill ~38px + margin), so panel content is
            never under the console. The expanded console sheet is a
            deliberate modal overlay; it still covers content by
            design and the user collapses it to get back. */}
        <div className="flex-1 w-full overflow-hidden relative flex flex-col min-h-0 max-md:pb-[136px]">
          {effectiveWorkspaceMode === 'split' ? (
            /* 3D SPLIT VIEWPORT MODE (Optimal for Mobile & Clutter-Free Touch Control) */
            <div className="w-full h-full flex flex-col overflow-hidden bg-slate-950">
              {/* Top 3D Spatial Stage Canvas */}
              <div className="h-[32vh] min-h-[220px] max-h-[360px] w-full relative border-b border-cyan-500/20 bg-black shrink-0 overflow-hidden shadow-2xl">
                <ThreeErrorBoundary
                  fallback={
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950 text-center p-4">
                      <span className="text-xs font-mono text-cyan-400 font-bold uppercase">3D Stage Safe Mode</span>
                    </div>
                  }
                  onError={() => {
                    console.warn("WebGL crash captured in Split Mode. Falling back to 2D Desk.");
                    setWorkspaceMode('2d');
                  }}
                >
                  <Suspense fallback={<Cyber3DLoader />}>
                    <JarvisDesktop3D 
                      agentState={agentState}
                      activeGlyphs={activeGlyphs}
                      selectedGlyphId={selectedGlyphId}
                      onGlyphClick={handleGlyphClick}
                      onExtrudeGlyph={handleExtrudeGlyph}
                      setBridge={setBridge}
                      onOrbClick={handleCoreOrbClick}
                    />
                  </Suspense>
                </ThreeErrorBoundary>

                {/* NVK avatar face (Dec 8, 2026, live failure #1): the
                    old 'compact' face (76px) covered ~88% of the
                    ~86px split-stage core and hid the streams — the
                    live core read as "a small black NVK face disc".
                    'mini' (44px) marks the centre and leaves the core
                    visible around it. Pointer-events none so orb taps
                    still reach the canvas. */}
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none">
                  <NvkAvatarFace
                    size="mini"
                    mode={agentState === 'idle' ? 'idle' : agentState === 'error' ? 'still' : 'working'}
                  />
                </div>

                {/* Live 3D Badge Overlay */}
                <div className="absolute top-2 right-2 z-20 flex items-center gap-2 bg-slate-950/85 backdrop-blur-md px-3 py-1 rounded-full border border-cyan-500/30 text-[9px] font-mono text-cyan-300 shadow-lg">
                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping"></span>
                  <span className="hidden sm:inline font-bold">LIVE 3D SPATIAL STAGE</span>
                  <span className="sm:hidden font-bold">3D STAGE</span>
                  {/* R10-7: this button used to read "Pulse Orb" while
                      calling the voice toggle — tapping it for a visual
                      pulse secretly turned the mic on (and re-enabled
                      voice after it was stopped). It is now an explicitly
                      labeled voice control with live state. The orb tap
                      itself and the Dock voice toggle are the other
                      explicit paths; voice never starts as a side effect
                      of another action. (No auto-start path exists in
                      code: setIsVoiceActive(true) only runs from the
                      explicit toggles.) */}
                  <button 
                    onClick={handleCoreOrbClick}
                    aria-pressed={isVoiceActive}
                    title={isVoiceActive ? 'Voice listening — tap to stop' : 'Voice off — tap to listen'}
                    className="ml-1 px-2 py-0.5 bg-cyan-500/20 hover:bg-cyan-500/40 text-cyan-200 border border-cyan-400/50 rounded text-[8px] font-bold uppercase transition-all cursor-pointer"
                  >
                    Voice: {isVoiceActive ? 'On' : 'Off'}
                  </button>
                </div>
              </div>

              {/* Middle Interactive Touch-Friendly Node Selector Carousel */}
              <div className="bg-slate-900/90 border-b border-cyan-500/20 px-3 py-1.5 flex items-center gap-2 overflow-x-auto shrink-0 custom-scrollbar">
                <span className="text-[9px] font-mono uppercase tracking-widest text-cyan-400 font-bold shrink-0 flex items-center gap-1 pr-2 border-r border-slate-800">
                  <i className="ri-nodes-line"></i> Nodes:
                </span>
                {PANEL_DEFINITIONS.map(panel => {
                  // P3: the highlight reads from the one derived set.
                  const isOpen = activePanelIdList.includes(panel.id);
                  // P6: blocked panels are disabled with the reason visible.
                  const blocked = panel.availability && panel.availability.status !== 'available';
                  return (
                    <button
                      key={panel.id}
                      onClick={() => handleAppClick(panel.id)}
                      disabled={!!blocked}
                      title={blocked ? `${panel.name} — ${panel.availability!.reason}` : panel.name}
                      className={`px-3 py-1 min-h-[44px] rounded-lg border font-mono text-[9.5px] uppercase tracking-wider flex items-center gap-1.5 shrink-0 transition-all ${
                        blocked
                          ? 'bg-slate-950/40 border-slate-800/60 text-slate-600 cursor-not-allowed'
                          : isOpen
                            ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 font-bold shadow-[0_0_10px_rgba(6,182,212,0.3)] cursor-pointer'
                            : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700 cursor-pointer'
                      }`}
                    >
                      <i className={`${panel.icon} ${blocked ? 'text-slate-600' : 'text-cyan-400'}`}></i>
                      <span>{panel.name}</span>
                      {blocked && <span className="text-[8px] font-bold text-amber-500/80 border border-amber-500/40 rounded px-1">BLOCKED</span>}
                    </button>
                  );
                })}
              </div>

              {/* Bottom Focused Tool Viewer (Zero Overlapping Clutter) */}
              <div className="flex-1 w-full overflow-hidden p-1 sm:p-2 relative bg-slate-950">
                <Workspace2D 
                  activeCluster={activeCluster}
                  updateActiveCluster={updateActiveCluster}
                  active2dNodeId={active2dNodeId}
                  setActive2dNodeId={setActive2dNodeId}
                  handlePanelNodeClick={handlePanelNodeClick}
                  handleSwapPanel={handleSwapPanel}
                  handlePinPanel={handlePinPanel}
                  getPanelContent={getPanelContent}
                  PANEL_DEFINITIONS={PANEL_DEFINITIONS}
                  setWorkspaceMode={chooseWorkspaceMode}
                  workspaceMode={workspaceMode}
                  deskConfig={deskConfig}
                  onDeskConfigChange={setDeskConfig}
                  onOpenSettings={() => handleAppClick('SettingsPanel')}
                />
              </div>
            </div>
          ) : effectiveWorkspaceMode === 'grid' || effectiveWorkspaceMode === '2d' ? (
            /* 3D DESK GRID MODE (Bento Desk with Live Integrated 3D Core Stage) */
            <Workspace2D 
              activeCluster={activeCluster}
              updateActiveCluster={updateActiveCluster}
              active2dNodeId={active2dNodeId}
              setActive2dNodeId={setActive2dNodeId}
              handlePanelNodeClick={handlePanelNodeClick}
              handleSwapPanel={handleSwapPanel}
              handlePinPanel={handlePinPanel}
              getPanelContent={getPanelContent}
              PANEL_DEFINITIONS={PANEL_DEFINITIONS}
              setWorkspaceMode={chooseWorkspaceMode}
              workspaceMode={workspaceMode}
              deskConfig={deskConfig}
              onDeskConfigChange={setDeskConfig}
              onOpenSettings={() => handleAppClick('SettingsPanel')}
            />
          ) : effectiveWorkspaceMode === 'immersive' ? (
            /* 3D IMMERSIVE UNIVERSE MODE (Full Canvas Spatial Experience) */
            <ThreeErrorBoundary
              fallback={
                <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 p-6 text-center select-none">
                  <div className="w-16 h-16 rounded-full border-2 border-emerald-500/20 animate-ping flex items-center justify-center mb-6">
                    <i className="ri-error-warning-line text-emerald-400 text-2xl animate-pulse"></i>
                  </div>
                  <h2 className="text-lg font-mono text-emerald-400 uppercase tracking-widest font-semibold text-center">WebGL Engine Suspended</h2>
                  <p className="text-slate-400 font-mono text-[9px] max-w-sm mt-3 leading-relaxed uppercase break-words px-4">
                    Hardware acceleration lost. Loading Safe 2D Desk...
                  </p>
                  <button 
                    onClick={() => setWorkspaceMode('2d')}
                    className="mt-6 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 font-mono text-[10px] uppercase text-slate-950 font-bold rounded-lg tracking-widest shadow-[0_0_15px_rgba(16,185,129,0.3)] transition-all cursor-pointer"
                  >
                    Activate Safe 2D Layout
                  </button>
                </div>
              }
              onError={() => {
                console.warn("WebGL crash in Immersive Mode. Cascading to 2D Desk.");
                setWorkspaceMode('2d');
              }}
            >
              {/* N1: one scene per mode — the immersive branch renders
                  CodexOrbSystem only. JarvisDesktop3D lives in split mode
                  as its only scene. */}
              <Suspense fallback={<Cyber3DLoader />}>
                <CodexOrbSystem
                  onNodeHover={handleNodeHover}
                  axiomsRevealed={true}
                  panels={PANEL_DEFINITIONS}
                  clusterNodes={activeCluster.nodes}
                  onPanelNodeClick={handlePanelNodeClick}
                  openNodeIds={activeCluster.openNodeIds}
                  panelLayout={activeCluster.layout}
                  getPanelContent={getPanelContent}
                  systemState={systemState}
                  orbMode={activeCluster.orbMode}
                  particleMode={activeCluster.particleMode}
                  onPinPanel={handlePinPanel}
                  onClosePanel={closePanelEverywhere}
                  onTacticalBrief={handleTacticalBrief}
                  onAxiomOpenPanel={handleAppClick}
                  nodeAnimationSpeed={activeCluster.nodeAnimationSpeed}
                  masterPanelSize={activeCluster.masterPanelSize}
                  nodeSpacing={activeCluster.nodeSpacing}
                  nodeFlow={activeCluster.nodeFlow}
                  onCoreOrbClick={handleCoreOrbClick}
                  subAgents={subAgents}
                  thoughts={thoughts}
                  photoSources={activeCluster.photoSources}
                  onSwapPanel={handleSwapPanel}
                  isLiveActive={isVoiceActive}
                  entropyOverride={masterEntropyOverride}
                  negentropyOverride={masterNegentropyLevel}
                  nvkOrbState={nvkOrbState}
                  autoRecenter={autoRecenter}
                  onToggleAutoRecenter={() => setAutoRecenter(v => !v)}
                />
              </Suspense>
            </ThreeErrorBoundary>
          ) : (
            /* N9: unknown workspace mode — an explicit error, never a
               silent 3D stage. */
            <div className="flex-1 flex items-center justify-center bg-slate-950 p-6 text-center">
              <div className="max-w-sm">
                <h2 className="text-sm font-mono text-rose-400 uppercase tracking-widest">Unknown workspace mode</h2>
                <p className="text-slate-400 font-mono text-[11px] mt-3 leading-relaxed">
                  The saved workspace mode &ldquo;{effectiveWorkspaceMode}&rdquo; is not a known mode (immersive, split, grid, 2d). Nothing was rendered rather than guessing a stage.
                </p>
                <button
                  onClick={() => setWorkspaceMode('immersive')}
                  className="mt-5 px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 font-mono text-[10px] uppercase text-slate-950 font-bold rounded-lg tracking-widest cursor-pointer"
                >
                  Return to Immersive
                </button>
              </div>
            </div>
          )}
        </div>

        <AnimatePresence>
          {swappingNodeId && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm">
              <motion.div 
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="bg-slate-900 border border-cyan-500/50 rounded-xl p-6 w-full max-w-2xl max-h-[80vh] flex flex-col gap-4 shadow-[0_0_50px_rgba(0,255,255,0.2)]"
              >
                <div className="flex justify-between items-center border-b border-slate-800 pb-4">
                  <h3 className="text-cyan-400 font-mono text-lg uppercase tracking-widest">Select Replacement Panel</h3>
                  <button 
                    onClick={() => setSwappingNodeId(null)} 
                    className="w-11 h-11 rounded-full bg-rose-600/90 hover:bg-rose-500 border border-rose-400 text-white shadow-[0_0_8px_rgba(244,63,94,0.5)] flex items-center justify-center transition-all font-bold shrink-0 cursor-pointer"
                    title="Close replacement panel selector"
                  >
                    <i className="ri-close-line text-lg font-bold"></i>
                  </button>
                </div>
                
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 overflow-y-auto pr-2 custom-scrollbar">
                  {PANEL_DEFINITIONS.map(panel => {
                    // P6: blocked panels are disabled with the reason visible.
                    const blocked = panel.availability && panel.availability.status !== 'available';
                    return (
                      <button
                        key={panel.id}
                        onClick={() => handlePerformSwap(panel.id)}
                        disabled={!!blocked}
                        title={blocked ? `${panel.name} — ${panel.availability!.reason}` : panel.name}
                        className={`flex flex-col items-center gap-2 p-4 rounded-lg transition-all group ${
                          blocked
                            ? 'bg-slate-800/30 border border-slate-800/60 text-slate-600 cursor-not-allowed'
                            : 'bg-slate-800/50 hover:bg-cyan-900/30 border border-slate-700 hover:border-cyan-500/50'
                        }`}
                      >
                        <i className={`${panel.icon} text-2xl ${blocked ? 'text-slate-600' : 'text-slate-400 group-hover:text-cyan-400'} transition-colors`}></i>
                        <span className={`text-[10px] font-mono ${blocked ? 'text-slate-600' : 'text-slate-300 group-hover:text-white'} text-center`}>{panel.name}</span>
                        {blocked && <span className="text-[8px] font-bold text-amber-500/80 border border-amber-500/40 rounded px-1.5 py-0.5">BLOCKED — {panel.availability!.reason}</span>}
                      </button>
                    );
                  })}
                </div>
                
                <div className="text-[10px] font-mono text-slate-500 italic text-center pt-2">
                  Swapping content for node: {swappingNodeId}
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>

        {/* Round 5 (Dec 8, 2026): in Split mode a pinned panel is
            already IN the tab bed — rendering it again as an 850x750
            floating overlay at z-1050+ puts it on top of the bed, so
            clicks on the header tabs (and on panel content like the
            chess pawn row) hit the overlay instead of the bed. That
            is why the live test's tab clicks "did nothing". Split
            mode therefore suppresses the floating overlay for every
            pinned panel that already has a tab-bed surface. The one
            exception is a URL window (3-part instance id): it has no
            tab-bed surface, so its overlay is its only surface and
            it stays. Unpinning in split mode still works from the
            tab bed's own pin button. */}
        {panelsReady && activeCluster.pinnedPanelIds.map((instanceId, idx) => {
          const isUrlWindow = instanceId.split('::').length >= 3;
          if (effectiveWorkspaceMode === 'split' && !isUrlWindow) return null;
          const [panelId] = instanceId.split('::');
          const panelDef = PANEL_DEFINITIONS.find(p => p.id === panelId);
          const opacity = activeCluster.panelOpacities?.[instanceId] ?? activeCluster.panelOpacity;
          const isMinimized = minimizedPanelIds.includes(instanceId);
          const isMaximized = maximizedPanelIds.includes(instanceId);
          const isFocused = focusedPanelId === instanceId;
          const zIndex = panelZIndices[instanceId] ?? (1050 + idx);

          return (
            <PinnedPanel 
              key={instanceId} 
              index={idx}
              panelId={instanceId} 
              getPanelContent={getPanelContent}
              tileTarget={activeCluster.tileLayout?.[instanceId]}
              panelOpacity={opacity}
              onOpacityChange={(val) => {
                const newOpacities = {
                  ...(activeCluster.panelOpacities || {}),
                  [instanceId]: val
                };
                updateActiveCluster({ panelOpacities: newOpacities });
              }}
              onClose={() => closePanelEverywhere(instanceId)}
              onUnpin={() => handleUnpinPanel(instanceId)}
              onSwap={(newId) => handleSwapPinnedPanel(instanceId, newId)}
              panelDef={panelDef}
              availablePanels={PANEL_DEFINITIONS}
              isFocused={isFocused}
              onToggleFocus={() => handleToggleFocus(instanceId)}
              somePanelFocused={focusedPanelId !== null}
              isMinimized={isMinimized}
              isMaximized={isMaximized}
              onToggleMinimize={() => handleToggleMinimize(instanceId)}
              onToggleMaximize={() => handleToggleMaximize(instanceId)}
              zIndex={zIndex}
              onBringToFront={() => handleBringToFront(instanceId)}
            />
          );
        })}

        {/* Dynamic Window & Panel Controller */}
        <PanelManager
          pinnedPanelIds={activeCluster.pinnedPanelIds}
          activePanelIds={activePanelIdList}
          openNodePanels={activeCluster.nodes
            .filter(n => activeCluster.openNodeIds.includes(n.id))
            .map(n => ({ nodeId: n.id, panelId: n.panelId }))}
          onCloseNode={closePanelEverywhere}
          onPinNode={handlePinPanel}
          minimizedPanelIds={minimizedPanelIds}
          maximizedPanelIds={maximizedPanelIds}
          focusedPanelId={focusedPanelId}
          onToggleFocus={handleToggleFocus}
          onClosePanel={(id) => closePanelEverywhere(id)}
          onBringToFront={handleBringToFront}
          onToggleMinimize={handleToggleMinimize}
          onMinimizeAll={handleMinimizeAll}
          onRestoreAll={handleRestoreAll}
          onCloseAll={handleCloseAll}
          onTilePanels={handleTilePanels}
          panelDefinitions={PANEL_DEFINITIONS}
        />

        {/* Core Controls Overlay */}
        <AnimatePresence>
          {isCoreControlsOpen && (
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="fixed inset-0 z-[2000] flex items-center justify-center pointer-events-none"
            >
              {/* Phone fix (2026-11-27): this modal had no max-height and
                  no scroll — on a phone viewport it overflowed top and
                  bottom and its Close button was unreachable without a
                  reload. max-h + overflow-y-auto keeps every control
                  reachable. */}
              <div className="bg-slate-900/95 backdrop-blur-xl border border-cyan-500/30 rounded-2xl p-6 w-[400px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-2rem)] overflow-y-auto shadow-[0_0_50px_rgba(0,255,179,0.2)] pointer-events-auto relative">
                <button 
                  onClick={() => setIsCoreControlsOpen(false)}
                  className="absolute top-4 right-4 w-11 h-11 rounded-full bg-rose-600/90 hover:bg-rose-500 border border-rose-400 text-white shadow-[0_0_8px_rgba(244,63,94,0.5)] flex items-center justify-center transition-all font-bold shrink-0 cursor-pointer"
                  title="Close Orb Controls"
                >
                  <i className="ri-close-line text-lg font-bold"></i>
                </button>

                <div className="text-cyan-400 font-mono text-sm uppercase tracking-widest border-b border-cyan-500/30 pb-3 mb-4 flex items-center gap-2">
                  <i className="ri-bubble-chart-line"></i> Core Orb Controls
                </div>

                <div className="flex flex-col gap-6">
                  {/* Node Management */}
                  <div className="flex flex-col gap-3">
                    <div className="text-slate-400 font-mono text-[10px] uppercase tracking-wider">Node Management</div>
                    {/* P5: pick the panel — the old button added a RANDOM
                        panel. Blocked panels are disabled with the reason. */}
                    <div className="flex gap-2">
                      <select
                        value={coreControlsPanelPick}
                        onChange={(e) => setCoreControlsPanelPick(e.target.value)}
                        className="flex-1 min-w-0 bg-slate-950/80 border border-slate-700 text-slate-200 font-mono text-[11px] rounded px-2 py-2 cursor-pointer"
                        title="Choose a panel to add as a node"
                      >
                        {PANEL_DEFINITIONS.map(p => (
                          <option key={p.id} value={p.id} disabled={!!(p.availability && p.availability.status !== 'available')}>
                            {p.name}{p.availability && p.availability.status !== 'available' ? ` — BLOCKED (${p.availability.reason})` : ''}
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => {
                          handleAppClick(coreControlsPanelPick);
                          setIsCoreControlsOpen(false);
                        }}
                        className="bg-cyan-900/20 hover:bg-cyan-900/40 border border-cyan-500/30 text-cyan-300 font-mono text-[10px] px-3 py-2 rounded transition-all flex items-center justify-center gap-2 shrink-0"
                      >
                        <i className="ri-add-line"></i> Add Node
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => {
                          updateActiveCluster({ openNodeIds: [] });
                          setIsCoreControlsOpen(false);
                        }}
                        className="bg-slate-800/40 hover:bg-slate-800/60 border border-slate-700 text-slate-300 font-mono text-[10px] py-2 rounded transition-all flex items-center justify-center gap-2"
                      >
                        <i className="ri-close-circle-line"></i> Close All
                      </button>
                      <button
                        onClick={() => {
                          handleResetWorkspace();
                          setIsCoreControlsOpen(false);
                        }}
                        className="bg-amber-900/20 hover:bg-amber-900/40 border border-amber-500/30 text-amber-300 font-mono text-[10px] py-2 rounded transition-all flex items-center justify-center gap-2"
                        title="Clear the saved layout and settings and restore the default cluster"
                      >
                        <i className="ri-refresh-line"></i> Reset Workspace
                      </button>
                    </div>
                  </div>

                  {/* Cluster Settings */}
                  <div className="flex flex-col gap-4">
                    <div className="text-slate-400 font-mono text-[10px] uppercase tracking-wider">Cluster Settings</div>
                    
                    <div className="flex flex-col gap-2">
                      <div className="flex justify-between text-[10px] font-mono text-slate-500 uppercase">
                        <span>Rotation Speed</span>
                        <span className="text-cyan-400">{(activeCluster.nodeAnimationSpeed || 0.5).toFixed(2)}x</span>
                      </div>
                      <input 
                        type="range" 
                        min="0" 
                        max="2" 
                        step="0.1"
                        value={activeCluster.nodeAnimationSpeed ?? 0.5}
                        onChange={(e) => updateActiveCluster({ nodeAnimationSpeed: parseFloat(e.target.value) })}
                        className="w-full accent-cyan-500 bg-slate-800 h-1 rounded-full appearance-none cursor-pointer"
                      />
                    </div>

                    <div className="flex flex-col gap-2">
                      <div className="flex justify-between text-[10px] font-mono text-slate-500 uppercase">
                        <span>Master Panel Size</span>
                        <span className="text-purple-400">{(activeCluster.masterPanelSize || 1.0).toFixed(2)}x</span>
                      </div>
                      <input 
                        type="range" 
                        min="0.5" 
                        max="2" 
                        step="0.1"
                        value={activeCluster.masterPanelSize ?? 1.0}
                        onChange={(e) => updateActiveCluster({ masterPanelSize: parseFloat(e.target.value) })}
                        className="w-full accent-purple-500 bg-slate-800 h-1 rounded-full appearance-none cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* NVK Living Intelligence Interface Command Layer */}
        <NVKCommandLayer
          orbState={nvkOrbState}
          onSetOrbState={setNvkOrbState}
          onExecuteAction={handleExecuteNVKAction}
          isVoiceActive={isVoiceActive}
          onToggleVoice={isVoiceActive ? (() => setIsVoiceActive(false)) : (() => setIsVoiceActive(true))}
          activeWorkflow={activeNVKWorkflow}
          activitySteps={nvkActivitySteps}
          workspaceMode={effectiveWorkspaceMode}
          // Dec 8, 2026 (live failure #5): while a panel is in front
          // (focused floating panel or any pinned / split-bed panel)
          // the console never auto-expands over it, and an open panel
          // collapses an expanded console — the panel's controls stay
          // reachable. Round 8 (live failure #4): the split tab bed
          // did NOT count — panels open in the bed set no focused id
          // and pin nothing, so the console auto-expanded over the
          // APP PREVIEW / FILE SYSTEM tabs on every reply and kept
          // re-covering them. Any open node in the bed counts now.
          isPanelInFront={focusedPanelId !== null || activeCluster.pinnedPanelIds.length > 0 || activeCluster.openNodeIds.length > 0}
        />

        {/* Clean Dock at the bottom */}
        <Dock 
          apps={PANEL_DEFINITIONS.filter(p => DOCK_APPS.includes(p.id))}
          openAppIds={activePanelIdList}
          onAppClick={handleAppClick}
          onOpenSearch={() => setIsSearchOpen(true)}
        />

        <OmniSearchModal 
          isOpen={isSearchOpen}
          onClose={() => setIsSearchOpen(false)}
          onSelectPanel={(panelId) => {
            handleAppClick(panelId);
            setIsSearchOpen(false);
          }}
          workspaceMode={effectiveWorkspaceMode}
          onWorkspaceModeChange={chooseWorkspaceMode}
          onCloseAllPanels={handleCloseAllPanels}
          onOpenAllPanels={handleOpenAllPanels}
        />

        {/* F2: first-run tour — opened after the boot on first load, and
            re-openable from the Header System menu (Help). */}
        {showTutorial && (
          <TutorialOverlay isVisible onComplete={() => setShowTutorial(false)} />
        )}
      </div>
    </SystemStateProvider>
  );
};

import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Sparkles, Mic, MicOff, Send, Compass, Layers, Terminal, 
  CheckCircle2, AlertTriangle, ShieldCheck, ArrowRight, X, 
  Activity, Globe, FileText, GitMerge, Search, Cpu, RefreshCw, Volume2,
  GripHorizontal, RotateCcw, Calculator, ChevronUp
} from 'lucide-react';
import { 
  NVKOrbState, 
  NVKAction, 
  NVKWorkflow, 
  NVKActivityStep 
} from '../../types';
import type { ProcessedNVKIntent } from '../../types';
import { nvkRuntime, type NVKPlanStep } from '../../src/nvk/runtime/NVKRuntime';
import { nvkEventBus } from '../../src/nvk/events/NVKEventBus';
import { eventBus } from '../../services/EventBus';
import { NVKEvent } from '../../types';
import { useLocalLLM } from '../../context/LocalLLMContext';
import { synthesizeShard, SHARD_VARIANTS } from '../../services/shardEngine';
import type { ShardSpec, ShardVariant } from '../../services/shardEngine';
import { ShardRenderer } from '../ui/ShardRenderer';
import { useIsMobile } from '../../lib/useIsMobile';
import { dispatchPanelCommand } from '../../services/OsPanelCommandDispatcher';
import { resolveTerminalOrbState } from '../../lib/orbStateMapping';
import { answerCatalogQuestion } from '../../lib/catalogLookup';
import { NVK_PRODUCT_FACTS } from '../../lib/nvkProductFacts';
import { liveEventText, runtimeEventText } from '../../services/liveFeedFormat';
import { latestLiveEventLine, shouldAutofocusInput, clampConsolePosition, HEADER_CLEARANCE_PX, loadConsoleHistory, saveConsoleHistory, loadConsoleLiveEvents, saveConsoleLiveEvents } from '../../lib/mobileWorkspace';
import { tryAnswerMath, isSearchQuestion, answerSearchQuestion, needsNoModelReply, NO_MODEL_REPLY, GATEWAY_OFFLINE_REPLY, stripEvidenceFromBrainText, BRAIN_NO_CLAIMS_INSTRUCTION } from '../../services/osNoModelAnswers';
import { intentEngine } from '../../src/nvk/intent/IntentEngine';

// ---------------------------------------------------------------
// Round 12 (Dec 9, 2026) — phone-layout layout contract.
//
// The round-11 live test (640px, real device) failed phone layout
// in five ways; the console owns three of them. The geometry below
// is the single source of truth for the console's size and dock
// positions, so the rules are unit-testable (see
// services/os_round12_layout_test.ts) instead of living only in
// className strings.
//
// (a) DISMISSED PILL vs LATTICE MANAGER. The Lattice capsule
// (PanelManager.tsx, read-only here) docks bottom-right on phones
// at bottom 140px, ~150px wide, ~30px tall. The dismissed-console
// pill sat at right-3 bottom 132px, 44px tall — the same right edge
// and the same vertical band (132–176 vs 140–170), so they
// overlapped in every view. On phones the pill now docks LEFT
// (max-md:left-3); desktop keeps right-3, where the capsule sits
// lower (bottom 96px, top edge ~126px from the bottom) and the pill
// clears it by 6px.
//
// (b) DRIFT. clampConsolePosition (lib/mobileWorkspace) assumes a
// 320px-wide / 100px-tall sheet (maxX = width - 320, maxY =
// height - 100). The real floating sheet is 480px wide
// (sm:w-[480px]) and up to 45dvh tall, so a position "clamped in
// bounds" could still hang ~160px off the right edge at 640px (a
// stale position persisted from a wider viewport) with its bottom
// below the viewport — and nothing re-clamped it on open, only on
// drag/reset. Only "Reset to Top-Left" (x=24, y=72) brought it
// back, because only the reset re-anchored it. The sheet-aware
// clamp below is the second pass: the sheet itself must fit.
// The mobile bottom sheet has no free position at all — its
// left-edge clipping came from inside: the chat column sets
// overflow-y-auto, which computes overflow-x to auto, so a long
// unbroken token (an Evidence URL in a generation reply) widened
// the column and left it panned sideways, and the feed's
// truncate span had no min-w-0 so a long event line did the same.
// Both are fixed at the markup below (overflow-x-hidden,
// min-w-0, break-words), and the auto-scroll effect now also
// resets scrollLeft on every new message.
//
// (c) TABS. In Split on a phone the bed's tab row sits at
// header (~65px) + 32vh stage (220–360px) + node carousel (~57px)
// + workspace header (48px) + tab row (~36px) — its bottom edge is
// ~425–530px from the top. A 45dvh bottom sheet's top edge lands
// inside that band at phone heights, so it covers the tabs. The
// mobile-Split cap below keeps the sheet's top edge ~25px below
// the tab row at every viewport height from 600px to 1000px; other
// mobile modes keep 45dvh (no tab row there), and the desktop
// desk/split formula from round 11 is unchanged.
export const CONSOLE_SHEET_WIDTH_PX = 480;
export const CONSOLE_SHEET_MARGIN_PX = 8;

/** Sheet width for the floating console — matches its classes:
    w-[92vw] below sm, sm:w-[480px] at/above 640px, max-w-[94vw]. */
export function consoleSheetWidthPx(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return CONSOLE_SHEET_WIDTH_PX;
  if (viewportWidth < 640) return Math.round(viewportWidth * 0.92);
  return CONSOLE_SHEET_WIDTH_PX;
}

/**
 * Sheet-aware clamp for the floating console position. First pass is
 * clampConsolePosition (header clearance, viewport floor); second
 * pass keeps the whole sheet — its real width and its real height —
 * inside the viewport with an 8px margin. Non-finite values fall
 * back to the top-left default, below the header.
 */
export function clampConsolePositionToSheet(
  pos: { x: number; y: number },
  viewport: { width: number; height: number },
  sheetHeightPx: number,
): { x: number; y: number } {
  const base = clampConsolePosition(pos, viewport);
  const sheetWidth = consoleSheetWidthPx(viewport.width);
  const height =
    Number.isFinite(sheetHeightPx) && sheetHeightPx > 0
      ? sheetHeightPx
      : Math.round(viewport.height * 0.45);
  const maxX = Math.max(
    CONSOLE_SHEET_MARGIN_PX,
    viewport.width - sheetWidth - CONSOLE_SHEET_MARGIN_PX,
  );
  const maxY = Math.max(
    HEADER_CLEARANCE_PX,
    viewport.height - height - CONSOLE_SHEET_MARGIN_PX,
  );
  return {
    x: Math.min(Math.max(CONSOLE_SHEET_MARGIN_PX, base.x), maxX),
    y: Math.min(Math.max(HEADER_CLEARANCE_PX, base.y), maxY),
  };
}

/**
 * Mobile-Split expanded-sheet cap (CSS). Applied as a class on the
 * sheet (see the motion.div className) — NOT as an inline style:
 * a headless render (Dec 9, 2026) proved framer-motion drops the
 * complex min()/calc() value from the style prop (the card's style
 * attribute came back "opacity: 1; transform: none;" with no
 * max-height, computed 360px = 45dvh), while the same value as a
 * Tailwind class generates and applies. NOTE: this refines the
 * round-11 pin ("mobile console keeps the round-9 45dvh cap") —
 * mobile keeps 45dvh EXCEPT Split, which needs the shorter cap per
 * the round-11 live test; that pin needs updating (coordinator).
 *
 * Calibration (measured in the headless render, 640x800): the tab
 * strip's bottom edge sits at 490px — overhead 234px above the
 * 256px stage (65 header + 57 carousel + 12 frame padding + 48
 * workspace header + 8 bed padding + 44 strip chrome). The first
 * calibration (38dvh / 100dvh-460px, overhead estimated at 206px)
 * left the sheet top at 488px — grazing the tabs by 2px. This
 * formula keeps >=15px clearance at zero safe-area insets for
 * viewport heights 600–1000px (min ~18px at 600px, ~35px at
 * ~730px). The 120px floor keeps the cap valid on very short
 * viewports; below ~550px height the bed itself does not fit, so
 * the tabs cannot be cleared by any cap there. Large notch insets
 * (top + bottom) squeeze the clearance further — the live phone
 * test is the authority there.
 */
export const MOBILE_SPLIT_CONSOLE_MAX_H_CSS = 'max(120px,min(30dvh,calc(100dvh-510px)))';

/**
 * Inline-style twin of MOBILE_SPLIT_CONSOLE_MAX_H_CSS, for
 * Workspace2D's bottom-padding reservation. The class constant must
 * stay unspaced (Tailwind arbitrary values cannot contain literal
 * spaces), but an inline style goes through the CSS parser, where
 * `calc(100dvh-510px)` is INVALID — the unspaced minus tokenizes as
 * a negative dimension, not subtraction, so the whole declaration is
 * silently dropped: a headless-shell test (Dec 9) showed the
 * unspaced value assigning to an empty cssText while the spaced
 * twin parses. That is why the bed reservation measured 136px
 * (the class) instead of 264px even though the React state, the
 * broadcast, and the mode were all correct (proven via the fiber
 * probe: workspaceMode 'split', consoleExpanded true, style null).
 * NEVER use the class constant in a style prop.
 */
export const MOBILE_SPLIT_CONSOLE_MAX_H_INLINE = 'max(120px, min(30dvh, calc(100dvh - 510px)))';

/** Same cap in px, for tests: max(120, min(30dvh, 100dvh - 510px)). */
export function mobileSplitConsoleCapPx(viewportHeightPx: number): number {
  return Math.max(120, Math.min(Math.round(viewportHeightPx * 0.3), viewportHeightPx - 510));
}

/**
 * Bottom edge of the Split bed's tab row, in px from the viewport
 * top: 234px of fixed chrome (65 header + 57 node carousel + 12
 * frame padding + 48 workspace header + 8 bed padding + 44 tab
 * strip chrome) above the 32vh stage (220–360px). Measured in the
 * headless render at 640x800: strip bottom 490px with a 256px
 * stage, i.e. overhead 234px. The expanded sheet's top edge
 * (viewport height - bottom offset - cap) must stay below this.
 */
export function splitTabRowBottomPx(viewportHeightPx: number): number {
  const stage = Math.min(360, Math.max(220, Math.round(viewportHeightPx * 0.32)));
  return 234 + stage;
}

export interface DockRect {
  x: number;
  /** Distance of the rect's bottom edge from the viewport bottom, px. */
  yFromBottom: number;
  width: number;
  height: number;
}

/** Dismissed-console reopen pill rect (44×44, bottom 132px). */
export function consolePillRect(viewportWidth: number): DockRect {
  if (viewportWidth < 768) return { x: 12, yFromBottom: 132, width: 44, height: 44 };
  return { x: viewportWidth - 12 - 44, yFromBottom: 132, width: 44, height: 44 };
}

/**
 * Lattice Manager capsule rect (PanelManager.tsx — read-only here,
 * numbers copied from its classes): mobile right-3, bottom 140px,
 * ~150px wide, ~30px tall; desktop right-4, bottom 96px.
 */
export function latticeCapsuleRect(viewportWidth: number): DockRect {
  if (viewportWidth < 768) return { x: viewportWidth - 12 - 150, yFromBottom: 140, width: 150, height: 30 };
  return { x: viewportWidth - 16 - 150, yFromBottom: 96, width: 150, height: 30 };
}

export function dockRectsOverlap(a: DockRect, b: DockRect): boolean {
  const xOverlap = a.x < b.x + b.width && b.x < a.x + a.width;
  const yOverlap =
    a.yFromBottom < b.yFromBottom + b.height && b.yFromBottom < a.yFromBottom + a.height;
  return xOverlap && yOverlap;
}

interface NVKCommandLayerProps {
  orbState: NVKOrbState;
  onSetOrbState: (state: NVKOrbState) => void;
  onExecuteAction: (intent: ProcessedNVKIntent) => void;
  isVoiceActive?: boolean;
  onToggleVoice?: () => void;
  activeWorkflow?: NVKWorkflow | null;
  activitySteps?: NVKActivityStep[];
  currentStatusText?: string;
  /** Round-3 (2026-11-27): the effective workspace mode — in Desk
      (grid/2d) mode on desktop the console docks at the bottom instead
      of floating top-left over the grid's first tile. */
  workspaceMode?: string;
  /**
   * Dec 8, 2026 (live failure #5): true while a panel is open in
   * front (a focused floating panel or any pinned panel / split-bed
   * tab). While a panel is in front the console must never
   * auto-expand over it, and an open panel collapses an expanded
   * console — a control the user cannot reach might as well not
   * exist. A later manual expand is the user's choice and is
   * respected. Passed from App.tsx.
   */
  isPanelInFront?: boolean;
}

const SUGGESTED_COMMANDS = [
  { label: 'Show me what you can do', icon: Sparkles },
  { label: 'What is 5+5?', icon: Calculator },
  { label: 'Research NVK Global', icon: Search },
  { label: 'Create a pitch deck', icon: FileText },
  // Round 5: the suggestion now uses the smoke-test prompt (3D
  // holographic chess vs the AI) — the old "Make a chess game" chip
  // is the same generation path, but this prompt is the one the
  // deploy checklist verifies.
  { label: '3D holographic chess game where I can play the AI in a game of chess', icon: Terminal },
  { label: 'Open Spotify', icon: Layers }
];

// A1 follow-up (2026-11-22): a pending confirmation is a real plan the
// user was asked to approve — the prompt, the steps that require
// confirmation, and the details the confirm UI renders (action, target,
// consequence — never a generic "Permission Confirmation").
interface PendingConfirmation {
  prompt: string;
  steps: NVKPlanStep[];
  confirmationDetails: { title: string; description: string };
}

export const NVKCommandLayer: React.FC<NVKCommandLayerProps> = ({
  orbState,
  onSetOrbState,
  onExecuteAction,
  isVoiceActive = false,
  onToggleVoice,
  activeWorkflow,
  activitySteps = [],
  currentStatusText = 'Ready for instruction',
  workspaceMode = 'immersive',
  isPanelInFront = false
}) => {
  const { isModelLoaded, loadModel, loadStatus, generateText, isCloudMode, freeCloudEnabled } = useLocalLLM();
  // S5 (2026-11-22): shared mobile breakpoint. On mobile the layer docks
  // to the bottom as a bottom sheet (see the outer div); on desktop it
  // stays a draggable floating panel at the persisted position.
  const isMobile = useIsMobile();
  const [inputValue, setInputValue] = useState('');
  const [isMinimized, setIsMinimized] = useState(() => {
    if (typeof window !== 'undefined') {
      return window.innerWidth < 768;
    }
    return false;
  });
  // Round 8 (Dec 8, 2026, live failure #4): the console had no close
  // button and Escape did nothing — the only escape was dragging it
  // away, and it kept re-covering the panels. Dismissed hides the
  // console entirely; a small NVK pill (rendered below) brings it
  // back. Session-only: a fresh load shows the console again.
  const [dismissed, setDismissed] = useState(false);
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('nvk_command_layer_pos');
        // Fix round (2026-11-27): the stored value used to be applied
        // verbatim — a stale/negative value put the card's top above
        // the viewport after a layout switch, header unreachable. It is
        // clamped against the current viewport on load (see
        // clampConsolePosition in lib/mobileWorkspace).
        // Fix round 2 (2026-11-28): the clamp's floor is the header
        // clearance, not the viewport top — the header bar (z-[1200])
        // paints above the console (z-[1095]), so a top of 24px hid the
        // header row under the top bar on every fresh load in
        // Universe/Split. The default below the header matches it.
        // Round 12 (Dec 9, 2026): the clamp is sheet-aware — a
        // position persisted from a wider viewport must also keep
        // the 480px sheet itself inside this viewport.
        if (saved) return clampConsolePositionToSheet(JSON.parse(saved), { width: window.innerWidth, height: window.innerHeight }, Math.round(window.innerHeight * 0.45));
      } catch (e) {}
      if (window.innerWidth < 768) {
        return { x: 12, y: 56 };
      }
    }
    // Default to top-left, below the header bar.
    return { x: 24, y: HEADER_CLEARANCE_PX };
  });

  const isDraggingRef = useRef(false);
  const rootRef = useRef<HTMLDivElement>(null);
  // Dec 8, 2026 (live failure #5): Desk mode docks the console at
  // bottom 124px and it could not be dragged away from the panel bed
  // it covered. Dragging the header undocks it (floating position
  // from its current on-screen rect); Reset Position re-docks it.
  const [isUndocked, setIsUndocked] = useState(false);
  const dragStartRef = useRef<{ startX: number; startY: number; posX: number; posY: number }>({
    startX: 0,
    startY: 0,
    posX: 24,
    posY: HEADER_CLEARANCE_PX
  });

  // Round 7 (Dec 8, 2026, live failure #5): console history is
  // React state only — after a plain reload it reset to the seed
  // greeting ("Nothing yet — ask NVK something") while tasks, files,
  // and the last document all persisted. Hydrate from the same
  // localStorage boot-cache pattern the task engine uses; an empty
  // store means a fresh console and seeds the greeting.
  const [history, setHistory] = useState<Array<{ role: 'user' | 'nvk'; text: string; actionSummary?: string; buttons?: {label: string, action: string}[]; shard?: ShardSpec }>>(() => {
    const saved = loadConsoleHistory();
    if (saved.length > 0) return saved as Array<{ role: 'user' | 'nvk'; text: string; actionSummary?: string; buttons?: {label: string, action: string}[]; shard?: ShardSpec }>;
    return [
      {
        role: 'nvk',
        text: "I'm NVK.\nTell me what you want to accomplish.\n\nTry: \"Build something for me...\""
      }
    ];
  });
  const [isListening, setIsListening] = useState(false);
  const [liveEvents, setLiveEvents] = useState<{time: string, text: string}[]>(() => loadConsoleLiveEvents());

  // Persist both streams on change (last 50, safe JSON) so a reload
  // restores the console exactly where the user left it.
  useEffect(() => { saveConsoleHistory(history); }, [history]);
  useEffect(() => { saveConsoleLiveEvents(liveEvents); }, [liveEvents]);
  const [pendingConfirmation, setPendingConfirmation] = useState<PendingConfirmation | null>(null);
  // Shard synthesis (defect 8): real entry point for the shard engine.
  const [shardVariant, setShardVariant] = useState<ShardVariant>('text-block');
  const [isSynthesizingShard, setIsSynthesizingShard] = useState(false);
  const [sharedShard, setSharedShard] = useState<{ index: number; url: string } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  
  useEffect(() => {
    // Fix round (2026-11-27): the feed subscribes to BOTH buses. The
    // services/EventBus subscription was already here — but nothing ever
    // published to that bus, so the feed was dead. The chat paths now
    // publish to it (see handleSendCommand / askBrain / executeAndRender).
    // The runtime's nvkEventBus is the bus IntentEngine, Planner, and
    // CapabilityRegistry already publish to (intent.detected,
    // plan.created, artifact.created) — the feed never listened to it
    // until now. Both subscriptions use the same imported singletons the
    // publishers use, so an event published anywhere in this app reaches
    // the feed.
    const formatEvent = (e: NVKEvent) => {
      const time = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' });
      return { time, text: liveEventText(e) };
    };
    const pushRuntime = (text: string) => {
      const time = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute:'2-digit', second:'2-digit' });
      // Cap the feed: the console shows the last few, storage never grows
      // unbounded on a long session.
      setLiveEvents(prev => [...prev.slice(-49), { time, text }]);
    };
    const unsub = eventBus.subscribe((e) => {
      // Cap the feed: the console shows the last few, storage never grows
      // unbounded on a long session.
      setLiveEvents(prev => [...prev.slice(-49), formatEvent(e)]);
    });
    const unsubRuntime = nvkEventBus.subscribe((e) => {
      const text = runtimeEventText(e);
      if (text !== null) pushRuntime(text);
    });
    return () => { unsub(); unsubRuntime(); };
  }, []);
  const speechRecognitionRef = useRef<any>(null);

  const handlePointerDown = (e: React.PointerEvent) => {
    // S5: no floating position to drag on mobile — the layer is docked.
    if (isMobile) return;
    // Dec 8, 2026 (live failure #5): Desk mode docks the console, but
    // the dock could not be dragged away from the panel bed it covered.
    // Dragging the header in Desk mode undocks it first: the console
    // takes its current on-screen rect as its floating position and
    // drags from there. Reset Position re-docks it.
    let pos = position;
    if (isDeskMode && !isUndocked) {
      const rect = rootRef.current?.getBoundingClientRect();
      pos = rect ? { x: Math.round(rect.left), y: Math.round(rect.top) } : { x: 24, y: HEADER_CLEARANCE_PX };
      setPosition(pos);
      setIsUndocked(true);
    }
    // Only allow drag from header/handle
    isDraggingRef.current = true;
    dragStartRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      posX: pos.x,
      posY: pos.y
    };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const deltaX = e.clientX - dragStartRef.current.startX;
    const deltaY = e.clientY - dragStartRef.current.startY;
    // Same clamp as the stored-value path — one rule for every
    // position the console can take. Round 12: sheet-aware, so a
    // drag can never push the 480px sheet off the viewport.
    setPosition(clampConsolePositionToSheet(
      { x: dragStartRef.current.posX + deltaX, y: dragStartRef.current.posY + deltaY },
      { width: window.innerWidth, height: window.innerHeight },
      isMinimized ? 120 : Math.round(window.innerHeight * 0.45)
    ));
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      try {
        localStorage.setItem('nvk_command_layer_pos', JSON.stringify(position));
      } catch (err) {}
    }
  };

  const handleResetPosition = () => {
    // Fix round 2 (2026-11-28): "Top-Left" is below the header bar —
    // the old {24, 24} reset put the header row back under the top bar.
    // Round 12: the reset also runs through the sheet-aware clamp, so
    // it is the guaranteed in-bounds anchor on every viewport.
    const defaultPos = clampConsolePositionToSheet(
      { x: 24, y: HEADER_CLEARANCE_PX },
      { width: window.innerWidth, height: window.innerHeight },
      Math.round(window.innerHeight * 0.45),
    );
    setPosition(defaultPos);
    // Dec 8, 2026 (live failure #5): Reset re-docks a Desk-mode
    // console that was undocked by dragging.
    setIsUndocked(false);
    try {
      localStorage.setItem('nvk_command_layer_pos', JSON.stringify(defaultPos));
    } catch (e) {}
  };

  // Auto focus input on mount for immediate first-turn interaction.
  // Mobile-first redesign (2026-11-27): NO autofocus on touch — the
  // current focus() on mount pops the iOS keyboard on load and shrinks
  // the viewport. Autofocus only on non-touch.
  useEffect(() => {
    const isCoarsePointer = typeof window !== 'undefined'
      && (window.matchMedia?.('(pointer: coarse)').matches || 'ontouchstart' in window);
    if (!shouldAutofocusInput(isCoarsePointer)) return;
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 400);
    return () => clearTimeout(timer);
  }, []);

  // Auto scroll chat history
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
      // Round 12 (Dec 9, 2026, live failure #2): the chat column is
      // vertically scrollable, so its horizontal overflow computes to
      // auto — a long unbroken token (an Evidence URL in a generation
      // reply) could leave it panned sideways, clipping bubbles at
      // the left edge after a generation task. Never carry a
      // horizontal pan across a new message.
      scrollContainerRef.current.scrollLeft = 0;
    }
  }, [history, activitySteps]);

  // Ret12 fix: at narrow widths the console starts minimized, which hid
  // every NVK reply — the retest saw "silence" for answers that existed
  // in the hidden history. When a new NVK reply lands while minimized,
  // expand so the answer is visible. Re-minimizing is respected until
  // the next reply.
  // Round-2 phone fix (2026-11-27): the old check fired on mount — the
  // seed greeting IS an nvk message — so the console auto-expanded on
  // fresh load and covered the orb; and it re-expanded on every collapse
  // (Focus NVK, the "−" button) because history[last] stayed 'nvk'.
  // Only a NEW nvk message — history growing after mount — expands.
  const historyLenRef = useRef(history.length);
  useEffect(() => {
    const grew = history.length > historyLenRef.current;
    historyLenRef.current = history.length;
    // Dec 8, 2026 (live failure #5): never auto-expand over a panel
    // in front — the expanded sheet grows up from bottom 124px and
    // covers the panel bed's centre (FILE SYSTEM tab, Refresh File
    // Index, "Switch to Edit" were all unclickable). The reply stays
    // in history; the minimized bar shows it on tap.
    if (grew && isMinimized && !isPanelInFront && history.length > 0 && history[history.length - 1].role === 'nvk') {
      setIsMinimized(false);
    }
  }, [history, isMinimized, isPanelInFront]);

  // Dec 8, 2026 (live failure #5): a panel opening in front while
  // the console is expanded collapses the console, so the panel's
  // controls stay reachable. Only the false→true transition
  // collapses — a manual expand afterwards is the user's choice and
  // is respected (the effect does not fire again until the panel
  // state changes).
  const panelInFrontRef = useRef(isPanelInFront);
  useEffect(() => {
    const was = panelInFrontRef.current;
    panelInFrontRef.current = isPanelInFront;
    if (!was && isPanelInFront && !isMinimized) setIsMinimized(true);
  }, [isPanelInFront, isMinimized]);

  // Round 8 (Dec 8, 2026, live failure #4): Escape dismisses the
  // console — expanded → minimize, minimized → close (dismiss).
  // Before this there was no keyboard way out at all.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (dismissed) return;
      if (!isMinimized) setIsMinimized(true);
      else setDismissed(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dismissed, isMinimized]);

  // Phone fix (2026-11-27): Focus NVK / Reset Viewport in the 3D HUD
  // collapse the console on phones so the orb they reveal is actually
  // visible — the expanded sheet covers it at z-1095. Desktop
  // unaffected: the console is a draggable panel there and must not
  // collapse on focus. Only the HUD dispatches this event (mobile-gated
  // at the source); the isMobile guard here is belt-and-braces.
  useEffect(() => {
    const collapse = () => { if (isMobile) setIsMinimized(true); };
    window.addEventListener('nvk-collapse-console', collapse);
    return () => window.removeEventListener('nvk-collapse-console', collapse);
  }, [isMobile]);

  // Round-3 (2026-11-27): in Desk (grid/2d) mode on desktop the console
  // docks at the bottom instead of floating top-left over the grid's
  // first tile (it covered the System Monitor panel's heading). Docked
  // means minimized by default — the bar, not the sheet — and not
  // draggable; the persisted floating position is kept for the 3D modes.
  // Round-3: in grid and 2d modes the console docks as a bar at
  // bottom 124px (56px tall) above the dock. Round 5 (Dec 8, 2026):
  // SPLIT mode docks too. Before this, split was excluded, so the
  // console floated at a persisted free position and could sit on
  // top of the NODES strip — the live test found it covering the
  // strip's left end, and clicks on the strip hit the console.
  const isDeskMode = !isMobile && (workspaceMode === 'grid' || workspaceMode === '2d' || workspaceMode === 'split');
  // Round 12 (Dec 9, 2026, live failure #3): mobile Split is the
  // binding case for the tab row — the 32vh stage + node carousel
  // push the bed's tab row to ~430px, so a 45dvh bottom sheet covers
  // it. Mobile Split gets the short cap (see
  // MOBILE_SPLIT_CONSOLE_MAX_H_CSS); other mobile modes keep 45dvh.
  const isMobileSplit = isMobile && workspaceMode === 'split';
  useEffect(() => {
    if (isDeskMode) {
      setIsMinimized(true);
      return;
    }
    // Fix round (2026-11-27): returning to a floating mode (Desk →
    // Universe/Split) re-clamps the stored position against the CURRENT
    // viewport, so a stale value can never leave the header above the
    // screen. Returns the previous object when already in bounds, so
    // this never forces a re-render on its own.
    // Round 12: sheet-aware — the sheet itself must fit, not just
    // its top-left corner.
    setPosition((prev) => {
      const clamped = clampConsolePositionToSheet(prev, { width: window.innerWidth, height: window.innerHeight }, Math.round(window.innerHeight * 0.45));
      return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
    });
  }, [isDeskMode]);

  // Fix round (2026-11-27): same re-clamp when the viewport itself
  // shrinks while floating — a resize must never push the header
  // off-screen either. Docked/mobile modes skip it (no floating top).
  // Round 12: sheet-aware, and it runs immediately on (re)subscribe
  // — crossing back from a phone width must never restore a stale
  // desktop position that hangs the 480px sheet off the viewport.
  useEffect(() => {
    if (isDeskMode || isMobile) return;
    const reClamp = () => {
      setPosition((prev) => {
        const clamped = clampConsolePositionToSheet(prev, { width: window.innerWidth, height: window.innerHeight }, Math.round(window.innerHeight * 0.45));
        return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
      });
    };
    reClamp();
    window.addEventListener('resize', reClamp);
    return () => window.removeEventListener('resize', reClamp);
  }, [isDeskMode, isMobile]);

  // Round 12 (Dec 9, 2026, live failure #2): clamp to viewport on
  // OPEN — a position that was legal in another mode or viewport (or
  // persisted from a wider screen) is pulled back inside the sheet's
  // own bounds the moment the console expands, not only on
  // drag/reset. Floating modes only; the docked/mobile sheets carry
  // no free position. Clamp on open — the live test's drift showed
  // up on every new generation task, and only Reset fixed it.
  useEffect(() => {
    if (isMinimized || isMobile) return;
    if (isDeskMode && !isUndocked) return;
    setPosition((prev) => {
      const clamped = clampConsolePositionToSheet(prev, { width: window.innerWidth, height: window.innerHeight }, Math.round(window.innerHeight * 0.45));
      return clamped.x === prev.x && clamped.y === prev.y ? prev : clamped;
    });
  }, [isMinimized, isMobile, isDeskMode, isUndocked]);

  // Round-3 (2026-11-27): broadcast the expanded state so the 3D HUD
  // can hide while the console is expanded on phones (same window-event
  // pattern as 'nvk-collapse-console'). The window property covers
  // mount order — the orb stage reads it for its initial state.
  useEffect(() => {
    const expanded = isMobile && !isMinimized;
    (window as any).__nvkConsoleExpanded = expanded;
    window.dispatchEvent(new CustomEvent('nvk-console-state', { detail: { expanded } }));
  }, [isMobile, isMinimized]);

  // Handle Speech Recognition for voice commands
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.lang = 'en-US';

        recognition.onstart = () => {
          setIsListening(true);
          onSetOrbState('LISTENING');
        };

        recognition.onresult = (event: any) => {
          const transcript = Array.from(event.results)
            .map((result: any) => result[0].transcript)
            .join('');
          setInputValue(transcript);
        };

        recognition.onerror = () => {
          setIsListening(false);
          onSetOrbState('IDLE');
        };

        recognition.onend = () => {
          setIsListening(false);
        };

        speechRecognitionRef.current = recognition;
      }
    }
  }, [onSetOrbState]);

  const handleToggleListening = () => {
    if (onToggleVoice) {
      onToggleVoice();
      return;
    }

    if (speechRecognitionRef.current) {
      if (isListening) {
        speechRecognitionRef.current.stop();
        setIsListening(false);
        onSetOrbState('IDLE');
      } else {
        try {
          speechRecognitionRef.current.start();
        } catch (e) {
          console.warn("Speech recognition error:", e);
        }
      }
    }
  };

  // A1 follow-up (2026-11-22): the single execution path. `context` is
  // the confirmation the user actually gave for this run — absent/false
  // means unconfirmed, and the engine blocks any capability that requires
  // confirmation. The caller (send vs. confirm) decides the context;
  // this function never invents one.
  const executeAndRender = useCallback(async (prompt: string, context: { confirmedByUser: boolean; confirmedAt?: number }) => {
    try {
      const runtimeResponse = await nvkRuntime.execute({
        input: prompt,
        sessionId: 'session-1',
        context
      });

      let spawnAppId: string | undefined = undefined;
      if (runtimeResponse.intent === 'web_research') {
        spawnAppId = 'NexusBrowser';
      } else if (runtimeResponse.intent === 'document_generation') {
        spawnAppId = 'DocumentWorkspace';
      } else if (runtimeResponse.intent === 'research_report') {
        // Multi-step research (Dec 8, 2026): the report is a real
        // document in the store — open the Document Workspace so the
        // user reads/downloads it instead of a chat message.
        spawnAppId = 'DocumentWorkspace';
      } else if (runtimeResponse.intent === 'software_generation') {
        // Builder upgrade (Dec 8, 2026): a built app opens the App
        // Preview panel, where it renders live. Before this, the
        // intent had no spawn target — the "app" went nowhere.
        spawnAppId = 'AppPreviewPanel';
      } else if (runtimeResponse.intent === 'tool_execution') {
        spawnAppId = 'NexusTerminal';
      }

      // Dec 8, 2026 — round 3 live failure: the research chat claimed
      // a document was written, but the Document Workspace opened
      // BLANK. The runtime DID return the created document
      // (runtimeResponse.artifacts), but nothing here handed it to the
      // workspace: App always rendered the workspace with the default
      // title, and the workspace loads by title, so the created doc
      // (different title, real id) was never opened. Pass the created
      // document through initialData so the workspace opens THAT
      // document — by id, with its real title and content.
      let initialData: any = undefined;
      if (
        (runtimeResponse.intent === 'research_report' || runtimeResponse.intent === 'document_generation') &&
        runtimeResponse.status === 'complete'
      ) {
        const created =
          (runtimeResponse.artifacts || []).find((a: any) => a && a.type === 'document') ||
          (runtimeResponse.artifacts || [])[0];
        if (created) {
          initialData = {
            documentId: created.id,
            title: created.title,
            content: created.content || '',
            type: 'document',
          };
        }
      }

      const processed: ProcessedNVKIntent = {
        interpretedAction: {
          id: runtimeResponse.taskId,
          type: runtimeResponse.intent,
          target: spawnAppId || 'System',
          label: runtimeResponse.message,
          status: runtimeResponse.status === 'complete' ? 'completed' : 'failed',
          createdAt: Date.now()
        },
        replyMessage: runtimeResponse.message,
        spawnAppId,
        initialData
      };

      let responseText = processed.replyMessage;
      if (runtimeResponse.evidence && runtimeResponse.evidence.length > 0) {
        responseText += '\n\nEvidence:\n' + runtimeResponse.evidence.map(e => `• [${e.type}] ${e.reference || JSON.stringify(e)}`).join('\n');
      }

      setHistory(prev => [...prev, { 
        role: 'nvk', 
        text: responseText,
        actionSummary: processed.interpretedAction.label
      }]);

      // Fix round (2026-11-27): a completed run is a real feed event.
      eventBus.publish(processed.interpretedAction.status === 'failed'
        ? { type: 'ACTION_FAILED', actionId: processed.interpretedAction.label.slice(0, 80), error: responseText.slice(0, 120) }
        : { type: 'ACTION_COMPLETED', actionId: processed.interpretedAction.label.slice(0, 80) });

      // Slice 3 (A3 fix): the orb shows the REAL terminal state of the
      // run — COMPLETE on success, ERROR on failure. The old code set
      // CALM here unconditionally, which overwrote the runtime's ERROR
      // (last-write-wins) so a failed command showed the same calm orb
      // as a successful one. The runtime also publishes COMPLETED/FAILED
      // and App maps them the same way; both writers now agree.
      onSetOrbState(resolveTerminalOrbState(processed.interpretedAction.status === 'failed' ? 'failed' : 'complete'));
      onExecuteAction(processed);

    } catch (err: any) {
      // Slice 3 (A3 fix): an exception in the run itself is a failure,
      // not a calm — the orb shows ERROR until the next command.
      eventBus.publish({ type: 'ACTION_FAILED', actionId: 'Command execution', error: err.message || String(err) });
      onSetOrbState('ERROR');
      setHistory(prev => [...prev, { 
        role: 'nvk', 
        text: `Execution failed: ${err.message || err}` 
      }]);
    }
  }, [onSetOrbState, onExecuteAction]);

  // 2026-11-26 follow-up: the single brain call shared by the no-model
  // branch and the no-tool-matched branch. Passes the conversation so far
  // (role 'nvk' maps to 'assistant') so the brain answers in context, not
  // on one line alone. Returns the answer text, or null when the brain
  // could not answer (gateway 429/offline, or no model loaded) — the
  // caller renders the honest offline message, never a fabricated answer.
  // Precedence (local model / key / gateway) lives in generateText.
  const askBrain = useCallback(async (prompt: string): Promise<string | null> => {
    // Dec 8, 2026 (live failure #4 — false COMPLETED): history fed to
    // the brain is stripped of Evidence blocks and save claims first —
    // the model was mimicking them and hallucinating saves for things
    // never built. The system prompt carries the same no-claims guard.
    const gatewayHistory = history
      .filter((m) => m.text && m.text.trim())
      .map((m) => ({ role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant', content: stripEvidenceFromBrainText(m.text) }))
      .filter((m) => m.content.trim().length > 0);
    // Fix round (2026-11-27): product facts reach EVERY engine — the
    // gateway call carried none, so product questions got "I don't have
    // verified details". The deterministic lookup (handleSendCommand)
    // answers catalog questions with no model call at all; the facts
    // block covers everything the lookup does not.
    // The brain's work is also a real feed event: question asked →
    // answer delivered, with timestamps (Defect 2).
    const short = prompt.length > 60 ? `${prompt.slice(0, 57)}…` : prompt;
    eventBus.publish({ type: 'ACTION_STARTED', actionId: 'chat', description: `Answering: "${short}"` });
    const text = await generateText(
      prompt,
      `You are NVK, the central intelligence of the NVK OS. Answer helpfully and concisely.\n\n${BRAIN_NO_CLAIMS_INSTRUCTION}\n\n${NVK_PRODUCT_FACTS}`,
      0.7,
      500,
      gatewayHistory,
    );
    if (text) {
      eventBus.publish({ type: 'ACTION_COMPLETED', actionId: 'Answered question' });
    } else {
      eventBus.publish({ type: 'ACTION_FAILED', actionId: 'Answering question', error: 'no answer — gateway offline or no model loaded' });
    }
    return text;
  }, [generateText, history]);

  const handleSendCommand = useCallback(async (textToSend?: string) => {
    const prompt = (textToSend || inputValue).trim();
    if (!prompt) return;

    // A pending confirmation belongs to an earlier prompt — a new send
    // supersedes it. The earlier plan is abandoned, never executed, and
    // no grant or denial is recorded for it (the user neither granted
    // nor denied; they moved on).
    if (pendingConfirmation) setPendingConfirmation(null);

    // The user's utterance goes into history and the input clears for
    // every send — panel commands included — so the chat shows what was
    // asked and what NVK did about it.
    setHistory(prev => [...prev, { role: 'user', text: prompt }]);
    setInputValue('');

    // Slice 3: panel commands run through the bus FIRST, before the
    // runtime preview — the same function serves typed chat and voice
    // transcripts (the mic writes its transcript into this input). A
    // handled command's confirmation is the reply; the runtime is never
    // consulted for it. An unrecognized utterance falls through to the
    // runtime as before.
    const panelResult = dispatchPanelCommand(prompt);
    if (panelResult.handled) {
      setHistory(prev => [...prev, {
        role: 'nvk',
        text: panelResult.ok
          ? (panelResult.confirmation ?? 'Done.')
          : (panelResult.reason ?? 'That panel command could not run.')
      }]);
      // A panel command is a real action with a real outcome: success
      // shows COMPLETE, a refused command shows ERROR (never CALM).
      // It is also a real feed event (Defect 2).
      eventBus.publish(panelResult.ok
        ? { type: 'ACTION_COMPLETED', actionId: 'Panel command done' }
        : { type: 'ACTION_FAILED', actionId: 'Panel command', error: panelResult.reason ?? 'That panel command could not run.' });
      onSetOrbState(panelResult.ok ? 'COMPLETE' : 'ERROR');
      return;
    }

    // Fix round (2026-11-27): deterministic catalog lookup — ported
    // from CODEXA (option D). A product price/identity question is
    // answered from the catalog with NO model call, so it cannot
    // hallucinate a price. Runs right after panel commands, before
    // search/math/brain — same precedence as CODEXA.
    const catalog = answerCatalogQuestion(prompt);
    if (catalog.handled) {
      setHistory(prev => [...prev, { role: 'nvk', text: catalog.reply ?? 'Done.' }]);
      eventBus.publish({ type: 'ACTION_COMPLETED', actionId: 'Answered product question' });
      onSetOrbState('COMPLETE');
      return;
    }

    // Ret12 fix: deterministic answers that need no model — search first
    // (real results or an honest unavailable message), then math (a real
    // calculation, never a fabricated number). Both run before the runtime,
    // which cannot answer either without a model on this deploy.
    if (isSearchQuestion(prompt)) {
      const search = await answerSearchQuestion(prompt);
      setHistory(prev => [...prev, { role: 'nvk', text: search.reply }]);
      eventBus.publish(search.results > 0
        ? { type: 'ACTION_COMPLETED', actionId: 'Answered web search' }
        : { type: 'ACTION_FAILED', actionId: 'Web search', error: 'no results' });
      onSetOrbState(search.results > 0 ? 'COMPLETE' : 'ERROR');
      return;
    }
    const mathReply = tryAnswerMath(prompt);
    if (mathReply !== null) {
      setHistory(prev => [...prev, { role: 'nvk', text: mathReply }]);
      eventBus.publish({ type: 'ACTION_COMPLETED', actionId: 'Calculated answer' });
      onSetOrbState('COMPLETE');
      return;
    }

    // Ret12 fix: with no model loaded, a general question has no honest
    // runtime answer. (web.search itself is NOT gated here — it runs
    // client-side via CORS search APIs and is answered by the search
    // intercept above.) 2026-11-26 fix: the free cloud gateway
    // answers it instead — generateText routes a no-model call to the
    // gateway when freeCloudEnabled is on (the default), so the chat works
    // on a fresh phone with nothing downloaded. Only when the gateway is
    // off does the honest no-model reply still apply. A gateway failure
    // (generateText returns null) renders the honest offline message —
    // never a fabricated answer, never a dead input.
    if (needsNoModelReply(intentEngine.classify(prompt).intent, isModelLoaded)) {
      if (freeCloudEnabled) {
        onSetOrbState('THINKING');
        const answer = await askBrain(prompt);
        if (answer) {
          setHistory(prev => [...prev, { role: 'nvk', text: answer }]);
          onSetOrbState('COMPLETE');
        } else {
          setHistory(prev => [...prev, { role: 'nvk', text: GATEWAY_OFFLINE_REPLY }]);
          onSetOrbState('ERROR');
        }
        return;
      }
      setHistory(prev => [...prev, { role: 'nvk', text: NO_MODEL_REPLY }]);
      onSetOrbState('IDLE');
      return;
    }

    // Trigger thinking state on NVK Orb
    onSetOrbState('THINKING');

    try {
      // A1: preview first — build the plan WITHOUT executing anything.
      // If any planned step both requires confirmation AND can actually
      // run, stop here and ask the user. Nothing executes until they
      // grant. Steps that require confirmation but are unavailable are
      // not gated here — the engine reports them unavailable instead.
      const preview = nvkRuntime.preview(prompt);
      if (preview.needsInput) {
        // 2026-11-26 follow-up: an empty plan means no tool matches — but
        // a free-text request (write, answer, summarize, create) is
        // general chat, not a missing tool. With the gateway on, the brain
        // answers it instead of the canned decline. Only when the gateway
        // is off does the canned decline still apply. A brain failure
        // renders the honest offline message when no model is loaded —
        // never a fabricated answer, never the canned decline.
        if (preview.noToolMatched && freeCloudEnabled) {
          onSetOrbState('THINKING');
          const answer = await askBrain(prompt);
          if (answer) {
            setHistory(prev => [...prev, { role: 'nvk', text: answer }]);
            onSetOrbState('COMPLETE');
          } else if (!isModelLoaded) {
            setHistory(prev => [...prev, { role: 'nvk', text: GATEWAY_OFFLINE_REPLY }]);
            onSetOrbState('ERROR');
          } else {
            setHistory(prev => [...prev, { role: 'nvk', text: preview.needsInput! }]);
            onSetOrbState('IDLE');
          }
          return;
        }
        // Slice 3: needs-input means waiting on the user, not calm —
        // and the runtime publishes IDLE for the same case, so both
        // writers agree.
        onSetOrbState('IDLE');
        setHistory(prev => [...prev, { role: 'nvk', text: preview.needsInput! }]);
        return;
      }
      const confirmSteps = preview.steps.filter(s => s.requiresConfirmation && s.available);
      if (confirmSteps.length > 0) {
        const names = confirmSteps.map(s => s.name).join(', ');
        const details = confirmSteps.map(s =>
          `${s.name} (${s.capabilityId}) — ${s.description || 'No description.'} Objective: ${s.objective}.`
        ).join('\n');
        setPendingConfirmation({
          prompt,
          steps: confirmSteps,
          confirmationDetails: {
            title: `Confirm: ${names}`,
            description: `${details}\n\nThis action requires your explicit approval. Confirming runs it now; denying leaves nothing changed.`
          }
        });
        // Slice 3: a pending confirmation blocks on the user — the orb
        // shows WAITING until they confirm (ACTING) or cancel (IDLE).
        onSetOrbState('WAITING');
        return;
      }
      await executeAndRender(prompt, { confirmedByUser: false });
    } catch (err: any) {
      onSetOrbState('ERROR');
      setHistory(prev => [...prev, {
        role: 'nvk',
        text: `Execution failed: ${err.message || err}`
      }]);
    }
  }, [inputValue, onSetOrbState, executeAndRender, pendingConfirmation, isModelLoaded, generateText, freeCloudEnabled, history, askBrain]);

  const handleConfirmAction = useCallback(async () => {
    if (!pendingConfirmation) return;
    const { prompt } = pendingConfirmation;
    setPendingConfirmation(null);
    setHistory(prev => [...prev, { 
      role: 'nvk', 
      text: "Operation authorized by operator. Executing requested task." 
    }]);
    onSetOrbState('ACTING');
    // A1: the grant is real — the user just tapped Confirm. The grant
    // timestamp is threaded so the ledger records hitl_confirmed with
    // when it actually happened, not when the run finished.
    await executeAndRender(prompt, { confirmedByUser: true, confirmedAt: Date.now() });
  }, [pendingConfirmation, executeAndRender, onSetOrbState]);

  // Shard synthesis (defect 8): synthesizes a shard from the current input
  // (or the last user message) via the LOCAL model. A null result means no
  // model is loaded or the model's JSON failed validation — reported
  // honestly, never replaced with placeholder content.
  const handleSynthesizeShard = useCallback(async () => {
    const intent = inputValue.trim() || [...history].reverse().find(m => m.role === 'user')?.text || '';
    if (!intent) {
      setHistory(prev => [...prev, { role: 'nvk', text: 'Type something first, then synthesize a shard from it.' }]);
      return;
    }
    setIsSynthesizingShard(true);
    try {
      // Slice 4 (memory): pass the bounded conversation history so the
      // shard is synthesized with the conversation in view. The command
      // layer's history uses role 'nvk' for the assistant; map it to
      // 'assistant' for the model.
      const shardHistory = history
        .filter((m) => m.text && m.text.trim())
        .map((m) => ({ role: (m.role === 'user' ? 'user' : 'assistant') as 'user' | 'assistant', content: m.text }));
      const shard = await synthesizeShard(intent, generateText, shardVariant, shardHistory);
      if (shard) {
        setHistory(prev => [...prev, { role: 'nvk', text: `Shard synthesized: ${shard.title}`, shard }]);
      } else {
        setHistory(prev => [...prev, { role: 'nvk', text: 'Shard synthesis unavailable — load a local model first, or the model returned invalid output.' }]);
      }
    } finally {
      setIsSynthesizingShard(false);
    }
  }, [inputValue, history, generateText, shardVariant]);

  // Share a synthesized shard via the real /api/share/shard endpoint and
  // show the real same-origin URL it returns. Nothing is fabricated.
  const handleShareShard = useCallback(async (index: number, shard: ShardSpec) => {
    try {
      const res = await fetch('/api/share/shard', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shard })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Share failed (${res.status})`);
      setSharedShard({ index, url: data.url });
    } catch (err: any) {
      setHistory(prev => [...prev, { role: 'nvk', text: `Sharing the shard failed: ${err.message || String(err)}` }]);
    }
  }, []);

  const handleCancelAction = useCallback(async () => {
    if (!pendingConfirmation) return;
    const pending = pendingConfirmation;
    setPendingConfirmation(null);
    try {
      // A1: a denial is a real audit event — record it as hitl_rejected
      // so the ledger shows the user was asked and said no. Nothing
      // executes on this path.
      const entries = await nvkRuntime.recordDenial(pending.steps, pending.prompt);
      setHistory(prev => [...prev, {
        role: 'nvk',
        text: `Operation aborted. No changes made. Denial recorded in the ledger as hitl_rejected (${entries.map(e => e.id).join(', ')}).`
      }]);
    } catch (err: any) {
      // The denial itself could not be recorded — say so plainly rather
      // than claiming a record that does not exist.
      setHistory(prev => [...prev, {
        role: 'nvk',
        text: `Operation aborted. No changes made. Warning: the denial could not be recorded in the ledger (${err.message || err}).`
      }]);
    }
    // Slice 3: a cancelled confirmation returns to idle — the user
    // aborted, nothing failed, and the orb is not calm, it is idle.
    // The abort itself is a real feed event (Defect 2).
    eventBus.publish({ type: 'ACTION_COMPLETED', actionId: 'Operation aborted by user' });
    onSetOrbState('IDLE');
  }, [pendingConfirmation, onSetOrbState]);

  const getOrbStateBadge = () => {
    switch (orbState) {
      case 'LISTENING':
        return { label: 'Listening...', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-400', ping: true };
      case 'THINKING':
        return { label: 'Thinking & Planning...', color: 'bg-purple-500/20 text-purple-300 border-purple-400', ping: true };
      case 'ACTING':
        return { label: 'Acting in 3D Space...', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-400', ping: true };
      case 'DISCOVERY':
        return { label: 'Synthesizing Result', color: 'bg-amber-500/20 text-amber-300 border-amber-400', ping: false };
      case 'ERROR':
        return { label: 'Action Required', color: 'bg-rose-500/20 text-rose-300 border-rose-400', ping: false };
      case 'WAITING':
        return { label: 'Waiting for you…', color: 'bg-amber-500/20 text-amber-300 border-amber-400', ping: true };
      case 'COMPLETE':
        return { label: 'Done', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-400', ping: false };
      default:
        return { label: 'NVK Online', color: 'bg-cyan-950/40 text-cyan-400 border-cyan-500/30', ping: false };
    }
  };

  const badge = getOrbStateBadge();

  // Round 8 (Dec 8, 2026, live failure #4): dismissed console — a
  // small NVK pill at the bottom-right reopens it. Round 10: the
  // pill sat at bottom 88px, INSIDE the dock strip's vertical band
  // (dock bottom 48px + strip ~72px of padding + icons = top at
  // ~120px from the viewport bottom), so at 1920px the dock covered
  // it. It now sits at 132px — 12px clear of the dock's top edge —
  // a spacing fix, not a z-index change: the dock keeps priority
  // (z-1100 over the pill's z-1095) by design.
  // Round 12 (Dec 9, 2026, live failure #1): on phones bottom 132px
  // is exactly the Lattice Manager capsule's band (PanelManager:
  // bottom 140px, ~30px tall, right-3) — same right edge, same
  // vertical band, so the pill covered the capsule in every view.
  // The capsule owns the right side on phones; the pill docks LEFT
  // below 768px (max-md:left-3). Desktop keeps right-3: the desktop
  // capsule sits at bottom 96px with its top edge ~126px from the
  // bottom, so the pill at 132px clears it.
  if (dismissed) {
    return (
      <button
        onClick={() => setDismissed(false)}
        className="fixed z-[1095] right-3 bottom-[132px] max-md:left-3 max-md:right-auto w-11 h-11 rounded-full bg-slate-950/90 border border-cyan-500/40 text-cyan-300 font-mono text-xs font-bold shadow-[0_0_20px_rgba(0,229,255,0.25)] flex items-center justify-center"
        title="Open NVK console"
        aria-label="Open NVK console"
      >
        ◈
      </button>
    );
  }

  return (
    <div
      // S5 (2026-11-22): on mobile the CommandLayer is a bottom sheet —
      // full-width minus small margins, anchored just above the safe-area
      // inset. Mobile-first redesign (2026-11-27): the dock is gone on
      // phones, so the 128px dock clearance is gone too — the bar floats
      // at 8px + safe-area. Desktop keeps the draggable persisted
      // top-left position exactly as before.
      // Retest #13 (2026-11-23): a panel in Deep Focus (z-1090) covered
      // the chat SEND button, so a command could not be sent until the
      // panel was closed. The console is now z-1095 — above a focused
      // panel (1090) so chat stays clickable, still below the dock
      // (1100) so the dock buttons keep priority.
      ref={rootRef}
      className={`fixed z-[1095] font-mono pointer-events-none transition-shadow ${isMobile ? 'left-2 right-2' : isDeskMode && !isUndocked ? 'left-1/2 -translate-x-1/2 w-[480px] max-w-[94vw]' : 'w-[92vw] sm:w-[480px] max-w-[94vw]'}`}
      style={isMobile ? { bottom: 'calc(8px + env(safe-area-inset-bottom, 0px))' } : isDeskMode && !isUndocked ? { bottom: '124px' } : {
        left: `${position.x}px`,
        top: `${position.y}px`
      }}
    >
      {/* Mobile-first redesign (2026-11-27): live feed as a ONE-LINE
          overlay above the collapsed composer bar — latest event only.
          The full 4-event feed stays in the expanded console. Shown
          only while the bar is collapsed; the overlay never covers the
          orb's centre, it sits just above the bar. */}
      {isMobile && isMinimized && (
        <div className="pointer-events-none absolute bottom-full left-0 right-0 mb-2 px-1">
          <div className="bg-slate-950/85 border border-slate-800 rounded-full px-3 py-1.5 text-[10px] font-mono text-slate-300 truncate">
            {latestLiveEventLine(liveEvents)}
          </div>
        </div>
      )}
      {/* Round-2 phone fix (2026-11-27): the expanded sheet was capped
          at 82dvh, so on a phone its header rose to ~18dvh from the top —
          exactly where the floating Apps button sits (top 108–152px) —
          and the "−" Collapse button ended up underneath it. 72dvh keeps
          the header below the Apps button on phone viewports (top edge
          ≥ 28dvh) while the sheet still scrolls internally. */}
      {/* Round 8 (Dec 8, 2026): a manually expanded console in
          Desk/Split mode grew to 72dvh from bottom 124px and covered
          the tab bed's tabs. Desk mode caps at 45dvh so the tab bar
          stays visible and clickable; phones keep 72dvh (the sheet is
          the whole surface there). NOTE: this comment must stay OUTSIDE
          the motion.div attribute list — a JSX comment block between
          attributes is a parse error.
          Round 9 (Dec 8, 2026, live failure #4): the round-8 live test
          showed the phone sheet at 72dvh ALSO covers the panel tabs —
          the sheet is not "the whole surface", the tabs are the way
          back to every panel. Phones cap at 45dvh too: the tab bar
          stays visible and clickable above the sheet, and the sheet
          still scrolls internally.
          Round 11 (Dec 9, 2026, live failure #3 — tall console
          covers the panel tabs on DESKTOP): 45dvh was still not
          enough in desk/split mode. Measured at 1080p: stage 32vh
          (~346px) + header ~60px + node carousel ~56px puts the bed
          top at ~462px and the panel tab row at ~510–546px; the
          bottom-anchored console (bottom 124px) at 45dvh (486px) has
          its top at ~470px — ON the tab row, and a click on the
          Document tab was refused as "covered". A shorter sheet
          (~670px top) clears it. The tab bar's z-[1100] is trapped
          inside Workspace2D's root stacking context (z-10), so the
          console (fixed z-[1095] at App root) wins globally — z-order
          alone cannot fix this without restructuring the layout.
          Desk/split (bottom-anchored, not undocked) now caps at
          max(160px, 68dvh − 384px): at 1080p the cap is 350px, top
          ~606px — 60px below the tab row; at 900p 228px, top ~548px;
          at 800p the 160px floor gives top ~516px, still clear of
          the ~510px tab row. Viewports shorter than ~740px may still
          graze the tabs (the floor is a legibility minimum) — that
          edge is documented, not fixed. Mobile keeps 45dvh (round 9,
          passed); immersive/undocked desktop caps at 45dvh, closing
          the previously uncapped hole — the sheet is draggable and
          its collapse button is in its header there.
          Round 12 (Dec 9, 2026, live failure #3): the round-11 live
          test at 640px showed the phone sheet at 45dvh ALSO covers
          the panel tabs in Split — the 32vh stage + node carousel
          push the bed's tab row to ~490px at 800px height (measured
          in the headless render), and a 45dvh sheet's top edge lands
          inside it. Mobile Split caps at
          max(120px, min(30dvh, 100dvh − 510px))
          (MOBILE_SPLIT_CONSOLE_MAX_H_CSS) as a class on this
          element, so the sheet's top edge stays >=15px below the
          tab row from 600px to 1000px viewport height. Other mobile
          modes keep 45dvh (no tab row there).
          Workspace2D reserves the same height as bottom padding
          while the sheet is open, so panel content does not sit
          under it either. Do NOT move this cap to an inline style:
          a headless render proved motion drops complex min()/calc()
          values from the style prop — the class is the mechanism
          that actually applies. */}
      <motion.div 
        initial={{ opacity: 0, y: -20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: 'easeOut' }}
        className={`pointer-events-auto ${isMobile && !isMinimized ? 'bg-slate-950' : 'bg-slate-950/92'} backdrop-blur-2xl border border-cyan-500/40 rounded-2xl p-3.5 shadow-[0_0_50px_rgba(0,229,255,0.25)] flex flex-col gap-2.5 relative overflow-x-hidden ${!isMinimized ? (isMobile ? (isMobileSplit ? 'max-h-[max(120px,min(30dvh,calc(100dvh-510px)))] overflow-y-auto' : 'max-h-[45dvh] overflow-y-auto') : isDeskMode && !isUndocked ? 'max-h-[max(160px,calc(68dvh-384px))] overflow-y-auto' : 'max-h-[45dvh] overflow-y-auto') : 'overflow-hidden'}`}
      >
        {/* Subtle Cyber Glow Line */}
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-cyan-400 to-transparent opacity-80" />

        {/* Top Header Bar / Drag Handle — hidden on the collapsed mobile
            bar (input + mic + Send only); the expand chevron in the
            input row is the way back in. */}
        {!(isMobile && isMinimized) && (
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          className={`flex items-center justify-between select-none pb-1 border-b border-cyan-500/20 ${isMobile || (isDeskMode && !isUndocked) ? 'cursor-default' : 'cursor-move active:cursor-grabbing'}`}
        >
          <div className="flex items-center gap-2">
            {!isMobile && <GripHorizontal className="w-3.5 h-3.5 text-cyan-400/70 hover:text-cyan-300" />}
            <div className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(0,229,255,0.8)] animate-pulse" />
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-bold tracking-wider text-slate-100 uppercase">NVK</span>
              <span className="text-[9px] text-cyan-400/80 hidden sm:inline">Living Intelligence</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5" onPointerDown={(e) => e.stopPropagation()}>
            <div className={`px-2 py-0.5 rounded-full text-[8px] uppercase tracking-wider font-semibold border flex items-center gap-1 transition-[color,background-color,border-color,text-decoration-color,fill,stroke,opacity,box-shadow,transform,translate,scale,rotate,filter,backdrop-filter] ${badge.color}`}>
              {badge.ping && <span className="w-1 h-1 rounded-full bg-current animate-ping" />}
              <span>{badge.label}</span>
            </div>
            
            {/* Round-3: no Reset Position while docked in Desk mode —
                the floating position is meaningless there. Dec 8, 2026
                (live failure #5): it returns once the console is
                undocked by dragging — Reset is the way back to the dock. */}
            {(!isDeskMode || isUndocked) && (
            <button 
              onClick={handleResetPosition}
              className="w-8 h-8 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500/40 text-slate-400 hover:text-cyan-300 flex items-center justify-center text-[10px] transition-colors"
              aria-label="Reset to Top-Left" title="Reset to Top-Left"
            >
              <RotateCcw className="w-2.5 h-2.5" />
            </button>
            )}

            {/* Round-3 fix (2026-11-27): the HUD hides while the console
                is expanded on phones, which hid Focus NVK — the only
                focus control. This header button is the reachable Focus
                while expanded: it dispatches 'nvk-focus-orb' and the
                stage runs the same routine as the HUD button (centre the
                orb, close the focused panel, collapse the console on
                phones). The "−" button stays the plain collapse path. */}
            <button
              onClick={() => window.dispatchEvent(new CustomEvent('nvk-focus-orb'))}
              className="w-8 h-8 rounded bg-slate-900 border border-emerald-500/40 hover:border-emerald-400 text-emerald-400 hover:text-emerald-300 flex items-center justify-center transition-colors"
              title="Focus NVK — centre the orb"
              aria-label="Focus NVK — centre the orb"
            >
              <i className="ri-focus-3-line text-sm"></i>
            </button>

            <button 
              onClick={() => setIsMinimized(v => !v)}
              className="w-8 h-8 rounded bg-slate-900 border border-slate-700 hover:border-cyan-500/40 text-slate-400 hover:text-cyan-300 flex items-center justify-center text-xs transition-colors font-bold"
              title={isMinimized ? "Expand Console" : "Collapse Console"}
              aria-label={isMinimized ? "Expand console" : "Collapse console"}
            >
              {isMinimized ? '+' : '−'}
            </button>

            {/* Round 8 (Dec 8, 2026, live failure #4): the console had
                NO close button — the only way out was dragging it
                away. X dismisses it; the NVK pill (below) reopens it. */}
            <button
              onClick={() => setDismissed(true)}
              className="w-8 h-8 rounded bg-slate-900 border border-slate-700 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 flex items-center justify-center transition-colors"
              title="Close console — tap the NVK pill to bring it back"
              aria-label="Close console"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        )}

        {/* Core Status Indicator — hidden on the collapsed mobile bar. */}
        {!(isMobile && isMinimized) && (
        <div className="flex items-center justify-between px-1 border-b border-cyan-500/10 pb-1.5 mb-1 select-none">
          <div className="text-[9px] uppercase font-mono font-bold tracking-widest flex items-center gap-2">
            <span className="text-slate-500">Logic Core:</span>
            {isModelLoaded ? (
              <span className="text-emerald-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse shadow-[0_0_5px_rgba(52,211,153,0.8)]" /> ML Brain Active
              </span>
            ) : freeCloudEnabled ? (
              <span className="text-cyan-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 bg-cyan-400 rounded-full animate-pulse shadow-[0_0_5px_rgba(34,211,238,0.8)]" /> Free Cloud Gateway
              </span>
            ) : (
              <span className="text-amber-500/80 flex items-center gap-1">
                <span className="w-1.5 h-1.5 bg-amber-500/50 rounded-full" /> Heuristic
              </span>
            )}
          </div>
          {!isModelLoaded && (
            <button 
              onClick={() => loadModel()} 
              className="text-[8px] bg-slate-900 hover:bg-slate-800 text-cyan-400 px-2 py-0.5 rounded border border-slate-700/50 hover:border-cyan-500/50 transition-colors uppercase font-bold"
            >
              {loadStatus === 'Ready' || loadStatus === '' ? 'Initialize Advanced ML Brain' : loadStatus}
            </button>
          )}
        </div>
        )}

        {/* Expandable Body */}
        <AnimatePresence>
          {!isMinimized && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="flex flex-col gap-3"
            >
              {/* Chat & Activity Stream — taller on the expanded mobile
                  sheet so a reply is readable without scrolling the
                  whole sheet. */}
              <div 
                ref={scrollContainerRef}
                // Round 12 (Dec 9, 2026, live failure #2): overflow-x-hidden
                // — overflow-y-auto alone computes overflow-x to auto, so
                // a long unbroken token widened this column and left it
                // panned sideways, clipping bubbles at the left edge.
                // Round 12 (live failure #3): in mobile Split the sheet
                // is capped short to clear the tab row, so the chat
                // column caps at 20dvh there (46dvh elsewhere on phones)
                // to keep the input reachable.
                className={isMobile && !isMinimized ? (isMobileSplit ? 'max-h-[20dvh] overflow-x-hidden overflow-y-auto space-y-2 pr-1 custom-scrollbar text-xs min-w-0' : 'max-h-[46dvh] overflow-x-hidden overflow-y-auto space-y-2 pr-1 custom-scrollbar text-xs min-w-0') : 'max-h-36 sm:max-h-64 overflow-x-hidden overflow-y-auto space-y-2 pr-1 custom-scrollbar text-xs min-w-0'}
              >
                {history.map((msg, idx) => (
                  <div 
                    key={idx} 
                    className={`flex items-start gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    {msg.role === 'nvk' && (
                      <div className="w-5 h-5 rounded-full bg-cyan-950 border border-cyan-500/50 flex items-center justify-center text-cyan-400 text-[10px] shrink-0 mt-0.5">
                        ◈
                      </div>
                    )}
                    <div 
                      // Round 12 (Dec 9, 2026, live failure #2): min-w-0
                      // so this flex item can actually shrink, and
                      // break-words on the text so a long unbroken
                      // token (Evidence URL) wraps instead of widening
                      // the bubble past the sheet and clipping it at
                      // the left edge.
                      className={`p-2.5 rounded-xl max-w-[85%] min-w-0 leading-relaxed ${
                        msg.role === 'user' 
                          ? 'bg-cyan-500/20 border border-cyan-400/40 text-cyan-100 font-mono text-[11px]' 
                          : 'bg-slate-900/80 border border-slate-800 text-slate-200 font-sans text-xs'
                      }`}
                    >
                      <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                      {msg.actionSummary && (
                        <div className="mt-1.5 pt-1.5 border-t border-cyan-500/20 text-[9px] font-mono text-cyan-300 flex items-center gap-1 min-w-0">
                          <Activity className="w-3 h-3 text-cyan-400 shrink-0" /> <span className="min-w-0 break-words">Action: {msg.actionSummary}</span>
                        </div>
                      )}
                      {msg.buttons && msg.buttons.length > 0 && (
                        <div className="mt-2 flex flex-col gap-1.5">
                          {msg.buttons.map((btn, bIdx) => (
                            <button 
                              key={bIdx}
                              onClick={() => handleSendCommand(btn.action)}
                              className="text-xs font-bold font-mono text-cyan-900 bg-cyan-400 hover:bg-cyan-300 px-3 py-1.5 rounded flex items-center justify-between transition-colors"
                            >
                              <span>{btn.label}</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                      )}
                      {msg.shard && (
                        <ShardRenderer
                          shard={msg.shard}
                          isGenerating={false}
                          variant={msg.shard.variant}
                          onShare={() => handleShareShard(idx, msg.shard!)}
                          shareUrl={sharedShard?.index === idx ? sharedShard.url : null}
                        />
                      )}
                    </div>
                  </div>
                ))}

                {/* Shard synthesis in progress (defect 8) */}
                {isSynthesizingShard && (
                  <ShardRenderer shard={null} isGenerating={true} variant={shardVariant} />
                )}

                {/* Realtime Activity Steps Layer (NVK Showing Its Work) */}
                {activitySteps.length > 0 && (
                  <div className="p-2 bg-slate-900/60 border border-cyan-500/30 rounded-xl space-y-1 my-1">
                    <div className="text-[9px] uppercase tracking-widest text-cyan-400 font-bold mb-1 flex items-center gap-1.5">
                      <Activity className="w-3 h-3 text-cyan-400 animate-spin" /> NVK Activity Stream
                    </div>
                    {activitySteps.map((step) => (
                      <div key={step.id} className="flex items-center gap-2 text-[10px] text-slate-300">
                        {step.status === 'completed' ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                        ) : step.status === 'running' ? (
                          <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping shrink-0" />
                        ) : step.status === 'failed' ? (
                          <AlertTriangle className="w-3 h-3 text-red-400 shrink-0" />
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-slate-600 shrink-0" />
                        )}
                        <span className={step.status === 'running' ? 'text-cyan-300 font-semibold' : step.status === 'failed' ? 'text-red-300' : ''}>
                          {step.label}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Live event feed — the orb's work, visible. Fix round
                    (2026-11-27): the feed is ALWAYS visible on the
                    default view. Before, it rendered only inside
                    `{liveEvents.length > 0 && (...)}` — when empty it
                    rendered NOTHING, no container, no empty state, so
                    the live check found no feed at all. The empty state
                    is honest ("Nothing yet — ask NVK something"), never
                    a fake event. Real events arrive from both buses
                    (see the subscription above). */}
                <div className="p-2 bg-slate-950/60 border border-slate-800 rounded-xl space-y-1 my-1">
                  <div className="text-[9px] uppercase tracking-widest text-slate-500 font-bold mb-1 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" /> Live — what NVK just did
                  </div>
                  {liveEvents.length === 0 ? (
                    <div className="text-[10px] text-slate-500">Nothing yet — ask NVK something.</div>
                  ) : (
                    liveEvents.slice(-4).map((ev, i) => (
                      // Round 12 (Dec 9, 2026, live failure #2): truncate
                      // without min-w-0 never shrinks inside a flex row
                      // — a long event line widened the column instead.
                      <div key={`${ev.time}-${i}`} className="flex items-baseline gap-2 text-[10px] text-slate-400 min-w-0">
                        <span className="text-slate-600 font-mono shrink-0">{ev.time}</span>
                        <span className="truncate min-w-0">{ev.text}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Consequential Action / Permission Modal Card */}
              {pendingConfirmation && (
                <motion.div 
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className="p-3.5 bg-amber-950/40 border border-amber-500/60 rounded-xl text-amber-200 text-xs flex flex-col gap-2.5"
                >
                  <div className="flex items-center gap-2 font-bold text-amber-300 uppercase tracking-wider text-[11px]">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    {pendingConfirmation.confirmationDetails?.title || 'Permission Confirmation'}
                  </div>
                  <div className="text-[11px] font-sans text-amber-100/90 leading-relaxed">
                    {pendingConfirmation.confirmationDetails?.description}
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-amber-500/20">
                    <button
                      onClick={handleCancelAction}
                      className="px-3 min-h-[44px] bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-300 rounded text-[10px] uppercase font-semibold flex items-center"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleConfirmAction}
                      className="px-3 min-h-[44px] bg-amber-500 hover:bg-amber-400 text-slate-950 rounded text-[10px] uppercase font-bold shadow-[0_0_10px_rgba(245,158,11,0.5)] flex items-center"
                    >
                      Confirm & Execute
                    </button>
                  </div>
                </motion.div>
              )}

              {/* Clickable Suggested Commands */}
              {/* Phone fix (2026-11-27): on phones the chips ran off the
                  right edge in a single scrollable line (iOS hides the
                  scrollbar, so they just looked cut off). On phones they
                  wrap to a second row so every chip is visible; desktop
                  keeps the single scrollable line. */}
              <div className={isMobile ? 'flex flex-wrap items-center gap-1.5 py-1 select-none min-w-0' : 'flex items-center gap-1.5 overflow-x-auto py-1 custom-scrollbar select-none min-w-0'}>
                <span className="text-[9px] uppercase tracking-wider text-slate-500 shrink-0 font-semibold">
                  Try asking:
                </span>
                {SUGGESTED_COMMANDS.map((cmd, idx) => {
                  const Icon = cmd.icon;
                  return (
                    <button
                      key={idx}
                      onClick={() => handleSendCommand(cmd.label)}
                      className="px-2.5 py-1 min-h-[44px] sm:min-h-0 rounded-full bg-slate-900/90 hover:bg-cyan-950 border border-slate-800 hover:border-cyan-500/50 text-[10px] text-slate-300 hover:text-cyan-300 whitespace-nowrap transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate,width,height,max-width,max-height] flex items-center gap-1.5 shrink-0 active:scale-95 cursor-pointer"
                    >
                      <Icon className="w-3 h-3 text-cyan-400/80" />
                      <span>{cmd.label}</span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Shard synthesis controls (defect 8) — hidden on the collapsed
            mobile bar; they live in the expanded sheet.
            Round 12 (Dec 9, 2026, live failure #3): hidden in mobile
            Split too — the sheet there is capped short to clear the
            tab row and has no room for this row; synthesis stays
            available in immersive and on desktop. */}
        {!(isMobile && isMinimized) && !isMobileSplit && (
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <select
            value={shardVariant}
            onChange={(e) => setShardVariant(e.target.value as ShardVariant)}
            className="min-w-0 max-w-full bg-slate-900/90 border border-cyan-500/30 rounded-lg text-[11px] text-slate-200 px-2 py-1.5 min-h-[36px] focus:outline-none"
            title="Shard format"
          >
            {SHARD_VARIANTS.map(v => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleSynthesizeShard}
            disabled={isSynthesizingShard}
            aria-label="Synthesize a shard from the current input using the local model" title="Synthesize a shard from the current input using the local model"
            className="shrink-0 px-3 py-1.5 min-h-[36px] bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 text-cyan-300 border border-cyan-500/30 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-[color,background-color,border-color,text-decoration-color,fill,stroke,opacity] flex items-center"
          >
            {isSynthesizingShard ? 'Synthesizing…' : 'Synthesize shard'}
          </button>
          {!isModelLoaded && !isCloudMode && !freeCloudEnabled && (
            <span className="text-[10px] text-slate-500">Load a local model to synthesize shards.</span>
          )}
        </div>
        )}

        {/* Input Bar & Voice Controls */}
        <form 
          onSubmit={(e) => {
            e.preventDefault();
            handleSendCommand();
          }}
          className="flex items-center gap-2 bg-slate-900/90 border border-cyan-500/30 rounded-xl p-1.5 focus-within:border-cyan-400 focus-within:shadow-[0_0_20px_rgba(0,229,255,0.3)] transition-[color,background-color,border-color,text-decoration-color,fill,stroke,box-shadow]"
        >
          {/* Collapsed mobile bar: tap to expand into the full console
              sheet. The Ret12 auto-expand (a reply landing while
              minimized) still works on top of this.
              Round-3 fix (2026-11-27): the chevron ignored taps while a
              panel sheet was open — the sheet's full-screen backdrop
              (PinnedPanel, z-1140) sits above this bar (z-1095) and, with
              no cursor:pointer, iOS never fired its onClick to dismiss.
              The backdrop is fixed there; this button ALSO expands on
              pointerdown, so expansion is never gated on click delivery
              alone. */}
          {isMobile && isMinimized && (
            <button
              type="button"
              onClick={() => setIsMinimized(false)}
              onPointerDown={() => setIsMinimized(false)}
              className="min-h-[44px] min-w-[44px] p-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-cyan-400 border border-slate-700 flex items-center justify-center shrink-0"
              title="Expand console"
              aria-label="Expand console"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
          )}
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            // Round-3 fix (2026-11-27): tapping the composer to type
            // expands the console at pointerdown — typing is an expand
            // intent, and the ask flow must never depend on the chevron
            // alone. Pointerdown only (not focus): the mount autofocus
            // on desktop focuses programmatically and must not expand a
            // deliberately minimized console.
            onPointerDown={() => { if (isMinimized) setIsMinimized(false); }}
            placeholder={isMobile && isMinimized ? 'Ask NVK…' : "Ask NVK anything... (e.g. 'Research commercial solar in Texas', 'Create pitch deck')"}
            className="min-w-0 flex-1 bg-transparent px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none font-mono"
          />

          <button
            type="button"
            onClick={handleToggleListening}
            className={`shrink-0 min-h-[44px] min-w-[44px] p-2 rounded-lg transition-[color,background-color,border-color,text-decoration-color,fill,stroke,box-shadow] flex items-center justify-center ${
              isListening || isVoiceActive
                ? 'bg-cyan-500 text-slate-950 shadow-[0_0_15px_rgba(0,229,255,0.8)] animate-pulse'
                : 'bg-slate-800/80 hover:bg-slate-800 text-slate-300 hover:text-cyan-400 border border-slate-700'
            }`}
            aria-label={isListening || isVoiceActive ? "Listening (Click to stop)" : "Voice Command"} title={isListening || isVoiceActive ? "Listening (Click to stop)" : "Voice Command"}
          >
            {isListening || isVoiceActive ? <Mic className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          </button>

          <button
            type="submit"
            disabled={!inputValue.trim()}
            className="shrink-0 px-3.5 min-h-[44px] bg-gradient-to-r from-cyan-500 to-indigo-600 hover:from-cyan-400 hover:to-indigo-500 disabled:opacity-40 disabled:pointer-events-none text-slate-950 font-bold rounded-lg text-xs uppercase tracking-wider flex items-center gap-1.5 transition-[color,background-color,border-color,text-decoration-color,fill,stroke,transform,translate,scale,rotate,opacity] shadow-[0_0_12px_rgba(0,229,255,0.3)] active:scale-95"
            aria-label="Send"
          >
            {/* Round 8 (Dec 8, 2026, live failure #6 — narrow layout):
                at phone width the "Send" text + icon squeezed the input
                to ~50px ("Ask NVI") and the button itself was cut off.
                Below 420px the button is icon-only, freeing ~45px for
                the input; the aria-label keeps it named. */}
            <span className="hidden min-[420px]:inline">Send</span>
            <Send className="w-3 h-3" />
          </button>
        </form>
      </motion.div>
    </div>
  );
};

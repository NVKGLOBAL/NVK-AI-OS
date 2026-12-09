/**
 * Mobile-first redesign helpers (2026-11-27).
 *
 * Pure functions — no DOM, no React — so the redesign's decisions are
 * pinned by services/os_mobile_redesign_test.ts. The components
 * (App, NVKCommandLayer, TutorialOverlay) call these; the rules live
 * here, once.
 */
import type { WorkspaceMode } from '../types';

/**
 * Resolve the workspace mode at first load.
 *
 * Mobile-first (2026-11-27): a phone ALWAYS opens on the full-screen
 * 3D experience. The saved mode is the DESKTOP mode and is preserved
 * untouched — the phone just doesn't render it. `split` is the mode
 * NvK described on his phone (a 32vh 3D strip + desk + dock stacked),
 * so it must never be the first thing a phone shows.
 *
 * R11-3 (kept): on desktop, a saved grid/2d mode with persisted open
 * panels opens on the orb instead — the panels restore front and
 * centre with no orb in view otherwise. Legacy '3d' migrates to
 * 'immersive'; anything unknown falls back to 'immersive'.
 */
export function resolveWorkspaceMode(
  isMobile: boolean,
  saved: string | null,
  hasOpenPanels: boolean
): WorkspaceMode {
  if (isMobile) return 'immersive';
  let mode: WorkspaceMode | null = null;
  if (saved === '3d') mode = 'immersive';
  else if (saved === 'immersive' || saved === 'split' || saved === 'grid' || saved === '2d') mode = saved;
  if ((mode === 'grid' || mode === '2d') && hasOpenPanels) return 'immersive';
  return mode ?? 'immersive';
}

/**
 * Effective mode at render time. The persisted `workspaceMode` state
 * stays the desktop value; on a phone every mode except the explicit
 * '2d' renders immersive — UNLESS the user explicitly chose a mode
 * this session (`userChoseMode`). Round 7 (Dec 8, 2026, live
 * failure #4): the old rule forced immersive on ANY viewport under
 * 768px at render time, so tapping "3D Split" on a phone (or in the
 * cloud test's 500px viewport) did nothing — the menu kept
 * highlighting "3D Universe" and the Split tab bar was unreachable.
 * NvK is iPhone-only, so Split (App Preview / File System / Document
 * / Workflow) was unreachable for him. The first-load rule
 * (resolveWorkspaceMode above) still opens a phone on immersive;
 * but once the user explicitly picks a mode, the pick wins — the
 * phone is his device, not a kiosk. '2d' is reachable at runtime only
 * — the WebGL crash cascade (ThreeErrorBoundary onError / the fallback
 * button) sets it — so a dead GPU can still reach the desk. A phone
 * that saved '2d' from a crash still opens immersive on the NEXT load
 * (resolveWorkspaceMode above), because the crash may have been
 * transient.
 */
export function effectiveWorkspaceMode(isMobile: boolean, mode: WorkspaceMode, userChoseMode = false): WorkspaceMode {
  if (isMobile && mode !== '2d' && !userChoseMode) return 'immersive';
  return mode;
}

/** The mobile hint pill persists in the same key as the 3-step tour. */
export const MOBILE_HINT_DISMISSED_KEY = 'nvk_tutorial_completed';

/** Mobile hint text (single pill, above the composer). */
export const MOBILE_HINT_TEXT = 'Tap the orb to talk — ask anything, no download needed';

/**
 * Console history persistence (round 7, Dec 8, 2026, live failure
 * #5): tasks, files, and the last document all survived a reload —
 * the console did not, it reset to "Nothing yet — ask NVK something"
 * in every view. Same pattern as the task boot cache: localStorage,
 * last 50 entries, safe JSON (a corrupt or oversized value falls back
 * to the seed greeting, never a crash). Buttons carry only
 * label/action strings; shard specs are plain data, so both survive
 * JSON. The seed greeting is NOT stored — an empty store means a
 * fresh console, and the component seeds it.
 */
export const CONSOLE_HISTORY_KEY = 'nvk_console_history';
export const CONSOLE_EVENTS_KEY = 'nvk_console_live_events';
export const MAX_PERSISTED_CONSOLE_ENTRIES = 50;

export interface PersistedConsoleEntry {
  role: 'user' | 'nvk';
  text: string;
  actionSummary?: string;
  buttons?: { label: string; action: string }[];
  shard?: unknown;
}

export function loadConsoleHistory(): PersistedConsoleEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CONSOLE_HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is PersistedConsoleEntry =>
        typeof e === 'object' && e !== null &&
        (e as PersistedConsoleEntry).role !== undefined &&
        typeof (e as PersistedConsoleEntry).text === 'string',
    ).slice(-MAX_PERSISTED_CONSOLE_ENTRIES);
  } catch {
    return [];
  }
}

export function saveConsoleHistory(entries: PersistedConsoleEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CONSOLE_HISTORY_KEY, JSON.stringify(entries.slice(-MAX_PERSISTED_CONSOLE_ENTRIES)));
  } catch {
    /* Storage full or unavailable — the console still works in memory. */
  }
}

export function loadConsoleLiveEvents(): Array<{ time: string; text: string }> {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CONSOLE_EVENTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is { time: string; text: string } =>
        typeof e === 'object' && e !== null &&
        typeof (e as { time: string; text: string }).time === 'string' &&
        typeof (e as { time: string; text: string }).text === 'string',
    ).slice(-MAX_PERSISTED_CONSOLE_ENTRIES);
  } catch {
    return [];
  }
}

export function saveConsoleLiveEvents(events: Array<{ time: string; text: string }>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(CONSOLE_EVENTS_KEY, JSON.stringify(events.slice(-MAX_PERSISTED_CONSOLE_ENTRIES)));
  } catch {
    /* Storage full or unavailable — the feed still works in memory. */
  }
}

/**
 * One-line live-feed overlay (mobile, above the composer). The
 * liveEvents state is unchanged from the fix round; this only formats
 * the latest event for the single compact line. Empty state is honest,
 * never a fake event.
 */
export function latestLiveEventLine(events: Array<{ time: string; text: string }>): string {
  if (events.length === 0) return 'Nothing yet — ask NVK something';
  const last = events[events.length - 1];
  return `${last.time} · ${last.text}`;
}

/**
 * Autofocus gate (2026-11-27): focusing the input on mount pops the
 * iOS keyboard on load and shrinks the viewport. Autofocus only on
 * non-touch (fine pointer, no touch support).
 */
export function shouldAutofocusInput(isCoarsePointer: boolean): boolean {
  return !isCoarsePointer;
}

export interface ConsolePosition {
  x: number;
  y: number;
}

/**
 * Height of the fixed top header bar on desktop, in px (Header.tsx:81:
 * `py-2.5` = 10px top + 10px bottom, tallest row content 44px, 1px
 * bottom border = 65px total; safe-area inset is 0 on desktop).
 */
export const HEADER_HEIGHT_PX = 65;

/**
 * Minimum top of the floating console, in px. The header paints ABOVE
 * the console (z-[1200] vs the console's z-[1095]) and is opaque, so
 * any floating top below the header's bottom edge hides the console's
 * header row under the top bar. 7px gap below the header.
 */
export const HEADER_CLEARANCE_PX = HEADER_HEIGHT_PX + 7;

/**
 * Clamp the floating console position inside the viewport (fix round,
 * 2026-11-27 — desktop check 17:12–17:22 PT: after a Desk → Universe /
 * Split switch the console header rendered clipped above the viewport,
 * "Reset to Top-Left" unreachable). That round blamed a stale persisted
 * `nvk_command_layer_pos` value and clamped it — but the clamp's floor
 * was y=10 and the default position was y=24, and BOTH sit under the
 * ~65px header bar, which paints above the console (Header.tsx z-[1200]
 * vs console z-[1095]). So a FRESH load in Universe/Split clipped too:
 * desktop re-check 2026-11-28 14:14–14:20 PT — header row hidden under
 * the top bar, only "LOGIC CORE" visible, Focus unclickable. The stored
 * value was never the whole cause; the real cause is the floating top
 * being allowed above the header's bottom edge. The floor here is now
 * the header clearance (HEADER_CLEARANCE_PX), not the viewport top, so
 * the header row can never render under the top bar — on load, on drag,
 * on reset, or on returning to a floating mode. Non-finite or missing
 * values fall back to the top-left default, below the header.
 */
export function clampConsolePosition(
  pos: { x: number; y: number },
  viewport: { width: number; height: number }
): ConsolePosition {
  const x = pos && Number.isFinite(pos.x) ? pos.x : 24;
  const y = pos && Number.isFinite(pos.y) ? pos.y : HEADER_CLEARANCE_PX;
  const maxX = Math.max(10, viewport.width - 320);
  const maxY = Math.max(10, viewport.height - 100);
  return {
    x: Math.min(Math.max(10, x), maxX),
    y: Math.min(Math.max(HEADER_CLEARANCE_PX, y), maxY),
  };
}

/**
 * NVK avatar face (Dec 8, 2026 — the avatar IS the face of NVK OS).
 *
 * ACTIVE AVATAR (approved Dec 8, 2026): the armor redo — black armor,
 * green glow lines, gold chest plate, dark red cape, sleek metal
 * headphones. Default face is library #1 Armor NVK
 * (public/avatar/library/avatar-01-armor-nvk.webp); the user can pick
 * any of the 20 library faces in AvatarFacePicker — the choice is saved
 * in localStorage and every live face updates via AVATAR_FACE_CHANGED_EVENT.
 *
 * ANIMATION v2 (Dec 8, 2026 — NvK: "just use the animated one"):
 * working/idle is REAL PROCEDURAL MOTION, not a still relabelled.
 * No armor videos exist (avatar.get video_available=false) and the old
 * knitted mp4s must NOT return, so the motion is CSS keyframes on the
 * still image (defined in index.css @theme):
 *   idle    = gentle bob/breathe (nvkAvatarIdleBob, 4s) + slow glow pulse
 *   working = faster bob (nvkAvatarWorkingBob, 0.9s) + spinning dashed
 *             ring (nvkAvatarRingSpin, 1.2s) + fast glow pulse
 *   still   = no motion (ERROR state).
 * The motion is driven by the REAL orb state via the `mode` prop — it
 * makes a real state visible; it is not a fake activity loop (AGENTS.md
 * §6: the orb reflects real execution).
 *
 * VIDEO SLOTS (for when armor videos exist): the `mode` prop and
 * `avatarModeForOrbState` below already map live orb states to
 * idle/working/still — that mapping IS the slot. When armor idle and
 * working video files land in public/avatar/, re-add the muted,
 * looping, inline video elements here (idle under working, fading in
 * only once they can play, hidden on error exactly like the old
 * ones were) and the modes light up with no other change. Until
 * then, nothing here references any video file, and nothing can
 * show the old avatar — the old files are gone.
 *
 * The still image hides the whole face if it cannot load (see
 * stillFailed): a broken-image icon over the glowing core would be
 * worse than no face. The orb glow behind it still reads as one
 * living AI.
 *
 * PHASE 2 (Dec 8, 2026) — the stills are NOT on GitHub (snapshot
 * push is text-only, the 21 WebPs are untracked local files), so on
 * the live site every face 404s and the face hid everywhere — the
 * "avatar is the face of the OS" read as no face at all. Hiding is
 * now the LAST resort: when the still cannot load, the face renders
 * NvkProceduralFace instead — a designed inline-SVG face (NVK
 * lettermark, visor eyes, headphones, green glow) bundled in the
 * code itself, so it can never 404. It is labelled honestly as a
 * procedural face, not the armor still. The binary upload (NvK's
 * hands, ~2 min GitHub web upload) is still what puts the real
 * armor image live; until then the OS wears the procedural face.
 *
 * Asset paths go through import.meta.env.BASE_URL: the live site is
 * served from /NVK-AI-OS/, so a bare /avatar/... path would 404.
 */
import React, { useEffect, useId, useState } from 'react';
import type { NVKOrbState } from '../../types';
import {
  AVATAR_FACE_CHANGED_EVENT,
  avatarLibraryPath,
  getAvatarEntry,
  getSavedAvatarId,
} from './avatarLibrary';

export type AvatarMode = 'idle' | 'working' | 'still';

/**
 * The procedural fallback face (Phase 2, Dec 8, 2026): a designed
 * inline-SVG face that ships INSIDE the bundle, so it can never 404
 * the way the WebP stills do on the live site (binaries are not on
 * GitHub). It is a real face, not a broken image and not a blank
 * hole: dark face plate, glowing green visor eyes, the NVK
 * lettermark, headphone band + ear cups, gold accent tick — the same
 * visual language as the approved armor avatar (green glow, NVK
 * letters, headphones). Sacred geometry: faint Flower of Life arcs
 * only — never a hexagram, never the triangle-infinity mark. The
 * letters NVK are the only text. Gradient ids are per-instance
 * (useId) so twenty picker thumbs + the stage faces never collide.
 */
export function NvkProceduralFace({ className = '', label = 'NVK' }: { className?: string; label?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const bgId = `nvkFaceBg-${uid}`;
  const glowId = `nvkFaceGlow-${uid}`;
  return (
    <svg viewBox="0 0 200 200" className={className} role="img" aria-label={label}>
      <defs>
        <radialGradient id={bgId} cx="50%" cy="42%" r="65%">
          <stop offset="0%" stopColor="#0f2a1e" />
          <stop offset="55%" stopColor="#071018" />
          <stop offset="100%" stopColor="#020617" />
        </radialGradient>
        <linearGradient id={glowId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#00ffb3" />
          <stop offset="100%" stopColor="#10b981" />
        </linearGradient>
      </defs>
      {/* face plate */}
      <circle cx="100" cy="100" r="96" fill={`url(#${bgId})`} />
      <circle cx="100" cy="100" r="96" fill="none" stroke={`url(#${glowId})`} strokeWidth="3" opacity="0.9" />
      {/* faint Flower of Life arcs */}
      <g fill="none" stroke="#00ffb3" strokeWidth="1" opacity="0.18">
        <circle cx="100" cy="100" r="62" />
        <circle cx="100" cy="76" r="30" />
        <circle cx="100" cy="124" r="30" />
      </g>
      {/* headphone band */}
      <path d="M 34 108 A 66 66 0 0 1 166 108" fill="none" stroke="#0ea5e9" strokeWidth="10" strokeLinecap="round" opacity="0.95" />
      {/* headphone ear cups */}
      <rect x="22" y="96" width="22" height="44" rx="10" fill="#0f172a" stroke="#22d3ee" strokeWidth="2.5" />
      <rect x="156" y="96" width="22" height="44" rx="10" fill="#0f172a" stroke="#22d3ee" strokeWidth="2.5" />
      {/* visor eyes */}
      <rect x="58" y="82" width="30" height="10" rx="5" fill="#00ffb3" />
      <rect x="112" y="82" width="30" height="10" rx="5" fill="#00ffb3" />
      {/* NVK lettermark — the only text */}
      <text x="100" y="138" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="800" fontSize="34" letterSpacing="4" fill="#ecfdf5">NVK</text>
      {/* gold accent tick */}
      <rect x="88" y="152" width="24" height="4" rx="2" fill="#d4a017" opacity="0.9" />
    </svg>
  );
}

/**
 * The live site is served from /NVK-AI-OS/ (vite base). Under Vite,
 * import.meta.env.BASE_URL is that base; outside Vite (tests, node)
 * it is undefined, so fall back to the same base.
 */
function baseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    if (env && typeof env.BASE_URL === 'string' && env.BASE_URL) return env.BASE_URL;
  } catch {
    /* not under Vite — fall through to the known base */
  }
  return '/NVK-AI-OS/';
}

/** Default face (#1 Armor NVK) — the v1 still, kept as the stable export. */
export const AVATAR_STILL = `${baseUrl()}avatar/nvk-avatar.webp`;

/** Full URL for a library face id (falls back to #1 for unknown ids). */
export function avatarFaceSrc(avatarId: number): string {
  return `${baseUrl()}${avatarLibraryPath(getAvatarEntry(avatarId).file)}`;
}

/** Map the orb's live state to the face it wears. */
export function avatarModeForOrbState(state: NVKOrbState): AvatarMode {
  switch (state) {
    case 'LISTENING':
    case 'THINKING':
    case 'ACTING':
    case 'DISCOVERY':
    case 'WAITING':
      return 'working';
    case 'ERROR':
      return 'still';
    case 'IDLE':
    case 'CALM':
    case 'COMPLETE':
    default:
      return 'idle';
  }
}

interface NvkAvatarFaceProps {
  mode: AvatarMode;
  /** 'stage' = centred on the immersive orb; 'compact' = the small split-stage orb; 'mini' = split-stage face that leaves the core visible. */
  size?: 'stage' | 'compact' | 'mini';
  /** Library face id (1–20). Omitted = the user's saved pick, else #1 Armor NVK. */
  avatarId?: number;
}

export function NvkAvatarFace({ mode, size = 'stage', avatarId }: NvkAvatarFaceProps) {
  const [stillFailed, setStillFailed] = useState(false);
  // Round 9 (Dec 8, 2026, live failure #1): the still <img> used to
  // render immediately, so between mount and its 404 the browser
  // painted its broken-image "?" over the orb — the live immersive
  // test saw exactly that. The still now stays invisible until its
  // onLoad proves it exists; until then (and forever when it 404s)
  // the procedural face underneath is what the user sees. There is
  // no window in which a broken-image icon can appear.
  const [stillLoaded, setStillLoaded] = useState(false);
  // The user's saved face, live-updated when AvatarFacePicker saves a
  // new pick (AVATAR_FACE_CHANGED_EVENT). An explicit avatarId prop wins.
  const [savedId, setSavedId] = useState<number>(() => getSavedAvatarId());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onChange = (e: Event) => {
      const id = (e as CustomEvent<{ id?: number }>).detail?.id;
      if (typeof id === 'number') setSavedId(id);
    };
    window.addEventListener(AVATAR_FACE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(AVATAR_FACE_CHANGED_EVENT, onChange);
  }, []);

  const entry = getAvatarEntry(avatarId ?? savedId);
  // A new face resets the load state: a failed #7 must not hide a
  // good #1 picked afterwards, and a new pick must not flash the old
  // still while it loads.
  useEffect(() => {
    setStillFailed(false);
    setStillLoaded(false);
  }, [entry.id]);

  // Dec 8, 2026 (live failure #1): the split-stage face was 76px over
  // an ~86px core — it covered ~88% of the diameter and hid the
  // streams the shader draws. 'mini' (44px, about half the core) is
  // the split-stage face now: the face marks the centre, the core
  // stays visible around it.
  const sizeCls =
    size === 'mini'
      ? 'w-[44px] h-[44px]'
      : size === 'compact'
        ? 'w-[76px] h-[76px]'
        : 'w-[min(38vmin,220px)] h-[min(38vmin,220px)]';

  // v2 procedural motion (CSS keyframes on the still — see header):
  // idle breathes slowly, working bobs fast with a spinning ring,
  // still (ERROR) holds motionless.
  const imgMotion =
    mode === 'working'
      ? 'animate-nvk-avatar-working-bob'
      : mode === 'idle'
        ? 'animate-nvk-avatar-idle-bob'
        : '';
  const ringMotion =
    mode === 'working'
      ? 'animate-nvk-avatar-ring-spin border-dashed border-emerald-300/80'
      : mode === 'idle'
        ? 'animate-nvk-avatar-glow-pulse border-emerald-400/60'
        : 'border-emerald-400/60';
  // NOTE: exactly ONE animate-* utility per element — two would fight
  // over the same `animation` property and only one would run.

  // The mode still drives the face: while work runs the green ring
  // burns brighter; at rest it settles.
  const glow =
    mode === 'working'
      ? '0 0 54px rgba(16,185,129,0.75), 0 0 110px rgba(0,255,179,0.4)'
      : '0 0 42px rgba(16,185,129,0.55), 0 0 90px rgba(0,255,179,0.25)';

  // Dec 8, 2026 (Phase 2, reworked round 9): the procedural face is
  // the permanent base layer — it can never 404 — and the still image
  // sits on top of it, invisible until onLoad proves it loaded. A
  // still that 404s unmounts via stillFailed and the procedural face
  // is already there; there is no broken-image window and no hole.
  return (
    <div
      className={`relative ${sizeCls} rounded-full overflow-hidden pointer-events-none select-none`}
      style={{ boxShadow: glow }}
      role="img"
      aria-label={`NVK — ${entry.name}`}
    >
      {/* Procedural face — always present, the base the still covers. */}
      <NvkProceduralFace
        label={`NVK — ${entry.name} (procedural face)`}
        className={`absolute inset-0 w-full h-full ${imgMotion}`}
      />
      {/* Face still (library pick): visible only after it loads. */}
      {!stillFailed && (
        <img
          src={avatarFaceSrc(entry.id)}
          alt="NVK"
          draggable={false}
          onLoad={() => setStillLoaded(true)}
          onError={() => setStillFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover ${imgMotion} transition-opacity duration-300 ${stillLoaded ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
      {/* Green ring: the face sits inside the glowing core. Spins while
          working, breathes while idle, holds while still. */}
      <div className={`absolute inset-0 rounded-full border-2 ${ringMotion}`} aria-hidden="true" />
    </div>
  );
}

export default NvkAvatarFace;

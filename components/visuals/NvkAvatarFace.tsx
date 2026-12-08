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
 * Asset paths go through import.meta.env.BASE_URL: the live site is
 * served from /NVK-AI-OS/, so a bare /avatar/... path would 404.
 */
import React, { useEffect, useState } from 'react';
import type { NVKOrbState } from '../../types';
import {
  AVATAR_FACE_CHANGED_EVENT,
  avatarLibraryPath,
  getAvatarEntry,
  getSavedAvatarId,
} from './avatarLibrary';

export type AvatarMode = 'idle' | 'working' | 'still';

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
  /** 'stage' = centred on the immersive orb; 'compact' = the small split-stage orb. */
  size?: 'stage' | 'compact';
  /** Library face id (1–20). Omitted = the user's saved pick, else #1 Armor NVK. */
  avatarId?: number;
}

export function NvkAvatarFace({ mode, size = 'stage', avatarId }: NvkAvatarFaceProps) {
  const [stillFailed, setStillFailed] = useState(false);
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
  // A new face resets the load-failure state: a failed #7 must not
  // hide a good #1 picked afterwards.
  useEffect(() => {
    setStillFailed(false);
  }, [entry.id]);

  // Dec 8, 2026: if the still image itself cannot load (media files
  // not deployed yet), hide the whole face — a broken-image icon over
  // the glowing core would be worse than no face. The orb glow behind
  // it still reads as one living AI.
  if (stillFailed) return null;

  const sizeCls =
    size === 'compact'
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

  return (
    <div
      className={`relative ${sizeCls} rounded-full overflow-hidden pointer-events-none select-none`}
      style={{ boxShadow: glow }}
      role="img"
      aria-label={`NVK — ${entry.name}`}
    >
      {/* Face still (library pick): the face, in every mode, until armor videos exist.
          Procedural CSS motion makes idle/working real — see header. */}
      <img
        src={avatarFaceSrc(entry.id)}
        alt="NVK"
        draggable={false}
        onError={() => setStillFailed(true)}
        className={`absolute inset-0 w-full h-full object-cover ${imgMotion}`}
      />
      {/* Green ring: the face sits inside the glowing core. Spins while
          working, breathes while idle, holds while still. */}
      <div className={`absolute inset-0 rounded-full border-2 ${ringMotion}`} aria-hidden="true" />
    </div>
  );
}

export default NvkAvatarFace;

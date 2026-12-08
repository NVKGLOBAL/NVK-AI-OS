/**
 * NVK avatar face (Dec 8, 2026 — the avatar IS the face of NVK OS).
 *
 * ACTIVE AVATAR (approved Dec 8, 2026): the armor redo — black armor,
 * green glow lines, gold chest plate, dark red cape, sleek metal
 * headphones. The face is the armor STILL image
 * (public/avatar/nvk-avatar.webp). No armor videos exist yet, so the
 * presence is still-only: every mode wears the same still image.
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
import React, { useState } from 'react';
import type { NVKOrbState } from '../../types';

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

export const AVATAR_STILL = `${baseUrl()}avatar/nvk-avatar.webp`;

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
}

export function NvkAvatarFace({ mode, size = 'stage' }: NvkAvatarFaceProps) {
  const [stillFailed, setStillFailed] = useState(false);

  // Dec 8, 2026: if the still image itself cannot load (media files
  // not deployed yet), hide the whole face — a broken-image icon over
  // the glowing core would be worse than no face. The orb glow behind
  // it still reads as one living AI.
  if (stillFailed) return null;

  const sizeCls =
    size === 'compact'
      ? 'w-[76px] h-[76px]'
      : 'w-[min(38vmin,220px)] h-[min(38vmin,220px)]';

  // The mode still drives the face: while work runs the green ring
  // burns brighter; at rest it settles. The still image is the face
  // in every mode until armor videos exist.
  const glow =
    mode === 'working'
      ? '0 0 54px rgba(16,185,129,0.75), 0 0 110px rgba(0,255,179,0.4)'
      : '0 0 42px rgba(16,185,129,0.55), 0 0 90px rgba(0,255,179,0.25)';

  return (
    <div
      className={`relative ${sizeCls} rounded-full overflow-hidden pointer-events-none select-none`}
      style={{ boxShadow: glow }}
      role="img"
      aria-label="NVK — your AI"
    >
      {/* Armor still: the face, in every mode, until armor videos exist. */}
      <img
        src={AVATAR_STILL}
        alt="NVK"
        draggable={false}
        onError={() => setStillFailed(true)}
        className="absolute inset-0 w-full h-full object-cover"
      />
      {/* Green ring: the face sits inside the glowing core. */}
      <div className="absolute inset-0 rounded-full border-2 border-emerald-400/60" aria-hidden="true" />
    </div>
  );
}

export default NvkAvatarFace;

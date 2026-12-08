/**
 * NVK avatar face (Dec 8, 2026 — the avatar IS the face of NVK OS).
 *
 * The NVK avatar is the AI body's face. It sits in the middle of the
 * glowing green core — face + body read as one living AI, not a
 * black hole.
 *
 * CURRENT AVATAR (approved Dec 8, 2026): chibi armored robot — large
 * circular light-blue face with black NVK text, oversized black /
 * light-blue headphones, black armored bodysuit with glowing cyan /
 * green lines, gold chest plate, tattered black cape with red
 * interior. NO knitting, NO fluffy hood, NO mittens, NO knitted
 * boots. Still image only (nvk-avatar.webp).
 *
 *   mode 'idle'    → still image (no idle video exists yet)
 *   mode 'working' → still image (no working video exists yet)
 *   mode 'still'   → still image
 *
 * The old knitted working/idle mp4s were DELETED Dec 8, 2026 —
 * avatar.get confirms video_available=false for the new avatar, so
 * no video variants exist. Do NOT re-add any old knitted mp4s.
 * When new working/idle videos are made for THIS armor look, the
 * video layer can come back; until then every mode wears the still.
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

  const sizeCls =
    size === 'compact'
      ? 'w-[76px] h-[76px]'
      : 'w-[min(38vmin,220px)] h-[min(38vmin,220px)]';

  // Dec 8, 2026: if the still image itself cannot load (media files
  // not deployed yet), hide the whole face — a broken-image icon over
  // the glowing core would be worse than no face. The orb glow behind
  // it still reads as one living AI.
  // Mode is kept in the API (callers map orb state to it) but every
  // mode currently wears the same still image — no videos exist for
  // the new armor avatar yet.
  void mode;
  if (stillFailed) return null;

  return (
    <div
      className={`relative ${sizeCls} rounded-full overflow-hidden pointer-events-none select-none`}
      style={{ boxShadow: '0 0 42px rgba(16,185,129,0.55), 0 0 90px rgba(0,255,179,0.25)' }}
      role="img"
      aria-label="NVK — your AI"
    >
      {/* Still image: the face. Always mounted; the only layer until new videos exist. */}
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

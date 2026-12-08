/**
 * NVK avatar face (Dec 8, 2026 — the avatar IS the face of NVK OS).
 *
 * The NVK avatar (logo face, dark NVK jacket/hoodie, over-ear
 * headphones) is the AI body's face. It sits in the middle of the
 * glowing green core — face + body read as one living AI, not a
 * black hole.
 *
 *   mode 'idle'    → idle video (nvk-avatar-idle.mp4)
 *   mode 'working' → working video (nvk-avatar-working.mp4)
 *   mode 'still'   → still image only (nvk-avatar.webp)
 *
 * The still image is always mounted underneath: it is the poster,
 * the loading state, and the fallback when a video cannot play.
 * A video only fades in once it can actually play (onCanPlay) —
 * a stalled video never shows a black box. Both videos are muted,
 * looped, inline, and preloaded so they autoplay on iPhone.
 *
 * Asset paths go through import.meta.env.BASE_URL: the live site is
 * served from /NVK-AI-OS/, so a bare /avatar/... path would 404.
 */
import React, { useEffect, useRef, useState } from 'react';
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
export const AVATAR_IDLE_VIDEO = `${baseUrl()}avatar/nvk-avatar-idle.mp4`;
export const AVATAR_WORKING_VIDEO = `${baseUrl()}avatar/nvk-avatar-working.mp4`;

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
  const idleRef = useRef<HTMLVideoElement>(null);
  const workingRef = useRef<HTMLVideoElement>(null);
  const [idleReady, setIdleReady] = useState(false);
  const [workingReady, setWorkingReady] = useState(false);
  const [idleFailed, setIdleFailed] = useState(false);
  const [workingFailed, setWorkingFailed] = useState(false);
  const [stillFailed, setStillFailed] = useState(false);

  // Keep the visible video playing and the hidden one paused (battery).
  // play() is attempted explicitly: iOS Safari honours muted inline
  // autoplay, but a caught play() attempt costs nothing when it does.
  useEffect(() => {
    const idle = idleRef.current;
    const working = workingRef.current;
    if (mode === 'working' && working && !workingFailed) {
      working.play().catch(() => {});
      idle?.pause();
    } else if (mode === 'idle' && idle && !idleFailed) {
      idle.play().catch(() => {});
      working?.pause();
    } else {
      idle?.pause();
      working?.pause();
    }
  }, [mode, idleFailed, workingFailed]);

  const sizeCls =
    size === 'compact'
      ? 'w-[76px] h-[76px]'
      : 'w-[min(38vmin,220px)] h-[min(38vmin,220px)]';

  const showIdle = mode === 'idle' && idleReady && !idleFailed;
  const showWorking = mode === 'working' && workingReady && !workingFailed;

  // Dec 8, 2026: if the still image itself cannot load (media files
  // not deployed yet), hide the whole face — a broken-image icon over
  // the glowing core would be worse than no face. The orb glow behind
  // it still reads as one living AI.
  if (stillFailed) return null;

  return (
    <div
      className={`relative ${sizeCls} rounded-full overflow-hidden pointer-events-none select-none`}
      style={{ boxShadow: '0 0 42px rgba(16,185,129,0.55), 0 0 90px rgba(0,255,179,0.25)' }}
      role="img"
      aria-label="NVK — your AI"
    >
      {/* Still image: poster, loading state, and fallback. Always mounted. */}
      <img
        src={AVATAR_STILL}
        alt="NVK"
        draggable={false}
        onError={() => setStillFailed(true)}
        className="absolute inset-0 w-full h-full object-cover"
      />
      <video
        ref={idleRef}
        src={AVATAR_IDLE_VIDEO}
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        onCanPlay={() => setIdleReady(true)}
        onError={() => setIdleFailed(true)}
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${showIdle ? 'opacity-100' : 'opacity-0'}`}
      />
      <video
        ref={workingRef}
        src={AVATAR_WORKING_VIDEO}
        muted
        loop
        playsInline
        preload="auto"
        aria-hidden="true"
        onCanPlay={() => setWorkingReady(true)}
        onError={() => setWorkingFailed(true)}
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${showWorking ? 'opacity-100' : 'opacity-0'}`}
      />
      {/* Green ring: the face sits inside the glowing core. */}
      <div className="absolute inset-0 rounded-full border-2 border-emerald-400/60" aria-hidden="true" />
    </div>
  );
}

export default NvkAvatarFace;

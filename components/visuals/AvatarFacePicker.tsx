/**
 * NVK avatar face picker (Dec 8, 2026) — the 20-face preset library.
 *
 * All 20 entries are STILL images (WebP, public/avatar/library/).
 * 0 videos exist for any of them. Picking a face saves the choice in
 * localStorage (avatarLibrary.saveAvatarId) and dispatches
 * AVATAR_FACE_CHANGED_EVENT, so every live NvkAvatarFace updates
 * without a reload. Default: #1 Armor NVK.
 *
 * This picker does NOT generate images — that is CodexAvatarGeneratorPanel's
 * job. It only selects which library face the OS wears.
 */
import React, { useEffect, useState } from 'react';
import {
  AVATAR_FACE_CHANGED_EVENT,
  AVATAR_LIBRARY,
  avatarLibraryPath,
  getSavedAvatarId,
  saveAvatarId,
} from './avatarLibrary';
import { NvkProceduralFace } from './NvkAvatarFace';

function baseUrl(): string {
  try {
    const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
    if (env && typeof env.BASE_URL === 'string' && env.BASE_URL) return env.BASE_URL;
  } catch {
    /* not under Vite — fall through to the known base */
  }
  return '/NVK-AI-OS/';
}

/**
 * One library thumb. Phase 2 (Dec 8, 2026): the WebP stills are not
 * on GitHub (snapshot push is text-only), so on the live site every
 * thumb 404s. A failed thumb renders the procedural face instead of
 * a broken-image icon — the picker stays usable and every face stays
 * pickable; the real stills appear once the binaries are uploaded.
 */
function AvatarThumb({ entry }: { entry: (typeof AVATAR_LIBRARY)[number] }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <NvkProceduralFace label={`${entry.name} (procedural face)`} className="w-full aspect-square" />;
  }
  return (
    <img
      src={`${baseUrl()}${avatarLibraryPath(entry.file)}`}
      alt={entry.name}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className="w-full aspect-square object-cover"
    />
  );
}

export function AvatarFacePicker() {
  const [selectedId, setSelectedId] = useState<number>(() => getSavedAvatarId());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onChange = (e: Event) => {
      const id = (e as CustomEvent<{ id?: number }>).detail?.id;
      if (typeof id === 'number') setSelectedId(id);
    };
    window.addEventListener(AVATAR_FACE_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(AVATAR_FACE_CHANGED_EVENT, onChange);
  }, []);

  const pick = (id: number) => {
    saveAvatarId(id);
    setSelectedId(id);
  };

  const selected = AVATAR_LIBRARY.find((e) => e.id === selectedId) ?? AVATAR_LIBRARY[0];

  return (
    <div className="avatar-face-picker mt-4">
      <p className="text-sm text-slate-300 mb-2">
        Face: <span className="text-emerald-300 font-semibold">{selected.name}</span>
        <span className="text-slate-500"> — 20 still faces, pick one. Your choice is saved on this device.</span>
      </p>
      <div className="grid grid-cols-5 gap-2" role="listbox" aria-label="NVK avatar faces">
        {AVATAR_LIBRARY.map((entry) => {
          const isSelected = entry.id === selectedId;
          return (
            <button
              key={entry.id}
              type="button"
              role="option"
              aria-selected={isSelected}
              title={`${entry.name} — ${entry.description}`}
              onClick={() => pick(entry.id)}
              className={`relative rounded-lg overflow-hidden border-2 transition focus:outline-none focus:ring-2 focus:ring-emerald-400 ${
                isSelected ? 'border-emerald-400 ring-2 ring-emerald-400/60' : 'border-slate-700 hover:border-slate-500'
              }`}
            >
              <AvatarThumb entry={entry} />
              <span className="absolute bottom-0 left-0 right-0 bg-black/70 text-[10px] leading-tight text-slate-200 px-1 py-0.5 truncate">
                {entry.id}. {entry.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default AvatarFacePicker;

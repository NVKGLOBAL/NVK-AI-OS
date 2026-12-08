/**
 * NVK OS avatar face test (Dec 8, 2026 — the avatar IS the face of NVK OS).
 *
 * Verifies:
 *  (1) the state mapping — idle states wear the idle video, running
 *      states wear the working video, ERROR wears the still image;
 *  (2) the three asset files exist, are valid (webp / mp4 magic), and
 *      are non-trivial in size;
 *  (3) the face is actually wired into the OS: the immersive orb
 *      (CodexOrbSystem), its black/context-lost fallbacks, and the
 *      split-stage orb (App.tsx) all render NvkAvatarFace;
 *  (4) the videos are iPhone-safe (muted, loop, playsInline) and only
 *      fade in once they can play — a stalled video never shows a
 *      black box — and asset paths go through BASE_URL (the live site
 *      is served from /NVK-AI-OS/, so a bare /avatar/... path 404s).
 *
 * Run: npx tsx services/os_avatar_face_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync, statSync } from 'node:fs';
import { avatarModeForOrbState } from '../components/visuals/NvkAvatarFace';
import type { NVKOrbState } from '../types';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// 1 — state mapping.
const working: NVKOrbState[] = ['LISTENING', 'THINKING', 'ACTING', 'DISCOVERY', 'WAITING'];
const idle: NVKOrbState[] = ['IDLE', 'CALM', 'COMPLETE'];
for (const s of working) check(`orb state ${s} wears the working video`, avatarModeForOrbState(s) === 'working');
for (const s of idle) check(`orb state ${s} wears the idle video`, avatarModeForOrbState(s) === 'idle');
check('orb state ERROR wears the still image', avatarModeForOrbState('ERROR') === 'still');

// 2 — asset files exist and are valid.
const still = readFileSync('public/avatar/nvk-avatar.webp');
check('still image is a real WebP', still.subarray(0, 4).toString() === 'RIFF' && still.subarray(8, 12).toString() === 'WEBP');
check('still image is non-trivial (> 50KB)', statSync('public/avatar/nvk-avatar.webp').size > 50_000);
for (const f of ['nvk-avatar-idle.mp4', 'nvk-avatar-working.mp4']) {
  const buf = readFileSync(`public/avatar/${f}`);
  check(`${f} is a real MP4`, buf.subarray(4, 8).toString() === 'ftyp');
  check(`${f} is non-trivial (> 500KB)`, statSync(`public/avatar/${f}`).size > 500_000);
}

// 3 — the face is wired into the OS.
const orbSrc = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
const appSrc = readFileSync('App.tsx', 'utf8');
const faceSrc = readFileSync('components/visuals/NvkAvatarFace.tsx', 'utf8');
check('immersive orb renders the avatar face', orbSrc.includes('<NvkAvatarFace mode={avatarModeForOrbState(nvkOrbState)} />'));
check('black fallback shows the avatar face', orbSrc.includes('The face stays even when 3D is down'));
check('context-lost screen shows the avatar face', orbSrc.includes('<NvkAvatarFace mode="still" />'));
check('split-stage orb renders the compact avatar face', appSrc.includes('<NvkAvatarFace') && appSrc.includes('size="compact"'));
check('avatar overlay never blocks stage taps', orbSrc.includes('z-20 pointer-events-none') || orbSrc.includes('pointer-events-none'));

// 4 — iPhone-safe video + BASE_URL paths.
check('videos are muted for iOS autoplay', faceSrc.includes('muted') && faceSrc.includes('playsInline') && faceSrc.includes('loop'));
check('videos fade in only once they can play', faceSrc.includes('onCanPlay') && faceSrc.includes('opacity-100'));
check('still image is always mounted underneath', faceSrc.includes('<img') && faceSrc.includes('AVATAR_STILL'));
check('asset paths use BASE_URL (live site is /NVK-AI-OS/)', faceSrc.includes('import.meta.env.BASE_URL'));
// 5 — graceful degradation: if the still itself 404s (media not
// deployed yet), the whole face hides instead of showing a
// broken-image icon over the glowing core.
check('still-image failure hides the face (no broken-image icon)', faceSrc.includes('stillFailed') && faceSrc.includes('if (stillFailed) return null') && faceSrc.includes('onError={() => setStillFailed(true)}'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll avatar-face checks passed.');

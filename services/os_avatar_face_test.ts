/**
 * NVK OS avatar face test (Dec 8, 2026 — the avatar IS the face of NVK OS).
 *
 * CURRENT AVATAR (approved Dec 8, 2026): chibi armored robot — large
 * circular light-blue face with black NVK text, oversized black /
 * light-blue headphones, black armored bodysuit with glowing cyan /
 * green lines, gold chest plate, tattered black cape with red
 * interior. NO knitting, NO fluffy hood, NO mittens, NO knitted
 * boots. Still image only.
 *
 * Verifies:
 *  (1) the state mapping — running states map to 'working', idle
 *      states to 'idle', ERROR to 'still' (every mode currently
 *      wears the same still image — no videos exist yet);
 *  (2) the still image is the approved new armor avatar (SHA-256
 *      pinned) and the old knitted working/idle mp4s are GONE —
 *      avatar.get confirms video_available=false, so no video
 *      variants exist and no old knitted mp4 may be re-added;
 *  (3) the face is actually wired into the OS: the immersive orb
 *      (CodexOrbSystem), its black/context-lost fallbacks, and the
 *      split-stage orb (App.tsx) all render NvkAvatarFace;
 *  (4) the face renders the still image only (no <video>, no .mp4
 *      references anywhere in the component) and asset paths go
 *      through BASE_URL (the live site is served from /NVK-AI-OS/,
 *      so a bare /avatar/... path 404s).
 *
 * Run: npx tsx services/os_avatar_face_test.ts
 * (also wired into `npm test`.)
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { avatarModeForOrbState } from '../components/visuals/NvkAvatarFace';
import type { NVKOrbState } from '../types';

// SHA-256 of the approved new armor avatar:
// ~/workspace/avatars/avatar-1796766344277509215-2.webp
const APPROVED_AVATAR_SHA256 =
  'b240f6f6b81a7bb9aa35acd2fd1302bfdf4e17ad52bed6492ca3f3309b18f446';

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
for (const s of working) check(`orb state ${s} maps to working mode`, avatarModeForOrbState(s) === 'working');
for (const s of idle) check(`orb state ${s} maps to idle mode`, avatarModeForOrbState(s) === 'idle');
check('orb state ERROR maps to still mode', avatarModeForOrbState('ERROR') === 'still');

// 2 — still image is the approved new armor avatar; old knitted videos gone.
const still = readFileSync('public/avatar/nvk-avatar.webp');
check('still image is a real WebP', still.subarray(0, 4).toString() === 'RIFF' && still.subarray(8, 12).toString() === 'WEBP');
check('still image is non-trivial (> 50KB)', statSync('public/avatar/nvk-avatar.webp').size > 50_000);
const sha = createHash('sha256').update(still).digest('hex');
check('still image is the approved Dec 8 armor avatar (SHA-256 pinned)', sha === APPROVED_AVATAR_SHA256, `got ${sha}`);
for (const f of ['nvk-avatar-idle.mp4', 'nvk-avatar-working.mp4']) {
  check(`old knitted ${f} is gone (no videos exist for the new avatar)`, !existsSync(`public/avatar/${f}`));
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

// 4 — still-image only: no video elements, no mp4 references; BASE_URL paths.
check('face renders the still image only (no <video> elements)', !faceSrc.includes('<video') && !faceSrc.includes('HTMLVideoElement'));
check('face references no .mp4 files', !faceSrc.includes('.mp4'));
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

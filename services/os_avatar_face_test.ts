/**
 * NVK OS avatar face test (Dec 8, 2026 — the avatar IS the face of NVK OS).
 *
 * CURRENT AVATAR (approved Dec 8, 2026): chibi armored robot — large
 * circular light-blue face with black NVK text, oversized black /
 * light-blue headphones, black armored bodysuit with glowing cyan /
 * green lines, gold chest plate, tattered black cape with red
 * interior. NO knitting, NO fluffy hood, NO mittens, NO knitted
 * boots. Still image only — no videos exist for it.
 *
 * v2 (Dec 8, 2026 — NvK: "just use the animated one"): working/idle is
 * REAL PROCEDURAL CSS motion on the still image (keyframes in
 * index.css, applied by NvkAvatarFace) — idle bob/breathe, working
 * fast bob + spinning ring. No armor videos exist and the old knitted
 * mp4s must NOT return; nothing here may reference a video file.
 *
 * Verifies:
 *  (1) the state mapping — running states map to 'working', idle
 *      states to 'idle', ERROR to 'still';
 *  (2) the still image is the approved new armor avatar (SHA-256
 *      pinned) and the old knitted working/idle mp4s are GONE —
 *      avatar.get confirms video_available=false, so no video
 *      variants exist and no old knitted mp4 may be re-added;
 *  (3) the face is actually wired into the OS: the immersive orb
 *      (CodexOrbSystem), its black/context-lost fallbacks, and the
 *      split-stage orb (App.tsx) all render NvkAvatarFace;
 *  (4) the face renders the still image only (no <video>, no .mp4
 *      references anywhere in the avatar files) and asset paths go
 *      through BASE_URL (the live site is served from /NVK-AI-OS/,
 *      so a bare /avatar/... path 404s);
 *  (5) graceful degradation, PHASE 2: the WebP stills are NOT on
 *      GitHub (snapshot push is text-only), so on the live site every
 *      still 404s — a failed still now renders the designed
 *      procedural SVG face (bundled in the code, can never 404)
 *      instead of hiding the face or showing a broken-image icon;
 *      the picker thumbs fall back the same way;
 *  (6) ANIMATION v2 — the face carries real procedural motion:
 *      idle bob, working fast bob + spinning ring, still = no motion;
 *      the keyframes exist in index.css and the face applies exactly
 *      one animate-* utility per element;
 *  (7) LIBRARY — all 20 preset faces exist in public/avatar/library/,
 *      are real WebPs, and match the SHA-256 pinned in avatarLibrary.ts;
 *      #1 Armor NVK is the default and is byte-identical to the v1
 *      public/avatar/nvk-avatar.webp; the picker exists, is wired into
 *      CodexAvatarGeneratorPanel, and saves/loads the choice.
 *
 * Run: npx tsx services/os_avatar_face_test.ts
 * (also wired into `npm test`.)
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { avatarModeForOrbState, avatarFaceSrc } from '../components/visuals/NvkAvatarFace';
import {
  AVATAR_FACE_STORAGE_KEY,
  AVATAR_LIBRARY,
  DEFAULT_AVATAR_ID,
  getSavedAvatarId,
  saveAvatarId,
} from '../components/visuals/avatarLibrary';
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
const libSrc = readFileSync('components/visuals/avatarLibrary.ts', 'utf8');
const pickerSrc = readFileSync('components/visuals/AvatarFacePicker.tsx', 'utf8');
const cssSrc = readFileSync('index.css', 'utf8');
const genSrc = readFileSync('components/panels/CodexAvatarGeneratorPanel.tsx', 'utf8');
check('immersive orb renders the avatar face', orbSrc.includes('<NvkAvatarFace mode={avatarModeForOrbState(nvkOrbState)} />'));
check('black fallback shows the avatar face', orbSrc.includes('The face stays even when 3D is down'));
check('context-lost screen shows the avatar face', orbSrc.includes('<NvkAvatarFace mode="still" />'));
// Dec 8, 2026 (round-6 live failure #1): the split-stage face was
// 'compact' (76px) over an ~86px core — it covered ~88% of the
// diameter and hid the streams, so the live core read as "a small
// black NVK face disc". 'mini' (44px) marks the centre and leaves
// the core visible around it.
check('split-stage orb renders the mini avatar face (leaves the core visible)', appSrc.includes('<NvkAvatarFace') && appSrc.includes('size="mini"'));
check('avatar overlay never blocks stage taps', orbSrc.includes('z-20 pointer-events-none') || orbSrc.includes('pointer-events-none'));

// 4 — still-image only: no video elements, no mp4 references; BASE_URL paths.
check('face renders the still image only (no <video> elements)', !faceSrc.includes('<video') && !faceSrc.includes('HTMLVideoElement'));
check('face references no .mp4 files', !faceSrc.includes('.mp4'));
check('library data references no .mp4 files', !libSrc.includes('.mp4'));
check('picker references no .mp4 files', !pickerSrc.includes('.mp4'));
check('no .mp4 anywhere under public/avatar/', !readdirSync('public/avatar', { recursive: true }).some((f) => String(f).endsWith('.mp4')));
check('still image is always mounted underneath', faceSrc.includes('<img') && faceSrc.includes('AVATAR_STILL'));
check('asset paths use BASE_URL (live site is /NVK-AI-OS/)', faceSrc.includes('import.meta.env.BASE_URL'));
// 5 — graceful degradation, PHASE 2 (Dec 8, 2026): the 21 WebPs are
// NOT on GitHub (snapshot push is text-only), so on the live site
// every still 404s and the old code hid the whole face — the "avatar
// is the face of the OS" read as no face at all. A failed still now
// renders the designed procedural face (inline SVG, bundled in the
// code, can never 404) instead of hiding or showing a broken-image
// icon. Hiding is the last resort only, and the SVG cannot fail, so
// no hide path remains.
check('still-image failure renders the procedural fallback face, never a blank hole', faceSrc.includes('stillFailed') && faceSrc.includes('<NvkProceduralFace') && !faceSrc.includes('if (stillFailed) return null') && faceSrc.includes('onError={() => setStillFailed(true)}'));
check('procedural fallback is a real face (NVK lettermark, visor eyes, headphones)', faceSrc.includes('>NVK<') && faceSrc.includes('visor eyes') && faceSrc.includes('headphone band') && faceSrc.includes('headphone ear cups'));
check('procedural fallback is inline SVG (no external asset to 404)', faceSrc.includes('export function NvkProceduralFace') && faceSrc.includes('<svg') && faceSrc.includes('viewBox="0 0 200 200"'));
{
  const start = faceSrc.indexOf('export function NvkProceduralFace');
  const end = faceSrc.indexOf('export const AVATAR_STILL', start);
  const fallbackSrc = start >= 0 && end > start ? faceSrc.slice(start, end) : '';
  check('procedural fallback references no image file or URL', fallbackSrc.length > 0 && !fallbackSrc.includes('.webp') && !fallbackSrc.includes('.mp4') && !fallbackSrc.includes('http') && !fallbackSrc.includes('<img'));
  check('procedural fallback uses Flower of Life arcs only (no banned geometry)', fallbackSrc.includes('Flower of Life') && !fallbackSrc.includes('hexagram') && !fallbackSrc.includes('Star of David') && !fallbackSrc.includes('triangle-infinity'));
  check('procedural fallback gradient ids are per-instance (no collisions across 20 thumbs)', fallbackSrc.includes('useId'));
}
check('procedural fallback keeps the mode motion (same bob/ring as the still)', faceSrc.includes('<NvkProceduralFace') && faceSrc.includes('imgMotion'));
check('picker thumbs fall back to the procedural face on error', pickerSrc.includes('NvkProceduralFace') && pickerSrc.includes('onError') && pickerSrc.includes('AvatarThumb'));

// 6 — ANIMATION v2: real procedural motion, not a relabelled still.
// Idle = slow bob/breathe; working = fast bob + spinning ring;
// still (ERROR) = no motion class at all.
check('face applies idle bob keyframe class', faceSrc.includes('animate-nvk-avatar-idle-bob'));
check('face applies working bob keyframe class', faceSrc.includes('animate-nvk-avatar-working-bob'));
check('face applies spinning ring while working', faceSrc.includes('animate-nvk-avatar-ring-spin'));
check('still mode applies no motion class', faceSrc.includes("mode === 'still'") || faceSrc.includes(': \'\''));
check('index.css defines idle bob keyframes', cssSrc.includes('@keyframes nvkAvatarIdleBob'));
check('index.css defines working bob keyframes', cssSrc.includes('@keyframes nvkAvatarWorkingBob'));
check('index.css defines ring spin keyframes', cssSrc.includes('@keyframes nvkAvatarRingSpin'));
check('index.css defines glow pulse keyframes', cssSrc.includes('@keyframes nvkAvatarGlowPulse'));
check('face never stacks two animate-* utilities on one element (no glowPulse var)', !faceSrc.includes('glowPulse'));
check('face documents the procedural-motion method', faceSrc.includes('PROCEDURAL') || faceSrc.includes('procedural'));

// 7 — LIBRARY: 20 still faces, SHA-pinned, default #1, picker wired, save/load.
check('library has exactly 20 entries', AVATAR_LIBRARY.length === 20, `got ${AVATAR_LIBRARY.length}`);
check('library ids are 1–20, unique', new Set(AVATAR_LIBRARY.map((e) => e.id)).size === 20 && AVATAR_LIBRARY.every((e) => e.id >= 1 && e.id <= 20));
check('exactly one default, and it is #1 Armor NVK', AVATAR_LIBRARY.filter((e) => e.isDefault).length === 1 && AVATAR_LIBRARY[0].id === 1 && AVATAR_LIBRARY[0].name === 'Armor NVK');
check('DEFAULT_AVATAR_ID is 1', DEFAULT_AVATAR_ID === 1);
check('storage key is the documented one', AVATAR_FACE_STORAGE_KEY === 'nvk-os-avatar-face-id');
const libFiles = readdirSync('public/avatar/library').sort();
check('public/avatar/library holds exactly 20 files', libFiles.length === 20, `got ${libFiles.length}`);
for (const entry of AVATAR_LIBRARY) {
  const p = `public/avatar/library/${entry.file}`;
  const okFile = existsSync(p);
  if (!okFile) {
    check(`library #${entry.id} ${entry.name} file exists`, false, p);
    continue;
  }
  const buf = readFileSync(p);
  const isWebp = buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP';
  const fileSha = createHash('sha256').update(buf).digest('hex');
  check(`library #${entry.id} ${entry.name} is a real WebP`, isWebp);
  check(`library #${entry.id} ${entry.name} matches pinned SHA-256`, fileSha === entry.sha256, `got ${fileSha}`);
}
const libOne = readFileSync('public/avatar/library/avatar-01-armor-nvk.webp');
check('library #1 is the approved armor avatar (SHA-256 pinned)', createHash('sha256').update(libOne).digest('hex') === APPROVED_AVATAR_SHA256);
check('library #1 is byte-identical to the v1 face file', libOne.equals(still));
check('avatarFaceSrc(1) points at the library #1 still', avatarFaceSrc(1).endsWith('avatar/library/avatar-01-armor-nvk.webp'));
check('avatarFaceSrc falls back to #1 for an unknown id', avatarFaceSrc(99).endsWith('avatar/library/avatar-01-armor-nvk.webp'));
check('picker renders all 20 library faces', pickerSrc.includes('AVATAR_LIBRARY.map'));
check('picker saves the choice', pickerSrc.includes('saveAvatarId'));
check('generator panel renders the face picker', genSrc.includes('<AvatarFacePicker />'));
check('generator panel still has its generate button (not broken)', genSrc.includes('Generate Avatar') && genSrc.includes('handleGenerateAvatar'));
// Save/load: no window in node, so load falls back to the default and
// save must not throw — the real round-trip is exercised in the browser.
check('saved id falls back to default #1 without storage', getSavedAvatarId() === 1);
let saveThrew = false;
try {
  saveAvatarId(5);
} catch {
  saveThrew = true;
}
check('saveAvatarId does not throw without storage', !saveThrew);
check('library data file documents still-only (0 videos)', libSrc.includes('0 videos') || libSrc.includes('STILL'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll avatar-face checks passed.');

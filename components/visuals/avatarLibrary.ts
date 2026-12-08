/**
 * NVK avatar library (Dec 8, 2026) — the 20-face preset library for NVK OS.
 *
 * Source of truth: ~/workspace/avatar-library/manifest.json (v1). The 20
 * WebP stills live in public/avatar/library/ (copied verbatim from the
 * library; #1 is byte-identical to the existing public/avatar/nvk-avatar.webp).
 *
 * ALL 20 ENTRIES ARE STILL IMAGES. 0 videos exist for any of them
 * (avatar.get video_available=false). Nothing here claims video: the
 * working/idle motion is HONEST PROCEDURAL CSS animation applied to the
 * still image by NvkAvatarFace (see that file) — idle bob/breathe,
 * working pulse + ring spin. Real video files, if ever produced, would
 * be a separate v3 and must be wired as <video> elements, never by
 * relabelling a still.
 *
 * Style rules (checked against every entry): lettering reads N-V-K
 * exactly (NVK is the only text); Flower of Life / Buga sphere geometry
 * only — never Star of David / six-pointed star / hexagram; never the
 * triangle-infinity-in-circle mark (that is someone else's trademark);
 * never knitted / crochet / fluffy.
 *
 * Selection persists in localStorage under AVATAR_FACE_STORAGE_KEY.
 * Default: #1 Armor NVK (the approved Dec 8 armor face). NvkAvatarFace
 * subscribes to AVATAR_FACE_CHANGED_EVENT so picking a face in
 * AvatarFacePicker updates every live face without a reload.
 */
export interface AvatarLibraryEntry {
  id: number;
  name: string;
  file: string;
  description: string;
  leadColors: string[];
  sha256: string;
  isDefault: boolean;
}

export const AVATAR_FACE_STORAGE_KEY = 'nvk-os-avatar-face-id';
export const AVATAR_FACE_CHANGED_EVENT = 'nvk-avatar-face-changed';
export const DEFAULT_AVATAR_ID = 1;

/** Path (relative to the site base) of a library still. */
export function avatarLibraryPath(file: string): string {
  return `avatar/library/${file}`;
}

export const AVATAR_LIBRARY: AvatarLibraryEntry[] = [
  { id: 1, name: 'Armor NVK', file: 'avatar-01-armor-nvk.webp', description: 'Chibi armored robot, large circular light-blue face with black NVK text, oversized black/light-blue headphones, black armored bodysuit with glowing cyan/green lines, gold chest plate, tattered black cape with red interior.', leadColors: ['black', 'light-blue', 'gold'], sha256: 'b240f6f6b81a7bb9aa35acd2fd1302bfdf4e17ad52bed6492ca3f3309b18f446', isDefault: true },
  { id: 2, name: 'Crimson Samurai', file: 'avatar-02-crimson-samurai.webp', description: 'Samurai mecha warrior with a red/black kabuto helmet, golden horns, glowing green visor eyes, red wave-pattern armor, gold NVK chest emblem.', leadColors: ['red', 'black', 'gold'], sha256: '9a9937fe90e129522c339788b938c7f7eba3105c39315e70b35a6fd29e6624f7', isDefault: false },
  { id: 3, name: 'Emerald Oracle', file: 'avatar-03-emerald-oracle.webp', description: 'Mysterious hooded oracle in a deep-green cloak, glowing white eyes, glowing cyan Flower of Life on the chest, NVK lettering on the hood edge.', leadColors: ['green', 'black', 'red'], sha256: '404041e188df0d2511cf1274818230817ba37a03c7506d99a1e8d95122931646', isDefault: false },
  { id: 4, name: 'Lunar Astronaut', file: 'avatar-04-lunar-astronaut.webp', description: 'Friendly white/green astronaut android in a round helmet, glowing cyan eyes, NVK on the chest; NVK is the only text in the image.', leadColors: ['white', 'green', 'red'], sha256: 'f240b02b504b87491916b5d60375672cb9383ff45c3a6a4c7a8463145d16c6f1', isDefault: false },
  { id: 5, name: 'Orb Android', file: 'avatar-05-orb-android.webp', description: 'Glossy black spherical-headed android with a green circular face screen, glowing green NVK on the forehead, black armor with cyan circuit lines and a gold collar ring.', leadColors: ['black', 'green', 'cyan'], sha256: '73ed99a6b3efaeba07558468aa06c5e1d5ea912757e128f5e758188f1c1540f2', isDefault: false },
  { id: 6, name: 'Magenta DJ', file: 'avatar-06-magenta-dj.webp', description: 'Black DJ robot with oversized magenta headphones, magenta glowing visor face, white sound-wave stripes and red/green equalizer bars, NVK on the headphone band.', leadColors: ['black', 'magenta', 'white'], sha256: '9380b27cdaf0f8ba56d3a652db276553c8918f279fe5a624f300994cdcb1a492', isDefault: false },
  { id: 7, name: 'Phoenix Mecha', file: 'avatar-07-phoenix-mecha.webp', description: 'Red/white phoenix mecha bird with a golden beak, glowing green eyes, sweeping red feather armor plates, NVK on a white chest plate.', leadColors: ['red', 'white', 'gold'], sha256: '1188b6036dd0647a9ef82fd0a75f845487ce6ea4d1040107456ca91dbe930a64', isDefault: false },
  { id: 8, name: 'Cyber Wolf', file: 'avatar-08-cyber-wolf.webp', description: 'Green/black cyber wolf mecha with pointed metal ears, glowing cyan eyes, angular armor plates and a red chest stripe, NVK on the forehead plate.', leadColors: ['green', 'black', 'red'], sha256: '96ee58fe5a252e9d902b40a3b97c8cc32d5a03ae92f5639526a5da522b8b3ee7', isDefault: false },
  { id: 9, name: 'Shadow Ninja', file: 'avatar-09-shadow-ninja.webp', description: 'Black/red ninja android with a sleek metal mask and narrow glowing green visor slit, red cloth wrap, red wave-pattern shoulders, gold NVK badge.', leadColors: ['black', 'red', 'green'], sha256: '6f59023cac2cb6fd30b8324a7f63f4f84c6b22f7248f792f471cab8329e29530', isDefault: false },
  { id: 10, name: 'Visor Pilot', file: 'avatar-10-visor-pilot.webp', description: 'White/blue fighter pilot android with a smooth white helmet, wide blue-tinted visor, glowing white eyes, green center stripe, blue NVK on the chest.', leadColors: ['white', 'blue', 'red'], sha256: 'f56158e6ef0e23371571bd2959203478660875e9902ad1f26385f9885c016231', isDefault: false },
  { id: 11, name: 'Solar Knight', file: 'avatar-11-solar-knight.webp', description: 'White/gold solar knight robot with a radiant gold sunburst crest, glowing green eyes, black under-suit, red cape edges, gold NVK on the chest plate.', leadColors: ['white', 'gold', 'red'], sha256: 'e3f83e88423e7a97782629181394760f106ee44dbfecba1a222f612ad97426ff', isDefault: false },
  { id: 12, name: 'Tree Guardian', file: 'avatar-12-tree-guardian.webp', description: 'Green/black tree guardian android with bark-textured armor, glowing green leaf-circuit veins, branching metal antler crown, glowing cyan Flower of Life and white NVK on a bark chest plate.', leadColors: ['green', 'black', 'cyan'], sha256: '762cd482e60d02008b47d3abd7a4d60c45c266e027fb5f394584e0b73f8d4554', isDefault: false },
  { id: 13, name: 'Velocity Racer', file: 'avatar-13-velocity-racer.webp', description: 'Red/white racing speed mecha with an aerodynamic finned helmet, glowing green visor, black wave stripes, gold NVK on the chest.', leadColors: ['red', 'white', 'black'], sha256: 'c4b94a92ede166d0533bb500cc828570a714dfd06bee345b66f681e8762cf639', isDefault: false },
  { id: 14, name: 'Medic Android', file: 'avatar-14-medic-android.webp', description: 'Friendly white/green medic android with soft glowing cyan eyes, green visor band, glowing green chest pulse light, red shoulder patch, green NVK on the chest.', leadColors: ['white', 'green', 'red'], sha256: '29da5cd792a98169e5dd775d082b5d82dda1c78d0f6da40e044c5c7d76299c73', isDefault: false },
  { id: 15, name: 'Stealth Drone', file: 'avatar-15-stealth-drone.webp', description: 'Black/cyan stealth drone android with a faceted drone head, wide cyan sensor visor, antenna with green light, glowing cyan edge lines, cyan NVK on the forehead.', leadColors: ['black', 'cyan', 'red'], sha256: '958573c5a2e8f22bfe24b918eb0baed4417b3cd68725d281cb143eb5f22451fb', isDefault: false },
  { id: 16, name: 'Wave Surfer', file: 'avatar-16-wave-surfer.webp', description: 'Red/white wave surfer robot with a rounded white helmet and red wave-crest fins, cheerful glowing green eyes, black armor with bold red/white wave patterns, gold NVK on the chest.', leadColors: ['red', 'white', 'black'], sha256: '6409bd930c6efd4c0983e94f2d1e8dae0b9dc0a1a8846df842742eae1bf939b7', isDefault: false },
  { id: 17, name: 'Lunar Guardian', file: 'avatar-17-lunar-guardian.webp', description: 'Silver/white lunar guardian robot with a crescent-moon helmet, single glowing green circular face visor, white armor with silver trim, red chest stripe, silver NVK on the chest.', leadColors: ['white', 'silver', 'red'], sha256: '946366b3c4d934e443c24b9c61ce63823b841cb6242a4c7393af71ebf82b814a', isDefault: false },
  { id: 18, name: 'Void Reaper', file: 'avatar-18-void-reaper.webp', description: 'Black/red void reaper android with a tall pointed hood, dark metal skull-like mask, glowing red eyes, tattered black cloak with red interior, green glowing runes, red NVK on the chest plate.', leadColors: ['black', 'red', 'green'], sha256: '73f9b8d7ad16264967afe6c81ff5c2ea7c121bd7cb707b54483d0f418ed968eb', isDefault: false },
  { id: 19, name: 'Abyss Diver', file: 'avatar-19-abyss-diver.webp', description: 'Blue/white deep-sea diver mecha with a round blue diving helmet and large circular glass porthole showing glowing cyan eyes, white pressure suit with green stripes, NVK on the helmet ring.', leadColors: ['blue', 'white', 'green'], sha256: '29c7132e6341d3d36f1321cac94be558cea54043a8c88a6e14eeff6a72c6075d', isDefault: false },
  { id: 20, name: 'Arcade Bot', file: 'avatar-20-arcade-bot.webp', description: 'White/red retro arcade robot with a boxy CRT-monitor head, green screen face with pixel eyes and smile, antenna with a green ball, black body with green/white pixel waves, red NVK chest plate.', leadColors: ['white', 'red', 'green'], sha256: '302e6984ec576118609bba276f1c49c1b3080416a7b9ea1576539c8666b451af', isDefault: false },
];

export function getAvatarEntry(id: number): AvatarLibraryEntry {
  return AVATAR_LIBRARY.find((e) => e.id === id) ?? AVATAR_LIBRARY[0];
}

/** Saved face id, or the default (#1 Armor NVK) when nothing valid is saved. */
export function getSavedAvatarId(): number {
  try {
    const raw = window.localStorage.getItem(AVATAR_FACE_STORAGE_KEY);
    if (raw === null) return DEFAULT_AVATAR_ID;
    const id = Number.parseInt(raw, 10);
    if (Number.isNaN(id)) return DEFAULT_AVATAR_ID;
    return AVATAR_LIBRARY.some((e) => e.id === id) ? id : DEFAULT_AVATAR_ID;
  } catch {
    return DEFAULT_AVATAR_ID;
  }
}

/** Persist the user's face choice and notify every live face. */
export function saveAvatarId(id: number): void {
  const entry = getAvatarEntry(id);
  try {
    window.localStorage.setItem(AVATAR_FACE_STORAGE_KEY, String(entry.id));
  } catch {
    /* storage unavailable (private mode, etc.) — the face still updates in-memory */
  }
  try {
    window.dispatchEvent(
      new CustomEvent(AVATAR_FACE_CHANGED_EVENT, { detail: { id: entry.id } }),
    );
  } catch {
    /* no listeners — harmless */
  }
}

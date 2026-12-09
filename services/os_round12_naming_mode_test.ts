/**
 * NVK OS round-12 fail test (Dec 9, 2026 — live round-11 test, real
 * device, 640px, Dec 9 09:51-10:20 PT). Two fails of seven:
 *
 *  FAIL 6 — NEW FILE NAMING. Typing "round11_test" (no extension)
 *  created "round11_test.txt.md": FileSystemPanel appended ".txt"
 *  to a bare name (`finalName += '.txt'`), then the store's
 *  documentDownload appended ".md" on top (it only ever stripped a
 *  trailing ".md"). The Document workspace showed it as
 *  "round11_test.txt" (the stored title). The round-11 ".md.md"
 *  fix must NOT regress: a name typed WITH ".md" stays one ".md".
 *  And a name typed with another extension ("notes.txt") is the
 *  user's deliberate choice — no ".md" is appended to it.
 *
 *  FAIL 7 — WORKSPACE MODE PERSISTENCE. The mode always reset to
 *  Immersive on reload. THREE stacked causes, all in App.tsx /
 *  lib/mobileWorkspace:
 *   (1) resolveWorkspaceMode(isMobile, ...) returns 'immersive'
 *       for ANY phone load, discarding the saved mode outright.
 *   (2) userChoseMode — the only thing that lets the render-time
 *       effective mode honour a pick on a phone — is in-memory
 *       React state, initialised false on every load.
 *   (3) The persist effect then writes the forced 'immersive'
 *       back to localStorage, destroying the saved choice for good.
 *  Fix: persist the explicit-choice flag itself
 *  ('nvk_workspace_mode_chosen'); the initializer honours a saved
 *  user-chosen mode (immersive/split/grid) when the flag is set,
 *  and userChoseMode initialises from the flag so the render-time
 *  effective mode honours it too. '2d' is never a user-chosen mode
 *  (crash cascade only, raw setter) so a crash-saved '2d' still
 *  opens immersive on the next phone load; legacy '3d' still
 *  migrates; a non-explicit save still goes through the old
 *  resolveWorkspaceMode rules (first-visit default immersive,
 *  R11-3 grid/2d-with-panels -> immersive).
 *
 * Run: npx tsx services/os_round12_naming_mode_test.ts
 */
import { readFileSync } from 'node:fs';
import { documentDownload, documentStore, resolveNewFileName } from './DocumentStore';
import { effectiveWorkspaceMode } from '../lib/mobileWorkspace';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// ------------------------------------------------------- FAIL 6 — naming
console.log('FAIL 6 — resolveNewFileName (pure naming rule):');
check('bare name gains exactly one .md', resolveNewFileName('round11_test') === 'round11_test.md', resolveNewFileName('round11_test'));
check('name typed with .md stays one .md', resolveNewFileName('round11_test.md') === 'round11_test.md', resolveNewFileName('round11_test.md'));
check('name typed with .MD normalises to one lowercase .md', resolveNewFileName('round11_test.MD') === 'round11_test.md', resolveNewFileName('round11_test.MD'));
check('explicit .txt is left alone (no .md appended)', resolveNewFileName('notes.txt') === 'notes.txt', resolveNewFileName('notes.txt'));
check('explicit .json is left alone', resolveNewFileName('config.json') === 'config.json', resolveNewFileName('config.json'));
check('leading/trailing whitespace is trimmed', resolveNewFileName('  round11_test  ') === 'round11_test.md', JSON.stringify(resolveNewFileName('  round11_test  ')));
check('a dotted bare stem (v2.0) is not mistaken for an extension', resolveNewFileName('report v2.0') === 'report v2.0.md', resolveNewFileName('report v2.0'));

console.log('FAIL 6 — documentDownload filename (end of the path):');
{
  const doc = (title: string) =>
    ({ id: 'd', title, type: 'document', content: 'x', createdAt: 0, updatedAt: 0 }) as never;
  check('title "round11_test.md" downloads as exactly one .md',
    documentDownload(doc('round11_test.md')).filename === 'round11_test.md', documentDownload(doc('round11_test.md')).filename);
  check('title "notes.txt" downloads as notes.txt (no .md appended)',
    documentDownload(doc('notes.txt')).filename === 'notes.txt', documentDownload(doc('notes.txt')).filename);
  check('plain title still gains .md (no regression)',
    documentDownload(doc('Texas solar research')).filename === 'Texas_solar_research.md', documentDownload(doc('Texas solar research')).filename);
  check('title "round11_test.MD" normalises to one lowercase .md',
    documentDownload(doc('round11_test.MD')).filename === 'round11_test.md', documentDownload(doc('round11_test.MD')).filename);
}

console.log('FAIL 6 — full create path (store, memory mode in Node):');
{
  const created = await documentStore.createDocument({
    title: resolveNewFileName('round11_test'),
    type: 'document',
    content: '/* NVK OS Custom File: round11_test.md */\n',
  });
  check('created bare-name doc downloads as round11_test.md',
    documentDownload(created).filename === 'round11_test.md', documentDownload(created).filename);
  const createdTxt = await documentStore.createDocument({
    title: resolveNewFileName('notes.txt'),
    type: 'document',
    content: 'hello',
  });
  check('created explicit .txt doc downloads as notes.txt',
    documentDownload(createdTxt).filename === 'notes.txt', documentDownload(createdTxt).filename);
}

// ------------------------------------------------------- FAIL 7 — mode
console.log('FAIL 7 — render-time effective mode with a persisted choice:');
check('phone + split + userChoseMode=true renders split (the pick wins)',
  effectiveWorkspaceMode(true, 'split', true) === 'split');
check('phone + split + userChoseMode=false still renders immersive (first visit)',
  effectiveWorkspaceMode(true, 'split', false) === 'immersive');
check('phone + grid + userChoseMode=true renders grid',
  effectiveWorkspaceMode(true, 'grid', true) === 'grid');
check('phone + 2d still renders 2d (crash-cascade desk path)',
  effectiveWorkspaceMode(true, '2d', true) === '2d');

console.log('FAIL 7 — App.tsx source pins (the persistence wiring):');
{
  const app = readFileSync('App.tsx', 'utf8');
  check('a persisted explicit-choice flag exists',
    app.includes("nvk_workspace_mode_chosen"));
  check('userChoseMode initialises from the persisted flag (not false on reload)',
    app.includes('useState(() => readWorkspaceModeChosen())') ||
      (app.includes('userChoseMode') && app.includes('readWorkspaceModeChosen()')));
  check('chooseWorkspaceMode persists the flag when the user picks a mode',
    app.includes("localStorage.setItem(WORKSPACE_MODE_CHOSEN_KEY, '1')"));
  check('the initializer honours a saved user-chosen mode before the mobile rule',
    app.includes("saved === 'split'") && app.includes('readWorkspaceModeChosen()'));
  check('the initializer still routes non-explicit saves through resolveWorkspaceMode (first-visit default intact)',
    app.includes('resolveWorkspaceMode(isMobile, saved, persistedClusterHasOpenPanels())'));
  check('a crash-saved 2d is excluded from the explicit-choice shortcut (whitelist has no 2d)',
    app.includes("(saved === 'immersive' || saved === 'split' || saved === 'grid')"));
}

console.log('FAIL 6 — FileSystemPanel source pins:');
{
  const panel = readFileSync('components/panels/FileSystemPanel.tsx', 'utf8');
  check('the .txt default extension is gone',
    !panel.includes("+= '.txt'"));
  check('create uses the shared naming rule',
    panel.includes('resolveNewFileName('));
}

if (failures > 0) {
  console.error(`\nROUND-12 NAMING/MODE TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-12 NAMING/MODE TEST: all checks passed');
}

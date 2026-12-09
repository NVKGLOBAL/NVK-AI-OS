/**
 * NVK OS round-13 stored-chess test (Dec 9, 2026 — live round-12 test).
 *
 * LIVE FAILURE: a stored round-11 chess app marked COMPLETED fails
 * to start in the preview: "App failed to start: Uncaught
 * SyntaxError: Identifier 'move' has already been declared".
 *
 * ROOT CAUSE (proven by the repro in this file + /tmp/r13_repro.mts):
 * the duplicate is ACROSS two classic <script> blocks. validateAppHtml
 * checks each block separately with `new Function`, and each parses
 * fine alone — but in a browser the blocks share one global lexical
 * environment, so the second block throws when it is evaluated. A
 * same-script duplicate could never have passed validation (`new
 * Function` rejects it), so a stored app that passed validation and
 * still throws this error is cross-script by elimination. The round-7
 * repairDuplicateDeclarations only works within one script block and
 * only runs when validation names a duplicate — validation never
 * names a cross-script one.
 *
 * THE FIX: services/appRepair.ts repairs the defect at LOAD time
 * (read-only — the stored artifact is never rewritten): it removes
 * the LATER duplicate top-level declaration of the same identifier
 * across the file's classic inline scripts, keeping the first, and
 * only when the pair is actually illegal JavaScript (a lexical
 * let/const/class must be involved — two `function move`s, var+var
 * and var+function are all legal and are left exactly alone).
 * Wired into services/DocumentStore.ts reads of stored HTML-app
 * documents, with the repair reported via getLastStoredAppRepair()
 * and the `nvk-app-repaired` window event.
 *
 * NOTE ON SCOPE (found while tracing the load path, closed in
 * this round): the round-11 chess artifact itself lives in the
 * ArtifactRegistry (localStorage `nvk-artifacts-v1`), NOT in
 * DocumentStore — DocumentStore holds markdown documents. The hook
 * that repairs THAT artifact landed in
 * ArtifactRegistry.loadPersisted() (src/nvk/artifacts/
 * ArtifactRegistry.ts) and is covered by section 10 below; the
 * DocumentStore wiring covers HTML apps saved via File System.
 *
 * Run: npx tsx services/os_round13_stored_chess_test.ts
 */
import vm from 'node:vm';
import { repairStoredAppHtml, findDuplicateTopLevelDeclarations } from './appRepair';
import { documentStore, getLastStoredAppRepair } from './DocumentStore';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const twoScriptApp = (s1: string, s2: string): string =>
  `<!DOCTYPE html>\n<html><head><title>Chess</title></head>\n<body><div id="turnEl">Turn: White</div>\n<script>\n${s1}\n</script>\n<script>\n${s2}\n</script>\n</body></html>`;

const perScriptOk = (html: string): boolean => {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/type\s*=\s*["'](?:module|importmap)["']/i.test(m[0]))
    .map((m) => m[1] ?? '');
  return scripts.every((code) => {
    try {
      new Function(code);
      return true;
    } catch {
      return false;
    }
  });
};

const combinedParses = (html: string): boolean => {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/type\s*=\s*["'](?:module|importmap)["']/i.test(m[0]))
    .map((m) => m[1] ?? '');
  try {
    new Function(scripts.join('\n;\n'));
    return true;
  } catch {
    return false;
  }
};

/** Browser-equivalent: run both scripts in one shared global scope. */
const sharedScopeError = (html: string): string | null => {
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)]
    .filter((m) => !/type\s*=\s*["'](?:module|importmap)["']/i.test(m[0]))
    .map((m) => m[1] ?? '');
  const ctx = vm.createContext({});
  try {
    for (const code of scripts) vm.runInContext(code, ctx);
    return null;
  } catch (e) {
    return String((e as Error)?.message || e);
  }
};

// ------------------------------------------------------- 1 — live repro
console.log('1 — LIVE REPRO (stored round-11 chess shape: function move + const move):');
{
  const broken = twoScriptApp(
    `function move(from, to) { return 'part1-move'; }\nmove([6,4],[4,4]);`,
    `const move = function(from, to) { return 'part2-move'; };\nmove([6,4],[4,4]);`,
  );
  check('each script parses alone with new Function (why validation passed)', perScriptOk(broken));
  check('combined scripts do NOT parse (the cross-script hole)', !combinedParses(broken));
  check(
    'shared-scope eval throws the exact live error',
    sharedScopeError(broken) === "Identifier 'move' has already been declared",
    sharedScopeError(broken) ?? 'no error',
  );
  check('duplicate finder names move', findDuplicateTopLevelDeclarations(broken).join(',') === 'move');
  const { html: fixed, report } = repairStoredAppHtml(broken);
  check('repair reports repaired', report.repaired, JSON.stringify(report));
  check("repair message names 'move'", report.repairs.join(' ') === "repaired duplicate declaration of 'move'", report.repairs.join(', '));
  check('repaired file parses combined', combinedParses(fixed));
  check('repaired file runs in a shared scope', sharedScopeError(fixed) === null, sharedScopeError(fixed) ?? '');
  check('first declaration kept (part-1 move wins)', /function move\(from, to\) \{ return 'part1-move'; \}/.test(fixed));
  check('later duplicate const removed', !/const move/.test(fixed));
  const ctx = vm.createContext({});
  vm.runInContext(
    [...fixed.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1] ?? '').join('\n;\n'),
    ctx,
  );
  check('repaired move() still plays (calls the kept first declaration)', vm.runInContext(`move([6,4],[4,4])`, ctx) === 'part1-move');
}

// ------------------------------------------------------- 2 — const + function
console.log('2 — DUPLICATE move, REVERSED ORDER (const first, function second):');
{
  const broken = twoScriptApp(
    `const move = function(from, to) { return 'part1-move'; };`,
    `function move(from, to) { return 'part2-move'; }`,
  );
  const { html: fixed, report } = repairStoredAppHtml(broken);
  check('repaired', report.repaired, JSON.stringify(report));
  check('first (const) declaration kept', /const move = function\(from, to\) \{ return 'part1-move'; \};/.test(fixed));
  check('later function declaration removed', !/function move\(from, to\) \{ return 'part2-move'; \}/.test(fixed));
  check('repaired file parses combined', combinedParses(fixed));
  check('repaired file runs in a shared scope', sharedScopeError(fixed) === null, sharedScopeError(fixed) ?? '');
}

// ------------------------------------------------------- 3 — const + const
console.log('3 — DUPLICATE move, const + const:');
{
  const broken = twoScriptApp(`const move = 1;`, `const move = 2;`);
  const { html: fixed, report } = repairStoredAppHtml(broken);
  check('repaired', report.repaired, JSON.stringify(report));
  check('first const kept', /const move = 1;/.test(fixed));
  check('later const removed', !/const move = 2;/.test(fixed));
  check('repaired file parses combined', combinedParses(fixed));
}

// ------------------------------------------------------- 4 — clean app
console.log('4 — CLEAN APP PASSES THROUGH BYTE-IDENTICAL:');
{
  const clean = twoScriptApp(
    `function move(from, to) { return true; }\nconst board = [[1]];`,
    `function legalMoves() { return [move]; }\nlet turn = 'w';`,
  );
  const { html, report } = repairStoredAppHtml(clean);
  check('not repaired', !report.repaired, JSON.stringify(report));
  check('reason given', typeof report.reason === 'string' && report.reason.length > 0, report.reason ?? '');
  check('byte-identical', html === clean);
}

// ------------------------------------------------------- 5 — legal repeats
console.log('5 — LEGAL REPEATS ARE NOT DEFECTS (left exactly alone):');
{
  const fnFn = twoScriptApp(`function move() { return 1; }`, `function move() { return 2; }`);
  const r1 = repairStoredAppHtml(fnFn);
  check('function + function untouched', !r1.report.repaired && r1.html === fnFn, JSON.stringify(r1.report));
  const varFn = twoScriptApp(`var move = 1;`, `function move() { return 2; }`);
  const r2 = repairStoredAppHtml(varFn);
  check('var + function untouched', !r2.report.repaired && r2.html === varFn, JSON.stringify(r2.report));
  const varVar = twoScriptApp(`var move = 1;`, `var move = 2;`);
  const r3 = repairStoredAppHtml(varVar);
  check('var + var untouched', !r3.report.repaired && r3.html === varVar, JSON.stringify(r3.report));
}

// ------------------------------------------------------- 6 — unrepairable
console.log('6 — UNREPAIRABLE CASE LEFT UNCHANGED WITH A REASON:');
{
  // Destructuring binds `move` in a way the scanner cannot map
  // exactly — the repair bails rather than guessing.
  const broken = twoScriptApp(`const move = 1;`, `const { move } = { move: 2 };`);
  const { html, report } = repairStoredAppHtml(broken);
  check('not repaired', !report.repaired, JSON.stringify(report));
  check('reason given', typeof report.reason === 'string' && /destructuring/.test(report.reason), report.reason ?? '');
  check('byte-identical', html === broken);
  // A script broken some OTHER way is not a duplicate defect.
  const syntaxBroken = twoScriptApp(`let x = ;`, `const move = 1;`);
  const r2 = repairStoredAppHtml(syntaxBroken);
  check('non-duplicate syntax error untouched', !r2.report.repaired && r2.html === syntaxBroken, JSON.stringify(r2.report));
  check('non-duplicate reason names the real error', /does not parse/.test(r2.report.reason ?? ''), r2.report.reason ?? '');
}

// ------------------------------------------------------- 7 — non-duplicates survive
console.log('7 — REPAIR NEVER DROPS A NON-DUPLICATE DECLARATION:');
{
  const broken = twoScriptApp(
    `function move(from, to) { return true; }\nconst board = [[1]];\nlet turn = 'w';\nfunction legalMoves() { return []; }`,
    `const move = function(from, to) { return false; };\nfunction isCheckmate(color) { return false; }\nconst a = 1, other = 2, b = 3;`,
  );
  const { html: fixed, report } = repairStoredAppHtml(broken);
  check('repaired', report.repaired, JSON.stringify(report));
  for (const name of ['board', 'turn', 'legalMoves', 'isCheckmate', 'a', 'other', 'b']) {
    check(`non-duplicate '${name}' survives`, new RegExp(`\\b${name}\\b`).test(fixed));
  }
  check('repaired file parses combined', combinedParses(fixed));
  check('repaired file runs in a shared scope', sharedScopeError(fixed) === null, sharedScopeError(fixed) ?? '');
  // A duplicate that shares a statement with siblings: only its own
  // declarator goes, the siblings stay a valid statement.
  const shared = twoScriptApp(
    `function move() { return 'part1'; }`,
    `const a = 1, move = 2, b = 3;`,
  );
  const r2 = repairStoredAppHtml(shared);
  check('shared-statement duplicate repaired', r2.report.repaired, JSON.stringify(r2.report));
  check('siblings survive as a valid statement', /const a = 1, b = 3;/.test(r2.html), r2.html);
  check('shared-statement repair parses combined', combinedParses(r2.html));
  check('shared-statement repair runs', sharedScopeError(r2.html) === null, sharedScopeError(r2.html) ?? '');
}

// ------------------------------------------------------- 8 — scoping
console.log('8 — SCOPED DECLARATIONS ARE NOT DUPLICATES:');
{
  // `move` inside a function body is scoped — no global collision.
  const nested = twoScriptApp(
    `const move = 1;`,
    `function outer() { const move = 2; return move; }\nouter();`,
  );
  const r1 = repairStoredAppHtml(nested);
  check('nested const untouched', !r1.report.repaired && r1.html === nested, JSON.stringify(r1.report));
  // A module script has its own scope — its `move` cannot collide
  // with a classic script's `move`.
  const mixed =
    `<!DOCTYPE html>\n<html><head></head><body>\n<script type="module">\nconst move = 1;\n</script>\n<script>\nconst move = 2;\n</script>\n</body></html>`;
  const r2 = repairStoredAppHtml(mixed);
  check('module + classic untouched', !r2.report.repaired && r2.html === mixed, JSON.stringify(r2.report));
  // Same-script duplicate (could never have passed validation, but a
  // hand-saved file can carry one) is repaired too.
  const sameScript =
    `<!DOCTYPE html>\n<html><head></head><body>\n<script>\nconst move = 1;\nfunction move() { return 2; }\n</script>\n</body></html>`;
  const r3 = repairStoredAppHtml(sameScript);
  check('same-script duplicate repaired', r3.report.repaired, JSON.stringify(r3.report));
  check('same-script repair parses', combinedParses(r3.html));
}

// ------------------------------------------------------- 9 — DocumentStore wiring
console.log('9 — DOCUMENTSTORE READ PATH REPAIRS STORED HTML APPS:');
{
  const broken = twoScriptApp(
    `function move(from, to) { return 'part1-move'; }`,
    `const move = function(from, to) { return 'part2-move'; };`,
  );
  const created = await documentStore.createDocument({
    title: 'Stored Chess (round-11)',
    content: broken,
  });
  const readBack = await documentStore.getDocument(created.id);
  check('read back exists', readBack !== undefined);
  check('read back is repaired (duplicate const gone)', readBack !== undefined && !/const move/.test(readBack.content), readBack?.content.slice(0, 200) ?? '');
  check('read back keeps the first declaration', readBack !== undefined && /function move\(from, to\)/.test(readBack.content));
  check('read back parses combined', readBack !== undefined && combinedParses(readBack.content));
  const notice = getLastStoredAppRepair();
  check(
    'repair reported honestly',
    notice !== null && notice.documentId === created.id && notice.repairs.join(' ') === "repaired duplicate declaration of 'move'",
    JSON.stringify(notice),
  );
  // The STORED document is never rewritten — a fresh read repairs
  // the same stored bytes again, it does not accumulate edits.
  const readAgain = await documentStore.getDocument(created.id);
  check('second read repairs identically', readAgain !== undefined && readAgain.content === readBack?.content);
  // A markdown document is untouched, and a clean HTML app is
  // byte-identical on read.
  const md = await documentStore.createDocument({ title: 'Notes', content: '# Hello\n\nSome text.' });
  const mdBack = await documentStore.getDocument(md.id);
  check('markdown document untouched', mdBack !== undefined && mdBack.content === '# Hello\n\nSome text.');
  const clean = await documentStore.createDocument({
    title: 'Clean App',
    content: twoScriptApp(`function move() { return 1; }`, `let turn = 'w';`),
  });
  const cleanBack = await documentStore.getDocument(clean.id);
  check(
    'clean HTML app byte-identical on read',
    cleanBack !== undefined && cleanBack.content === twoScriptApp(`function move() { return 1; }`, `let turn = 'w';`),
  );
}

// ------------------------------------------------------- 10 — ArtifactRegistry wiring
console.log('10 — ARTIFACTREGISTRY LOAD REPAIRS THE STORED CHESS ARTIFACT:');
{
  // The round-11 chess artifact itself lives here (localStorage
  // `nvk-artifacts-v1`), not in DocumentStore — the hook landed in
  // ArtifactRegistry.loadPersisted(). Stub localStorage before the
  // dynamic import so the registry loads from it.
  const stored = JSON.stringify([
    { id: 'chess-11', type: 'app', title: 'Chess', createdAt: '2026-12-09T00:00:00.000Z', taskId: 't1', status: 'COMPLETED', content: twoScriptApp(`function move(from, to) { return 'part1-move'; }`, `const move = function(from, to) { return 'part2-move'; };`) },
    { id: 'clean-1', type: 'app', title: 'Clean', createdAt: '2026-12-09T00:01:00.000Z', taskId: 't2', status: 'COMPLETED', content: twoScriptApp(`function play() { return 1; }`, `let turn = 'w';`) },
  ]);
  const store = new Map<string, string>([['nvk-artifacts-v1', stored]]);
  (globalThis as any).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  const { ArtifactRegistry, getLastArtifactRepair } = await import('../src/nvk/artifacts/ArtifactRegistry');
  const registry = new ArtifactRegistry();
  const chess = registry.getArtifact('chess-11');
  check('registry chess artifact loads', chess !== undefined);
  check('registry repairs duplicate const on load', chess !== undefined && !/const move/.test(chess.content ?? ''));
  check('registry repaired app parses combined', chess !== undefined && combinedParses(chess.content ?? ''));
  const notice = getLastArtifactRepair();
  check(
    'registry repair reported honestly',
    notice !== null && notice.artifactId === 'chess-11' && notice.repairs.join(' ') === "repaired duplicate declaration of 'move'",
    JSON.stringify(notice),
  );
  const clean = registry.getArtifact('clean-1');
  check('registry clean artifact byte-identical', clean !== undefined && clean.content === twoScriptApp(`function play() { return 1; }`, `let turn = 'w';`));
  check('registry stored bytes untouched until persist', (store.get('nvk-artifacts-v1') ?? '').includes('const move'));
  delete (globalThis as any).localStorage;
}

if (failures > 0) {
  console.error(`\nROUND-13 STORED-CHESS TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-13 STORED-CHESS TEST: all checks passed');
}

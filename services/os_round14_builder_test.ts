/**
 * NVK OS round-14 builder test (Dec 9, 2026 — live round-13 test).
 *
 * LIVE FAILURES, all generation:
 *  (1) fresh chess ("3D holographic chess game where I can play the AI
 *      in a game of chess") returns APP_GENERATION_FAILED — the split
 *      output passed static validation but threw at load:
 *      "pieceMeshes.forEach is not a function" (part 1 built
 *      pieceMeshes as an OBJECT keyed by 'r,c', part 2 treated it as
 *      an array) — and the smoke failure never got the part-2 repair
 *      pass, because assembleAndCheck ran only static validation.
 *  (2) Aether Drift failed validation after 3 attempts — duplicate
 *      'lives' declaration.
 *  (3) stored chess still crashes on duplicate 'move' despite its
 *      "Validated: parses, complete" label.
 *
 * ROOT CAUSES (proven with /tmp/r14_repro.mts, 6 failing checks):
 *  Defect 1 — declaredInPart1 captured only the FIRST name of a
 *  multi-declarator statement (`let score = 0, lives = 3, level = 1;`
 *  yielded only `score`), so part 2's "do NOT re-declare" list omitted
 *  `lives`/`level` and part 2 re-declared them.
 *  Defect 2 — repairDuplicateDeclarations used the same blind regex:
 *  a duplicate as a LATER declarator was invisible, the repair
 *  no-opped, and validation failed on all 3 attempts. It was also
 *  scope-blind (a function-scoped `let lives` counted as a duplicate)
 *  and renamed property accesses (`obj.lives`).
 *  Defect 3 — the stub smoke check in appPreview.ts caught a
 *  cross-script duplicate, then ran each script separately and
 *  returned ok — excusing the exact defect that kills the app in a
 *  real browser.
 *  Defect 4 — the ArtifactRegistry load repair only ran at
 *  construction: an artifact built and previewed in the SAME session
 *  (createArtifact stores unrepaired bytes) never got repaired.
 *
 * THE FIXES:
 *  - declaredInPart1 / repairDuplicateDeclarations rebuilt on
 *    findLaterDuplicateNameSpans (appRepair.ts): scope-grouped
 *    (classic scripts = one shared scope, each module = its own),
 *    multi-declarator aware, string/comment-aware rename that skips
 *    `.name` property accesses and never renames a name that is
 *    already taken (unique-name guard).
 *  - smokeCheckInlineScripts fails a cross-script duplicate with the
 *    name attached instead of excusing it.
 *  - assembleAndCheck (trySplitGenerate) runs the smoke check when
 *    static validation is clean, so a runtime failure gets the
 *    part-2 repair pass with the error named.
 *  - buildChessPart2Prompt pins the pieceMeshes shape: an OBJECT
 *    keyed by 'r,c', never .forEach/.map/.push/.length.
 *  - ArtifactRegistry.getArtifact/getAllArtifacts repair the copy
 *    they return (stored bytes never rewritten — persist() writes
 *    the raw map values).
 *
 * Run: npx tsx services/os_round14_builder_test.ts
 */
import { declaredInPart1, repairDuplicateDeclarations } from './appBuilder';
import { repairStoredAppHtml, findLaterDuplicateNameSpans } from './appRepair';
import { smokeCheckAppHtml } from './appPreview';
import { ArtifactRegistry, getLastArtifactRepair } from '../src/nvk/artifacts/ArtifactRegistry';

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
  `<!DOCTYPE html>\n<html><head><title>App</title></head>\n<body><div id="app"></div>\n<script>\n${s1}\n</script>\n<script>\n${s2}\n</script>\n</body></html>`;

const moduleApp = (s1: string, s2: string): string =>
  `<!DOCTYPE html>\n<html><head><title>App</title></head>\n<body><div id="app"></div>\n<script type="module">\n${s1}\n</script>\n<script type="module">\n${s2}\n</script>\n</body></html>`;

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

// ---------------------------------------------------------------- 1
console.log('1 — declaredInPart1 captures every declarator:');
{
  const part1 = `<script>\nlet score = 0, lives = 3, level = 1;\nconst board = [];\nlet speed = 2, lives2 = 1;\n</script>`;
  const { names } = declaredInPart1(part1);
  for (const n of ['score', 'lives', 'level', 'board', 'speed', 'lives2']) {
    check(`'${n}' is in the declared list`, names.includes(n), names.join(','));
  }
}

// ---------------------------------------------------------------- 2
console.log('2 — repair renames a duplicate that is a LATER declarator:');
{
  // Aether Drift shape: part 1 declares `let score = 0, lives = 3,
  // level = 1;` and part 2 repeats `let lives = 3, level = 1;`.
  const broken = twoScriptApp(
    `let score = 0, lives = 3, level = 1;`,
    `let lives = 3, level = 1;\nconsole.log(lives, level);`,
  );
  check('broken file does not parse combined', !combinedParses(broken));
  const fixed = repairDuplicateDeclarations(broken);
  check('repair changed the file', fixed !== broken);
  check('repaired file parses combined', combinedParses(fixed));
  check('first declaration kept', /let score = 0, lives = 3, level = 1;/.test(fixed));
  check('later duplicate renamed', /let livesPart2 = 3, levelPart2 = 1;/.test(fixed));
  check('later uses renamed to match', /console\.log\(livesPart2, levelPart2\)/.test(fixed));
}
{
  // Same shape inside ONE script: duplicate as the second declarator
  // of its own statement.
  const broken = twoScriptApp(
    `let score = 0, lives = 3;`,
    `let x = 1, lives = 3;\nconsole.log(lives);`,
  );
  const fixed = repairDuplicateDeclarations(broken);
  check('second-declarator duplicate in part 2 is repaired', combinedParses(fixed) && /livesPart2/.test(fixed));
}

// ---------------------------------------------------------------- 3
console.log('3 — scope-aware repair: nested scope and properties untouched:');
{
  const broken = twoScriptApp(
    `let lives = 3;\nconst ship = { lives: 9 };\nfunction reset() { let lives = 0; return lives; }`,
    `let lives = 3;\nconsole.log(ship.lives, lives);`,
  );
  const fixed = repairDuplicateDeclarations(broken);
  check('repaired file parses combined', combinedParses(fixed));
  check('function-scoped let lives untouched', /function reset\(\) \{ let lives = 0; return lives; \}/.test(fixed));
  check('property access ship.lives untouched', /ship\.lives/.test(fixed) && !/ship\.livesPart2/.test(fixed));
  check('later top-level uses renamed', /console\.log\(ship\.lives, livesPart2\)/.test(fixed));
}
{
  // A module script is its own scope group: the same name in a
  // classic script and in a module script is NOT a duplicate.
  const app = `<!DOCTYPE html>\n<html><head></head><body>\n<script>\nlet lives = 3;\n</script>\n<script type="module">\nlet lives = 3;\nconsole.log(lives);\n</script>\n</body></html>`;
  const { dupes } = findLaterDuplicateNameSpans(app);
  check('classic + module same name is not a duplicate', dupes.length === 0, `found ${dupes.length}`);
  check('repair leaves cross-group names alone', repairDuplicateDeclarations(app) === app);
}

// ---------------------------------------------------------------- 4
console.log('4 — stub smoke check fails a cross-script duplicate:');
{
  // Two `function move`s would be LEGAL (later wins) — the defect
  // is a lexical duplicate, so the fixture uses `let`.
  const broken = twoScriptApp(`let move = 1;`, `let move = 2;`);
  const smoke = await smokeCheckAppHtml(broken);
  check('smoke check FAILS the file that throws in a real browser', !smoke.ok);
  check('smoke error names the duplicate', /already been declared/.test(smoke.errors.join(' ')), smoke.errors.join(' '));
  const good = twoScriptApp(`function move() { return 1; }`, `console.log(move());`);
  check('clean app still passes the smoke check', (await smokeCheckAppHtml(good)).ok);
}

// ---------------------------------------------------------------- 5
console.log('5 — stored repair: module-internal duplicate + destructuring case:');
{
  // The duplicate must sit INSIDE one module script: two module
  // scripts are separate scopes, so the same name in each is legal.
  const broken = `<!DOCTYPE html>\n<html><head><title>App</title></head>\n<body><div id="app"></div>\n<script type="module">\nlet move = 1;\nlet move = 2;\nconsole.log(move);\n</script>\n</body></html>`;
  const { html, report } = repairStoredAppHtml(broken);
  check('module-internal duplicate is repaired', report.repaired && !/let move = 2/.test(html) && /let move = 1/.test(html), report.repairs.join(';') || report.reason || '');
  const perScriptOk = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].every((m) => {
    try {
      new Function(m[1] ?? '');
      return true;
    } catch {
      return false;
    }
  });
  check('repaired module scripts each parse alone', perScriptOk);
}
{
  // Unrelated destructuring in another script must not block the
  // repair of a real duplicate elsewhere.
  const broken = twoScriptApp(
    `const { a } = { a: 1 };\nlet lives = 3;`,
    `let lives = 3;\nconsole.log(lives);`,
  );
  const { html, report } = repairStoredAppHtml(broken);
  check('duplicate repaired despite unrelated destructuring', report.repaired && combinedParses(html), report.reason ?? report.repairs.join(';'));
}
{
  // A duplicate the repair genuinely cannot map (the destructuring
  // itself re-declares the name) is left unchanged WITH a reason.
  const broken = twoScriptApp(`const move = 1;`, `const { move } = { move: 2 };`);
  const { html, report } = repairStoredAppHtml(broken);
  check('unmappable case left unchanged', !report.repaired && html === broken);
  check('unmappable case gives a destructuring reason', /destructuring/.test(report.reason ?? ''), report.reason ?? '');
}

// ---------------------------------------------------------------- 6
console.log('6 — registry read-path repair (same-session hole):');
{
  // localStorage is not available under tsx/Node — stub it.
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  } as Storage;
  // Two `function move`s would be LEGAL (later wins) — the stored
  // chess defect is a lexical duplicate, so the fixture uses `let`.
  const broken = twoScriptApp(`let move = 1;`, `let move = 2;`);
  const registry = new ArtifactRegistry();
  registry.createArtifact({
    id: 'chess',
    title: 'Chess',
    type: 'app',
    content: broken,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  // No reload happened — the read itself must repair the copy.
  const read = registry.getArtifact('chess');
  check('getArtifact returns a repaired copy without a reload', !!read && combinedParses(read.content));
  check('repair was reported', getLastArtifactRepair()?.artifactId === 'chess');
  const stored = store.get('nvk-artifacts-v1') ?? '';
  check('stored bytes untouched (repair is read-only)', stored.includes('let move = 2;'), stored.slice(0, 120));
  const all = registry.getAllArtifacts();
  check('getAllArtifacts repairs its copies too', all.length === 1 && combinedParses(all[0]!.content));
}

console.log(`\nROUND-14 BUILDER TEST: ${failures === 0 ? 'all checks passed' : `${failures} failure(s)`}`);
if (failures > 0) process.exit(1);

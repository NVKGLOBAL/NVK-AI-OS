/**
 * NVK OS round-12 chess test (Dec 9, 2026 — live round-11 test).
 *
 * The round-11 live test (real device browser, 640px, Dec 9
 * 09:51–10:20 PT) failed chess generation 3/3 with:
 *   "JavaScript syntax error: Unexpected token ';'"
 *   "no stalemate handling" / "no checkmate handling"
 * and the repair retry's attempt 1 failed identically.
 *
 * ROOT CAUSE (found by reading the prompts + validator, not
 * guessing):
 *  1. Part 2 was over-specified for its budget. The old prompt
 *     demanded the FULL rules (legal moves, check, checkmate,
 *     stalemate, castling, en passant, promotion) + minimax depth 2
 *     + mesh updates + HUD + banner + hook in "under 90 lines" /
 *     2048 tokens. A real chess engine does not fit that budget, so
 *     the model dropped the hardest part — the endgame logic — on
 *     EVERY attempt, and the repair retry re-issued the same
 *     impossible budget and failed identically. The missing
 *     stalemate/checkmate was deterministic, not flaky.
 *  2. Part 1 was over-specified too (scene + 32 pieces + raycast +
 *     loop in ≤100 lines) and had NO syntax gate and NO
 *     continuation path: a part-1 syntax error could only be
 *     "fixed" by the compact retry (same content, 70 lines), and
 *     the repair pass only regenerates part 2, so a part-1 syntax
 *     error was unfixable inside the attempt.
 *  3. The syntax error was unactionable: `new Function` reports
 *     "Unexpected token ';'" with no line or column, and the repair
 *     note quoted it verbatim — the model could not find the broken
 *     statement.
 *  4. The validator's stalemate/checkmate checks were word matches:
 *     a comment mentioning the words passed. (The structural check
 *     is validateChessEndgame below. It is NOT a hard gate in the
 *     pipeline yet: the round-5/6 mock fixtures pass
 *     validateChessApp on word mentions alone, and buildApp's mocked
 *     tests route through them — wiring it in now would fail those
 *     tests. The follow-up is to upgrade those fixtures to define
 *     the named functions, then pass it as the split's extraCheck.)
 *
 * THE FIX (services/appBuilder.ts only):
 *  - Part 1 shrunk to a minimal valid skeleton: ONE compact START
 *    position array + ONE placement loop + ONE pieceMesh helper,
 *    the `board` name reserved for part 2, explicit syntax
 *    constraints (every statement complete, every assignment with a
 *    value), 80 lines / 60 compact.
 *  - Part 2 given a compact engine contract that fits: ONE 8x8
 *    single-character board from START, offset tables, and the
 *    endgame as NAMED functions with exact semantics
 *    (legalMovesFrom / inCheck / legalMoves / isCheckmate /
 *    isStalemate / aiMove / move), called after every move.
 *    110 lines; the budget cut comes from the AI and the CSS, never
 *    from the endgame or the hook.
 *  - Syntax errors now carry the offending line
 *    (checkScriptSyntax + locateSyntaxError), and that line travels
 *    into the repair prompt.
 *  - Part 1 is syntax-checked on its own (validatePart1Script)
 *    BEFORE any part-2 call is spent on it, and the compact retry
 *    is told exactly why the full part 1 failed.
 *  - Repair rounds stay at ONE per split: the round-10 test pins
 *    exactly 5 calls for an always-invalid chess pipeline attempt,
 *    and the defect was the budget, not the round count.
 *
 * Generation itself is never templated (NvK's rule): the fixtures
 * below stand in for MODEL OUTPUT, and the minimal skeleton is the
 * shape the new prompts demand — a real generated game is proven
 * by the live browser test, not by these fixtures.
 *
 * Run: npx tsx services/os_round12_chess_test.ts
 */
import {
  validateAppHtml,
  validateChessApp,
  validateChessEndgame,
  checkScriptSyntax,
  locateSyntaxError,
  validatePart1Script,
  buildChessPart1Prompt,
  buildChessPart2Prompt,
  buildPart2RepairNote,
  trySplitGenerate,
  assembleSplitParts,
  SPLIT_MARKER,
} from './appBuilder';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// ------------------------------------------------------- fixtures
// A minimal valid chess skeleton in the shape the round-12 prompts
// demand: part 1 = scene + board + pieces + loop (START array, one
// placement loop, pieceMesh helper, animate before the marker);
// part 2 = the compact rules engine (board from START, named
// endgame functions, hook wired to the real rules). The click
// handler plays e2-e4 ([6,4] -> [4,4]). Static contract only —
// real play is the live browser test's job.
const SKELETON_PART1 =
  `<!DOCTYPE html>
<html><head><title>Chess</title><style>body{margin:0;background:#000;color:#fff}</style></head>
<body>
<div id="turnEl">Turn: White</div><div id="movesEl"></div><div id="statusEl">Ready</div><button id="newGameBtn">New Game</button>
<script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
let scene = new THREE.Scene();
let camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.set(0, 8, 10);
let renderer = new THREE.WebGLRenderer();
renderer.setSize(320, 240);
document.body.appendChild(renderer.domElement);
let controls = new OrbitControls(camera, renderer.domElement);
let boardGroup = new THREE.Group();
scene.add(boardGroup);
for (let r = 0; r < 8; r++) {
  for (let c = 0; c < 8; c++) {
    let t = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshBasicMaterial({ color: (r + c) % 2 ? 0x00ff88 : 0x111111 }));
    t.position.set(c - 3.5, 0, r - 3.5);
    boardGroup.add(t);
  }
}
let START = ["rnbqkbnr","pppppppp","........","........","........","........","PPPPPPPP","RNBQKBNR"];
let pieceMeshes = {};
let turn = "w";
let selected = null;
function pieceMesh(ch) {
  let g = new THREE.Group();
  let m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.6), new THREE.MeshBasicMaterial({ color: ch === ch.toUpperCase() ? 0xffffff : 0x222222 }));
  g.add(m);
  return g;
}
for (let r = 0; r < 8; r++) {
  for (let c = 0; c < 8; c++) {
    let ch = START[r][c];
    if (ch !== ".") {
      let m = pieceMesh(ch);
      m.position.set(c - 3.5, 0.5, r - 3.5);
      scene.add(m);
      pieceMeshes[r + "," + c] = m;
    }
  }
}
let raycaster = new THREE.Raycaster();
renderer.domElement.addEventListener("click", function () { legalMovesFrom(6, 4); move([6, 4], [4, 4]); });
function animate() { requestAnimationFrame(animate); renderer.render(scene, camera); }
animate();
${SPLIT_MARKER}`;

const SKELETON_PART2 =
  `let board = START.map(function (row) { return row.split(""); });
let epSquare = null;
function inCheck(color) { return false; }
function legalMovesFrom(r, c) { return []; }
function legalMoves(color) { return []; }
function isCheckmate(color) { return inCheck(color) && legalMoves(color).length === 0; }
function isStalemate(color) { return !inCheck(color) && legalMoves(color).length === 0; }
function minimax(depth) { return 0; }
function aiMove() { minimax(2); return; }
function move(from, to) {
  if (isCheckmate("b")) { return false; }
  if (isStalemate("b")) { return false; }
  return true;
}
function status() { return turn === "w" ? "White to move" : "Black to move"; }
window.NVKChess = { move: move, legalMoves: function () { return legalMoves(turn); }, status: status, board: function () { return board; }, turn: function () { return turn; } };
</script>
</body>
</html>`;

// The exact live failure #1: a stray ';' — an assignment with no
// value, the shape a squeezed model emits at a split boundary.
const BAD_SYNTAX_PART1 = SKELETON_PART1.replace('let turn = "w";', 'let turn = ;');

// Endgame as prose only: the words in a comment, no functions.
// The old word-match validator passes this; the structural check
// must not.
const COMMENT_ONLY_PART2 =
  `// checkmate stalemate handled here
let board = START.map(function (row) { return row.split(""); });
function minimax(depth) { return 0; }
function aiMove() { minimax(2); return; }
function move(from, to) { return true; }
function status() { return turn === "w" ? "White to move" : "Black to move"; }
window.NVKChess = { move: move, legalMoves: function () { return []; }, status: status, board: function () { return board; }, turn: function () { return turn; } };
</script>
</body>
</html>`;

// The exact live failure #2 shape: no endgame handling at all —
// not even the words.
const NO_WORDS_PART2 = COMMENT_ONLY_PART2.replace('// checkmate stalemate handled here\n', '');

// Endgame functions defined but never called (a stub by another name).
const NOCALL_PART2 = SKELETON_PART2.replace('isCheckmate("b")', 'false').replace('isStalemate("b")', 'false');

// Half the endgame: checkmate handled, stalemate dropped.
const NO_STALEMATE_PART2 = SKELETON_PART2.replace(
  'function isStalemate(color) { return !inCheck(color) && legalMoves(color).length === 0; }\n',
  '',
).replace('isStalemate("b")', 'false');

const assembledSkeleton = assembleSplitParts(SKELETON_PART1, SKELETON_PART2);
const assembledCommentOnly = assembleSplitParts(SKELETON_PART1, COMMENT_ONLY_PART2);
const assembledNoWords = assembleSplitParts(SKELETON_PART1, NO_WORDS_PART2);
const assembledNoCall = assembleSplitParts(SKELETON_PART1, NOCALL_PART2);
const assembledNoStalemate = assembleSplitParts(SKELETON_PART1, NO_STALEMATE_PART2);

// ------------------------------------------------------- 1 — syntax error with line context
console.log('1 — SYNTAX ERROR WITH LINE CONTEXT (live "Unexpected token \';\'"):');
check('syntax error names the offending line and shows it',
  !validateAppHtml(assembleSplitParts(BAD_SYNTAX_PART1, SKELETON_PART2) ?? '').ok &&
    validateAppHtml(assembleSplitParts(BAD_SYNTAX_PART1, SKELETON_PART2) ?? '').errors.some(
      (e) => /line \d+: "let turn = ;"/.test(e),
    ),
  validateAppHtml(assembleSplitParts(BAD_SYNTAX_PART1, SKELETON_PART2) ?? '').errors.join('; '));
check('locateSyntaxError finds the exact line of a stray-semicolon assignment',
  (() => {
    const loc = locateSyntaxError('let a = 1;\nlet turn = ;\nlet c = 3;');
    return loc !== null && loc.line === 2 && loc.text === 'let turn = ;';
  })());
check('checkScriptSyntax reports the line for a stray semicolon',
  (() => {
    const s = checkScriptSyntax('let x = ;');
    return !s.ok && /line 1: "let x = ;"/.test(s.error ?? '');
  })());
check('locateSyntaxError does not false-positive on valid code',
  locateSyntaxError('let a = 1;\nlet b = a + 1;\nfoo(a, b);') === null);
check('locateSyntaxError does not false-positive on "= ;" inside a string',
  locateSyntaxError('let s = "a = ;";\nlet x = 1;') === null);
check('the repair note carries the line context through to the model',
  buildPart2RepairNote(['JavaScript syntax error: Unexpected token \';\' (line 3: "let turn = ;")']).includes('line 3: "let turn = ;"'));

// ------------------------------------------------------- 2 — endgame structure
console.log('2 — ENDGAME STRUCTURE (live "no stalemate/checkmate handling"):');
check('validator rejects the live shape: no endgame handling at all',
  assembledNoWords !== null && !validateChessApp(assembledNoWords).ok &&
    validateChessApp(assembledNoWords).errors.some((e) => e.includes('no checkmate handling')) &&
    validateChessApp(assembledNoWords).errors.some((e) => e.includes('no stalemate handling')),
  assembledNoWords === null ? 'null' : validateChessApp(assembledNoWords).errors.join('; '));
check('structural check rejects a comment-only endgame mention (the word-match hole)',
  assembledCommentOnly !== null && !validateChessEndgame(assembledCommentOnly).ok &&
    validateChessEndgame(assembledCommentOnly).errors.some((e) => e.includes('no checkmate handling')) &&
    validateChessEndgame(assembledCommentOnly).errors.some((e) => e.includes('no stalemate handling')),
  assembledCommentOnly === null ? 'null' : validateChessEndgame(assembledCommentOnly).errors.join('; '));
check('word-match validator still passes that comment-only shape (baseline — see header)',
  assembledCommentOnly !== null && validateChessApp(assembledCommentOnly).ok);
check('structural check rejects endgame functions defined but never called',
  assembledNoCall !== null && !validateChessEndgame(assembledNoCall).ok &&
    validateChessEndgame(assembledNoCall).errors.some((e) => e.includes('defined but never called')),
  assembledNoCall === null ? 'null' : validateChessEndgame(assembledNoCall).errors.join('; '));
check('structural check rejects half an endgame (checkmate only, no stalemate)',
  assembledNoStalemate !== null && !validateChessEndgame(assembledNoStalemate).ok &&
    validateChessEndgame(assembledNoStalemate).errors.length === 1 &&
    validateChessEndgame(assembledNoStalemate).errors[0].includes('no stalemate handling'),
  assembledNoStalemate === null ? 'null' : validateChessEndgame(assembledNoStalemate).errors.join('; '));
check('minimal valid skeleton passes the structural endgame check',
  assembledSkeleton !== null && validateChessEndgame(assembledSkeleton).ok,
  assembledSkeleton === null ? 'null' : validateChessEndgame(assembledSkeleton).errors.join('; '));

// ------------------------------------------------------- 3 — part-1 contract
console.log('3 — PART-1 CONTRACT (minimal valid skeleton):');
check('part-1 prompt demands the render loop start in part 1',
  buildChessPart1Prompt('make a chess game').includes('START the animation loop in part 1'));
check('part-1 prompt demands the compact START array + one placement loop',
  buildChessPart1Prompt('make a chess game').includes('let START = ["rnbqkbnr"') &&
    buildChessPart1Prompt('make a chess game').includes('pieceMesh(ch)'));
check('part-1 prompt reserves the name `board` for part 2 (round-7 collision)',
  buildChessPart1Prompt('make a chess game').includes('Never use the name `board`') &&
    buildChessPart1Prompt('make a chess game').includes('boardGroup'));
check('part-1 prompt demands complete statements, never an unfinished assignment',
  buildChessPart1Prompt('make a chess game').includes('never write `let x = ;`'));
check('part-1 prompt shrinks the skeleton (80 lines, 60 compact)',
  buildChessPart1Prompt('make a chess game').includes('under 80 lines') &&
    buildChessPart1Prompt('make a chess game', true).includes('under 60 lines'));
check('part-1 prompt threads a previous part-1 failure into the compact retry',
  buildChessPart1Prompt('make a chess game', true, ['part 1 has a JavaScript syntax error']).includes('REPAIR') &&
    buildChessPart1Prompt('make a chess game', true, ['part 1 has a JavaScript syntax error']).includes('part 1 has a JavaScript syntax error'));
check('part-2 prompt demands the named endgame functions + compact engine',
  buildChessPart2Prompt('make a chess game', 'tail').includes('isCheckmate(color)') &&
    buildChessPart2Prompt('make a chess game', 'tail').includes('isStalemate(color)') &&
    buildChessPart2Prompt('make a chess game', 'tail').includes('legalMovesFrom(r,c)') &&
    buildChessPart2Prompt('make a chess game', 'tail').includes('inCheck(color)') &&
    buildChessPart2Prompt('make a chess game', 'tail').includes('minimax') &&
    buildChessPart2Prompt('make a chess game', 'tail').includes('under 110 lines'));
check('part-2 prompt demands the loop keep running and the hook play for real',
  buildChessPart2Prompt('make a chess game', 'tail').includes('animation loop MUST be running') &&
    buildChessPart2Prompt('make a chess game', 'tail').includes('must actually play'));

// ------------------------------------------------------- 4 — part-1 gate
console.log('4 — PART-1 GATE (syntax-checked before any part-2 call):');
check('a valid part 1 passes its own syntax check',
  validatePart1Script(SKELETON_PART1).ok, validatePart1Script(SKELETON_PART1).errors.join('; '));
check('a part 1 with a stray semicolon fails with the line named',
  !validatePart1Script(BAD_SYNTAX_PART1).ok &&
    validatePart1Script(BAD_SYNTAX_PART1).errors.some((e) => /line \d+: "let turn = ;"/.test(e)),
  validatePart1Script(BAD_SYNTAX_PART1).errors.join('; '));
check('a part 1 with no script fails the gate',
  !validatePart1Script('<!DOCTYPE html><html><body>no script here\n' + SPLIT_MARKER).ok);

// ------------------------------------------------------- 5 — minimal skeleton validates
console.log('5 — MINIMAL SKELETON (the shape the new prompts demand):');
check('skeleton parts assemble into one file with no marker left',
  assembledSkeleton !== null && assembledSkeleton.includes('</html>') && !assembledSkeleton.includes(SPLIT_MARKER));
check('minimal valid skeleton passes HTML validation',
  assembledSkeleton !== null && validateAppHtml(assembledSkeleton).ok,
  assembledSkeleton === null ? 'null' : validateAppHtml(assembledSkeleton).errors.join('; '));
check('minimal valid skeleton passes chess validation',
  assembledSkeleton !== null && validateChessApp(assembledSkeleton).ok,
  assembledSkeleton === null ? 'null' : validateChessApp(assembledSkeleton).errors.join('; '));

// ------------------------------------------------------- 6 — split pipeline (mocked fetch)
console.log('6 — SPLIT PIPELINE (mocked fetch, no network):');
type MockResponse = { ok: boolean; status: number; json: () => Promise<unknown> };
function mockResponse(status: number, body: unknown): MockResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
function queueFetch(texts: string[]) {
  let i = 0;
  const seen: string[] = [];
  const fn = (async (_url: string, init?: RequestInit) => {
    seen.push(String((JSON.parse(String(init?.body || '{}')) as { messages?: { content: string }[] }).messages?.[0]?.content ?? ''));
    const text = texts[Math.min(i, texts.length - 1)];
    i++;
    return mockResponse(200, { text, tier: 'mock', model: 'mock' });
  }) as unknown as (input: string, init?: RequestInit) => Promise<Response>;
  return { fn, seen, calls: () => i };
}
{
  // A broken part 1 must fail fast: no part-2 call spent on it, and
  // the compact retry is told the exact syntax error + line.
  const q = queueFetch([BAD_SYNTAX_PART1, SKELETON_PART1, SKELETON_PART2]);
  const split = await trySplitGenerate('make a chess game', q.fn as never, 10000, { part1: buildChessPart1Prompt, part2: buildChessPart2Prompt }, undefined, validateChessApp);
  check('part-1 syntax error fails fast and the compact retry rescues the split',
    split.ok === true && 'html' in split, split.ok ? '' : (split as { error: string }).error);
  check('no part-2 call was spent on the broken part 1 (3 calls: p1-bad, p1-good, p2-good)',
    q.calls() === 3, `${q.calls()} calls`);
  check('the compact part-1 prompt names the syntax error with its line',
    q.seen[1].includes('REPAIR') && /line \d+/.test(q.seen[1]) && q.seen[1].includes('let turn = ;'),
    q.seen[1].slice(0, 300));
  check('the rescued split passes the structural endgame check',
    split.ok === true && validateChessEndgame((split as { html: string }).html).ok);
}
{
  // A part 2 with no endgame handling gets the repair pass, and the
  // repair prompt demands the named functions (not just the words).
  const q = queueFetch([SKELETON_PART1, NO_WORDS_PART2, SKELETON_PART2]);
  const split = await trySplitGenerate('make a chess game', q.fn as never, 10000, { part1: buildChessPart1Prompt, part2: buildChessPart2Prompt }, undefined, validateChessApp);
  check('repair retry regenerates part 2 when the endgame handling is missing',
    split.ok === true && 'html' in split, split.ok ? '' : (split as { error: string }).error);
  check('the repair prompt names the missing checkmate handling',
    q.seen[2].includes('REPAIR') && q.seen[2].toLowerCase().includes('checkmate'),
    q.seen[2].slice(0, 300));
  check('the repaired part-2 prompt demands the named endgame functions',
    q.seen[2].includes('isCheckmate') && q.seen[2].includes('isStalemate'),
    q.seen[2].slice(0, 300));
  check('the repaired chess app passes the structural endgame check',
    split.ok === true && validateChessEndgame((split as { html: string }).html).ok);
}

if (failures > 0) {
  console.error(`\nROUND-12 CHESS TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-12 CHESS TEST: all checks passed');
}

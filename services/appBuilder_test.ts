/**
 * NVK OS app builder test (Dec 8, 2026 builder upgrade).
 *
 * Pure-module test — no server, no model, no network (fetch is mocked).
 * Verifies the builder contracts:
 *  (1) templates are the OFFLINE FALLBACK only (cloud off): a todo
 *      tracker that saves/filters, a calculator that computes, a
 *      pomodoro timer that counts down and switches modes. The chess
 *      template was REMOVED in round 5 (NvK, Dec 8 17:00 PT — "Chess
 *      is not supposed to be a pre-made game, it is supposed to prove
 *      it can make it") — a chess prompt must GENERATE, never serve
 *      canned code, and cloud-on requests never serve any template;
 *  (2) games split first through the gateway (chess + arcade) with
 *      game-aware prompts and game validation. Round 8: a failed
 *      game split ends the pipeline attempt — it does NOT fall through
 *      to the single attempt (a single call cannot fit a full game),
 *      and buildApp retries the split;
 *  (3) novel prompts go through the CODEXA gateway with strict
 *      validation, one repair retry, and honest failure — never a
 *      placeholder, never a fake success;
 *  (4) the GitHub deploy path builds the exact API calls and executes
 *      them against a mocked fetch — no token means no deploy, a bad
 *      token means a clear 401 error, an existing repo is updated
 *      rather than failing.
 *
 * Run: npx tsx services/appBuilder_test.ts
 * (also wired into `npm test`.)
 */
import { JSDOM } from 'jsdom';
import { detectTemplate, TODO_HTML, CALCULATOR_HTML, POMODORO_HTML } from './appTemplates';
import {
  buildApp,
  validateAppHtml,
  extractHtml,
  readCloudEnabled,
  isChessRequest,
  isGameRequest,
  validateChessApp,
  validateGameApp,
  buildChessPart1Prompt,
  buildChessPart2Prompt,
  buildGamePart1Prompt,
  buildGamePart2Prompt,
  trySplitGenerate,
  repairAppHtml,
  escapeLiteralScriptCloses,
  GATEWAY_MAX_TOKENS,
  SPLIT_GATEWAY_MAX_TOKENS,
  BUILD_GATEWAY_TIMEOUT_MS,
  SPLIT_MARKER,
} from './appBuilder';
import { buildDeployPlan, deployApp, repoNameFor } from './appDeploy';
import { intentEngine } from '../src/nvk/intent/IntentEngine';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const GOOD_APP = `<!DOCTYPE html><html><head><title>T</title></head><body><h1>Hi</h1><script>var x = 1 + 1; document.title = String(x);</script></body></html>`;
const BROKEN_JS_APP = `<!DOCTYPE html><html><head><title>T</title></head><body><script>var x = ;</script></body></html>`;
const TRUNCATED_APP = `<!DOCTYPE html><html><head><title>T</title></head><body><script>var x = 1;</script>`;

type MockResponse = {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
  text?: () => Promise<string>;
};

function mockResponse(status: number, body: unknown): MockResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

function mockFetch(queue: MockResponse[]): (input: string) => Promise<MockResponse> {
  let i = 0;
  return async () => {
    const r = queue[Math.min(i, queue.length - 1)];
    i++;
    return r;
  };
}

// ---------------------------------------------------------------- templates
// Round 5: templates are the OFFLINE fallback only (cloud off). With
// cloud on, every request generates — see the game + gateway sections.
console.log('TEMPLATE DETECTION');
check('chess prompt matches NO template (removed round 5 — chess must generate)', detectTemplate('Make a chess game') === null);
check('3D holographic chess prompt matches NO template', detectTemplate('3D holographic chess game where I can play the AI in a game of chess') === null);
check('todo prompt matches todo', detectTemplate('Build an app that tracks my daily todos')?.id === 'todo');
check('calculator prompt matches calculator', detectTemplate('I need a calculator')?.id === 'calculator');
check('pomodoro prompt matches pomodoro', detectTemplate('Build me a pomodoro timer')?.id === 'pomodoro');
check('novel prompt matches nothing', detectTemplate('Build me a habit tracker app') === null);
check('cloud toggle defaults on (no DOM in Node)', readCloudEnabled() === true);

console.log('BUILDER — TEMPLATE PATH, CLOUD OFF (no network)');
{
  const todo = await buildApp('track my daily todos', { cloudEnabled: false });
  check('todo builds offline', todo.engine === 'verified-template' && todo.templateId === 'todo');
  check('todo html persists items', todo.html.includes('localStorage'));
  const pomo = await buildApp('build me a pomodoro timer app', { cloudEnabled: false });
  check('pomodoro builds offline', pomo.engine === 'verified-template' && pomo.templateId === 'pomodoro');
  check('pomodoro html is a complete file', validateAppHtml(pomo.html).ok);
  let msg = '';
  try {
    await buildApp('Make a chess game', { cloudEnabled: false });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('chess with cloud off fails honestly (no chess template anymore)', msg.includes('APP_BUILD_NO_TEMPLATE'), msg);
}

// ------------------------------------------------------------------ gateway
console.log('BUILDER — GATEWAY PATH (mocked fetch)');
{
  const fetchOk = mockFetch([mockResponse(200, { text: GOOD_APP, tier: 'workers-ai', model: 'fast' })]);
  const app = await buildApp('Build me a habit tracker app', { fetchImpl: fetchOk as never });
  check('novel prompt builds via gateway', app.engine === 'codexa-gateway');
  check('gateway tier recorded', app.tier === 'workers-ai');
  check('gateway app validates', validateAppHtml(app.html).ok);
}
{
  // Invalid JS first, valid on the repair retry.
  const fetchRepair = mockFetch([
    mockResponse(200, { text: BROKEN_JS_APP, tier: 'workers-ai' }),
    mockResponse(200, { text: GOOD_APP, tier: 'workers-ai' }),
  ]);
  const app = await buildApp('Build me a habit tracker app', { fetchImpl: fetchRepair as never });
  check('repair retry fixes broken JS', validateAppHtml(app.html).ok);
}
{
  // Broken twice → honest failure, never a placeholder.
  const fetchBad = mockFetch([
    mockResponse(200, { text: BROKEN_JS_APP, tier: 'workers-ai' }),
    mockResponse(200, { text: TRUNCATED_APP, tier: 'workers-ai' }),
  ]);
  let msg = '';
  try {
    await buildApp('Build me a habit tracker app', { fetchImpl: fetchBad as never });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('two bad outputs fail honestly', msg.includes('APP_GENERATION_FAILED') && msg.includes('after 3 pipeline attempts'), msg);
}
{
  const fetch500 = mockFetch([mockResponse(500, { error: 'down' })]);
  let msg = '';
  try {
    await buildApp('Build me a habit tracker app', { fetchImpl: fetch500 as never });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('gateway HTTP 500 fails honestly', msg.includes('HTTP 500'), msg);
}
{
  const fetchBlank = mockFetch([mockResponse(200, { text: '   ', tier: 'workers-ai' })]);
  let msg = '';
  try {
    await buildApp('Build me a habit tracker app', { fetchImpl: fetchBlank as never });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('blank gateway reply fails honestly', msg.includes('no HTML file'), msg);
}
{
  let msg = '';
  try {
    await buildApp('Build me a habit tracker app', { cloudEnabled: false });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('cloud off + no template fails honestly', msg.includes('APP_BUILD_NO_TEMPLATE'), msg);
}
{
  // Round 5: the gateway defaults to 512 tokens when max_tokens is
  // absent — every OS call must request the full 4096 cap, or a full
  // game truncates at ~1,500 chars (the live chess/drift failure).
  let sentBody = '';
  const fetchCapture = (async (_url: string, init?: { body?: string }) => {
    sentBody = String(init?.body ?? '');
    return mockResponse(200, { text: GOOD_APP, tier: 'workers-ai' });
  }) as never;
  await buildApp('Build me a habit tracker app', { fetchImpl: fetchCapture });
  check('gateway call requests the full 4096-token budget', (() => {
    try {
      return (JSON.parse(sentBody) as { max_tokens?: number }).max_tokens === GATEWAY_MAX_TOKENS && GATEWAY_MAX_TOKENS === 4096;
    } catch {
      return false;
    }
  })(), sentBody.slice(0, 120));
}

// ------------------------------------------------------- game split-first
// Round 5 (Dec 8, 2026): games split first with game-aware prompts.
// The mocked "gateway" returns canned split parts — these fixtures
// stand in for MODEL OUTPUT (what a gateway reply looks like), not
// shipped templates: they prove the wiring (split-first routing,
// assembly, game validation, engine label), while real gameplay of
// generated chess is proven by the live gateway run, not by a canned
// template. The old jsdom chess-gameplay block tested the REMOVED
// canned template and is gone with it.
console.log('GAME SPLIT-FIRST (mocked fetch)');
const CHESS_PART1 =
  `<!DOCTYPE html><html><head><title>Chess</title></head><body>` +
  `<div id="turn">White to move</div><div id="moves"></div><div id="status"></div><button id="new">New Game</button>` +
  `<script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script>` +
  `<script type="module">import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js'; ` +
  `var scene = new THREE.Scene(); var camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100); var renderer = new THREE.WebGLRenderer(); function animate(){ requestAnimationFrame(animate); renderer.render(scene, camera); } animate(); ` +
  `function bestMove(){ return null; } ` +
  `window.NVKChess = { move: function(f,t){ return true; }, legalMoves: function(){ return []; }, status: function(){ return 'White to move'; }, board: function(){ return []; }, turn: function(){ return 'w'; } };\n` +
  `${SPLIT_MARKER}\n`;
const CHESS_PART2 =
  `// checkmate stalemate minimax AI opponent\nfunction inCheck(){ return false; }\nfunction isCheckmate(){ return inCheck(); }\nfunction isStalemate(){ return !inCheck(); }\nfunction aiMove(){ if (isCheckmate() || isStalemate()) return null; return bestMove(); }\n</script></body></html>`;
const GAME_PART1 =
  `<!DOCTYPE html><html><head><title>Game</title></head><body>` +
  `<div id="hud">Score <span id="score">0</span></div><button id="mute">Mute</button><canvas id="game"></canvas>` +
  `<div id="start">Tap to start</div><div id="over" style="display:none">Game Over <button id="again">Play Again</button></div>` +
  `<script>var cv = document.getElementById('game'); var ctx = cv.getContext('2d'); ` +
  `var S = { score: 0, lives: 3, phase: 1, over: false, muted: false }; ` +
  `window.addEventListener('keydown', function(e){ S.keys = S.keys || {}; S.keys[e.key] = true; }); function loop(){ requestAnimationFrame(loop); } ` +
  `window.NVKGame = { state: function(){ return S; }, start: function(){ S.over = false; }, toggleMute: function(){ S.muted = !S.muted; } }; loop();\n` +
  `${SPLIT_MARKER}\n`;
const GAME_PART2 =
  `// game over — procedural audio, graze, overdrive\nvar AC = window.AudioContext || window.webkitAudioContext; ` +
  `function spawn(){ S.spawned = (S.spawned || 0) + 1; } setInterval(spawn, 1500); function beep(){ if (!S.muted && AC) { var a = new AC(); } } function endGame(){ S.over = true; }\n</script></body></html>`;

check('isChessRequest spots chess', isChessRequest('3D holographic chess game where I can play the AI in a game of chess'));
check('isChessRequest is false for other games', !isChessRequest('Build a brick-breaker game'));
check('isGameRequest spots games', isGameRequest('Build a brick-breaker game') && isGameRequest('Tailored to test to see if an ai can make games people would play'));
check('isGameRequest is false for a plain tracker', !isGameRequest('Build me a habit tracker app'));
check('chess part 1 prompt demands the local three.js import map', buildChessPart1Prompt('3D holographic chess game').includes('./three-sandbox/three.module.min.js'));
check('chess part 1 prompt forbids a stubbed hook (part 2 defines it)', buildChessPart1Prompt('3D holographic chess game').includes('Do NOT define window.NVKChess in part 1'));
check('chess part 2 prompt demands the NVKChess hook wired to the real rules', buildChessPart2Prompt('3D holographic chess game', 'tail').includes('window.NVKChess') && buildChessPart2Prompt('3D holographic chess game', 'tail').includes('must actually play'));
check('chess part 2 prompt demands rules + AI', buildChessPart2Prompt('3D holographic chess game', 'tail').includes('minimax') && buildChessPart2Prompt('3D holographic chess game', 'tail').includes('checkmate'));
check('arcade part 1 prompt demands Canvas 2D and defers the hook to part 2', buildGamePart1Prompt('arcade game').includes('Canvas 2D') && buildGamePart1Prompt('arcade game').includes('Do NOT define window.NVKGame in part 1'));
check('arcade part 2 prompt demands the NVKGame hook wired to the real state', buildGamePart2Prompt('arcade game', 'tail').includes('window.NVKGame'));
check('validateChessApp rejects a flat 2D board with no AI', !validateChessApp(GOOD_APP).ok);
check('validateChessApp accepts a 3D + AI split', validateChessApp(CHESS_PART1.replace(SPLIT_MARKER, '') + CHESS_PART2).ok);
check('validateGameApp rejects a canvas-less app', !validateGameApp(GOOD_APP).ok);
check('validateGameApp accepts a loop + audio + end-state split', validateGameApp(GAME_PART1.replace(SPLIT_MARKER, '') + GAME_PART2).ok);
// Round 11 (Dec 9, 2026): the live failures, as validator checks.
// The fixtures above were updated to match the new rules (chess
// part 1 gains a renderer + animate loop; the game part 1 gains a
// keydown listener; the game part 2 gains a setInterval(spawn)
// call; the line-250 game gains a keydown listener) — they are
// mocks of MODEL OUTPUT, and the new prompts demand exactly those
// lines, so a fixture without them no longer represents a valid
// generated app. The checks below prove the OLD shapes fail.
check('validateChessApp rejects a scene with no render loop (round-10 live failure)', !validateChessApp(
  CHESS_PART1.replace(SPLIT_MARKER, '').replace(/var renderer = new THREE\.WebGLRenderer\(\); function animate\(\)\{ requestAnimationFrame\(animate\); renderer\.render\(scene, camera\); \} animate\(\); /, '') + CHESS_PART2,
).ok);
check('validateChessApp rejects a loop that never calls renderer.render', !validateChessApp(
  CHESS_PART1.replace(SPLIT_MARKER, '').replace(/renderer\.render\(scene, camera\)/, 'renderer.clear()') + CHESS_PART2,
).ok);
check('validateGameApp rejects a spawn function defined but never called', !validateGameApp(
  GAME_PART1.replace(SPLIT_MARKER, '') + GAME_PART2.replace('setInterval(spawn, 1500); ', ''),
).ok);
check('validateGameApp rejects a game with no keyboard listener', !validateGameApp(
  GAME_PART1.replace(SPLIT_MARKER, '').replace(/window\.addEventListener\('keydown'[^;]+; /, '') + GAME_PART2,
).ok);
check('chess part 1 prompt demands the animation loop start in part 1', buildChessPart1Prompt('3D holographic chess game').includes('START the animation loop in part 1'));
check('chess part 2 prompt demands the loop keep running', buildChessPart2Prompt('3D holographic chess game', 'tail').includes('animation loop MUST be running'));
check('arcade part 1 prompt demands keydown listeners + canvas focus on start', buildGamePart1Prompt('arcade game').includes("addEventListener('keydown'") && buildGamePart1Prompt('arcade game').includes('canvas.focus()'));
check('arcade part 2 prompt demands spawn actually called on a timer', buildGamePart2Prompt('arcade game', 'tail').includes('DEFINED but never called'));
check('validateGameApp accepts "Play Again" + final score as the end state', validateGameApp(`<!DOCTYPE html><html><head><title>G</title></head><body><canvas id="c"></canvas><button id="mute">Mute</button><div>Final Score: 12</div><button>Play Again</button><script>var AC = new AudioContext(); window.addEventListener('keydown', function(){}); function spawn(){} function loop(){ requestAnimationFrame(loop); } loop(); window.NVKGame = { state: function(){ return {}; }, start: function(){ spawn(); }, toggleMute: function(){} };</script></body></html>`).ok);
{
  // Round 5: a gateway timeout is a failed attempt, not a raw throw —
  // the builder retries once, then fails honestly as
  // APP_GENERATION_FAILED. Before this fix the raw timeout escaped.
  const fetchTimeout = (async () => {
    throw new Error('CODEXA gateway timed out after 45s — the cloud model did not answer in time.');
  }) as never;
  let msg = '';
  try {
    await buildApp('Build me a habit tracker app', { fetchImpl: fetchTimeout });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('gateway timeout fails honestly (APP_GENERATION_FAILED, not a raw throw)', msg.includes('APP_GENERATION_FAILED'), msg);
}
// Round 5: a `const` that is later reassigned parses but throws on
// the first frame — the live Aether Drift output died exactly this
// way (const score/enemies reassigned every tick).
const CONST_BUG_APP = `<!DOCTYPE html><html><head><title>B</title></head><body><script>const score = 0; const enemies = []; function update(){ score++; enemies = []; } update();</script></body></html>`;
check('const reassignment fails validation', !validateAppHtml(CONST_BUG_APP).ok && validateAppHtml(CONST_BUG_APP).errors.some((e) => e.includes("declared const but reassigned")), validateAppHtml(CONST_BUG_APP).errors.join('; '));
check('const object mutation is fine (no false positive)', validateAppHtml(`<!DOCTYPE html><html><head><title>B</title></head><body><script>const p = { x: 1 }; p.x = 2; const s = { n: 0 }; s.n++;</script></body></html>`).ok);
check('property writes do not false-positive on const names', validateAppHtml(`<!DOCTYPE html><html><head><title>B</title></head><body><script>const score = 0; const o = {}; o.score = 5;</script></body></html>`).ok);
{
  const fetchChess = mockFetch([
    mockResponse(200, { text: CHESS_PART1, tier: 'workers-ai', model: 'fast' }),
    mockResponse(200, { text: CHESS_PART2, tier: 'workers-ai', model: 'fast' }),
  ]);
  const app = await buildApp('3D holographic chess game where I can play the AI in a game of chess', { fetchImpl: fetchChess as never });
  check('3D chess generates (not templated)', app.engine === 'codexa-gateway' && app.templateId === null, app.engine);
  check('3D chess split output validates as a chess app', validateChessApp(app.html).ok && validateAppHtml(app.html).ok);
  check('3D chess html is generated, not the removed template', !app.html.includes('startBoard(){return ["r","n","b","q","k","b","n","r"'));
}
{
  const fetchGame = mockFetch([
    mockResponse(200, { text: GAME_PART1, tier: 'workers-ai', model: 'fast' }),
    mockResponse(200, { text: GAME_PART2, tier: 'workers-ai', model: 'fast' }),
  ]);
  const app = await buildApp('Tailored to test to see if an ai can make games people would play', { fetchImpl: fetchGame as never });
  check('arcade game generates (not templated)', app.engine === 'codexa-gateway' && app.templateId === null, app.engine);
  check('arcade game split output validates as a game app', validateGameApp(app.html).ok && validateAppHtml(app.html).ok);
}
{
  // Round 8 (Dec 8, 2026, live failure #2 — chess took 3 attempts,
  // ~18 min): a game whose split fails validation NO LONGER falls
  // through to the single attempt + split-on-truncation + repair
  // retry — a single call cannot fit a full game, so those calls only
  // burn time. The pipeline attempt ends at the split and buildApp
  // retries the split. Count the prompts: every call must be a split
  // part ("Write PART 1" / "Continue PART 2"), never a single-attempt
  // call ("Build a complete single-file HTML web app").
  const BAD_CHESS_PART2 = `// no rules here\nvar x = 1;\n</script></body></html>`;
  const queue = [
    mockResponse(200, { text: CHESS_PART1, tier: 'workers-ai' }),
    mockResponse(200, { text: BAD_CHESS_PART2, tier: 'workers-ai' }),
    mockResponse(200, { text: CHESS_PART1, tier: 'workers-ai' }),
    mockResponse(200, { text: BAD_CHESS_PART2, tier: 'workers-ai' }),
  ];
  const prompts: string[] = [];
  let qi = 0;
  const countingFetch = async (_url: string, init?: { body?: string }) => {
    try {
      prompts.push(JSON.parse(String(init?.body || '{}')).messages?.[0]?.content || '');
    } catch {
      prompts.push('');
    }
    const r = queue[Math.min(qi, queue.length - 1)];
    qi++;
    return r;
  };
  let msg = '';
  try {
    await buildApp('3D holographic chess game where I can play the AI in a game of chess', { fetchImpl: countingFetch as never, maxAttempts: 3 });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('failed game split ends the attempt without a single-attempt call', prompts.every((p) => !p.startsWith('Build a complete single-file HTML web app')), `${prompts.length} calls, ${prompts.filter((p) => p.startsWith('Build a complete')).length} single-attempt`);
  check('failed game split retries the split (bounded calls, all split parts)', prompts.length > 0 && prompts.every((p) => p.includes('PART 1') || p.includes('PART 2')), `${prompts.length} calls`);
  check('failed game split fails honestly with the chess contract named', msg.includes('APP_GENERATION_FAILED') && msg.includes('NVKChess'), msg.slice(0, 200));
}
{
  // Round 5: a game that fails game validation on the single-attempt
  // path is a failed attempt, not a success — the live Aether Drift
  // run returned a valid-HTML toy (no NVKGame, no audio, no end
  // state) as a "success" because only validateAppHtml gated it.
  const BAD_GAME = `<!DOCTYPE html><html><head><title>G</title></head><body><canvas id="c"></canvas><script>var x = 1;</script></body></html>`;
  const fetchToy = mockFetch([
    mockResponse(200, { text: GOOD_APP, tier: 'workers-ai' }),
    mockResponse(200, { text: GOOD_APP, tier: 'workers-ai' }),
    mockResponse(200, { text: BAD_GAME, tier: 'workers-ai' }),
    mockResponse(200, { text: BAD_GAME, tier: 'workers-ai' }),
  ]);
  let msg = '';
  try {
    await buildApp('Tailored to test to see if an ai can make games people would play', { fetchImpl: fetchToy as never });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('toy game fails honestly with the missing game pieces named', msg.includes('APP_GENERATION_FAILED') && msg.includes('NVKGame'), msg);
}
{
  // Round 8: the single-attempt path is GONE for games (a single call
  // cannot fit a full game), so a game succeeds only through the
  // split — including on a retry. A split that fails on attempt 1
  // (bad part 2) and succeeds on attempt 2 (good part 1 + good part
  // 2) returns the game. (The old test here asserted a valid game
  // could return via the single attempt; that path no longer exists
  // for games by design.)
  const BAD_GAME_PART2 = `// no loop here\nvar x = 1;\n</script></body></html>`;
  const fetchRetryGame = mockFetch([
    mockResponse(200, { text: GAME_PART1, tier: 'workers-ai' }),
    mockResponse(200, { text: BAD_GAME_PART2, tier: 'workers-ai' }),
    mockResponse(200, { text: GAME_PART1, tier: 'workers-ai' }),
    mockResponse(200, { text: BAD_GAME_PART2, tier: 'workers-ai' }),
    mockResponse(200, { text: GAME_PART1, tier: 'workers-ai' }),
    mockResponse(200, { text: GAME_PART2, tier: 'workers-ai' }),
  ]);
  const app = await buildApp('Tailored to test to see if an ai can make games people would play', { fetchImpl: fetchRetryGame as never });
  check('game split that fails on attempt 1 succeeds on retry via the split', app.engine === 'codexa-gateway' && validateGameApp(app.html).ok);
}
{
  // Round 5: a part 1 that ignores the stop marker (writes a complete
  // file instead of stopping) must NOT trigger a part-2 call — the
  // attempt fails fast and retries compact. Two part-1 calls (full +
  // compact), zero part-2 calls.
  let calls = 0;
  const fetchNoMarker = (async () => {
    calls++;
    return mockResponse(200, { text: GOOD_APP, tier: 'workers-ai' });
  }) as never;
  const split = await trySplitGenerate('Build a 3D orbit particle field', fetchNoMarker as never, 45000);
  check('marker-less part 1 fails the split without a part-2 call', split.ok === false && calls === 2, `calls=${calls}`);
}

{
  // Round 9 (Dec 8, 2026, live failure #6): the first attempt failed
  // SILENTLY — the user saw "split part 1 (compact retry)" with no
  // reason the first try died, then a retry that took ~3.5 minutes.
  // A failed first attempt must report its honest reason through
  // onProgress BEFORE the compact retry runs.
  const events: Array<{ stage: string; attempt: number; detail: string }> = [];
  const onProgress = (stage: string, attempt: number, detail: string) => {
    events.push({ stage, attempt, detail });
  };
  const part1 = `<!DOCTYPE html><html><head><title>T</title></head><body><h1>Hi</h1><script>var x = 1;\n${SPLIT_MARKER}`;
  const part2 = `var y = 2; document.title = String(x + y);</script></body></html>`;
  const fetchImpl = mockFetch([
    mockResponse(200, { text: 'just some words, no code at all', tier: 'workers-ai' }),
    mockResponse(200, { text: part1, tier: 'workers-ai' }),
    mockResponse(200, { text: part2, tier: 'workers-ai' }),
  ]);
  const split = await trySplitGenerate('Build a habit tracker app', fetchImpl as never, 45000, undefined, onProgress);
  check('split succeeds on the compact retry after a no-HTML first attempt', split.ok === true, JSON.stringify(split));
  const retryEvents = events.filter((e) => e.stage === 'retry');
  check('the failed first attempt reports a retry event before the compact retry', retryEvents.length === 1, JSON.stringify(events));
  check(
    'the retry event names the honest failure (no HTML in part 1)',
    retryEvents.length === 1 && retryEvents[0].detail.includes('no HTML') && retryEvents[0].detail.includes('retrying compact'),
    retryEvents[0]?.detail ?? '(no retry event)',
  );
  const retryIdx = events.findIndex((e) => e.stage === 'retry');
  const compactIdx = events.findIndex((e) => e.stage === 'split-part-1' && e.attempt === 2);
  check('the retry event comes before the compact part-1 call', retryIdx >= 0 && compactIdx > retryIdx, `retry=${retryIdx} compact=${compactIdx}`);
}

{
  // Round 9: when BOTH attempts fail, the final error carries the last
  // honest reason instead of a generic message.
  const split = await trySplitGenerate(
    'Build a habit tracker app',
    mockFetch([mockResponse(200, { text: 'no code here', tier: 'workers-ai' })]) as never,
    45000,
  );
  check('both-attempts-failed error names the failure', split.ok === false && split.error.includes('no HTML'), split.ok ? 'unexpected success' : split.error);
}

// --------------------------------------------------------------- validation
console.log('VALIDATION');
check('good app validates', validateAppHtml(GOOD_APP).ok);
check('missing doctype fails', !validateAppHtml('<html><body><script>var x=1;</script></body></html>').ok);
check('truncated file fails', !validateAppHtml(TRUNCATED_APP).ok);
check('external script fails', !validateAppHtml(GOOD_APP.replace('</head>', '<script src="https://evil.example/x.js"></script></head>')).ok);
check('PHP in file fails', !validateAppHtml(GOOD_APP.replace('</body>', '<?php echo 1; ?></body>')).ok);
check('no script fails', !validateAppHtml('<!DOCTYPE html><html><body><h1>Hi</h1></body></html>').ok);
check('empty fails', !validateAppHtml('   ').ok);
check('fenced reply extracts', extractHtml('Here you go:\n```html\n' + GOOD_APP + '\n```\nDone.') === GOOD_APP);
check('raw reply extracts', extractHtml('prefix ' + GOOD_APP + ' suffix') === GOOD_APP);
check('no html returns null', extractHtml('just some words') === null);

// -------------------------------------------------------------------- deploy
console.log('DEPLOY PLAN');
{
  const plan = buildDeployPlan('nvkglobal', repoNameFor('My Chess Game'), 'My Chess Game', GOOD_APP);
  check('repo name is slugged', plan.repo === 'nvk-app-my-chess-game', plan.repo);
  check('repo url', plan.repoUrl === 'https://github.com/nvkglobal/nvk-app-my-chess-game');
  check('pages url', plan.pagesUrl === 'https://nvkglobal.github.io/nvk-app-my-chess-game/');
  check('plan has 4 requests', plan.requests.length === 4);
  check('first request creates the repo', plan.requests[0].method === 'POST' && plan.requests[0].url.endsWith('/user/repos'));
  const decoded = Buffer.from(
    (plan.requests[2].body as { content: string }).content,
    'base64',
  ).toString('utf8');
  check('index.html body is the app', decoded === GOOD_APP);
}

console.log('DEPLOY EXECUTION (mocked fetch)');
{
  const seen: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    seen.push(`${init?.method || 'GET'} ${url}`);
    if (url.endsWith('/user/repos')) return mockResponse(201, { full_name: 'nvkglobal/nvk-app-test' });
    if (url.includes('/contents/index.html') && (init?.method || 'GET') === 'GET') return mockResponse(404, { message: 'Not Found' });
    if (url.includes('/contents/index.html')) return mockResponse(201, { commit: { sha: 'abc123' }, content: { sha: 'abc123' } });
    if (url.includes('/contents/README.md')) return mockResponse(201, { commit: { sha: 'def456' } });
    return mockResponse(404, {});
  }) as never;
  const res = await deployApp({
    fetchImpl,
    token: 'ghp_test',
    owner: 'nvkglobal',
    repo: 'nvk-app-test',
    title: 'Test',
    html: GOOD_APP,
  });
  check('deploy returns pages url', res.pagesUrl === 'https://nvkglobal.github.io/nvk-app-test/');
  check('deploy returns commit sha', res.commitSha === 'abc123');
  check('deploy made 4 calls', seen.length === 4, seen.join(' | '));
  check('no warnings on clean deploy', res.warnings.length === 0);
}
{
  // Existing repo + existing file → update with the file sha.
  let putBody: Record<string, unknown> = {};
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/user/repos')) return mockResponse(422, { message: 'already exists' });
    if (url.includes('/contents/index.html') && (init?.method || 'GET') === 'GET') {
      return mockResponse(200, { sha: 'oldsha999' });
    }
    if (url.includes('/contents/index.html')) {
      putBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return mockResponse(200, { commit: { sha: 'newsha111' } });
    }
    if (url.includes('/contents/README.md')) return mockResponse(201, {});
    return mockResponse(404, {});
  }) as never;
  const res = await deployApp({
    fetchImpl,
    token: 'ghp_test',
    owner: 'nvkglobal',
    repo: 'nvk-app-test',
    title: 'Test',
    html: GOOD_APP,
  });
  check('existing repo continues past 422', res.commitSha === 'newsha111');
  check('update carries the old file sha', putBody.sha === 'oldsha999', JSON.stringify(putBody));
}
{
  const fetch401 = mockFetch([mockResponse(401, { message: 'Bad credentials' })]);
  let msg = '';
  try {
    await deployApp({ fetchImpl: fetch401 as never, token: 'ghp_bad', owner: 'nvkglobal', repo: 'nvk-app-test', title: 'T', html: GOOD_APP });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('bad token fails with a clear 401 message', msg.includes('GITHUB_TOKEN_REJECTED') && msg.includes('401'), msg);
}
{
  let msg = '';
  try {
    await deployApp({ token: '   ', owner: 'nvkglobal', repo: 'nvk-app-test', title: 'T', html: GOOD_APP });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('no token means no deploy', msg.includes('GITHUB_TOKEN_MISSING'), msg);
}

// ------------------------------------------------------- intent routing
// (Dec 8: the old rule matched only four exact phrases, so "build me
// a pomodoro timer app" fell through to `unknown` and the builder
// never ran. A build verb + an app-like noun must route here —
// without stealing document, image, or calculation requests.)
console.log('INTENT ROUTING');
check('pomodoro app routes to software_generation',
  intentEngine.classify('Build me a pomodoro timer app').intent === 'software_generation');
check('make a chess game routes to software_generation',
  intentEngine.classify('Make a chess game').intent === 'software_generation');
check('build an app routes to software_generation',
  intentEngine.classify('Build an app that tracks my daily todos').intent === 'software_generation');
check('create a website routes to software_generation',
  intentEngine.classify('Create a website for my band').intent === 'software_generation');
check('pitch deck still routes to document_generation',
  intentEngine.classify('Build a pitch deck for my startup').intent === 'document_generation');
check('picture still routes to image_generation',
  intentEngine.classify('Make a picture of a dog').intent === 'image_generation');
check('arithmetic still routes to calculation',
  intentEngine.classify('What is 20 * 4?').intent === 'calculation');
check('make a call is not an app request',
  intentEngine.classify('Make a call to mom').intent !== 'software_generation');

// ------------------------------------------------------- template gameplay
// (Round 5: the jsdom chess-gameplay block tested the REMOVED canned
// chess template and is gone with it. Real gameplay of GENERATED
// chess is proven by the live gateway run — see the round-5 report —
// not by a canned template.)
console.log('TEMPLATE GAMEPLAY (jsdom — the apps must really work)');
function load(html: string) {
  const dom = new JSDOM(html.replaceAll('{{TITLE}}', 'Test'), {
    url: 'http://localhost/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
  });
  return dom.window as unknown as Record<string, unknown>;
}
{
  const w = load(TODO_HTML);
  const T = w.NVKTodo as { items(): { text: string; done: boolean }[]; add(t: string): void };
  T.add('Buy milk');
  T.add('Call mom');
  check('todo: items added', T.items().length === 2);
  const doc = w.document as Document;
  (doc.querySelector('#list li input[type=checkbox]') as HTMLInputElement).click();
  (doc.querySelector('[data-f="done"]') as HTMLButtonElement).click();
  check('todo: done filter shows 1', doc.querySelectorAll('#list li').length === 1);
}
{
  const w = load(CALCULATOR_HTML);
  const K = w.NVKCalc as { press(k: string): void; display(): string };
  K.press('2'); K.press('+'); K.press('3'); K.press('=');
  check('calculator: 2+3=5', K.display() === '5', `got ${K.display()}`);
  K.press('C'); K.press('7'); K.press('*'); K.press('8'); K.press('=');
  check('calculator: 7*8=56', K.display() === '56', `got ${K.display()}`);
}
{
  const w = load(POMODORO_HTML);
  const P = w.NVKPomodoro as {
    state(): { mode: string; secondsLeft: number; running: boolean; completed: number };
    start(): void; pause(): void; reset(): void;
    setMode(m: string): void; tick(): void; setSeconds(n: number): void;
  };
  const doc = w.document as Document;
  check('pomodoro: starts at 25:00 focus', P.state().mode === 'focus' && P.state().secondsLeft === 1500);
  check('pomodoro: display shows 25:00', (doc.querySelector('#time') as HTMLElement).textContent === '25:00');
  for (let i = 0; i < 60; i++) P.tick();
  check('pomodoro: 60 ticks count down to 24:00', P.state().secondsLeft === 1440 && (doc.querySelector('#time') as HTMLElement).textContent === '24:00', `got ${P.state().secondsLeft}`);
  P.setMode('short');
  check('pomodoro: short break is 5:00', P.state().mode === 'short' && P.state().secondsLeft === 300);
  P.setMode('focus');
  P.setSeconds(2);
  P.tick(); P.tick();
  check('pomodoro: finishing focus switches to break', P.state().mode === 'short' && P.state().secondsLeft === 300 && P.state().completed === 1, JSON.stringify(P.state()));
  P.reset();
  check('pomodoro: reset restores the mode length', P.state().secondsLeft === 300 && P.state().running === false);
  P.pause();
}

// ------------------------------------------------------- round 8 (live round-7 test, 3/9)
// FAIL 2b — "Build Aether Drift" fell through to chat (no "game"
// noun), and the brain answered with a JSON description of the
// request. A build verb + a capitalized multi-word name routes to
// the builder now, and Aether Drift splits first as a game.
console.log('ROUND 8 — AETHER DRIFT ROUTING + SPLIT TOKENS + SCRIPT-CLOSE REPAIR');
check('isGameRequest spots Aether Drift by name', isGameRequest('Build Aether Drift') && isGameRequest('Make Aether Drift'));
check('Build Aether Drift routes to software_generation',
  intentEngine.classify('Build Aether Drift').intent === 'software_generation');
check('Make Aether Drift routes to software_generation',
  intentEngine.classify('Make Aether Drift').intent === 'software_generation');
check('a capitalized pitch deck still routes to document_generation (the name rule must not steal documents)',
  intentEngine.classify('Build the Texas Solar Pitch Deck').intent === 'document_generation');
{
  // FAIL 3 — chess timed out at 90s on all 3 attempts: the worker
  // burns ~45s on its Workers-AI tier before Kilo answers, so a
  // 4096-token generation after that burn does not fit in 90s. Split
  // parts are capped at ~100 lines, so split calls requested 2048
  // tokens and the build timeout is 150s.
  // ROUND 13 (Dec 9, 2026): the 2048 budget is WRONG whenever the
  // gateway routes to Kilo — Kilo burns most of the completion
  // budget on hidden reasoning tokens (captured chess part 1: 1,773
  // of 2,048 on reasoning, ~275 visible left, part 1 cut off
  // mid-statement). Split calls now request the full 4096-token
  // ceiling; the 150s timeout already budgets for the longer call.
  check('split token budget is 4096 (the full ceiling, same as single-shot)', SPLIT_GATEWAY_MAX_TOKENS === 4096 && GATEWAY_MAX_TOKENS === 4096);
  check('build timeout is 150s (covers the 45s tier burn + a full split generation)', BUILD_GATEWAY_TIMEOUT_MS === 150_000);
  const tokens: number[] = [];
  let qi = 0;
  const queue = [
    mockResponse(200, { text: CHESS_PART1, tier: 'workers-ai', model: 'fast' }),
    mockResponse(200, { text: CHESS_PART2, tier: 'workers-ai', model: 'fast' }),
  ];
  const capturingFetch = (async (_url: string, init?: { body?: string }) => {
    try {
      tokens.push((JSON.parse(String(init?.body || '{}')) as { max_tokens?: number }).max_tokens ?? -1);
    } catch {
      tokens.push(-1);
    }
    const r = queue[Math.min(qi, queue.length - 1)];
    qi++;
    return r;
  }) as never;
  const app = await buildApp('3D holographic chess game where I can play the AI in a game of chess', { fetchImpl: capturingFetch });
  check('chess split calls request 4096 tokens (the full ceiling)', tokens.length === 2 && tokens.every((t) => t === 4096), `tokens=${tokens.join(',')}`);
  check('chess still generates with the split budget', app.engine === 'codexa-gateway' && validateChessApp(app.html).ok);
}
{
  // FAIL 2c — chess failed validation with "unbalanced <script> tags
  // (2 open, 3 close)": a literal '</script>' inside the JavaScript
  // closes the script early in a real browser. The repair escapes
  // quote-wrapped occurrences; the repaired file validates.
  const LITERAL_CLOSE_APP =
    `<!DOCTYPE html><html><head><title>C</title></head><body><div id="turn">White</div>` +
    `<script>var s = '</script>'; var x = 1;</script>` +
    `<script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js"}}</script></body></html>`;
  check('literal </script> in a string fails validation as unbalanced',
    !validateAppHtml(LITERAL_CLOSE_APP).ok &&
    validateAppHtml(LITERAL_CLOSE_APP).errors.some((e) => e.includes('unbalanced <script> tags')),
    validateAppHtml(LITERAL_CLOSE_APP).errors.join('; '));
  const repaired = repairAppHtml(LITERAL_CLOSE_APP);
  check('escape repair fixes the unbalanced tags and the file validates',
    repaired.repaired.includes('literal-script-close') && validateAppHtml(repaired.html).ok,
    `${repaired.repaired.join(',')} / ${validateAppHtml(repaired.html).errors.join('; ')}`);
  check('the escaped literal survives as JavaScript (<\\/script>)',
    repaired.html.includes("'<\\/script>'"));
  check('a real closing tag is never escaped',
    escapeLiteralScriptCloses(GOOD_APP) === GOOD_APP);
  check('chess part-1 prompt forbids a literal </script> in the code',
    buildChessPart1Prompt('3D holographic chess game').includes('Never write a literal'));
}

// ------------------------------------------------------------------ round 10
// Round 10 (Dec 8, 2026, live failure #2 — chess failed 3/3): a split
// that fails validation now gets ONE repair pass — part 2 regenerated
// with the specific failures named in its prompt, reusing part 1 —
// instead of failing outright and re-running the whole split blind.
console.log('ROUND 10 — SPLIT REPAIR RETRY (mocked fetch)');
{
  // A) HTML-invalid split: first part 2 is a syntax error, the repair
  // part 2 fixes it, and the repair prompt names the failure.
  const P1 = `<!DOCTYPE html><html><head><title>R</title></head><body><p id="x">hi</p><script>var a = 1;\n${SPLIT_MARKER}`;
  const BAD_P2 = `var b = ;\n</script></body></html>`;
  const GOOD_P2 = `var b = 2; console.log(a + b);\n</script></body></html>`;
  const queue = [P1, BAD_P2, GOOD_P2];
  const promptsSeen: string[] = [];
  let qi = 0;
  const fetchRepair = async (_url: string, init?: { body?: string }) => {
    promptsSeen.push(JSON.parse(String(init?.body || '{}')).messages?.[0]?.content || '');
    return mockResponse(200, { text: queue[Math.min(qi++, queue.length - 1)], tier: 'workers-ai' });
  };
  const res = await trySplitGenerate(
    'Build a repair test app',
    fetchRepair as never,
    10000,
    { part1: () => P1, part2: (_req, _tail, _d, errs) => (errs ? `REPAIR — fix these: ${errs.join(' | ')}` : 'PART 2') },
  );
  check('split repair retry fixes an HTML-invalid part 2', res.ok && validateAppHtml(res.html).ok, res.ok ? '' : (res as { error: string }).error);
  check('repair prompt names the validation failure', promptsSeen.length === 3 && promptsSeen[2].includes('REPAIR') && /syntax/i.test(promptsSeen[2]), `${promptsSeen.length} calls`);
  check('repair retry is bounded to one extra call', promptsSeen.length === 3, `${promptsSeen.length} calls`);
}
{
  // B) Chess split with valid HTML but no checkmate/stalemate rules:
  // the repair part 2 adds them and the game validates. This is the
  // exact live failure #2, attempt 3.
  const BAD_CHESS_PART2 = `// no rules here\nvar x = 1;\n</script></body></html>`;
  const queue = [CHESS_PART1, BAD_CHESS_PART2, CHESS_PART2];
  const promptsSeen: string[] = [];
  let qi = 0;
  const fetchChessRepair = async (_url: string, init?: { body?: string }) => {
    promptsSeen.push(JSON.parse(String(init?.body || '{}')).messages?.[0]?.content || '');
    return mockResponse(200, { text: queue[Math.min(qi++, queue.length - 1)], tier: 'workers-ai' });
  };
  const app = await buildApp('3D holographic chess game where I can play the AI in a game of chess', { fetchImpl: fetchChessRepair as never, maxAttempts: 1 });
  check('chess split repair retry adds the missing rules', app.engine === 'codexa-gateway' && validateChessApp(app.html).ok && validateAppHtml(app.html).ok);
  check('chess repair prompt names checkmate', promptsSeen.some((p) => p.includes('REPAIR') && p.toLowerCase().includes('checkmate')), promptsSeen.filter((p) => p.includes('REPAIR')).join(' | ').slice(0, 200));
}
{
  // C) Always-invalid chess: honest failure, bounded calls. One
  // pipeline attempt = full (p1, p2, repair) + compact (p1, p2) = 5
  // calls, no runaway retry loop.
  const BAD_CHESS_PART2 = `// no rules here\nvar x = 1;\n</script></body></html>`;
  let calls = 0;
  const fetchAlwaysBad = async (_url: string, init?: { body?: string }) => {
    calls++;
    const prompt = JSON.parse(String(init?.body || '{}')).messages?.[0]?.content || '';
    return mockResponse(200, { text: prompt.includes('Write PART 1') ? CHESS_PART1 : BAD_CHESS_PART2, tier: 'workers-ai' });
  };
  let msg = '';
  try {
    await buildApp('3D holographic chess game where I can play the AI in a game of chess', { fetchImpl: fetchAlwaysBad as never, maxAttempts: 1 });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('always-invalid chess fails honestly with the contract named', msg.includes('APP_GENERATION_FAILED') && msg.includes('NVKChess'), msg.slice(0, 200));
  check('always-invalid chess is bounded (5 calls for one pipeline attempt)', calls === 5, `${calls} calls`);
}
{
  // D) Truncated part 2: the continuation finishes it; and when the
  // continuation ALSO truncates, the repair pass saves the split.
  const TRUNC_P2 = `// rules start\nvar m = 1;\n`;
  const CONT_P2 = `// checkmate stalemate minimax\nfunction inCheck(){ return false; }\nfunction isCheckmate(){ return inCheck(); }\nfunction isStalemate(){ return !inCheck(); }\nfunction aiMove(){ if (isCheckmate() || isStalemate()) return null; return bestMove(); }\n</script></body></html>`;
  const queueD1 = [CHESS_PART1, TRUNC_P2, CONT_P2];
  let qi1 = 0;
  const fetchD1 = mockFetch(queueD1.map((t) => mockResponse(200, { text: t, tier: 'workers-ai' })));
  const appD1 = await buildApp('3D holographic chess game where I can play the AI in a game of chess', { fetchImpl: fetchD1 as never, maxAttempts: 1 });
  check('truncated part 2 is finished by the continuation call', validateChessApp(appD1.html).ok && validateAppHtml(appD1.html).ok);
  const TRUNC_CONT = `// still going, no close\nvar n = 2;\n`;
  const queueD2 = [CHESS_PART1, TRUNC_P2, TRUNC_CONT, CHESS_PART2];
  const promptsSeen: string[] = [];
  let qi2 = 0;
  const fetchD2 = async (_url: string, init?: { body?: string }) => {
    promptsSeen.push(JSON.parse(String(init?.body || '{}')).messages?.[0]?.content || '');
    return mockResponse(200, { text: queueD2[Math.min(qi2++, queueD2.length - 1)], tier: 'workers-ai' });
  };
  const appD2 = await buildApp('3D holographic chess game where I can play the AI in a game of chess', { fetchImpl: fetchD2 as never, maxAttempts: 1 });
  check('continuation that also truncates is saved by the repair pass', validateChessApp(appD2.html).ok && validateAppHtml(appD2.html).ok);
  check('repair after double truncation names the truncation', promptsSeen.some((p) => p.includes('REPAIR') && /truncat/i.test(p)), promptsSeen.filter((p) => p.includes('REPAIR')).join(' | ').slice(0, 200));
}
{
  // Secondary (round 10): Aether Drift generated and started but the
  // canvas stayed empty — one green dot, nothing spawned in ~15s,
  // Score 0. Cheap lever, not a redesign: the game contract now
  // demands the first hazard within 2 seconds of start() and
  // continuous spawning, and the validator enforces a spawn
  // mechanism so a spawn-less game gets the repair pass.
  check('game part-2 prompt demands first hazard within 2 seconds of start', buildGamePart2Prompt('arcade game', 'tail').includes('within 2 seconds of start()'));
  check('game validation rejects a game with no spawn mechanism', !validateGameApp(`<!DOCTYPE html><html><head><title>G</title></head><body><canvas id="c"></canvas><button id="mute">Mute</button><div>Game Over</div><script>var AC = new AudioContext(); function loop(){ requestAnimationFrame(loop); } loop(); window.NVKGame = { state: function(){ return {}; }, start: function(){}, toggleMute: function(){} };</script></body></html>`).ok);
  check('game validation accepts the split fixture with a spawn function', validateGameApp(GAME_PART1.replace(SPLIT_MARKER, '') + GAME_PART2).ok);
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll app builder checks passed.');

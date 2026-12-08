/**
 * NVK OS app builder test (Dec 8, 2026 builder upgrade).
 *
 * Pure-module test — no server, no model, no network (fetch is mocked).
 * Verifies the builder contracts:
 *  (1) known prompts return verified, working templates — a chess game
 *      that actually plays (Fool's mate = checkmate, castling, en
 *      passant, promotion), a todo tracker that saves/filters, a
 *      calculator that computes, a pomodoro timer that counts down
 *      and switches modes;
 *  (2) novel prompts go through the CODEXA gateway with strict
 *      validation, one repair retry, and honest failure — never a
 *      placeholder, never a fake success;
 *  (3) the GitHub deploy path builds the exact API calls and executes
 *      them against a mocked fetch — no token means no deploy, a bad
 *      token means a clear 401 error, an existing repo is updated
 *      rather than failing.
 *
 * Run: npx tsx services/appBuilder_test.ts
 * (also wired into `npm test`.)
 */
import { JSDOM } from 'jsdom';
import { detectTemplate, CHESS_HTML, TODO_HTML, CALCULATOR_HTML, POMODORO_HTML } from './appTemplates';
import {
  buildApp,
  validateAppHtml,
  extractHtml,
  readCloudEnabled,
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
console.log('TEMPLATE DETECTION');
check('chess prompt matches chess', detectTemplate('Make a chess game')?.id === 'chess');
check('todo prompt matches todo', detectTemplate('Build an app that tracks my daily todos')?.id === 'todo');
check('calculator prompt matches calculator', detectTemplate('I need a calculator')?.id === 'calculator');
check('pomodoro prompt matches pomodoro', detectTemplate('Build me a pomodoro timer')?.id === 'pomodoro');
check('novel prompt matches nothing', detectTemplate('Build me a habit tracker app') === null);
check('cloud toggle defaults on (no DOM in Node)', readCloudEnabled() === true);

console.log('BUILDER — TEMPLATE PATH (no network)');
{
  const chess = await buildApp('Make a chess game');
  check('chess builds offline', chess.engine === 'verified-template');
  check('chess is labelled offline', chess.engineLabel.includes('offline'));
  check('chess html is a complete file', validateAppHtml(chess.html).ok);
  check('chess html contains real rules', /checkmate|castl|en passant/i.test(chess.html));
  check('chess title is the template title', chess.title === 'Chess');
  const todo = await buildApp('track my daily todos');
  check('todo builds offline', todo.engine === 'verified-template' && todo.templateId === 'todo');
  check('todo html persists items', todo.html.includes('localStorage'));
  const pomo = await buildApp('build me a pomodoro timer app');
  check('pomodoro builds offline', pomo.engine === 'verified-template' && pomo.templateId === 'pomodoro');
  check('pomodoro html is a complete file', validateAppHtml(pomo.html).ok);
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
  check('two bad outputs fail honestly', msg.includes('APP_GENERATION_FAILED') && msg.includes('after 2 attempts'), msg);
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
  const w = load(CHESS_HTML);
  const C = w.NVKChess as {
    move(a: number, b: number, p?: string): boolean;
    legalMoves(): unknown[];
    status(): string;
    board(): string[];
    load(b: string[], t: string): void;
  };
  check('chess: 20 legal moves at start', C.legalMoves().length === 20, `got ${C.legalMoves().length}`);
  check('chess: illegal move rejected', C.move(52, 28) === false);
  C.move(53, 45);
  C.move(12, 28);
  C.move(54, 38);
  C.move(3, 39);
  check("chess: Fool's mate is checkmate", C.status() === 'Black wins by checkmate', `got ${C.status()}`);
  const b1 = new Array(64).fill('');
  b1[60] = 'K'; b1[63] = 'R'; b1[4] = 'k';
  C.load(b1, 'w');
  check('chess: kingside castling works', C.move(60, 62) && C.board()[62] === 'K' && C.board()[61] === 'R');
  const b2 = new Array(64).fill('');
  b2[28] = 'P'; b2[11] = 'p'; b2[60] = 'K'; b2[4] = 'k';
  C.load(b2, 'b');
  C.move(11, 27);
  check('chess: en passant works', C.move(28, 19) && C.board()[19] === 'P' && C.board()[27] === '');
  const b3 = new Array(64).fill('');
  b3[8] = 'P'; b3[60] = 'K'; b3[4] = 'k';
  C.load(b3, 'w');
  check('chess: promotion works', C.move(8, 0, 'Q') && C.board()[0] === 'Q');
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

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll app builder checks passed.');

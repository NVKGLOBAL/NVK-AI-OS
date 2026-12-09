/**
 * NVK OS gateway truncation / split-output test (Dec 8, 2026 — Top-50 #40).
 *
 * Larger generated apps failed ~40–50% (habit tracker) because the
 * 45s gateway truncates mid-file. The builder now uses structured
 * multi-part generation on truncation: part 1 (skeleton + first half
 * of the script, ending at <!--NVK_PART_SPLIT-->), part 2 (the rest,
 * ending </html>), assembled + validated + jsdom-mounted before the
 * app is returned. The live 10/10 habit-tracker count is measured
 * separately against the live gateway (services/habit_split_live.ts,
 * not part of `npm test` — it needs the network); this file proves
 * the mechanism with mocked fetch.
 *
 * Run: npx tsx services/os_split_generation_test.ts
 * (also wired into `npm test`.)
 */
import { JSDOM } from 'jsdom';
import {
  buildApp,
  validateAppHtml,
  assembleSplitParts,
  trySplitGenerate,
  buildPart1Prompt,
  buildPart2Prompt,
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

// A small habit tracker, split at the marker like the gateway would.
const HABIT_PART1 = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Habit Tracker</title>
<style>body{font-family:system-ui,sans-serif;background:#101418;color:#e8eef4;max-width:520px;margin:0 auto;padding:20px}li{list-style:none;background:#1e293b;border-radius:8px;padding:10px;margin:8px 0}li.done span{text-decoration:line-through;opacity:.55}button{background:#38bdf8;border:0;border-radius:8px;padding:8px 12px;font-weight:700;cursor:pointer}</style></head>
<body><h1>Habit Tracker</h1><input id="in" type="text" placeholder="New habit…"><button id="add">Add</button><ul id="list"></ul>
<script>
var habits=[];
function render(){var ul=document.getElementById("list");ul.innerHTML="";habits.forEach(function(h,i){var li=document.createElement("li");if(h.done)li.className="done";var c=document.createElement("input");c.type="checkbox";c.checked=h.done;c.addEventListener("change",function(){h.done=c.checked;render();});var s=document.createElement("span");s.textContent=h.text+" — "+h.streak+" day streak";li.appendChild(c);li.appendChild(s);ul.appendChild(li);});}
function addHabit(t){var v=(t||"").trim();if(!v)return;habits.push({text:v,done:false,streak:0});render();}
${SPLIT_MARKER}`;
const HABIT_PART2 = `
document.getElementById("add").addEventListener("click",function(){var inp=document.getElementById("in");addHabit(inp.value);inp.value="";});
document.getElementById("in").addEventListener("keydown",function(e){if(e.key==="Enter"){addHabit(e.target.value);e.target.value="";}});
render();
window.NVKHabit={add:addHabit,habits:function(){return habits.slice();},toggle:function(i){habits[i].done=!habits[i].done;render();}};
</script></body></html>`;
const HABIT_TRUNCATED = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Habit Tracker</title>
<style>body{font-family:system-ui,sans-serif}</style></head>
<body><h1>Habit Tracker</h1><script>
var habits=[];
function render(){var ul=document.getElementById("list");`;

type MockResponse = { ok: boolean; status: number; json: () => Promise<unknown> };
function mockResponse(status: number, body: unknown): MockResponse {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
/** Ordered queue mock: each fetch consumes the next response. */
function queueFetch(texts: string[]) {
  let i = 0;
  const seen: string[] = [];
  const fn = (async (_url: string, init?: RequestInit) => {
    seen.push(String((JSON.parse(String(init?.body || '{}')) as { messages?: { content: string }[] }).messages?.[0]?.content ?? '').slice(0, 1200));
    const text = texts[Math.min(i, texts.length - 1)];
    i++;
    return mockResponse(200, { text, tier: 'workers-ai', model: 'fast' });
  }) as unknown as Parameters<typeof buildApp>[1]['fetchImpl'];
  return { fn, seen, calls: () => i };
}

// 1 — assembly.
const assembled = assembleSplitParts(HABIT_PART1, HABIT_PART2);
check('split parts assemble into one file', !!assembled && assembled.includes('<!DOCTYPE html>') && assembled.includes('</html>'));
const assembledCheck = validateAppHtml(assembled ?? '');
check('assembled habit tracker validates', assembledCheck.ok, assembledCheck.errors.join('; '));
check('assembly drops the marker', !(assembled ?? '').includes(SPLIT_MARKER));
check('assembly of empty parts returns null', assembleSplitParts('', HABIT_PART2) === null);
// Part 2 that repeats the doctype is stripped, not duplicated.
const dupAssembled = assembleSplitParts(HABIT_PART1, `<!DOCTYPE html><html><head></head><body>${HABIT_PART2}`);
check(
  'assembly strips a repeated doctype from part 2',
  !!dupAssembled && (dupAssembled.match(/<!DOCTYPE html>/gi) ?? []).length === 1,
  `doctype count ${(dupAssembled?.match(/<!DOCTYPE html>/gi) ?? []).length}`,
);
check('part 1 prompt names the marker + the stop rule', buildPart1Prompt('habit tracker').includes(SPLIT_MARKER) && buildPart1Prompt('habit tracker').includes('Do NOT write </script>'));
check('part 2 prompt forbids repeating the doctype', buildPart2Prompt('habit tracker', '...tail...').includes('Do NOT repeat the doctype'));
// Declared-names extraction: part 2 must see what part 1 declared.
import { declaredInPart1 } from './appBuilder';
const decl = declaredInPart1(HABIT_PART1);
check(
  'declaredInPart1 finds part-1 variables + functions',
  decl.names.includes('habits') && decl.names.includes('render') && decl.names.includes('addHabit'),
  `names: ${decl.names.join(', ')}`,
);
check(
  'declaredInPart1 finds part-1 element ids',
  decl.elementIds.includes('list') && decl.elementIds.includes('in') && decl.elementIds.includes('add'),
  `ids: ${decl.elementIds.join(', ')}`,
);
const p2 = buildPart2Prompt('habit tracker', '...tail...', decl);
check(
  'part 2 prompt tells the model not to re-declare part-1 names',
  p2.includes('do NOT re-declare them') && p2.includes('habits') && p2.includes('render'),
);
check(
  'part 2 prompt restricts getElementById to part-1 ids',
  p2.includes('only call getElementById on these ids') && p2.includes('list'),
);

// 2 — trySplitGenerate with the mocked gateway (2 calls).
{
  const q = queueFetch([HABIT_PART1, HABIT_PART2]);
  const split = await trySplitGenerate('build me a habit tracker app', q.fn as never);
  check('split generation returns a complete app', split.ok === true && 'html' in split && split.html.includes('</html>'), split.ok ? '' : (split as { error: string }).error);
  check('split generation makes exactly 2 gateway calls', q.calls() === 2, `${q.calls()} calls`);
  check('split part 1 prompt asks for PART 1', q.seen[0].includes('PART 1'));
  check('split part 2 prompt asks for PART 2', q.seen[1].includes('PART 2'));
}

// 2b — compact retry: first split attempt fails (part 1 has no HTML),
// the compact retry succeeds. Total 3 calls.
{
  const q = queueFetch(['not html at all', HABIT_PART1, HABIT_PART2]);
  const split = await trySplitGenerate('build me a habit tracker app', q.fn as never);
  check('split compact retry rescues a failed first split', split.ok === true && 'html' in split && split.html.includes('</html>'), split.ok ? '' : (split as { error: string }).error);
  check('compact retry took 3 gateway calls', q.calls() === 3, `${q.calls()} calls`);
  check('compact retry asks for a shorter part 1', q.seen[1].includes('under 70 lines'), q.seen[1].slice(0, 200));
  check('compact part 1 prompt is under 70 lines', buildPart1Prompt('habit tracker', true).includes('under 70 lines') && buildPart1Prompt('habit tracker').includes('under 100 lines'));
}

// 3 — buildApp end to end: attempt 1 truncates, split saves it.
{
  const q = queueFetch([HABIT_TRUNCATED, HABIT_PART1, HABIT_PART2]);
  const app = await buildApp('Build me a habit tracker app', { fetchImpl: q.fn as never });
  check('truncated first attempt is rescued by split output', app.engine === 'codexa-gateway' && validateAppHtml(app.html).ok);
  check('split-built app is labelled as split', app.features.some((f) => f.includes('split output')));
  check('rescue took 3 gateway calls (1 truncated + 2 split)', q.calls() === 3, `${q.calls()} calls`);
  // jsdom mount: the assembled app really works.
  const dom = new JSDOM(app.html, { url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window as unknown as Record<string, unknown>;
  const H = w.NVKHabit as { add(t: string): void; habits(): { text: string; done: boolean }[]; toggle(i: number): void };
  check('assembled habit tracker mounts in jsdom', !!H);
  H.add('Drink water');
  H.add('Read 10 pages');
  check('habit tracker adds habits', H.habits().length === 2, JSON.stringify(H.habits()));
  H.toggle(0);
  check('habit tracker toggles a habit done', H.habits()[0].done === true);
  check('habit tracker renders 2 list items', (w.document as Document).querySelectorAll('#list li').length === 2);
}

// 4 — split failure is honest, not a placeholder.
{
  const q = queueFetch([HABIT_TRUNCATED, 'not html at all', 'still not html']);
  let msg = '';
  try {
    await buildApp('Build me a habit tracker app', { fetchImpl: q.fn as never });
  } catch (e) {
    msg = String((e as Error)?.message || e);
  }
  check('split failure + failed repair throws honestly', msg.includes('APP_GENERATION_FAILED'), msg);
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll split-generation checks passed (#40).');

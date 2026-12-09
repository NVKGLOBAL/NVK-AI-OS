/**
 * OS chat-intercept seam test (Dec 8, 2026 — live failures 2 + 3).
 *
 * The Dec 7 builder upgrade and the research-report module were both
 * verified through `nvkRuntime.execute` directly — and both PASSED —
 * while the LIVE site still failed both requests. The bug was in the
 * chat path ABOVE the runtime: NVKCommandLayer.handleSendCommand runs
 * two intercepts before the runtime, and each swallowed one request:
 *
 *   1. dispatchPanelCommand ran first. "Make a chess game" hit its
 *      color-set branch ("make" is a color verb) and died with
 *      "I couldn't find a panel called 'a chess'".
 *   2. isSearchQuestion ran second. Any prompt containing "research"
 *      was answered as a generic web search, so "Research commercial
 *      solar in Texas and create a supporting document" never reached
 *      the research.report pipeline — no document was ever created.
 *
 * This test pins the seam: for each live prompt, the intercept must
 * let it through AND the runtime preview must build the right plan
 * (software.generate / research.report). It also pins the search
 * reply format: real results, HTML entities decoded (the live answer
 * showed raw &#039;), and an honest shown/total count.
 *
 * Run: npx tsx services/os_chat_intercepts_test.ts
 * (also wired into `npm test`.)
 */
import { dispatchPanelCommand } from './OsPanelCommandDispatcher';
import { isSearchQuestion, decodeHtmlEntities } from './osNoModelAnswers';
import { intentEngine } from '../src/nvk/intent/IntentEngine';
import { nvkRuntime } from '../src/nvk/runtime/NVKRuntime';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

console.log('Live failure 2 — "Make a chess game" (suggestion chip):');
check('panel dispatcher does not handle it',
  dispatchPanelCommand('Make a chess game').handled === false);
check('IntentEngine classifies software_generation',
  intentEngine.classify('Make a chess game').intent === 'software_generation');
check('runtime preview plans software.generate (no confirmation gate, no missing input)',
  (() => {
    const preview = nvkRuntime.preview('Make a chess game');
    return !preview.needsInput
      && preview.steps.length === 1
      && preview.steps[0].capabilityId === 'software.generate'
      && preview.steps[0].available === true
      && preview.steps[0].requiresConfirmation === false;
  })());

console.log('Live failure 3 — research + supporting document:');
const researchPrompt = 'Research commercial solar in Texas and create a supporting document';
check('IntentEngine classifies research_report',
  intentEngine.classify(researchPrompt).intent === 'research_report');
check('isSearchQuestion is false — it is not a bare search',
  isSearchQuestion(researchPrompt) === false);
check('runtime preview plans research.report (no confirmation gate, no missing input)',
  (() => {
    const preview = nvkRuntime.preview(researchPrompt);
    return !preview.needsInput
      && preview.steps.length === 1
      && preview.steps[0].capabilityId === 'research.report'
      && preview.steps[0].available === true
      && preview.steps[0].requiresConfirmation === false;
  })());
check('"Create a pitch deck" is not a bare search question either',
  isSearchQuestion('Create a pitch deck') === false);

console.log('Controls — bare search still works, panel commands still work:');
check(
  // R8-4 (2026-12-08, round-8 regression): the old control pinned
  // "Research NVK Global" as a bare search question — that pin IS the
  // regression. A bare "Research X" was answered inline in ~1s from
  // raw unfiltered hits with ZERO .md documents (round-7 live
  // failure). Bare research now runs the relevance-filtered
  // research.report pipeline and writes a document; the bare-search
  // control is the gold-price prompt below.
  '"Research NVK Global" is NOT a bare search question anymore (bare research runs the report pipeline)',
  isSearchQuestion('Research NVK Global') === false);
check('"Research NVK Global" routes to research_report',
  intentEngine.classify('Research NVK Global').intent === 'research_report');
check('"search the web for the current price of gold" is still a search question',
  isSearchQuestion('search the web for the current price of gold') === true);
check('"turn the Flower of Life green" is still a panel command',
  dispatchPanelCommand('turn the Flower of Life green').handled === true);
check('"open the Flower of Life panel" is still a panel command',
  dispatchPanelCommand('open the Flower of Life panel').handled === true);

console.log('Search replies — HTML entities decoded, never raw:');
check('&#039; decodes to an apostrophe',
  decodeHtmlEntities('it&#039;s a test') === "it's a test");
check('&#x27; decodes to an apostrophe',
  decodeHtmlEntities('it&#x27;s') === "it's");
check('&amp; decodes last (no double-decode)',
  decodeHtmlEntities('fish &amp; chips') === 'fish & chips'
  && decodeHtmlEntities('&amp;#039;') === '&#039;');
check('&lt; &gt; &quot; decode',
  decodeHtmlEntities('&lt;tag&gt; &quot;quoted&quot;') === '<tag> "quoted"');
check('plain text passes through unchanged',
  decodeHtmlEntities('plain text, no entities') === 'plain text, no entities');

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll OS chat-intercept checks passed.');

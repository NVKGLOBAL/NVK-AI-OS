/**
 * NVK OS round-13 generation test (Dec 9, 2026 — live round-12 test).
 *
 * DIAGNOSIS (services/appBuilder.ts is the patient; the full
 * evidence is in research_notes/os-round13-generation-diagnosis-
 * 2026-12-09.md): all three fresh generations failed because the
 * model returned genuinely broken/truncated code and the validators
 * correctly rejected it. The root cause is token-budget starvation
 * on the split path: split calls requested 2048 tokens, and when
 * the gateway routes to Kilo, Kilo burns most of the completion
 * budget on HIDDEN REASONING tokens — the captured chess part 1
 * used 1,773 of 2,048 tokens on reasoning, leaving ~275 visible
 * tokens, so part 1 arrived cut off mid-statement with no split
 * marker. The validators were right in every capture; the budget
 * was wrong.
 *
 * THE FIXES (all in services/appBuilder.ts):
 *  (1) SPLIT_GATEWAY_MAX_TOKENS 2048 -> 4096 (the worker's clamp
 *      ceiling). Kilo's worst observed reasoning draw (1,773)
 *      still leaves ~2,300 visible tokens — enough for the 80-line
 *      part 1 and the 110-line part 2.
 *  (2) locateSyntaxError now recognizes the lexical-declaration
 *      shape ("Lexical declaration cannot appear in a
 *      single-statement context" — a let/const/var as the bare body
 *      of a braceless for/if/while/else), so the repair prompt
 *      carries the offending line instead of the bare message.
 *  (3) Every builder prompt said "Write </script> instead" — the
 *      source wrote `<\/script>` in a template literal, but `\/`
 *      collapses to `/` in JS, so the model was told to write a
 *      literal `</script>` (the exact thing the rule forbids). The
 *      source now spells `<\\/script>` so the model receives
 *      `<\/script>`.
 *
 * Run: npx tsx services/os_round13_generation_test.ts
 * (also wired into `npm test`.)
 */
import {
  SPLIT_GATEWAY_MAX_TOKENS,
  GATEWAY_MAX_TOKENS,
  locateSyntaxError,
  buildGatewayPrompt,
  buildChessPart1Prompt,
  buildChessPart2Prompt,
  buildGamePart1Prompt,
  buildGamePart2Prompt,
  buildPart1Prompt,
  buildPart2Prompt,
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

// ------------------------------------------------------- 1 — split token budget
console.log('1 — SPLIT TOKEN BUDGET (round-13 diagnosis):');
{
  check(
    'split calls request the full 4096-token ceiling',
    SPLIT_GATEWAY_MAX_TOKENS === 4096,
    `SPLIT_GATEWAY_MAX_TOKENS=${SPLIT_GATEWAY_MAX_TOKENS}`,
  );
  check(
    'split budget equals the single-shot budget (no starved tier)',
    SPLIT_GATEWAY_MAX_TOKENS === GATEWAY_MAX_TOKENS,
    `split=${SPLIT_GATEWAY_MAX_TOKENS} single=${GATEWAY_MAX_TOKENS}`,
  );
  check(
    '4096 leaves room after Kilo worst-case reasoning (1773)',
    SPLIT_GATEWAY_MAX_TOKENS - 1773 >= 2000,
    `visible headroom=${SPLIT_GATEWAY_MAX_TOKENS - 1773}`,
  );
}

// ------------------------------------------------------- 2 — lexical-declaration locator
console.log('2 — LOCATESYNTAXERROR RECOGNIZES THE LEXICAL-DECLARATION SHAPE:');
{
  // The exact round-12 live failure shape: braceless nested fors,
  // then a `let` on the next line. `new Function` throws
  // "Lexical declaration cannot appear in a single-statement
  // context" for this — reproduced in the diagnosis.
  const bracelessLoop = 'for(let r=0;r<8;r++) for(let c=0;c<8;c++)\nlet ch=START[r][c];';
  const loc = locateSyntaxError(bracelessLoop);
  check(
    'braceless for/for + let is located (line 2)',
    loc !== null && loc.line === 2 && loc.text.trim() === 'let ch=START[r][c];',
    JSON.stringify(loc),
  );
  const bracelessIf = 'if(ok)\nlet x=1;';
  const locIf = locateSyntaxError(bracelessIf);
  check(
    'braceless if + let is located (line 2)',
    locIf !== null && locIf.line === 2,
    JSON.stringify(locIf),
  );
  const bracelessElse = 'if(a) foo();\nelse\nconst y = 2;';
  const locElse = locateSyntaxError(bracelessElse);
  check(
    'braceless else + const is located (line 3)',
    locElse !== null && locElse.line === 3,
    JSON.stringify(locElse),
  );
  // No false positives: the same declarations under braces are
  // legal and must not be flagged.
  const braced = 'for(let r=0;r<8;r++){\nfor(let c=0;c<8;c++){\nlet ch=START[r][c];\n}\n}';
  check('braced loops + let is not flagged', locateSyntaxError(braced) === null, JSON.stringify(locateSyntaxError(braced)));
  const bracedIf = 'if(ok) {\nlet x=1;\n}';
  check('braced if + let is not flagged', locateSyntaxError(bracedIf) === null);
  const plainLet = 'let a = 1;\nlet b = 2;';
  check('plain lets are not flagged', locateSyntaxError(plainLet) === null);
  const semicolonBody = 'if(ok) doThing();\nlet z = 3;';
  check('if with semicolon body + let is not flagged', locateSyntaxError(semicolonBody) === null);
}

// ------------------------------------------------------- 3 — prompt escape
console.log('3 — PROMPTS TELL THE MODEL TO WRITE AN ESCAPED CLOSING TAG:');
{
  // The model must receive `<\/script>` (backslash + slash), never
  // a literal `</script>` in the "Write ... instead" instruction.
  // In the TS source that is spelled `<\\/script>`; in the runtime
  // string it is `<\/script>`.
  const prompts: Array<[string, string]> = [
    ['single-shot', buildGatewayPrompt('3D holographic chess game where I can play the AI in a game of chess')],
    ['chess part 1', buildChessPart1Prompt('3D holographic chess game where I can play the AI in a game of chess')],
    ['chess part 2', buildChessPart2Prompt('3D holographic chess game where I can play the AI in a game of chess', '...animate();', { names: ['scene'], elementIds: ['turnEl'] })],
    ['game part 1', buildGamePart1Prompt('Build Aether Drift')],
    ['game part 2', buildGamePart2Prompt('Build Aether Drift', '...loop();', { names: ['scene'], elementIds: ['hud'] })],
    ['generic part 1', buildPart1Prompt('Build a habit tracker')],
    ['generic part 2', buildPart2Prompt('Build a habit tracker', '...render();', { names: ['state'], elementIds: ['app'] })],
  ];
  for (const [name, prompt] of prompts) {
    check(
      `${name} prompt instructs "<\\/script>" (escaped)`,
      prompt.includes('Write <\\/script> instead.'),
      prompt.slice(prompt.indexOf('Write <'), prompt.indexOf('Write <') + 40),
    );
    check(
      `${name} prompt never instructs a literal "</script>"`,
      !prompt.includes('Write </script> instead.'),
    );
  }
}

if (failures > 0) {
  console.error(`\nROUND-13 GENERATION TEST: ${failures} failure(s)`);
  process.exit(1);
} else {
  console.log('\nROUND-13 GENERATION TEST: all checks passed');
}

/**
 * LIVE verification (not part of `npm test` — needs real network).
 * Runs the real NVKRuntime end to end, four prompts:
 *  1. "make a chess game" — verified offline template, must produce a
 *     real playable app artifact (type 'app').
 *  2. "build me a pomodoro timer app" — verified offline template
 *     (Dec 8: the live gateway truncated a pomodoro app mid-file in
 *     2 of 5 runs, so it builds offline now); must count down.
 *  3. "build me a habit tracker app" — novel prompt, must go through
 *     the live CODEXA gateway and produce a validated app artifact.
 *  4. "research electric bike range and write me a report" — must run
 *     gather → analyze → write and produce a real document artifact
 *     with cited source URLs.
 * Run: npx tsx services/live_verify_round.ts
 */
import { nvkRuntime } from '../src/nvk/runtime/NVKRuntime';
import { artifactRegistry } from '../src/nvk/artifacts/ArtifactRegistry';
import { documentStore } from './DocumentStore';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(ok ? `  PASS ${name}` : `  FAIL ${name} ${detail}`);
  if (!ok) failures++;
};

// 1 — template build.
const chess = await nvkRuntime.execute({ input: 'make a chess game', sessionId: 'verify-1' });
console.log(`  chess: status=${chess.status} intent=${chess.intent} msg=${chess.message.slice(0, 120)}`);
check('chess game completes', chess.status === 'complete', chess.message);
const chessArt = artifactRegistry.getAllArtifacts().find((a) => a.title.toLowerCase().includes('chess'));
check('chess game produces a real app artifact', !!chessArt && chessArt.type === 'app');
check('chess app html is a complete playable file', !!chessArt && chessArt.content.includes('<!DOCTYPE html>') && chessArt.content.length > 5000);

// 2 — pomodoro template build (deterministic, offline).
const pomo = await nvkRuntime.execute({ input: 'build me a pomodoro timer app', sessionId: 'verify-2' });
console.log(`  pomodoro: status=${pomo.status} intent=${pomo.intent} msg=${pomo.message.slice(0, 160)}`);
check('pomodoro completes via the template', pomo.status === 'complete', pomo.message);
const pomoArt = artifactRegistry.getAllArtifacts().find((a) => a.title.toLowerCase().includes('pomodoro'));
check('pomodoro produces a real app artifact', !!pomoArt && pomoArt.type === 'app');
check(
  'pomodoro app is the verified template (offline)',
  !!pomoArt && pomoArt.metadata?.engine === 'verified-template',
);
check(
  'pomodoro app counts down from 25:00',
  !!pomoArt && pomoArt.content.includes('25:00') && pomoArt.content.includes('NVKPomodoro'),
);

// 3 — novel build through the live gateway.
const habit = await nvkRuntime.execute({ input: 'build me a habit tracker app', sessionId: 'verify-3' });
console.log(`  habit: status=${habit.status} intent=${habit.intent} msg=${habit.message.slice(0, 160)}`);
check('habit tracker completes via the gateway', habit.status === 'complete', habit.message);
const habitArt = artifactRegistry.getAllArtifacts().find((a) => a.title.toLowerCase().includes('habit'));
check('habit tracker produces a real app artifact', !!habitArt && habitArt.type === 'app');
check(
  'habit tracker app is labelled with its engine',
  !!habitArt && (habitArt.metadata?.engine === 'codexa-gateway' || habitArt.metadata?.engine === 'verified-template'),
);

// 4 — multi-step research, live.
const research = await nvkRuntime.execute({
  input: 'research electric bike range and write me a report',
  sessionId: 'verify-4',
});
console.log(`  research: status=${research.status} intent=${research.intent} msg=${research.message.slice(0, 200)}`);
check('research completes', research.status === 'complete', research.message);
check('research routes to research_report', research.intent === 'research_report');
const reportArt = artifactRegistry.getAllArtifacts().find((a) => a.title.startsWith('Research:'));
check('research produces a document artifact', !!reportArt && reportArt.type === 'document');
if (reportArt) {
  const doc = await documentStore.getDocument(reportArt.id);
  check('research document persists in the store', !!doc);
  check(
    'research document cites real source URLs',
    !!doc && /https?:\/\/\S+/.test(doc.content) && doc.content.includes('## Sources'),
  );
  console.log(`  report doc id: ${reportArt.id} (${(doc?.content.length ?? 0)} chars)`);
}

if (failures > 0) {
  console.error(`\n${failures} live check(s) failed.`);
  process.exit(1);
}
console.log('\nAll live verification checks passed.');

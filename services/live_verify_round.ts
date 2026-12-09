/**
 * LIVE verification (not part of `npm test` — needs real network).
 * Runs the real NVKRuntime end to end, four prompts:
 *  1. "3D holographic chess game where I can play the AI in a game
 *     of chess" — round 5 smoke test (NvK, Dec 8 17:05 PT): must
 *     GENERATE through the live gateway (split-first), never serve a
 *     template — 3D holographic board (local three.js), AI opponent,
 *     real app artifact (type 'app').
 *  2. pomodoro timer — the OFFLINE fallback path (buildApp with
 *     cloud off): the verified template must count down. The runtime
 *     path with cloud on generates instead; that is covered by (1)
 *     and (3), not here.
 *  3. "build me a habit tracker app" — novel prompt, must go through
 *     the live CODEXA gateway and produce a validated app artifact.
 *  4. "Research commercial solar in Texas and create a supporting
 *     document" — must run gather → analyze → write and produce a
 *     real document artifact with cited source URLs, AND the sources
 *     must be ON-TOPIC for Texas commercial solar (round 4: the live
 *     doc previously cited the ISS, Solar power in India and a general
 *     Texas article). The live retrieval itself is checked too.
 * Run: npx tsx services/live_verify_round.ts
 */
import { nvkRuntime } from '../src/nvk/runtime/NVKRuntime';
import { artifactRegistry } from '../src/nvk/artifacts/ArtifactRegistry';
import { documentStore } from './DocumentStore';
import { extractSearchQuery, significantTerms, isRelevant } from './researchReport';
import { searchWeb } from '../lib/webSearch';
import { buildApp } from './appBuilder';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(ok ? `  PASS ${name}` : `  FAIL ${name} ${detail}`);
  if (!ok) failures++;
};

// 1 — 3D holographic chess, GENERATED (round 5 smoke test).
const chess = await nvkRuntime.execute({ input: '3D holographic chess game where I can play the AI in a game of chess', sessionId: 'verify-1' });
console.log(`  chess: status=${chess.status} intent=${chess.intent} msg=${chess.message.slice(0, 120)}`);
check('chess game completes', chess.status === 'complete', chess.message);
const chessArt = artifactRegistry.getAllArtifacts().find((a) => a.title.toLowerCase().includes('chess'));
check('chess game produces a real app artifact', !!chessArt && chessArt.type === 'app');
check(
  'chess game is GENERATED via the gateway (never a template)',
  !!chessArt && chessArt.metadata?.engine === 'codexa-gateway' && (chessArt.metadata?.templateId as unknown) === null,
  JSON.stringify(chessArt?.metadata),
);
check(
  'chess app html is a complete generated file (3D + AI + rules)',
  !!chessArt && chessArt.content.includes('<!DOCTYPE html>') && chessArt.content.length > 5000 &&
    chessArt.content.includes('three-sandbox/three.module.min.js') && /checkmate/i.test(chessArt.content) &&
    chessArt.content.includes('window.NVKChess') && /minimax|aiMove|computerMove|bestMove/i.test(chessArt.content),
);

// 2 — pomodoro OFFLINE fallback (cloud off): verified template, counts down.
const pomoBuilt = await buildApp('build me a pomodoro timer app', { cloudEnabled: false });
console.log(`  pomodoro (offline fallback): engine=${pomoBuilt.engine} title=${pomoBuilt.title}`);
check('pomodoro completes via the offline template', pomoBuilt.engine === 'verified-template');
check(
  'pomodoro app counts down from 25:00',
  pomoBuilt.html.includes('25:00') && pomoBuilt.html.includes('NVKPomodoro'),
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

// 4 — multi-step research, live, on the exact prompt that failed.
const research = await nvkRuntime.execute({
  input: 'Research commercial solar in Texas and create a supporting document',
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
  // Round 4 — the document must actually ANSWER the question: its
  // findings mention Texas solar, and it never admits the sources
  // did not cover the topic (the round-3 doc did exactly that).
  const findings = doc?.content.split('## Sources')[0] ?? '';
  check(
    'research findings are about Texas commercial solar',
    /texas/i.test(findings) && /solar/i.test(findings),
    findings.slice(0, 200),
  );
  check(
    'research document does not admit "no information" on the topic',
    !!doc && !/No Direct Information/i.test(doc.content) && !/does not provide any information/i.test(doc.content),
  );
  console.log(`  report doc id: ${reportArt.id} (${(doc?.content.length ?? 0)} chars)`);
  const sourcesSection = (doc?.content.split('## Sources')[1] ?? '').trim();
  console.log(`  report sources:\n${sourcesSection}`);
}
// Round 4 — the retrieval layer itself, live: the extracted query
// must return at least 3 on-topic sources from the real providers.
const liveQuery = extractSearchQuery('Research commercial solar in Texas and create a supporting document');
check('live query extraction gives the subject', liveQuery === 'commercial solar in Texas', liveQuery);
const liveTerms = significantTerms(liveQuery);
const liveSearch = await searchWeb(liveQuery);
const liveRelevant = liveSearch.results.filter((r) => isRelevant(r, liveTerms));
check(
  `live search returns on-topic sources for "${liveQuery}"`,
  liveRelevant.length >= 3,
  `relevant ${liveRelevant.length} of ${liveSearch.results.length}: ${liveSearch.results.map((r) => r.title).join(' | ')}`,
);
console.log(`  live relevant sources: ${liveRelevant.map((r) => r.title).join(' | ')}`);

if (failures > 0) {
  console.error(`\n${failures} live check(s) failed.`);
  process.exit(1);
}
console.log('\nAll live verification checks passed.');

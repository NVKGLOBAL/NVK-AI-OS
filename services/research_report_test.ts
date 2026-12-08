/**
 * NVK OS multi-step research report test (Dec 8, 2026 — Failure 3).
 *
 * Proves the research pipeline is real, step by step, with mocked
 * network (no model, no spend):
 *  (1) gather → analyze → write all run, and the written document is
 *      read back from the store with the real source URLs in it;
 *  (2) when the gateway is down the analysis falls back to the
 *      gathered snippets themselves, labelled as such — never invented;
 *  (3) zero search results = an honest failure and no document;
 *  (4) intent routing: "research X and write a report" is a research
 *      report, a bare "research X" stays a plain web search.
 *
 * Run: npx tsx services/research_report_test.ts
 * (also wired into `npm test`.)
 */
import { runResearchReport } from './researchReport';
import { documentStore } from './DocumentStore';
import { intentEngine } from '../src/nvk/intent/IntentEngine';
import { planner } from '../src/nvk/planning/Planner';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const SEARCH_RESULTS = [
  {
    title: 'Electric bike range guide',
    url: 'https://example.com/ebike-range',
    snippet: 'Most commuter e-bikes travel 40 to 80 miles per charge.',
    source: 'Example',
  },
  {
    title: 'E-bike battery basics',
    url: 'https://example.com/ebike-battery',
    snippet: 'A 500Wh battery is the common commuter size in 2026.',
    source: 'Example',
  },
];

const stubSearch = async () => ({ results: SEARCH_RESULTS, sourcesUsed: ['Wikipedia'] });
const stubSearchEmpty = async () => ({ results: [], sourcesUsed: [] });

function gatewayFetch(text: string) {
  return (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ text, tier: 'workers-ai', model: 'test-model' }),
  })) as unknown as typeof fetch;
}
const gatewayDownFetch = (async () => {
  throw new Error('network down');
}) as unknown as typeof fetch;

// 1 — full pipeline with the gateway answering.
const full = await runResearchReport('electric bike range', {
  searchFn: stubSearch,
  fetchImpl: gatewayFetch('### Range\n\nCommuter e-bikes go 40 to 80 miles per charge.'),
});
check('full pipeline runs all 3 steps', full.steps.length === 3 && full.steps.every((s) => s.status === 'done'));
check('full pipeline names the gateway engine', full.analysisEngine === 'codexa-gateway');
check('full pipeline records both sources', full.sources.length === 2);
const fullDoc = await documentStore.getDocument(full.documentId);
check('report document persists and reads back', !!fullDoc);
check(
  'report content cites the real source URLs',
  !!fullDoc && fullDoc.content.includes('https://example.com/ebike-range') && fullDoc.content.includes('https://example.com/ebike-battery'),
);
check(
  'report content carries the gateway analysis',
  !!fullDoc && fullDoc.content.includes('Commuter e-bikes go 40 to 80 miles per charge.'),
);
check('report message names the 3 steps', full.message.includes('3 steps'));

// 2 — gateway down: extractive fallback, still a real document.
const fallback = await runResearchReport('electric bike range', {
  searchFn: stubSearch,
  fetchImpl: gatewayDownFetch,
});
check('fallback uses the extractive engine', fallback.analysisEngine === 'extractive-fallback');
const fbDoc = await documentStore.getDocument(fallback.documentId);
check(
  'fallback document contains the gathered snippets, not inventions',
  !!fbDoc && fbDoc.content.includes('Most commuter e-bikes travel 40 to 80 miles per charge.'),
);
check(
  'fallback document says the gateway was unavailable',
  !!fbDoc && fbDoc.content.includes('extractive fallback'),
);

// 3 — zero sources: honest failure, no document.
let threw = '';
try {
  await runResearchReport('electric bike range', { searchFn: stubSearchEmpty, fetchImpl: gatewayFetch('x') });
} catch (e) {
  threw = String((e as Error)?.message || e);
}
check('zero sources throws instead of writing a fake report', threw.includes('RESEARCH_NO_SOURCES'), threw);

// 4 — intent routing.
check(
  'research + report routes to research_report',
  intentEngine.classify('research electric bikes and write me a report').intent === 'research_report',
);
check(
  'bare research stays web_research',
  intentEngine.classify('research electric bikes').intent === 'web_research',
);
const plan = planner.createPlan('test-plan', intentEngine.classify('research electric bikes and write me a report'), 'research electric bikes and write me a report');
check(
  'planner maps research_report to the research.report capability',
  plan.nodes.length === 1 && plan.nodes[0].capability === 'research.report',
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll research-report checks passed.');

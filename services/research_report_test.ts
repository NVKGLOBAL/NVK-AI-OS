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
import { runResearchReport, extractSearchQuery, researchTopicKey, significantTerms, isRelevant } from './researchReport';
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
    snippet: 'A 500Wh battery gives an electric bike a 40-mile range.',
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
check('zero sources throws instead of writing a fake report', threw.includes('RESEARCH_NO_RELEVANT_SOURCES'), threw);

// 4 — intent routing.
check(
  'research + report routes to research_report',
  intentEngine.classify('research electric bikes and write me a report').intent === 'research_report',
);
check(
  // R8-4 (2026-12-08, round-8 regression): the old pin said bare
  // research stays web_research — that pin IS the regression. A bare
  // "Research the Texas solar market" was answered inline in ~1s from
  // raw unfiltered Wikipedia hits (off-topic sources, ZERO .md). The
  // relevance filter and the document seam live only in the
  // research.report pipeline, so bare research routes there.
  'bare research routes to research_report (was web_research — round-7 live regression)',
  intentEngine.classify('research electric bikes').intent === 'research_report',
);
check(
  'bare "Research the Texas solar market" (round-7 live prompt) routes to research_report',
  intentEngine.classify('Research the Texas solar market').intent === 'research_report',
);
const plan = planner.createPlan('test-plan', intentEngine.classify('research electric bikes and write me a report'), 'research electric bikes and write me a report');
check(
  'planner maps research_report to the research.report capability',
  plan.nodes.length === 1 && plan.nodes[0].capability === 'research.report',
);

// 5 — ROUND 4: relevance. The live failure (Dec 8): the full raw
// sentence was searched verbatim, Wikipedia matched any single word,
// and the top 8 were taken with no relevance check — the doc cited
// Texas (general), the ISS, Solar power in India, a space-research
// timeline and NASA for "commercial solar in Texas".
check(
  'query extraction strips the imperative sentence to its subject',
  extractSearchQuery('Research commercial solar in Texas and create a supporting document') === 'commercial solar in Texas',
);
check(
  'query extraction strips report framing, keeps the subject',
  extractSearchQuery('research electric bikes and write me a report') === 'electric bikes' &&
    extractSearchQuery('commercial solar in Texas') === 'commercial solar in Texas' &&
    extractSearchQuery('Research residential heat pumps in cold climates and create a supporting document') ===
      'residential heat pumps in cold climates',
);
check(
  'significant terms drop stopwords',
  JSON.stringify(significantTerms('commercial solar in Texas')) === JSON.stringify(['commercial', 'solar', 'texas']),
);
const texasTerms = significantTerms('commercial solar in Texas');
check(
  'single-term matches are off-topic (the exact live failure)',
  !isRelevant({ title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays.', source: 'Example' }, texasTerms) &&
    !isRelevant({ title: 'Solar power in India', url: 'https://example.com/india', snippet: 'India is expanding solar power capacity.', source: 'Example' }, texasTerms) &&
    !isRelevant({ title: 'Texas', url: 'https://example.com/texas', snippet: 'Texas is a state in the South Central United States.', source: 'Example' }, texasTerms),
);
check(
  'two-term matches are on-topic',
  isRelevant({ title: 'Solar power in Texas', url: 'https://example.com/tx', snippet: 'Texas is a leader in commercial solar power generation.', source: 'Example' }, texasTerms) &&
    isRelevant({ title: 'Big Star Solar Project', url: 'https://example.com/bigstar', snippet: 'The Big Star Solar Project is a photovoltaic plant in Texas.', source: 'Example' }, texasTerms),
);

const MIXED_RESULTS = [
  { title: 'Solar power in Texas', url: 'https://example.com/tx-solar', snippet: 'Texas is a leader in commercial solar power generation.', source: 'Example' },
  { title: 'Big Star Solar Project', url: 'https://example.com/bigstar', snippet: 'The Big Star Solar Project is a photovoltaic plant in Texas.', source: 'Example' },
  { title: 'Solar power in the United States', url: 'https://example.com/us-solar', snippet: 'Solar power includes commercial generation across the United States.', source: 'Example' },
  { title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays for power.', source: 'Example' },
  { title: 'Solar power in India', url: 'https://example.com/india', snippet: 'India is expanding solar power capacity.', source: 'Example' },
  { title: 'Texas', url: 'https://example.com/texas', snippet: 'Texas is a state in the South Central United States.', source: 'Example' },
];
const mixedSearch = async () => ({ results: MIXED_RESULTS, sourcesUsed: ['Wikipedia'] });
const mixed = await runResearchReport('Research commercial solar in Texas and create a supporting document', {
  searchFn: mixedSearch,
  fetchImpl: gatewayFetch('### Texas solar\n\nCommercial solar in Texas is growing fast.'),
});
check(
  'off-topic sources are dropped from the report (no ISS / India / general Texas)',
  mixed.sources.length === 3 &&
    mixed.sources.every((s) => !/International Space Station|Solar power in India|^Texas$/.test(s.title)),
  `sources: ${mixed.sources.map((s) => s.title).join(' | ')}`,
);
check(
  'report records the dropped off-topic count',
  mixed.steps[0].detail.includes('3 off-topic result(s) dropped'),
  mixed.steps[0].detail,
);
const mixedDoc = await documentStore.getDocument(mixed.documentId);
check(
  'report document never mentions the dropped off-topic sources',
  !!mixedDoc && !mixedDoc.content.includes('International Space Station') && !mixedDoc.content.includes('Solar power in India'),
);

// Re-query: primary query returns too few on-topic results, the
// refined query (leading modifier dropped) supplies the rest.
const branchingSearch = async (query: string) => {
  const q = query.toLowerCase();
  if (q === 'commercial ev charging in california') {
    return {
      results: [
        { title: 'Greenlane EV charging corridor', url: 'https://example.com/greenlane', snippet: 'Greenlane is building EV charging corridors for commercial trucks in California.', source: 'Example' },
        { title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays for power.', source: 'Example' },
      ],
      sourcesUsed: ['Wikipedia'],
    };
  }
  if (q === 'ev charging california') {
    return {
      results: [
        { title: 'ChargePoint', url: 'https://example.com/chargepoint', snippet: 'ChargePoint operates EV charging stations across California for commercial fleets.', source: 'Example' },
        { title: 'Combined Charging System', url: 'https://example.com/ccs', snippet: 'The Combined Charging System is a standard for EV charging connectors.', source: 'Example' },
        { title: 'Electric vehicle charging infrastructure', url: 'https://example.com/ev-infra', snippet: 'Charging infrastructure for electric vehicles is expanding in California.', source: 'Example' },
      ],
      sourcesUsed: ['Wikipedia'],
    };
  }
  return { results: [], sourcesUsed: [] };
};
const evReport = await runResearchReport('Research commercial EV charging in California and create a supporting document', {
  searchFn: branchingSearch,
  fetchImpl: gatewayFetch('### EV charging\n\nCommercial EV charging in California is expanding.'),
});
check(
  're-query supplies on-topic sources when the primary query is thin',
  evReport.sources.length >= 3 && evReport.steps[0].detail.includes('refined search "ev charging california" used'),
  `sources: ${evReport.sources.map((s) => s.title).join(' | ')}`,
);

// Zero relevant sources: honest failure, no off-topic document.
let threwRelevant = '';
try {
  await runResearchReport('commercial solar in Texas', {
    searchFn: async () => ({
      results: [
        { title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays.', source: 'Example' },
        { title: 'Solar power in India', url: 'https://example.com/india', snippet: 'India is expanding solar capacity.', source: 'Example' },
      ],
      sourcesUsed: ['Wikipedia'],
    }),
    fetchImpl: gatewayFetch('x'),
  });
} catch (e) {
  threwRelevant = String((e as Error)?.message || e);
}
check('zero on-topic sources throws instead of writing an off-topic report', threwRelevant.includes('RESEARCH_NO_RELEVANT_SOURCES'), threwRelevant);

// Re-running the same topic UPDATES the document instead of creating
// a duplicate .md entry (live round 3 found two same-named entries).
const dupGateway1 = gatewayFetch('### Texas v1\n\nFirst version of the Texas solar brief.');
const dupGateway2 = gatewayFetch('### Texas v2\n\nSecond version of the Texas solar brief.');
const dup1 = await runResearchReport('commercial solar in Texas', { searchFn: mixedSearch, fetchImpl: dupGateway1 });
const dup2 = await runResearchReport('commercial solar in Texas', { searchFn: mixedSearch, fetchImpl: dupGateway2 });
check('re-run returns the same document id (update, not duplicate)', dup1.documentId === dup2.documentId, `${dup1.documentId} vs ${dup2.documentId}`);
const dupDocs = (await documentStore.listDocuments()).filter((d) => d.title === dup1.title);
check('exactly one document with that title exists after a re-run', dupDocs.length === 1, `found ${dupDocs.length}`);
check(
  're-run content is the updated version',
  dupDocs.length === 1 && dupDocs[0].content.includes('Second version of the Texas solar brief.'),
);

// 6 — PHASE 2: the duplicate came BACK live in round 4. Root cause,
// proven by repro: the re-run dedupe keyed on the DISPLAY TITLE,
// which is built from the RAW prompt — case-sensitive,
// framing-sensitive, truncated at 57 chars. A byte-identical re-run
// updated (same id, one doc); a re-run differing by ONE character
// ("Research…" vs "research…") built a different title and a SECOND
// same-named .md entry (2.44 KB + 2.54 KB live). The fix matches by
// the canonical subject key, not the title — and the key must be
// identical across case and framing variants of the same subject.
const LIVE_PROMPT = 'Research commercial solar in Texas and create a supporting document';
check(
  'topic key is identical across case + framing variants of the same subject',
  researchTopicKey(LIVE_PROMPT) === 'commercial solar in texas' &&
    researchTopicKey('research commercial solar in Texas and create a supporting document') === 'commercial solar in texas' &&
    researchTopicKey('Please research commercial solar in Texas and write me a report') === 'commercial solar in texas',
  `keys: ${[LIVE_PROMPT, 'research commercial solar in Texas and create a supporting document', 'Please research commercial solar in Texas and write me a report'].map(researchTopicKey).join(' | ')}`,
);
check(
  'the variant display titles DO differ (the old title key would have duplicated)',
  `Research: ${LIVE_PROMPT.slice(0, 57).trimEnd()}…` !==
    `Research: ${'research commercial solar in Texas and create a supporting document'.slice(0, 57).trimEnd()}…`,
);
const keyBefore = await documentStore.getDocumentsByTopicKey('commercial solar in texas');
check('one document carries the Texas-solar topic key before the re-runs', keyBefore.length === 1, `found ${keyBefore.length}`);
const live1 = await runResearchReport(LIVE_PROMPT, { searchFn: mixedSearch, fetchImpl: gatewayFetch('### Texas live v1\n\nLive version one.') });
const live2 = await runResearchReport(LIVE_PROMPT, { searchFn: mixedSearch, fetchImpl: gatewayFetch('### Texas live v2\n\nLive version two.') });
check('identical re-run of the exact live prompt updates the same document', live1.documentId === live2.documentId, `${live1.documentId} vs ${live2.documentId}`);
const live3 = await runResearchReport('research commercial solar in Texas and create a supporting document', { searchFn: mixedSearch, fetchImpl: gatewayFetch('### Texas live v3\n\nLive version three.') });
check('one-letter case change still updates the same document (the live round-4 failure)', live3.documentId === live1.documentId, `${live3.documentId} vs ${live1.documentId}`);
const live4 = await runResearchReport('Please research commercial solar in Texas and write me a report', { searchFn: mixedSearch, fetchImpl: gatewayFetch('### Texas live v4\n\nLive version four.') });
check('reframed re-run of the same subject still updates the same document', live4.documentId === live1.documentId, `${live4.documentId} vs ${live1.documentId}`);
const keyAfter = await documentStore.getDocumentsByTopicKey('commercial solar in texas');
check('exactly one document carries the topic key after all four runs', keyAfter.length === 1, `found ${keyAfter.length}`);
const liveDoc = await documentStore.getDocument(live1.documentId);
check(
  'the one document holds the newest content and the topic key',
  !!liveDoc && liveDoc.content.includes('Live version four.') && liveDoc.topicKey === 'commercial solar in texas',
);
const listedTexas = (await documentStore.listDocuments()).filter((d) => d.topicKey === 'commercial solar in texas');
check('the store listing shows one Texas-solar entry (the File System merge source)', listedTexas.length === 1, `found ${listedTexas.length}`);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll research-report checks passed.');

/**
 * NVK OS relevance-filter regression test (Dec 8, 2026 — Top-50 #42 + #43).
 *
 * Locks round 4's filter so a later edit cannot silently reintroduce
 * the ISS-for-Texas-solar failure:
 *   #42  query extraction ("commercial solar in Texas", not the full
 *         sentence), >= 2 distinct-term scoring, ONE re-query when
 *         too few remain, honest RESEARCH_NO_RELEVANT_SOURCES on zero.
 *         Texas solar must return zero off-topic sources.
 *   #43  topical-fit ranking + non-evidence exclusion: a Texas solar
 *         doc contains zero people-profile or wind-farm sources
 *         presented as solar evidence (the passing round-4 doc still
 *         cited two tangential people + a wind farm). Sources are
 *         ranked by topical fit, not search rank.
 *
 * Pure-module test with stubbed search — no network, no model.
 * Run: npx tsx services/os_relevance_regression_test.ts
 * (also wired into `npm test`.)
 */
import {
  runResearchReport,
  extractSearchQuery,
  significantTerms,
  isRelevant,
  filterRelevant,
  rankByTopicalFit,
  flagNonEvidence,
  scoreResultRelevance,
} from './researchReport';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

function gatewayFetch(text: string) {
  return (async () => ({
    ok: true,
    status: 200,
    json: async () => ({ text, tier: 'workers-ai', model: 'test-model' }),
  })) as unknown as typeof fetch;
}

const TEXAS_PROMPT = 'Research commercial solar in Texas and create a supporting document';
const TEXAS_TERMS = significantTerms('commercial solar in Texas');

// #42 — query extraction: the subject, not the imperative sentence.
check(
  '#42 query extraction strips the imperative sentence to its subject',
  extractSearchQuery(TEXAS_PROMPT) === 'commercial solar in Texas',
  extractSearchQuery(TEXAS_PROMPT),
);
check(
  '#42 significant terms are the load-bearing words',
  JSON.stringify(TEXAS_TERMS) === JSON.stringify(['commercial', 'solar', 'texas']),
  JSON.stringify(TEXAS_TERMS),
);

// #42 — >= 2 distinct-term scoring: the exact live failure, one term each.
const OFF_TOPIC = [
  { title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays.', source: 'Example' },
  { title: 'Solar power in India', url: 'https://example.com/india', snippet: 'India is expanding solar power capacity.', source: 'Example' },
  { title: 'Texas', url: 'https://example.com/texas', snippet: 'Texas is a state in the South Central United States.', source: 'Example' },
];
check(
  '#42 single-term matches are off-topic (the exact live failure)',
  OFF_TOPIC.every((r) => !isRelevant(r, TEXAS_TERMS)),
);
check(
  '#42 two-term matches are on-topic',
  isRelevant({ title: 'Solar power in Texas', url: 'https://example.com/tx', snippet: 'Texas is a leader in commercial solar power generation.', source: 'Example' }, TEXAS_TERMS) &&
    isRelevant({ title: 'Big Star Solar Project', url: 'https://example.com/bigstar', snippet: 'The Big Star Solar Project is a photovoltaic plant in Texas.', source: 'Example' }, TEXAS_TERMS),
);
check(
  '#42 score weights the title over the snippet',
  scoreResultRelevance({ title: 'Solar power in Texas', url: 'https://example.com/a', snippet: 'Something else.', source: 'Example' }, TEXAS_TERMS).score >
    scoreResultRelevance({ title: 'Something else', url: 'https://example.com/b', snippet: 'Solar power in Texas is growing.', source: 'Example' }, TEXAS_TERMS).score,
);

// #43 — non-evidence flags: the round-4 leftovers.
const PEOPLE = [
  { title: 'John Northrup', url: 'https://example.com/northrup', snippet: 'John Northrup is an American singer and songwriter born in Texas who recorded songs about solar power.', source: 'Example' },
  { title: 'Damian Miller', url: 'https://example.com/miller', snippet: 'Damian Miller is an American actor born in Texas, known for his role in a film about solar energy.', source: 'Example' },
];
const WIND = [
  { title: 'Roscoe Wind Farm', url: 'https://example.com/roscoe', snippet: 'The Roscoe Wind Farm is one of the largest wind farms in Texas, generating wind power for commercial customers.', source: 'Example' },
  { title: 'Wind power in Texas', url: 'https://example.com/windtx', snippet: 'Texas leads the United States in wind power generation from commercial wind farms.', source: 'Example' },
];
check(
  '#43 tangential people are flagged as person-profile non-evidence',
  PEOPLE.every((r) => flagNonEvidence(r, TEXAS_TERMS) === 'person-profile'),
  PEOPLE.map((r) => flagNonEvidence(r, TEXAS_TERMS)).join(', '),
);
check(
  '#43 wind farms are flagged as wind-farm non-evidence for a solar query',
  WIND.every((r) => flagNonEvidence(r, TEXAS_TERMS) === 'wind-farm'),
  WIND.map((r) => flagNonEvidence(r, TEXAS_TERMS)).join(', '),
);
check(
  '#43 a real solar source is NOT flagged',
  flagNonEvidence({ title: 'Solar power in Texas', url: 'https://example.com/tx', snippet: 'Texas is a leader in commercial solar power generation.', source: 'Example' }, TEXAS_TERMS) === null,
);
check(
  '#43 a wind result for a WIND query is NOT flagged',
  flagNonEvidence(WIND[0], significantTerms('wind power in Texas')) === null,
);

// #43 — ranking: topical fit beats search rank.
const RANKED = rankByTopicalFit(
  [
    { title: 'Solar power in the United States', url: 'https://example.com/us', snippet: 'Solar power includes commercial generation across the United States.', source: 'Example' },
    { title: 'Solar power in Texas', url: 'https://example.com/tx', snippet: 'Texas is a leader in commercial solar power generation.', source: 'Example' },
    { title: 'Big Star Solar Project', url: 'https://example.com/bigstar', snippet: 'The Big Star Solar Project is a photovoltaic plant in Texas.', source: 'Example' },
  ],
  TEXAS_TERMS,
);
check(
  '#43 ranking puts the exact Texas article first, generic US article last',
  RANKED[0].title === 'Solar power in Texas' && RANKED[RANKED.length - 1].title === 'Solar power in the United States',
  RANKED.map((r) => r.title).join(' | '),
);

// #42 + #43 — end to end: the full Texas set, people + wind + ISS
// included, must come out as a doc with ZERO off-topic sources.
const TEXAS_MIXED = [
  { title: 'Solar power in Texas', url: 'https://example.com/tx-solar', snippet: 'Texas is a leader in commercial solar power generation.', source: 'Example' },
  { title: 'Big Star Solar Project', url: 'https://example.com/bigstar', snippet: 'The Big Star Solar Project is a photovoltaic plant in Texas.', source: 'Example' },
  { title: 'Solar power in the United States', url: 'https://example.com/us-solar', snippet: 'Solar power includes commercial generation across the United States.', source: 'Example' },
  { title: 'John Northrup', url: 'https://example.com/northrup', snippet: 'John Northrup is an American singer and songwriter born in Texas who recorded songs about solar power.', source: 'Example' },
  { title: 'Damian Miller', url: 'https://example.com/miller', snippet: 'Damian Miller is an American actor born in Texas, known for his role in a film about solar energy.', source: 'Example' },
  { title: 'Roscoe Wind Farm', url: 'https://example.com/roscoe', snippet: 'The Roscoe Wind Farm is one of the largest wind farms in Texas, generating wind power for commercial customers.', source: 'Example' },
  { title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays for power.', source: 'Example' },
  { title: 'Solar power in India', url: 'https://example.com/india', snippet: 'India is expanding solar power capacity.', source: 'Example' },
  { title: 'Texas', url: 'https://example.com/texas', snippet: 'Texas is a state in the South Central United States.', source: 'Example' },
];
const { kept, dropped, flagged } = filterRelevant(TEXAS_MIXED, TEXAS_TERMS);
check(
  '#42+#43 filter keeps only the 3 solar sources from the 9-result Texas set',
  kept.length === 3 && kept.every((r) => /solar/i.test(r.title)),
  `kept: ${kept.map((r) => r.title).join(' | ')}`,
);
check(
  '#42+#43 filter drops 6 (3 off-topic + 2 people + 1 wind)',
  dropped.length === 6 && flagged.length === 3,
  `dropped ${dropped.length}, flagged ${flagged.length}`,
);
const texasReport = await runResearchReport(TEXAS_PROMPT, {
  searchFn: async () => ({ results: TEXAS_MIXED, sourcesUsed: ['Wikipedia'] }),
  fetchImpl: gatewayFetch('### Texas solar\n\nCommercial solar in Texas is growing fast.'),
});
check(
  '#42 Texas solar report returns zero off-topic sources',
  texasReport.sources.length === 3 &&
    texasReport.sources.every((s) => !/International Space Station|Solar power in India|^Texas$|Northrup|Miller|Wind Farm/i.test(s.title)),
  `sources: ${texasReport.sources.map((s) => s.title).join(' | ')}`,
);
check(
  '#43 Texas solar report cites the exact Texas article first',
  texasReport.sources[0].title === 'Solar power in Texas',
  texasReport.sources.map((s) => s.title).join(' | '),
);
check(
  '#43 report records the excluded non-evidence in its gather step',
  texasReport.steps[0].detail.includes('person-profile') && texasReport.steps[0].detail.includes('wind-farm'),
  texasReport.steps[0].detail,
);

// #42 — ONE re-query only: primary thin, refined supplies the rest,
// and the refined query is named in the step detail.
let searchCalls: string[] = [];
const branchingSearch = async (query: string) => {
  searchCalls.push(query);
  if (query === 'commercial ev charging in california') {
    return {
      results: [
        { title: 'Greenlane EV charging corridor', url: 'https://example.com/greenlane', snippet: 'Greenlane is building EV charging corridors for commercial trucks in California.', source: 'Example' },
        { title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays for power.', source: 'Example' },
      ],
      sourcesUsed: ['Wikipedia'],
    };
  }
  if (query === 'ev charging california') {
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
  '#42 exactly one re-query runs when the primary query is thin',
  searchCalls.length === 2 && searchCalls[1] === 'ev charging california',
  `calls: ${searchCalls.join(' | ')}`,
);
check(
  '#42 re-query supplies on-topic sources (>= 3)',
  evReport.sources.length >= 3,
  `sources: ${evReport.sources.map((s) => s.title).join(' | ')}`,
);

// #42 — zero relevant sources: honest failure, no document.
let threw = '';
try {
  await runResearchReport('commercial solar in Texas', {
    searchFn: async () => ({
      results: [
        { title: 'International Space Station', url: 'https://example.com/iss', snippet: 'The station uses solar arrays.', source: 'Example' },
        { title: 'Solar power in India', url: 'https://example.com/india', snippet: 'India is expanding solar capacity.', source: 'Example' },
        { title: 'John Northrup', url: 'https://example.com/northrup', snippet: 'John Northrup is an American singer born in Texas.', source: 'Example' },
      ],
      sourcesUsed: ['Wikipedia'],
    }),
    fetchImpl: gatewayFetch('x'),
  });
} catch (e) {
  threw = String((e as Error)?.message || e);
}
check(
  '#42 zero on-topic sources throws RESEARCH_NO_RELEVANT_SOURCES, no off-topic report',
  threw.includes('RESEARCH_NO_RELEVANT_SOURCES'),
  threw,
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll relevance regression checks passed (#42 + #43).');

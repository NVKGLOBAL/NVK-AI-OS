/**
 * ROUND 4 live relevance verification (NOT part of `npm test` — needs
 * real network: Wikipedia + the CODEXA gateway). Runs the exact
 * failing prompt plus two other topics through the real pipeline and
 * prints each report's source list. Verdicts:
 *  - every listed source was already relevance-filtered by the
 *    pipeline itself (title+snippet, >= 2 distinct query terms);
 *  - no listed source is one of the known off-topic titles from the
 *    live failure (ISS, Solar power in India, space timelines, NASA,
 *    a bare general article for the topic's place);
 *  - the findings actually mention the topic (Texas + solar,
 *    California + charging, heat pump + cold) and never admit the
 *    sources did not cover the topic.
 *
 * Run: npx tsx services/research_relevance_verify.ts
 */
import { runResearchReport, extractSearchQuery, significantTerms } from './researchReport';
import { documentStore } from './DocumentStore';

const TOPICS = [
  {
    prompt: 'Research commercial solar in Texas and create a supporting document',
    mustMention: [/texas/i, /solar/i],
    bannedTitles: [/international space station/i, /solar power in india/i, /timeline of/i, /\bNASA\b/, /^Texas$/],
  },
  {
    prompt: 'Research commercial EV charging in California and create a supporting document',
    mustMention: [/california/i, /charging/i],
    bannedTitles: [/international space station/i, /\bNASA\b/],
  },
  {
    prompt: 'Research residential heat pumps in cold climates and create a supporting document',
    mustMention: [/heat pump/i, /cold/i],
    bannedTitles: [/international space station/i, /\bNASA\b/],
  },
];

let failures = 0;
for (const t of TOPICS) {
  const query = extractSearchQuery(t.prompt);
  const terms = significantTerms(query);
  console.log(`\n=== ${t.prompt}\n    query: "${query}"  terms: [${terms.join(', ')}]`);
  try {
    const report = await runResearchReport(t.prompt);
    console.log(`    engine: ${report.analysisEngine}  sources: ${report.sources.length}`);
    for (const s of report.sources) {
      const banned = t.bannedTitles.some((re) => re.test(s.title));
      console.log(`    ${banned ? 'BANNED!! ' : 'ok       '} ${s.title} — ${s.url}`);
      if (banned) failures++;
    }
    if (report.sources.length < 2) {
      failures++;
      console.error(`    FAIL: only ${report.sources.length} source(s)`);
    }
    const doc = await documentStore.getDocument(report.documentId);
    const findings = (doc?.content.split('## Sources')[0] ?? '');
    for (const re of t.mustMention) {
      if (!re.test(findings)) {
        failures++;
        console.error(`    FAIL: findings never mention ${re}`);
      }
    }
    if (/No Direct Information/i.test(doc?.content ?? '') || /does not provide any information/i.test(doc?.content ?? '')) {
      failures++;
      console.error('    FAIL: document admits the sources did not cover the topic');
    }
    console.log(`    doc id: ${report.documentId}  (${doc?.content.length ?? 0} chars)`);
    console.log(`    findings preview: ${findings.replace(/\s+/g, ' ').slice(0, 300)}`);
  } catch (e) {
    failures++;
    console.error(`    FAIL: ${String((e as Error)?.message || e)}`);
  }
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll 3 topics produced on-topic reports.');

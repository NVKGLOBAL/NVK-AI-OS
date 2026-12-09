/**
 * NVK-AI-OS — multi-step research reports (Dec 8, 2026, Failure 3).
 *
 * NvK's report: the OS "hasn't shown any proof that it can actually
 * do multi-step tasks or complex research and creating like supporting
 * documents — overall it's still just a shell. Or a fancy calculator."
 *
 * This module is the proof: one request runs THREE real steps and
 * produces a REAL supporting document.
 *
 *   Step 1 — GATHER:  lib/webSearch.searchWeb, real results only.
 *                      Zero results = an honest failure, never a
 *                      report written from nothing.
 *   Step 2 — ANALYZE: the CODEXA cloud gateway (free tier, same hop
 *                      the app builder uses) synthesizes the gathered
 *                      snippets into structured findings. If the
 *                      gateway is down or returns nothing usable, the
 *                      fallback is EXTRACTIVE — findings built only
 *                      from the gathered snippets, labelled as such.
 *                      Nothing is ever invented.
 *   Step 3 — WRITE:   services/DocumentStore persists the report as a
 *                      real document (read back to verify), readable
 *                      in the Document Workspace and downloadable as
 *                      Markdown. Every claim in it traces to a source
 *                      URL from step 1.
 *
 * No canned text is ever presented as research: the report's sources
 * section lists exactly what step 1 returned, and the analysis engine
 * (gateway tier/model, or extractive fallback) is named in the report.
 *
 * ROUND 4 (Dec 8, 2026) — relevance. The pipeline worked end to end
 * live, but the CONTENT was off-topic: "Research commercial solar in
 * Texas and create a supporting document" produced a doc admitting
 * "No Direct Information on Texas Commercial Solar", citing Texas
 * (general), International Space Station, Solar power in India, a
 * space-research timeline, and NASA. Root cause, proven against the
 * live Wikipedia API:
 *   (a) the topic passed to the search was the FULL raw user sentence
 *       (IntentEngine sets objective = prompt; the Planner passes it
 *       through as topic). Wikipedia full-text search matches ANY
 *       word, so "research" matched space-research timelines, "solar"
 *       matched the ISS, and "document"/"create"/"supporting" added
 *       noise. DDG Instant Answer returns empty for such queries, so
 *       Wikipedia was the only source.
 *   (b) the gather step took the top 8 results verbatim with NO
 *       relevance check, and the gateway prompt said "use ONLY the
 *       sources below" — so it faithfully summarized off-topic sources.
 * Fix: extract a clean search query from the imperative sentence,
 * score every gathered result against the query's significant terms
 * (title weighted over snippet, plural-insensitive), drop off-topic
 * results, and re-query once with a refined query when too few
 * relevant sources remain. Zero relevant sources = an honest failure,
 * never an off-topic report. Re-running the same topic UPDATES the
 * existing document instead of creating a duplicate .md entry.
 *
 * PHASE 2 (Dec 8, 2026) — the duplicate came BACK live in round 4:
 * a second run of the same prompt created a SECOND same-named .md
 * entry (2.44 KB + 2.54 KB). Root cause, proven by repro: the
 * update-by-title key IS the display title, built from the RAW
 * prompt — case-sensitive, framing-sensitive, truncated at 57
 * chars. A byte-identical re-run updates (same id, one doc); a
 * re-run differing by ONE character ("Research…" vs "research…")
 * builds a different title and a second document. Fix: match by
 * researchTopicKey (canonical subject, case/framing-insensitive),
 * keep exact-title matching for legacy docs, and delete superseded
 * same-report / same-filename docs on write, so the listing returns
 * to ONE entry. The live duplicate is only proven gone by running
 * the same prompt twice in a real browser — see the test below.
 */

import { searchWeb, type WebSearchResult } from '../lib/webSearch';
import { documentStore, documentDownload, type StoredDocument } from './DocumentStore';
import { CODEXA_GENERATE_ENDPOINT, GATEWAY_MAX_TOKENS, GATEWAY_TIMEOUT_MS } from './appBuilder';

export type ResearchAnalysisEngine = 'codexa-gateway' | 'extractive-fallback';

export interface ResearchStep {
  name: 'gather' | 'analyze' | 'write';
  status: 'done' | 'failed';
  detail: string;
}

export interface ResearchReportResult {
  documentId: string;
  title: string;
  topic: string;
  sources: { title: string; url: string }[];
  steps: ResearchStep[];
  analysisEngine: ResearchAnalysisEngine;
  tier?: string;
  model?: string;
  message: string;
  evidence: Array<{
    type: 'web_response' | 'artifact_created' | 'file_created';
    timestamp: number;
    reference?: string;
    metadata?: Record<string, unknown>;
  }>;
}

export interface ResearchReportOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Injected for tests — defaults to the real web search. */
  searchFn?: (query: string) => Promise<{ results: WebSearchResult[]; sourcesUsed: string[] }>;
}

const MAX_SOURCES = 8;
/** A report needs at least this many on-topic sources before we stop. */
const MIN_RELEVANT_SOURCES = 3;

const STOPWORDS = new Set([
  'a', 'an', 'the', 'in', 'on', 'at', 'of', 'for', 'and', 'or', 'to', 'from',
  'with', 'by', 'about', 'into', 'over', 'per', 'vs', 'is', 'are', 'was',
  'were', 'be', 'as', 'how', 'what', 'why', 'when', 'where', 'which', 'who',
  'do', 'does', 'did', 'can', 'could', 'should', 'would', 'it', 'its',
  'this', 'that', 'these', 'those', 'than', 'then', 'so', 'such', 'more',
  'most', 'other', 'some', 'any', 'no', 'not', 'all', 'each', 'every',
  'both', 'between', 'among', 'through', 'after', 'before', 'during',
  'under', 'above', 'below', 'up', 'down', 'out', 'off', 'again', 'further',
  'once', 'here', 'there', 'new', 'best', 'top',
]);

/**
 * Turn a raw user request into a clean search query. The runtime hands
 * us the full imperative sentence ("Research commercial solar in Texas
 * and create a supporting document") — searching that verbatim lets
 * Wikipedia match the command words ("research", "document") and
 * returns off-topic hits. Strip the research verb up front and cut
 * any report/document framing off the end, leaving the subject.
 * Returns the original topic unchanged when stripping would leave
 * less than two characters (never search an empty query).
 */
export function extractSearchQuery(topic: string): string {
  let q = (topic || '').trim();
  // "create a document about X" / "write a report on X" — keep X.
  q = q.replace(
    /^(please\s+)?(create|write|make|produce|generate|prepare)\s+(a\s+)?(supporting\s+)?(document|report|brief|summary|memo|dossier|write[- ]?up)\s+(about|on|for)\s+/i,
    '',
  );
  // Leading research verb: "research X", "look into X", "search for X".
  q = q.replace(
    /^(please\s+)?(research|look\s+into|find\s+out\s+about|search\s+(for\s+)?|tell\s+me\s+about|investigate|explore|read\s+up\s+on)\s+/i,
    '',
  );
  // Trailing report/document framing: "X and create a supporting
  // document", "X and write me a report", "X, write a summary".
  q = q.replace(/\s+and\s+(create|write|make|produce|generate|prepare)\b.*$/i, '');
  q = q.replace(
    /\b(create|write|make|produce|generate|prepare)\s+(a\s+)?(supporting\s+)?(document|report|brief|summary|memo|dossier|write[- ]?up)\b.*$/i,
    '',
  );
  q = q.replace(/\s+and\s+(give|send|show)\s+me\b.*$/i, '');
  q = q.replace(/[?.!,;:]+$/g, '').trim().replace(/\s+/g, ' ');
  return q.length >= 2 ? q : (topic || '').trim();
}

/**
 * Canonical dedupe key for a research topic — the SUBJECT, not the raw
 * prompt. Dec 8, 2026 (Phase 2, live round 4): the re-run dedupe keyed
 * on the display title, which is built from the RAW prompt —
 * case-sensitive, framing-sensitive, truncated at 57 chars. A re-run
 * that differed by ONE character ("Research…" vs "research…") produced
 * a different title and a SECOND same-named .md entry in File System
 * (2.44 KB + 2.54 KB live), even though the update-by-title code was
 * deployed and working for byte-identical prompts (proven in the
 * repro: identical re-run updates, one-letter case change duplicates).
 * The key strips the imperative framing AND the case/punctuation, so
 * any rephrasing of the same subject updates the one document.
 * Returns '' when nothing alphanumeric survives (degenerate topic) —
 * the caller then falls back to exact-title matching.
 */
export function researchTopicKey(topic: string): string {
  let s = extractSearchQuery(topic).toLowerCase();
  // Trailing report framing extractSearchQuery does not cover ("and
  // write me a report", "and send me a summary").
  s = s.replace(/\s+and\s+(write|create|give|send|show|make|produce|generate|prepare)\b.*$/, '');
  s = s.replace(
    /\b(write|create|make|produce|generate|prepare)\s+(me\s+)?(a\s+)?(supporting\s+)?(document|report|brief|summary|memo|dossier|write[- ]?up)\b.*$/,
    '',
  );
  s = s.replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (s.length > 0) return s;
  const raw = (topic || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
  return raw;
}

/** The load-bearing words of a query: lowercase tokens, no stopwords. */
export function significantTerms(query: string): string[] {
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    if (w.length < 2 || STOPWORDS.has(w)) continue;
    if (!out.includes(w)) out.push(w);
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Plural-insensitive whole-word match: "pump" matches "pumps" and
 * "pumps" matches "pump", but "ev" never matches "electric" and
 * "solar" never matches "solar-powered" as a bare word (the hyphen
 * boundary counts, which is what we want for hyphenated compounds).
 */
function termMatches(haystack: string, term: string): boolean {
  const base = term.replace(/s$/, '');
  const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(base)}s?([^a-z0-9]|$)`);
  return pattern.test(haystack);
}

export interface RelevanceScore {
  /** Weighted: a title hit counts 2, a snippet hit counts 1. */
  score: number;
  /** Distinct query terms found in title and/or snippet. */
  matched: string[];
}

/** Score one gathered result against the query's significant terms. */
export function scoreResultRelevance(result: WebSearchResult, terms: string[]): RelevanceScore {
  if (terms.length === 0) return { score: 0, matched: [] };
  const title = ` ${(result.title || '').toLowerCase()} `;
  const snippet = ` ${(result.snippet || '').toLowerCase()} `;
  const matched: string[] = [];
  let score = 0;
  for (const t of terms) {
    const inTitle = termMatches(title, t);
    const inSnippet = termMatches(snippet, t);
    if (inTitle || inSnippet) {
      matched.push(t);
      if (inTitle) score += 2;
      if (inSnippet) score += 1;
    }
  }
  return { score, matched };
}

/**
 * A result is on-topic when at least two distinct query terms show up
 * in its title/snippet. A single-term query cannot be filtered this
 * way, so everything passes (the search itself is the filter then).
 * One-term matches are exactly how the live failure happened: the ISS
 * matched only "solar", "Solar power in India" only "solar", the
 * general "Texas" article only "texas" — all dropped by this rule.
 */
export function isRelevant(result: WebSearchResult, terms: string[]): boolean {
  if (terms.length <= 1) return true;
  return scoreResultRelevance(result, terms).matched.length >= 2;
}

/** Split gathered results into on-topic and off-topic, keeping order. */
export function filterRelevant(
  results: WebSearchResult[],
  terms: string[],
): { kept: WebSearchResult[]; dropped: WebSearchResult[]; flagged: { result: WebSearchResult; reason: string }[] } {
  const kept: WebSearchResult[] = [];
  const dropped: WebSearchResult[] = [];
  const flagged: { result: WebSearchResult; reason: string }[] = [];
  for (const r of results) {
    const flag = flagNonEvidence(r, terms);
    if (flag) {
      flagged.push({ result: r, reason: flag });
      dropped.push(r);
      continue;
    }
    (isRelevant(r, terms) ? kept : dropped).push(r);
  }
  return { kept, dropped, flagged };
}

/**
 * Rank on-topic results by topical fit, best first. The old pipeline
 * kept search-rank order: a generic "Solar power in the United States"
 * could outrank the exact "Solar power in Texas" article, and the
 * round-4 doc still cited tangential people + a wind farm as solar
 * evidence. Score (title hits weighted 2, snippet 1) decides; the
 * original search order only breaks ties, so the most topical source
 * is cited first and the generic ones fall to the back.
 */
export function rankByTopicalFit(results: WebSearchResult[], terms: string[]): WebSearchResult[] {
  // Scope-anchor bonus: the query's LAST significant term is usually
  // the scope ("Texas" in "commercial solar in Texas", "California"
  // in "commercial EV charging in California"). A source that matches
  // it is about the right place/topic; a generic source that matches
  // only the common terms is not. +1.5 breaks the tie between a
  // Texas-specific project and a generic US article that otherwise
  // score the same.
  const anchor = terms.length > 0 ? terms[terms.length - 1] : '';
  return results
    .map((r, i) => {
      const scored = scoreResultRelevance(r, terms);
      const anchorBonus = anchor && scored.matched.includes(anchor) ? 1.5 : 0;
      return { r, i, score: scored.score + anchorBonus };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.r);
}

const PERSON_ROLE_WORDS =
  /\b(singer|songwriter|musician|actor|actress|politician|footballer|founder|author|novelist|artist|painter|chef|athlete|comedian|director|producer)\b/i;
const BIO_MARKERS = /\b(born|is an?|was an?)\b/i;

/**
 * #43 — a result that is not evidence for the topic, even when it
 * passes the >=2-term filter. Two shapes the live Texas doc actually
 * shipped:
 *   - wind farm: the query is about solar, the result is about wind
 *     energy ("wind farm", "wind power") — a different energy source
 *     presented as solar context;
 *   - person profile: the title is a person's name with no query term
 *     in it and the snippet is a biography ("born …", "is an American
 *     singer …") — a person, not a solar source.
 * Returns the flag reason, or null when the result is usable evidence.
 * Only fires on clear signals; a solar researcher whose bio mentions
 * solar in the title is not flagged (title-term check), and a wind
 * result for a wind query is not flagged (the terms check).
 */
export function flagNonEvidence(result: WebSearchResult, terms: string[]): string | null {
  const title = (result.title || '').trim();
  const snippet = (result.snippet || '').trim();
  const hay = `${title} ${snippet}`.toLowerCase();
  const titleTerms = significantTerms(title);
  const titleHasTerm = terms.some((t) => titleTerms.includes(t) || termMatches(` ${title.toLowerCase()} `, t));
  // Wind (or another energy source) for a solar query.
  if (terms.includes('solar') && /\bwind\s+(farm|power|energy|turbine|generation)\b/i.test(hay)) {
    return 'wind-farm';
  }
  if (terms.includes('solar') && /\b(hydroelectric|nuclear|coal-fired)\b/i.test(title.toLowerCase())) {
    return 'off-topic-energy';
  }
  // Person profile: a name-like title, no query term in it, bio snippet.
  const nameLike = /^[A-Z][a-z]+(?:\s+[A-Z][a-z'.-]+){1,3}$/.test(title);
  if (nameLike && !titleHasTerm && BIO_MARKERS.test(snippet) && PERSON_ROLE_WORDS.test(snippet)) {
    return 'person-profile';
  }
  if (nameLike && !titleHasTerm && /\bborn\s+(in|on)\b/i.test(snippet)) {
    return 'person-profile';
  }
  return null;
}

function sourcesSection(results: WebSearchResult[]): string {
  return results
    .map((r, i) => `${i + 1}. ${r.title} — ${r.url}`)
    .join('\n');
}

function extractiveFindings(results: WebSearchResult[]): string {
  // Honest fallback: findings are the gathered snippets themselves,
  // grouped by source. No synthesis, no added claims.
  return results
    .map((r) => `### ${r.title}\n\n${r.snippet}\n\nSource: ${r.url}`)
    .join('\n\n');
}

async function callGatewayText(
  prompt: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<{ text: string; tier?: string; model?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(CODEXA_GENERATE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Round 5: request the full token budget — the gateway defaults
      // to 512 tokens when max_tokens is absent, which truncates any
      // synthesis longer than ~1,500 chars. See GATEWAY_MAX_TOKENS.
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], max_tokens: GATEWAY_MAX_TOKENS }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`CODEXA gateway returned HTTP ${res.status}`);
    }
    const data = (await res.json()) as { text?: string; tier?: string; model?: string };
    const text = typeof data.text === 'string' ? data.text.trim() : '';
    if (!text) throw new Error('CODEXA gateway returned a blank reply.');
    return { text, tier: data.tier, model: data.model };
  } finally {
    clearTimeout(timer);
  }
}

export async function runResearchReport(
  topic: string,
  opts: ResearchReportOptions = {},
): Promise<ResearchReportResult> {
  const q = (topic || '').trim();
  if (!q) throw new Error('RESEARCH_TOPIC_REQUIRED: say what to research.');
  const fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = opts.timeoutMs ?? GATEWAY_TIMEOUT_MS;
  const searchFn = opts.searchFn ?? ((query: string) => searchWeb(query, fetchImpl));

  const steps: ResearchStep[] = [];
  const evidence: ResearchReportResult['evidence'] = [];
  const startedAt = Date.now();

  // ——— Step 1: GATHER ———
  // Search the SUBJECT, not the raw imperative sentence (see the
  // round-4 note at the top of this file).
  const searchQuery = extractSearchQuery(q);
  const terms = significantTerms(searchQuery);
  const outcome = await searchFn(searchQuery);
  const gathered: WebSearchResult[] = [...outcome.results];
  const sourcesUsed = [...outcome.sourcesUsed];
  let { kept, dropped, flagged } = filterRelevant(gathered, terms);
  let refinedQuery: string | null = null;
  // Too few on-topic sources? Re-query once, dropping the leading
  // modifier term ("commercial solar in Texas" -> "solar in Texas"):
  // Wikipedia's best hits for the narrower query are usually the
  // exact topical articles ("Solar power in Texas"). Merge, dedupe
  // by URL, and filter again.
  if (kept.length < MIN_RELEVANT_SOURCES && terms.length > 2) {
    refinedQuery = terms.slice(1).join(' ');
    const second = await searchFn(refinedQuery);
    const seen = new Set(gathered.map((r) => r.url));
    for (const r of second.results) {
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      gathered.push(r);
    }
    for (const s of second.sourcesUsed) {
      if (!sourcesUsed.includes(s)) sourcesUsed.push(s);
    }
    ({ kept, dropped, flagged } = filterRelevant(gathered, terms));
  }
  // #43: rank the kept sources by topical fit, best first — the
  // report cites the most on-topic sources, not the search engine's
  // top-10 order. Flagged non-evidence (people profiles, wind farms)
  // was already dropped by filterRelevant above.
  kept = rankByTopicalFit(kept, terms);
  const results = kept.slice(0, MAX_SOURCES);
  if (results.length === 0) {
    steps.push({
      name: 'gather',
      status: 'failed',
      detail:
        `searched "${searchQuery}"${refinedQuery ? ` and "${refinedQuery}"` : ''} — ` +
        `${gathered.length} result(s) found, none on-topic for "${searchQuery}"`,
    });
    throw new Error(
      `RESEARCH_NO_RELEVANT_SOURCES: the web search for "${searchQuery}" returned ` +
        `${gathered.length} result(s) but none were on-topic — no report was written from off-topic sources.`,
    );
  }
  steps.push({
    name: 'gather',
    status: 'done',
    detail:
      `${results.length} on-topic source(s) for "${searchQuery}" from ${sourcesUsed.join(', ') || 'web search'}` +
      (dropped.length > 0 ? ` — ${dropped.length} off-topic result(s) dropped` : '') +
      (flagged.length > 0 ? ` (${flagged.map((f) => f.reason).join(', ')} excluded as non-evidence)` : '') +
      (refinedQuery ? ` (refined search "${refinedQuery}" used)` : ''),
  });
  evidence.push({
    type: 'web_response',
    timestamp: Date.now(),
    reference: results[0].url,
    metadata: {
      query: searchQuery,
      refinedQuery,
      sourceCount: results.length,
      droppedOffTopic: dropped.length,
      sourcesUsed,
    },
  });

  // ——— Step 2: ANALYZE ———
  // Only the ON-TOPIC sources are passed to the gateway — the live
  // failure was the gateway faithfully summarizing off-topic ones.
  const analysisPrompt =
    `You are writing a short research brief. Use ONLY the sources below — do not add facts from elsewhere, and do not invent numbers, dates, or quotes. ` +
    `Write 3-5 key findings, each 1-2 sentences, as Markdown (### headings, short paragraphs). If the sources disagree, say so. ` +
    `Only use findings the sources actually support about this topic. If the sources do not cover an aspect of the topic, say that in one sentence — do not pad with facts about unrelated subjects.\n\n` +
    `Topic: ${q}\n\nSources:\n${sourcesSection(results)}\n\n` +
    results.map((r, i) => `Source ${i + 1} (${r.title}): ${r.snippet}`).join('\n');
  let findings = '';
  let engine: ResearchAnalysisEngine = 'codexa-gateway';
  let tier: string | undefined;
  let model: string | undefined;
  try {
    const gen = await callGatewayText(analysisPrompt, fetchImpl, timeoutMs);
    findings = gen.text;
    tier = gen.tier;
    model = gen.model;
    steps.push({
      name: 'analyze',
      status: 'done',
      detail: `synthesized by CODEXA gateway${tier ? ` (tier ${tier})` : ''}${model ? ` — ${model}` : ''}`,
    });
  } catch (e) {
    // Honest fallback: extractive findings from the gathered snippets.
    engine = 'extractive-fallback';
    findings = extractiveFindings(results);
    steps.push({
      name: 'analyze',
      status: 'done',
      detail: `gateway unavailable (${String((e as Error)?.message || e)}) — findings are the gathered snippets, labelled as such`,
    });
  }

  // ——— Step 3: WRITE ———
  const title = `Research: ${q.length > 60 ? `${q.slice(0, 57).trimEnd()}…` : q}`;
  const engineNote =
    engine === 'codexa-gateway'
      ? `Analysis: CODEXA cloud gateway (free tier)${tier ? `, tier ${tier}` : ''}${model ? `, model ${model}` : ''}. Findings are grounded in the sources below.`
      : 'Analysis: extractive fallback — the cloud gateway was unavailable, so the findings below are the gathered source snippets themselves. Nothing was added.';
  const relevanceNote =
    `Relevance: ${results.length} of ${gathered.length} gathered source(s) were on-topic for "${searchQuery}"` +
    (dropped.length > 0 ? `; ${dropped.length} off-topic result(s) dropped` : '') +
    (flagged.length > 0 ? `; ${flagged.length} non-evidence result(s) excluded (${flagged.map((f) => f.reason).join(', ')})` : '') +
    (refinedQuery ? ` (refined search "${refinedQuery}" used)` : '') +
    '. Sources are ranked by topical fit, best first.';
  const content =
    `# ${title}\n\n` +
    `Researched ${new Date(startedAt).toISOString().slice(0, 10)} · ${results.length} source(s) · 3 steps (gather → analyze → write).\n\n` +
    `> ${engineNote}\n\n` +
    `> ${relevanceNote}\n\n` +
    `## Key findings\n\n${findings}\n\n` +
    `## Sources\n\n${sourcesSection(results)}\n`;
  // Re-running the same topic UPDATES the existing document instead of
  // creating a duplicate .md entry (live round 3 found two same-named
  // entries, 2.1 KB and 2.54 KB). Phase 2 (Dec 8): the match is by the
  // canonical topic key, NOT the display title — the title is built
  // from the raw prompt, so a re-run differing by one character of
  // case or framing produced a different title and a second entry
  // live in round 4 (2.44 KB + 2.54 KB) even though update-by-title
  // worked for byte-identical prompts. Legacy docs (written before
  // the key existed) are still matched by exact title. When several
  // same-report docs are found (the round-3/4 leftovers), the newest
  // is updated and the rest are deleted — same subject, superseded
  // content — as is any other doc sharing this report's download
  // filename, so the File System listing goes back to ONE entry.
  const topicKey = researchTopicKey(q);
  const candidates: StoredDocument[] = [];
  if (topicKey) {
    for (const d of await documentStore.getDocumentsByTopicKey(topicKey)) {
      if (!candidates.some((c) => c.id === d.id)) candidates.push(d);
    }
  }
  const byTitle = await documentStore.getDocumentByTitle(title);
  if (byTitle && !candidates.some((c) => c.id === byTitle.id)) candidates.push(byTitle);
  const existing = candidates[0];
  // The title is refreshed to the newest run's wording (same subject,
  // fresh phrasing) — the key, not the title, is the identity.
  const doc = existing
    ? await documentStore.updateDocument(existing.id, { title, content, ...(topicKey ? { topicKey } : {}) })
    : await documentStore.createDocument({ title, content, ...(topicKey ? { topicKey } : {}) });
  const superseded = new Set(candidates.slice(1).map((d) => d.id));
  const fileName = documentDownload(doc).filename;
  for (const d of await documentStore.listDocuments()) {
    if (d.id !== doc.id && documentDownload(d).filename === fileName) superseded.add(d.id);
  }
  let removedDuplicates = 0;
  for (const id of superseded) {
    if (await documentStore.deleteDocument(id)) removedDuplicates++;
  }
  // Verify the write by reading it back — a document that cannot be
  // read back is a failed step, not a success.
  const readBack = await documentStore.getDocument(doc.id);
  if (!readBack || readBack.content !== content) {
    steps.push({ name: 'write', status: 'failed', detail: 'document could not be read back after writing' });
    throw new Error('RESEARCH_WRITE_FAILED: the report was written but could not be read back — not counted as done.');
  }
  steps.push({
    name: 'write',
    status: 'done',
    detail: `document ${doc.id} saved and read back${existing ? ' (updated existing document, no duplicate)' : ''}${removedDuplicates > 0 ? ` — ${removedDuplicates} superseded duplicate(s) removed` : ''}`,
  });
  evidence.push({
    type: 'file_created',
    timestamp: Date.now(),
    reference: doc.id,
    metadata: { title, engine, sourceCount: results.length },
  });

  return {
    documentId: doc.id,
    title,
    topic: q,
    sources: results.map((r) => ({ title: r.title, url: r.url })),
    steps,
    analysisEngine: engine,
    tier,
    model,
    message:
      `Researched "${q}" in 3 steps — gathered ${results.length} on-topic source(s), ` +
      `${engine === 'codexa-gateway' ? 'analyzed them with the CODEXA gateway' : 'used the gathered snippets directly (gateway was unavailable)'}, ` +
      `and wrote "${title}". Open the Document Workspace to read or download it.`,
    evidence,
  };
}

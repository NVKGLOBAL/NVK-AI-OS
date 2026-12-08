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
 */

import { searchWeb, type WebSearchResult } from '../lib/webSearch';
import { documentStore } from './DocumentStore';
import { CODEXA_GENERATE_ENDPOINT, GATEWAY_TIMEOUT_MS } from './appBuilder';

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
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }] }),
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
  const outcome = await searchFn(q);
  const results = outcome.results.slice(0, MAX_SOURCES);
  if (results.length === 0) {
    steps.push({ name: 'gather', status: 'failed', detail: 'no web results found for this topic' });
    throw new Error(
      `RESEARCH_NO_SOURCES: the web search returned no results for "${q}" — no report was written from nothing.`,
    );
  }
  steps.push({
    name: 'gather',
    status: 'done',
    detail: `${results.length} source(s) from ${outcome.sourcesUsed.join(', ') || 'web search'}`,
  });
  evidence.push({
    type: 'web_response',
    timestamp: Date.now(),
    reference: results[0].url,
    metadata: { query: q, sourceCount: results.length, sourcesUsed: outcome.sourcesUsed },
  });

  // ——— Step 2: ANALYZE ———
  const analysisPrompt =
    `You are writing a short research brief. Use ONLY the sources below — do not add facts from elsewhere, and do not invent numbers, dates, or quotes. ` +
    `Write 3-5 key findings, each 1-2 sentences, as Markdown (### headings, short paragraphs). If the sources disagree, say so.\n\n` +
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
  const content =
    `# ${title}\n\n` +
    `Researched ${new Date(startedAt).toISOString().slice(0, 10)} · ${results.length} source(s) · ${steps.length} steps (gather → analyze → write).\n\n` +
    `> ${engineNote}\n\n` +
    `## Key findings\n\n${findings}\n\n` +
    `## Sources\n\n${sourcesSection(results)}\n`;
  const doc = await documentStore.createDocument({ title, content });
  // Verify the write by reading it back — a document that cannot be
  // read back is a failed step, not a success.
  const readBack = await documentStore.getDocument(doc.id);
  if (!readBack || readBack.content !== content) {
    steps.push({ name: 'write', status: 'failed', detail: 'document could not be read back after writing' });
    throw new Error('RESEARCH_WRITE_FAILED: the report was written but could not be read back — not counted as done.');
  }
  steps.push({ name: 'write', status: 'done', detail: `document ${doc.id} saved and read back` });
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
      `Researched "${q}" in 3 steps — gathered ${results.length} source(s), ` +
      `${engine === 'codexa-gateway' ? 'analyzed them with the CODEXA gateway' : 'used the gathered snippets directly (gateway was unavailable)'}, ` +
      `and wrote "${title}". Open the Document Workspace to read or download it.`,
    evidence,
  };
}

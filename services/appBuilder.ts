/**
 * NVK-AI-OS — the app builder (Dec 8, 2026 builder upgrade).
 *
 * WHY THIS EXISTS — measured, not assumed. The shipped `software.generate`
 * capability emitted the same 386-character canned React template for
 * every prompt ("Make a chess game" and "track my todos" got identical
 * code except the title) and reported `verified: true`. NvK reported
 * Dec 8 that clicking "make a chess game" creates no code, no app, no
 * preview. That was the failure: a template pretending to be a model.
 *
 * THE BUILDER IS A HYBRID, AND EVERY APP SAYS WHICH ENGINE MADE IT:
 *
 *  1. VERIFIED TEMPLATES (services/appTemplates.ts) — hand-written,
 *     jsdom-tested single-file apps (chess, todo, calculator, pomodoro). No
 *     model, no network, no key, no spend. Always works. The UI
 *     labels them "Verified template — runs fully offline".
 *
 *  2. CODEXA CLOUD GATEWAY — for prompts no template covers. The OS
 *     already calls CODEXA's free, keyless worker for images
 *     (lib/imageGeneration.ts); this uses the same hop for text
 *     (POST /ai/generate, free tier). The generated file is validated
 *     (must parse, must be complete, no external scripts) with ONE
 *     repair retry, or the builder fails honestly and says why. The
 *     UI labels these "CODEXA cloud gateway (free tier)". A toggle in
 *     the App Preview panel turns the gateway off — then novel prompts
 *     fail honestly instead of silently calling out.
 *
 * Nothing here is silent: an app that needed the cloud says so, an
 * app that failed says why, and `verified` is only true for a file
 * that passed validation.
 */

import { detectTemplate } from './appTemplates';

export const CODEXA_WORKER_BASE = 'https://codexa.nvkglobal.workers.dev';
export const CODEXA_GENERATE_ENDPOINT = `${CODEXA_WORKER_BASE}/ai/generate`;
export const GATEWAY_TIMEOUT_MS = 45_000;
export const APP_MAX_BYTES = 400_000;
export const CLOUD_FLAG_KEY = 'nvk-app-builder-cloud';

export type AppEngine = 'verified-template' | 'codexa-gateway';

export interface BuiltApp {
  id: string;
  title: string;
  html: string;
  engine: AppEngine;
  /** Human-readable engine label for the UI — never a bare code. */
  engineLabel: string;
  templateId: string | null;
  features: string[];
  /** Gateway tier/model that answered, when the gateway was used. */
  tier?: string;
  model?: string;
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** The cloud toggle. Default ON; the App Preview panel exposes it. */
export function readCloudEnabled(): boolean {
  try {
    if (typeof localStorage === 'undefined') return true;
    const v = localStorage.getItem(CLOUD_FLAG_KEY);
    return v === null ? true : v !== 'off';
  } catch {
    return true;
  }
}

export function setCloudEnabled(on: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CLOUD_FLAG_KEY, on ? 'on' : 'off');
    }
  } catch {
    /* storage unavailable — the in-memory default stands */
  }
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function titleFromPrompt(prompt: string, fallback: string): string {
  const t = (prompt || '').trim().replace(/\s+/g, ' ');
  if (!t) return fallback;
  return t.length > 48 ? `${t.slice(0, 45).trimEnd()}…` : t;
}

/** Strict checks on a generated single-file app. No execution, ever. */
export function validateAppHtml(html: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (typeof html !== 'string' || html.trim().length === 0) {
    return { ok: false, errors: ['empty output'] };
  }
  if (html.length > APP_MAX_BYTES) errors.push(`file too large (${html.length} bytes, max ${APP_MAX_BYTES})`);
  const lower = html.toLowerCase();
  if (!/<!doctype html>/i.test(html)) errors.push('missing <!DOCTYPE html>');
  if (!lower.includes('</html>')) errors.push('truncated — no closing </html>');
  if (/<script[^>]+src\s*=/.test(html)) errors.push('external <script src> — apps must be self-contained');
  if (/<link[^>]+href\s*=\s*["']https?:/.test(html)) errors.push('external <link> stylesheet — apps must be self-contained');
  if (/<img[^>]+src\s*=\s*["']https?:/.test(html)) errors.push('external <img src> — apps must be self-contained');
  if (html.includes('<?')) errors.push('server-side code (<?) in a static file');
  if (html.includes('Interactive workspace initialized successfully')) {
    errors.push('degenerate placeholder output');
  }
  // #38: the local three.js sandbox runtime is an import map, not an
  // external script. It must map 'three' to the local
  // ./three-sandbox/ copy — a CDN import map is rejected, and the map
  // itself must be valid JSON.
  const importMaps = [...html.matchAll(/<script[^>]*type\s*=\s*["']importmap["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const m of importMaps) {
    try {
      const parsed = JSON.parse(m[1]) as { imports?: Record<string, string> };
      const three = parsed?.imports?.['three'] ?? '';
      if (!three.includes('three-sandbox/three.module.min.js') || /^https?:\/\//i.test(three)) {
        errors.push('import map must point "three" at the local ./three-sandbox/three.module.min.js — no CDN');
      }
    } catch {
      errors.push('import map is not valid JSON');
    }
  }
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)];
  if (scripts.length === 0) errors.push('no inline <script> — the app has no behavior');
  for (const m of scripts) {
    const tag = m[0];
    const code = m[1];
    if (/type\s*=\s*["']importmap["']/i.test(tag)) continue; // validated above, not JS
    if (!code || !code.trim()) continue;
    try {
      // Syntax check only — `new Function` parses without executing.
      // Module scripts use `import`/`export`, which `new Function`
      // rejects: strip the import/export lines first (the import map
      // above already pins what 'three' resolves to).
      const classic = /type\s*=\s*["']module["']/i.test(tag)
        ? code
            .replace(/\bimport\s+[\s\S]*?from\s*['"][^'"]+['"];?/g, '')
            .replace(/\bimport\s+['"][^'"]+['"];?/g, '')
            .replace(/\bexport\s+(default\s+)?/g, '')
        : code;
      new Function(classic);
    } catch (e) {
      errors.push(`JavaScript syntax error: ${String((e as Error)?.message || e)}`);
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Pull the HTML file out of a model reply (fences, prose, or raw). */
export function extractHtml(text: string): string | null {
  if (!text) return null;
  let t = text.trim();
  const fenced = t.match(/```(?:html)?\s*([\s\S]*?)```/i);
  if (fenced) t = fenced[1].trim();
  const start = t.search(/<!doctype html>/i);
  if (start < 0) return null;
  const end = t.toLowerCase().lastIndexOf('</html>');
  if (end < 0) return null;
  return t.slice(start, end + '</html>'.length);
}

export function buildGatewayPrompt(request: string): string {
  return (
    `Build a complete single-file HTML web app for this request: ${request}\n\n` +
    `Rules:\n` +
    `- ONE file. Inline CSS in <style> and JavaScript in <script> only — no external scripts, styles, fonts, or images.\n` +
    `- Start with <!DOCTYPE html> and end with </html>. The file must be COMPLETE.\n` +
    `- It must be a WORKING app with real interactive functionality for the request — not a placeholder, not a landing page, not a heading that says it is initialized.\n` +
    `- Keep it compact (under ~150 lines, minimal CSS, short names) — the reply length is limited, so a long file gets cut off.\n` +
    `- For 3D apps: use the LOCAL three.js runtime — include <script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script> and import from 'three' and 'three/addons/controls/OrbitControls.js'. Never a CDN, never an external script.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

/** True when a model reply started as an HTML file but never finished it. */
export function looksTruncated(text: string): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return lower.includes('<!doctype html>') && !lower.includes('</html>');
}

export interface GatewayResult {
  html: string;
  tier?: string;
  model?: string;
}

/** Raw gateway text call (no HTML extraction) — the split path needs
 * part 1, which is HTML with no </html> by design. */
export async function callCodexaText(
  prompt: string,
  fetchImpl: FetchFn,
  timeoutMs: number = GATEWAY_TIMEOUT_MS,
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
      throw new Error(`CODEXA gateway returned HTTP ${res.status} — the cloud model did not answer.`);
    }
    const data = (await res.json()) as { text?: string; tier?: string; model?: string; notice?: string | null };
    return { text: typeof data.text === 'string' ? data.text : '', tier: data.tier, model: data.model };
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') {
      throw new Error(`CODEXA gateway timed out after ${Math.round(timeoutMs / 1000)}s — the cloud model did not answer in time.`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

export async function callCodexaGenerate(
  request: string,
  fetchImpl: FetchFn,
  timeoutMs: number = GATEWAY_TIMEOUT_MS,
): Promise<GatewayResult> {
  const { text: replyText, tier, model } = await callCodexaText(buildGatewayPrompt(request), fetchImpl, timeoutMs);
  const html = extractHtml(replyText);
  if (!html) {
    // Dec 8, 2026: tell truncation apart from a non-HTML reply. The
    // Workers AI model has a bounded output: a long app starts with
    // <!DOCTYPE html> and gets cut off before </html>. The repair
    // retry needs to know that (write it SHORTER), not just "no HTML".
    if (looksTruncated(replyText)) {
      throw new Error('TRUNCATED: the reply started as HTML but was cut off before </html> — the file was incomplete.');
    }
    throw new Error('CODEXA gateway answered but returned no HTML file (blank or unparsable reply).');
  }
  return { html, tier, model };
}

/** Split-output marker: part 1 ends with this exact line, part 2 continues after it. */
export const SPLIT_MARKER = '<!--NVK_PART_SPLIT-->';

export function buildPart1Prompt(request: string, compact = false): string {
  return (
    `Write PART 1 of a complete single-file HTML web app for this request: ${request}\n\n` +
    `Rules:\n` +
    `- ONE file. Inline CSS in <style> and JavaScript in <script> only — no external scripts, styles, fonts, or images.\n` +
    `- Start with <!DOCTYPE html>. Write the <head>, the CSS, the body HTML, and the FIRST HALF of the <script> — then STOP.\n` +
    `- End part 1 with the exact line ${SPLIT_MARKER} on its own line and stop there. Do NOT write </script>, </body> or </html> in part 1.\n` +
    `- Stop at the end of a COMPLETE statement — never in the middle of an if/for/switch block or an expression. Part 2 continues from a clean boundary.\n` +
    `- Keep part 1 under ${compact ? '70' : '100'} lines, minimal CSS, short names.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

export function buildPart2Prompt(request: string, part1Tail: string, declared?: { names: string[]; elementIds: string[] }): string {
  const declaredNote =
    declared && (declared.names.length > 0 || declared.elementIds.length > 0)
      ? `\nAlready in part 1 — USE these, do NOT re-declare them:\n` +
        (declared.names.length > 0 ? `- Variables/functions already declared: ${declared.names.join(', ')}\n` : '') +
        (declared.elementIds.length > 0 ? `- Element ids already in the page: ${declared.elementIds.join(', ')} — only call getElementById on these ids\n` : '') +
        `If you need a new variable, give it a name not in the list above.\n`
      : '';
  return (
    `Continue PART 2 of the single-file HTML web app for this request: ${request}\n\n` +
    `The end of part 1 was:\n${part1Tail}\n` +
    declaredNote +
    `\nRules:\n` +
    `- Return ONLY the continuation, starting right after ${SPLIT_MARKER}: finish the <script>, then close </script>, </body> and </html>.\n` +
    `- Do NOT repeat the doctype, <head>, CSS or body HTML from part 1, and do NOT repeat ${SPLIT_MARKER}.\n` +
    `- Inline JavaScript only — no external scripts. Keep it compact: under 80 lines.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

/**
 * Names part 1 already declared (var/let/const/function) and the
 * element ids it references — so part 2 neither re-declares them
 * ("Identifier 'habits' has already been declared") nor uses names
 * part 1 never created ("habits is not defined", null
 * addEventListener on a missing id). Live Dec 8: blind part 2s were
 * the main split failure mode.
 */
export function declaredInPart1(code: string): { names: string[]; elementIds: string[] } {
  const names = new Set<string>();
  const decl = /(?:^|[;{}])\s*(?:var|let|const)\s+([A-Za-z_$][\w$]*)/gm;
  let m: RegExpExecArray | null;
  while ((m = decl.exec(code)) !== null) names.add(m[1]);
  const fnDecl = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  while ((m = fnDecl.exec(code)) !== null) names.add(m[1]);
  const fnExpr = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*function\b/g;
  while ((m = fnExpr.exec(code)) !== null) names.add(m[1]);
  const ids = new Set<string>();
  const idRe = /getElementById\(\s*['"]([^'"]+)['"]\s*\)/g;
  while ((m = idRe.exec(code)) !== null) ids.add(m[1]);
  const idAttr = /id\s*=\s*["']([^"']+)["']/g;
  while ((m = idAttr.exec(code)) !== null) ids.add(m[1]);
  return { names: [...names], elementIds: [...ids] };
}

/**
 * Assemble split parts into one file. Part 2 often repeats a doctype
 * or re-opens the script tag despite the prompt — strip a leading
 * doctype/head/body and a leading </script> opener duplication, then
 * join at the marker. Returns null when either part is missing.
 */
export function assembleSplitParts(part1: string, part2: string): string | null {
  if (!part1 || !part2) return null;
  const fenced = (t: string) => {
    const m = t.match(/```(?:html)?\s*([\s\S]*?)```/i);
    return m ? m[1].trim() : t.trim();
  };
  let p1 = fenced(part1);
  let p2 = fenced(part2);
  const markerAt = p1.indexOf(SPLIT_MARKER);
  if (markerAt >= 0) p1 = p1.slice(0, markerAt).trimEnd();
  // Part 2 must not re-open the document or the script.
  p2 = p2.replace(/^\s*<!doctype html>[\s\S]*?<body[^>]*>/i, '').replace(/^\s*<script[^>]*>/i, '');
  // If part 1 ended mid-script, part 2 must not close a script it
  // never opened — a leading </script> in part 2 after stripping is
  // kept only when part 1 already closed one (it never does by design).
  return `${p1}\n${p2.trim()}`;
}

/**
 * Split generation (#40): two bounded calls instead of one long one.
 * Part 1 (skeleton + first half of the script, ending at the marker),
 * part 2 (the rest, ending </html>), assembled + validated before
 * anything is returned. If the first split fails, one compact retry
 * runs (part 1 under 70 lines) — a part 1 that itself truncates is
 * the common split failure, and a shorter part 1 fits. Returns
 * { ok, html } or { ok: false, error }.
 */
export async function trySplitGenerate(
  request: string,
  fetchImpl: FetchFn,
  timeoutMs: number = GATEWAY_TIMEOUT_MS,
): Promise<{ ok: true; html: string; tier?: string; model?: string } | { ok: false; error: string }> {
  const debug = typeof process !== 'undefined' && process.env?.NVK_BUILD_DEBUG === '1';
  for (const compact of [false, true]) {
    try {
      const part1 = await callCodexaText(buildPart1Prompt(request, compact), fetchImpl, timeoutMs);
      const part1Text = extractHtml(part1.text) ?? part1.text.trim();
      if (!part1Text.includes('<!DOCTYPE html>') && !part1Text.toLowerCase().includes('<!doctype html>')) {
        if (debug) console.error(`[split] part 1 (compact=${compact}) contained no HTML; reply head: ${part1.text.slice(0, 120)}`);
        continue;
      }
      const tail = part1Text.slice(-500);
      const declared = declaredInPart1(part1Text);
      const part2 = await callCodexaText(buildPart2Prompt(request, tail, declared), fetchImpl, timeoutMs);
      const assembled = assembleSplitParts(part1Text, part2.text);
      if (!assembled) {
        if (debug) console.error(`[split] assembly produced nothing (compact=${compact})`);
        continue;
      }
      const check = validateAppHtml(assembled);
      if (!check.ok) {
        if (debug) console.error(`[split] assembly failed validation (compact=${compact}): ${check.errors.join('; ')}`);
        continue;
      }
      return { ok: true, html: assembled, tier: part2.tier ?? part1.tier, model: part2.model ?? part1.model };
    } catch (e) {
      if (debug) console.error(`[split] transport error (compact=${compact}): ${String((e as Error)?.message || e)}`);
      if (!compact) continue;
      return { ok: false, error: String((e as Error)?.message || e) };
    }
  }
  return { ok: false, error: 'split generation failed on both attempts (full + compact part 1)' };
}

export interface BuildAppOptions {
  cloudEnabled?: boolean;
  fetchImpl?: FetchFn;
  timeoutMs?: number;
}

/**
 * One generation attempt. Content problems (blank reply, no HTML in
 * the reply) come back as data so the caller can run the repair
 * retry; transport problems (HTTP error, timeout) still throw and
 * fail fast — retrying a dead gateway is not a repair.
 */
async function tryGenerate(
  request: string,
  fetchImpl: FetchFn,
  timeoutMs: number,
): Promise<GatewayResult | { error: string; truncated?: boolean }> {
  try {
    return await callCodexaGenerate(request, fetchImpl, timeoutMs);
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    if (msg.includes('no HTML file')) return { error: 'the reply contained no HTML file' };
    if (msg.startsWith('TRUNCATED')) return { error: 'the reply was cut off before </html>', truncated: true };
    throw e;
  }
}

/**
 * Build an app for the prompt. Template first (offline, verified);
 * the CODEXA gateway for anything no template covers, with strict
 * validation and one repair retry. Throws an honest error on failure
 * — never a placeholder, never a fake success.
 */
export async function buildApp(prompt: string, opts: BuildAppOptions = {}): Promise<BuiltApp> {
  const request = (prompt || '').trim();
  if (!request) throw new Error('APP_BUILD_EMPTY: no request was given — say what app to build.');
  const id = `app-${Date.now()}`;

  const template = detectTemplate(request);
  if (template) {
    const title = template.title;
    return {
      id,
      title,
      html: template.html.replaceAll('{{TITLE}}', escapeHtml(title)),
      engine: 'verified-template',
      engineLabel: 'Verified template — runs fully offline',
      templateId: template.id,
      features: template.features,
    };
  }

  const cloudOn = opts.cloudEnabled ?? readCloudEnabled();
  if (!cloudOn) {
    throw new Error(
      'APP_BUILD_NO_TEMPLATE: no verified template matches this request and cloud generation is off. ' +
        'Turn cloud generation on in the App Preview panel, or ask for a chess game, a todo tracker, a calculator, a pomodoro timer, or a 3D particle field.',
    );
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? GATEWAY_TIMEOUT_MS;

  // Attempt 1 — a content failure here is a failed attempt, not a
  // transport failure: it goes into the repair retry below.
  let gen = await tryGenerate(request, fetchImpl, timeoutMs);
  let check =
    'error' in gen
      ? { ok: false, errors: [gen.error] }
      : validateAppHtml(gen.html);
  // #40: a truncated first attempt goes to SPLIT generation before the
  // generic repair retry. The file died on output length — two bounded
  // calls (part 1 to the marker, part 2 to </html>) fit where one long
  // call did not. The assembled file is validated before it is
  // returned; a failed split falls through to the repair retry below.
  const wasTruncated =
    ('error' in gen && gen.truncated === true) ||
    (!('error' in gen) && check.errors.some((e) => e.includes('truncated')));
  let usedSplit = false;
  if (!check.ok && wasTruncated) {
    const split = await trySplitGenerate(request, fetchImpl, timeoutMs);
    if (split.ok) {
      gen = { html: split.html, tier: split.tier, model: split.model };
      check = validateAppHtml(gen.html);
      usedSplit = true;
    }
  }
  if (!check.ok) {
    // Attempt 2 — one repair retry, with the concrete failures fed back.
    // A truncated first attempt gets different instructions: the model
    // must write the file SHORTER, not just fix it — the first file
    // died on output length, and a same-length retry dies the same way.
    // Live Dec 8: a model put `import` statements in a CLASSIC
    // <script> (invalid JS) — the repair must say so explicitly, or
    // the retry repeats the same error.
    const importError = check.errors.some((e) => e.includes('import statement') || e.includes('export'));
    const repairPrompt =
      'error' in gen && gen.truncated
        ? `Your last reply was cut off before </html> — the file was incomplete. Write the COMPLETE file again, SHORTER: under 120 lines, minimal CSS, short names, all logic in one small script. It must start with <!DOCTYPE html> and end with </html>. Request: ${request}`
        : `Your previous file failed these checks:\n- ${check.errors.join('\n- ')}\n\n` +
          `Return the COMPLETE fixed file for this request: ${request}\n` +
          `Same rules: one self-contained HTML file, inline CSS/JS only, complete, no explanation.` +
          (importError ? `\n- Do NOT use import/export statements inside a plain <script> tag — that is invalid JavaScript. Either write plain JavaScript with no imports, or put the code in <script type="module">.` : '');
    const gen2 = await tryGenerate(repairPrompt, fetchImpl, timeoutMs);
    if ('error' in gen2) {
      throw new Error(
        `APP_GENERATION_FAILED: the cloud model could not produce a valid app for "${titleFromPrompt(request, request)}" ` +
          `after 2 attempts — ${gen2.error}. Try a simpler request, or ask for a chess game, a todo tracker, a calculator, a pomodoro timer, or a 3D particle field.`,
      );
    }
    gen = gen2;
    check = validateAppHtml(gen.html);
  }
  if (!check.ok) {
    throw new Error(
      `APP_GENERATION_FAILED: the cloud model could not produce a valid app for "${titleFromPrompt(request, request)}" ` +
        `after 2 attempts — ${check.errors.join('; ')}. Try a simpler request, or ask for a chess game, a todo tracker, a calculator, a pomodoro timer, or a 3D particle field.`,
    );
  }
  // Narrowing guard for the type checker: reaching here means the
  // repair (or first) attempt produced real HTML. Unreachable at
  // runtime — the throws above cover every error branch.
  if ('error' in gen) {
    throw new Error(`APP_GENERATION_FAILED: ${gen.error}.`);
  }
  return {
    id,
    title: titleFromPrompt(request, 'App'),
    html: gen.html,
    engine: 'codexa-gateway',
    engineLabel: 'CODEXA cloud gateway (free tier)',
    templateId: null,
    features: ['Single-file HTML app', 'Validated: parses, complete, no external scripts', ...(usedSplit ? ['Built in two parts (split output — gateway truncation)'] : [])],
    tier: gen.tier,
    model: gen.model,
  };
}

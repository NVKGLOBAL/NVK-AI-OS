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
import { smokeCheckAppHtml } from './appPreview';
import { findLaterDuplicateNameSpans } from './appRepair';

export const CODEXA_WORKER_BASE = 'https://codexa.nvkglobal.workers.dev';
export const CODEXA_GENERATE_ENDPOINT = `${CODEXA_WORKER_BASE}/ai/generate`;
export const GATEWAY_TIMEOUT_MS = 45_000;

/**
 * Build calls ask for the full 4096-token budget (GATEWAY_MAX_TOKENS),
 * and a full game at that budget takes longer than the 45s research
 * timeout — the live chess run timed out at 45s mid-generation.
 * Builds get 90s per call. The split path makes two calls, so a game
 * build can take up to ~3 minutes wall-clock in the worst case
 * (split ×2 + single + repair); that is the honest cost of generating
 * a real game through the gateway, and the UI shows progress while
 * it runs.
 */
export const BUILD_GATEWAY_TIMEOUT_MS = 150_000;
export const APP_MAX_BYTES = 400_000;
/**
 * Round 8 (Dec 8, 2026, live failure #3 — chess timed out at 90s on
 * all 3 pipeline attempts): a trivial gateway call measured 46s
 * from this VM — the worker burns ~45s on its Workers-AI tier before
 * falling through to Kilo, and only then does the model generate.
 * A 4096-token generation after that burn does not fit in 90s. Split
 * parts are capped at ~100 lines by their prompts (~2,000 tokens of
 * code at most), so split calls requested 2048 tokens — roughly half
 * the generation time — and the build timeout is 150s, which covers
 * the 45s tier burn plus a full 2048-token generation with margin.
 * Round 13 (Dec 9, 2026, live failure — chess failed 3/3): the
 * 2048 budget is WRONG whenever the gateway routes to Kilo. Kilo
 * burns most of the completion budget on HIDDEN REASONING tokens —
 * the captured chess part 1 used 1,773 of 2,048 tokens on reasoning,
 * leaving ~275 visible tokens, so part 1 arrived cut off
 * mid-statement with no split marker. Split calls now request the
 * full 4096-token ceiling (the worker's clamp max): even Kilo's
 * worst observed reasoning draw leaves ~2,300 visible tokens,
 * enough for the 80-line part 1 and the 110-line part 2. Cost: split
 * calls take longer; the 150s timeout already budgets for it, and
 * the alternative is a guaranteed failure whenever Kilo answers.
 * Single calls (non-game apps) keep the 4096 budget.
 */
export const SPLIT_GATEWAY_MAX_TOKENS = 4096;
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
  // Dec 8, 2026 (live failure #2 — chess): a literal `</script>`
  // inside the JavaScript (a string, a template, an innerHTML blob)
  // closes the script element early in the real browser, and the
  // rest of the code renders as visible page text — the exact live
  // symptom ("function legalMoves(piece)..." shown as text, no
  // board). The non-greedy extractor below would silently swallow
  // it, so the balance is checked on the raw file first: every
  // `</script>` must close a `<script>` that opened.
  const scriptOpens = (html.match(/<script[\s>]/gi) ?? []).length;
  const scriptCloses = (html.match(/<\/script\s*>/gi) ?? []).length;
  if (scriptOpens !== scriptCloses) {
    errors.push(`unbalanced <script> tags (${scriptOpens} open, ${scriptCloses} close) — the code likely contains a literal </script> that ends the script early and shows the rest as page text`);
  }
  const scripts = [...html.matchAll(/<script(?![^>]*\bsrc\b)[^>]*>([\s\S]*?)<\/script>/gi)];
  if (scripts.length === 0) errors.push('no inline <script> — the app has no behavior');
  // Dec 8, 2026 (live failure #2 — chess): a module script that
  // does `import ... from 'three'` with NO import map passes every
  // other check, then dies at runtime ("Failed to resolve module
  // specifier 'three'") — static body, no board. A bare specifier
  // needs the local import map; a CDN specifier is an external
  // script by another name and is rejected like <script src>.
  const hasImportMap = /<script[^>]*type\s*=\s*["']importmap["']/i.test(html);
  const moduleCode = scripts
    .filter((m) => /type\s*=\s*["']module["']/i.test(m[0]))
    .map((m) => m[1])
    .join('\n');
  if (/from\s*['"]three['"]/.test(moduleCode) && !hasImportMap) {
    errors.push("bare import from 'three' with no import map — the 3D code cannot load (add the local three-sandbox import map)");
  }
  if (/from\s*['"]https?:\/\//i.test(moduleCode)) {
    errors.push('external CDN import in a module script — apps must be self-contained (use the local three-sandbox import map)');
  }
  for (const m of scripts) {
    const tag = m[0];
    const code = m[1];
    if (/type\s*=\s*["']importmap["']/i.test(tag)) continue; // validated above, not JS
    if (!code || !code.trim()) continue;
    {
      // Syntax check only — `new Function` parses without executing.
      // Module scripts use `import`/`export`, which `new Function`
      // rejects: strip the import/export lines first (the import map
      // above already pins what 'three' resolves to). Classic
      // scripts are checked as-is, so an `import` in one still
      // fails here and repairModuleScript promotes it to a module.
      // Round 12: the error now carries the offending line, so the
      // repair retry can point the model at the broken statement
      // instead of quoting a bare "Unexpected token ';'".
      const classic = /type\s*=\s*["']module["']/i.test(tag) ? stripModuleImports(code) : code;
      const syntax = checkScriptSyntax(classic);
      if (!syntax.ok) {
        errors.push(syntax.error ?? 'JavaScript syntax error');
        continue;
      }
      // Round 5: a `const` that is later reassigned (score++,
      // enemies = ...) parses fine but throws at runtime on the FIRST
      // frame — the live Aether Drift output died exactly this way
      // (const score/enemies reassigned every tick). Strings and
      // comments are stripped first so a `const` inside prose cannot
      // false-positive; a `.name =` property write is not a
      // reassignment of the const itself.
      const bare = classic
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '')
        .replace(/'(?:[^'\\]|\\.)*'/g, "''")
        .replace(/"(?:[^"\\]|\\.)*"/g, '""')
        .replace(/`(?:[^`\\]|\\.)*`/g, '``');
      // Only reassignments AFTER the declaration count — the
      // declaration itself (`const score = 0`) is not one. And the
      // scan is deliberately scope-blind, so it only fires when the
      // name is declared EXACTLY ONCE in the whole script: a name
      // that also appears as a function parameter or a local in
      // another function (turn/piece/moves in a chess engine) is
      // shadowing, not a reassignment, and the check stays silent
      // rather than false-positive.
      for (const m of bare.matchAll(/\bconst\s+([A-Za-z_$][\w$]*)\s*=/g)) {
        const name = m[1];
        const decls =
          (bare.match(new RegExp(`\\b(const|let|var)\\s+${name}\\b`, 'g')) ?? []).length +
          (bare.match(new RegExp(`\\bfunction\\s+${name}\\s*\\(`, 'g')) ?? []).length +
          (bare.match(new RegExp(`\\(\\s*${name}\\s*[,)]`, 'g')) ?? []).length +
          (bare.match(new RegExp(`,\\s*${name}\\s*[,)]`, 'g')) ?? []).length +
          (bare.match(new RegExp(`\\b${name}\\s*=>`, 'g')) ?? []).length;
        if (decls > 1) continue;
        const after = bare.slice((m.index ?? 0) + m[0].length);
        if (new RegExp(`(?<![\\w$.])${name}\\s*(\\+\\+|--|\\+=|-=|\\*=|/=|=)(?!=)`).test(after)) {
          errors.push(`JavaScript error: '${name}' is declared const but reassigned — use let, or never reassign it`);
        }
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Strip `import`/`export` statements from module code so `new
 * Function` can syntax-check it (it rejects module syntax). The
 * import-map check in validateAppHtml already pins what 'three'
 * resolves to; this only removes the syntax `new Function` cannot
 * parse.
 */
export function stripModuleImports(code: string): string {
  return code
    .replace(/\bimport\s+[\s\S]*?from\s*['"][^'"]+['"];?/g, '')
    .replace(/\bimport\s+['"][^'"]+['"];?/g, '')
    .replace(/\bexport\s+(default\s+)?/g, '');
}

/** Remove string literals and comments so structural scans (the
 * malformed-statement patterns below) see code, not prose. */
export function stripStringsAndComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''")
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/`(?:[^`\\]|\\.)*`/g, '``');
}

/**
 * Round 12 (Dec 9, 2026, live failure #2 — chess failed 3/3 with
 * "JavaScript syntax error: Unexpected token ';'"): `new Function`
 * reports the message but no location, and the repair retry quoted
 * it verbatim — the model could not find the broken statement, so
 * the retry failed identically. Locate the first line matching the
 * malformed shapes a squeezed model actually emits: an assignment,
 * call or literal with a missing value before the semicolon
 * (`let x = ;`, `foo(;)`, `{;}`, `let ;`, `x = ,;`). Strings and
 * comments are stripped first so prose cannot false-positive.
 * Returns null when no shape matches: the caller falls back to the
 * bare message rather than guessing a line. (No acorn in
 * node_modules and @babel/parser is transitive-only, not a direct
 * dependency — and this service is browser-bundled, so a real
 * parser would bloat the OS bundle. `new Function` stays the
 * syntax gate; this locator is the line context on top of it.)
 */
export function locateSyntaxError(code: string): { line: number; text: string } | null {
  const lines = code.split('\n');
  const stripped = stripStringsAndComments(code).split('\n');
  const badShape =
    /(^|[^=!<>+\-*/%&|^?:,(\[])\s*=\s*;\s*$|\(\s*;\s*\)|\{\s*;\s*\}|\b(let|const|var)\s*;\s*$|,\s*;\s*$/;
  for (let i = 0; i < stripped.length; i++) {
    if (badShape.test(stripped[i]!)) return { line: i + 1, text: lines[i]! };
    // Round 13 (Dec 9, 2026, live failure — chess failed with
    // "Lexical declaration cannot appear in a single-statement
    // context"): `new Function` throws that when a let/const/var is
    // the bare body of a braceless for/if/while/else — the shape a
    // squeezed model emits for a compressed placement loop
    // (`for(...) for(...)` then `let ch = START[r][c];` on the next
    // line). Flag the declaration line when the previous non-empty
    // line is such a braceless control header, so the repair prompt
    // can quote the line. A braced header (`if (x) {`) or a header
    // ending in `;` never matches.
    if (/^\s*(let|const|var)\b/.test(stripped[i]!)) {
      let j = i - 1;
      while (j >= 0 && stripped[j]!.trim() === '') j--;
      if (j >= 0) {
        const prev = stripped[j]!.trim();
        if (/^(for\s*\(|if\s*\(|while\s*\(|else\b)/.test(prev) && !prev.includes('{') && !prev.endsWith(';')) {
          return { line: i + 1, text: lines[i]! };
        }
      }
    }
  }
  return null;
}

/**
 * Syntax-check one script body with `new Function` (parse only,
 * never executes). The caller strips module imports first when the
 * script is a module (classic scripts are passed as-is, so an
 * `import` in one still fails here). On failure the error carries
 * the offending line when the locator can find it — that line
 * travels verbatim into the repair prompt, so the model fixes the
 * broken statement instead of rewriting blind.
 */
export function checkScriptSyntax(code: string): { ok: boolean; error?: string; line?: number; lineText?: string } {
  try {
    new Function(code);
    return { ok: true };
  } catch (e) {
    const msg = String((e as Error)?.message || e);
    const loc = locateSyntaxError(code);
    if (loc) {
      return {
        ok: false,
        error: `JavaScript syntax error: ${msg} (line ${loc.line}: ${JSON.stringify(loc.text.trim())})`,
        line: loc.line,
        lineText: loc.text,
      };
    }
    return { ok: false, error: `JavaScript syntax error: ${msg}` };
  }
}

/** Pull the HTML file out of a model reply (fences, prose, or raw). */
export function extractHtml(text: string): string | null {
  if (!text) return null;
  let t = text.trim();
  // Dec 8, 2026 (live failure #2 — chess): the old code took the
  // FIRST fenced block. A reply that explains with a code snippet
  // first, or wraps the file in several fences, handed back the wrong
  // block (or a block of prose). Take the fenced block that actually
  // contains the document — the longest fenced block holding a
  // doctype — and fall back to the whole reply only when no fence
  // holds one. Any fence markers left after the slice are stripped:
  // a ``` left inside the file lands in the preview as visible text.
  const fences = [...t.matchAll(/```(?:html)?\s*([\s\S]*?)```/gi)];
  let fenced: string | null = null;
  for (const m of fences) {
    const inner = (m[1] ?? '').trim();
    if (/<!doctype html>/i.test(inner) && (fenced === null || inner.length > fenced.length)) {
      fenced = inner;
    }
  }
  if (fenced !== null) t = fenced;
  else if (fences.length > 0) t = (fences[0]?.[1] ?? '').trim();
  const start = t.search(/<!doctype html>/i);
  if (start < 0) return null;
  const end = t.toLowerCase().lastIndexOf('</html>');
  if (end < 0) return null;
  return t
    .slice(start, end + '</html>'.length)
    .replace(/```[a-z]*\s*/gi, '')
    .trim();
}

export function buildGatewayPrompt(request: string): string {
  return (
    `Build a complete single-file HTML web app for this request: ${request}\n\n` +
    `Rules:\n` +
    `- ONE file. Inline CSS in <style> and JavaScript in <script> only — no external scripts, styles, fonts, or images.\n` +
    `- Start with <!DOCTYPE html> and end with </html>. The file must be COMPLETE.\n` +
    `- It must be a WORKING app with real interactive functionality for the request — not a placeholder, not a landing page, not a heading that says it is initialized.\n` +
    `- Every element the script queries (getElementById, querySelector) MUST exist in the HTML — never query for an element you did not put in the page. A missing element throws on load and the app never starts.\n` +
    `- Keep it compact (under ~150 lines, minimal CSS, short names) — the reply length is limited, so a long file gets cut off.\n` +
    `- Declare every variable with let — never const. A const that is later reassigned throws at runtime.\n` +
`- Never write a literal </script> inside JavaScript (in a string or innerHTML) — it ends the script early and the rest of the code shows as page text. Write <\\/script> instead.\n` +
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

/**
 * The CODEXA gateway's /ai/generate caps output at max_tokens, and its
 * DEFAULT is 512 tokens (~1,500–1,800 chars) when the caller sends no
 * max_tokens — the worker clamps body.max_tokens to [300, 4096] with
 * a 512 default (codexa-build/worker.js, clampNumber(body.max_tokens
 * ?? body.maxTokens, 512, MIN_TOKENS_FLOOR, MAX_TOKENS_CAP)).
 *
 * Round 5 (Dec 8, 2026): this was the REAL truncation bug. Every OS
 * gateway call sent { messages } with no max_tokens and silently got
 * 512 tokens per call — all four game-split diagnostic replies landed
 * at 1,471–1,779 chars, and every "cut off before </html>" was the
 * 512-token ceiling, not the model failing. The #40 split work (2
 * parts × 512 tokens ≈ 3KB) could only ever build small apps, which
 * is why the habit tracker capped at 8/10. The builder now requests
 * the full 4096-token cap on every call. No CODEXA change needed —
 * the worker already accepts max_tokens; the OS just never sent it.
 */
export const GATEWAY_MAX_TOKENS = 4096;

/** Raw gateway text call (no HTML extraction) — the split path needs
 * part 1, which is HTML with no </html> by design. */
export async function callCodexaText(
  prompt: string,
  fetchImpl: FetchFn,
  timeoutMs: number = GATEWAY_TIMEOUT_MS,
  maxTokens: number = GATEWAY_MAX_TOKENS,
): Promise<{ text: string; tier?: string; model?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(CODEXA_GENERATE_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: prompt }], max_tokens: maxTokens }),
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

/**
 * Round 12 (Dec 9, 2026, live failure #2): part 1 had NO syntax
 * gate. A part-1 syntax error ("Unexpected token ';'") sailed
 * through to assembly, and the repair pass only regenerates part 2
 * — so a broken skeleton could never be fixed inside the attempt;
 * the only remedy was the compact retry, which demands the same
 * content in even fewer lines. Check part 1's own script before
 * spending a part-2 call on it: the script must parse exactly as
 * written (it ends at a complete statement by contract, and
 * references to part-2 names like `move` parse fine — only
 * declarations matter for syntax).
 */
export function validatePart1Script(part1Html: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const withoutMarker = (part1Html.split(SPLIT_MARKER)[0] ?? '').trimEnd();
  const lastScript = withoutMarker.toLowerCase().lastIndexOf('<script');
  if (lastScript < 0) return { ok: false, errors: ['part 1 contains no <script> — the skeleton has no code'] };
  const openEnd = withoutMarker.indexOf('>', lastScript);
  if (openEnd < 0) return { ok: false, errors: ['part 1 has an unclosed <script> tag'] };
  const tag = withoutMarker.slice(lastScript, openEnd + 1);
  if (/type\s*=\s*["']importmap["']/i.test(tag)) {
    return { ok: false, errors: ['part 1 ends with only an import map — the module script is missing'] };
  }
  const code = withoutMarker.slice(openEnd + 1);
  if (!code.trim()) return { ok: false, errors: ['part 1 script is empty — no scene, board or loop was written'] };
  const syntax = checkScriptSyntax(/type\s*=\s*["']module["']/i.test(tag) ? stripModuleImports(code) : code);
  if (!syntax.ok) errors.push(syntax.error ?? 'JavaScript syntax error in part 1');
  return { ok: errors.length === 0, errors };
}

/**
 * Round 12: the repair block a part-1 prompt carries when a previous
 * part 1 failed its own check (syntax, no HTML, ignored the stop
 * marker). The compact retry used to run blind — same content, fewer
 * lines — so a broken skeleton came back broken. Name the failure
 * and demand a SMALLER skeleton.
 */
export function buildPart1RepairNote(repairErrors?: string[]): string {
  if (!repairErrors || repairErrors.length === 0) return '';
  return (
    `\nREPAIR — a previous part 1 FAILED these checks:\n- ${repairErrors.join('\n- ')}\n\n` +
    `Write a SMALLER skeleton this time and double-check every statement is complete before the split marker. Fix every item above.\n`
  );
}

export function buildPart1Prompt(request: string, compact = false, repairErrors?: string[]): string {
  return (
    `Write PART 1 of a complete single-file HTML web app for this request: ${request}\n` +
    buildPart1RepairNote(repairErrors) +
    `\nRules:\n` +
    `- ONE file. Inline CSS in <style> and JavaScript in <script> only — no external scripts, styles, fonts, or images.\n` +
    `- Start with <!DOCTYPE html>. Write the <head>, the CSS, the body HTML, and the FIRST HALF of the <script> — then STOP.\n` +
    `- End part 1 with the exact line ${SPLIT_MARKER} on its own line and stop there. Do NOT write </script>, </body> or </html> in part 1.\n` +
    `- Stop at the end of a COMPLETE statement — never in the middle of an if/for/switch block or an expression. Part 2 continues from a clean boundary.\n` +
    `- Write REAL code for everything part 1 contains — no placeholder comments ('// ...', 'TODO', 'rest of the code here'), no empty stub functions. If the slice does not fit, write less of the page, never a stub.\n` +
    `- Keep part 1 under ${compact ? '70' : '100'} lines, minimal CSS, short names.\n` +
    `- Declare every variable with let — never const. A const that is later reassigned throws at runtime.\n` +
`- Never write a literal </script> inside JavaScript (in a string or innerHTML) — it ends the script early and the rest of the code shows as page text. Write <\\/script> instead.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

export function buildPart2Prompt(request: string, part1Tail: string, declared?: { names: string[]; elementIds: string[] }, repairErrors?: string[]): string {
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
    buildPart2RepairNote(repairErrors) +
    `\nRules:\n` +
    `- Return ONLY the continuation, starting right after ${SPLIT_MARKER}: finish the <script>, then close </script>, </body> and </html>.\n` +
    `- Do NOT repeat the doctype, <head>, CSS or body HTML from part 1, and do NOT repeat ${SPLIT_MARKER}.\n` +
    `- Inline JavaScript only — no external scripts. Keep it compact: under 80 lines.\n` +
    `- Never write a literal </script> inside JavaScript (in a string or innerHTML) — it ends the script early and the rest of the code shows as page text. Write <\\/script> instead.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

/**
 * Round 5 (Dec 8, 2026 — NvK): a game prompt must GENERATE the game,
 * never serve a canned template. A full game cannot fit one
 * 4096-token gateway call — the Dec 8 live chess attempts proved
 * that — so games go SPLIT-FIRST: two bounded calls with prompts
 * that split the work at a clean boundary (rendering first, rules +
 * AI / mechanics second). The prompts below are SPECS, not code: the
 * model writes every line. The output is labelled codexa-gateway and
 * validated by validateChessApp / validateGameApp before it is
 * returned; a split that fails validation falls through to the
 * normal single attempt + repair retry.
 */
export function isChessRequest(request: string): boolean {
  return (request || '').toLowerCase().includes('chess');
}

export function isGameRequest(request: string): boolean {
  const p = (request || '').toLowerCase();
  if (p.includes('chess')) return true;
  // Round 8 (Dec 8, 2026, live failure #2b — Aether Drift): the
  // game is known by name, not by the word "game" — "Build Aether
  // Drift" must split first as a game, not run the single path.
  if (p.includes('aether drift')) return true;
  return /\bgames?\b/.test(p) || p.includes('arcade');
}

/**
 * Round 12 (Dec 9, 2026, live failure #2 — chess failed 3/3 with
 * "Unexpected token ';'" + "no stalemate/checkmate handling"):
 *
 * ROOT CAUSE, part 1. The old prompt asked for a scene, a board,
 * 32 individually-described pieces, raycast selection AND the loop
 * in ≤100 lines / 2048 tokens — and part 1 had no syntax gate and no
 * continuation path, so a squeezed model wrote a broken skeleton and
 * the only remedy was the compact retry (same content, 70 lines).
 * This prompt shrinks part 1 to a minimal valid skeleton: ONE
 * compact position array + ONE placement loop + ONE piece helper,
 * explicit HUD ids, the `board` name reserved for part 2 (round 7's
 * re-declaration collision), and SYNTAX constraints the model can
 * actually check line by line — every statement complete, every
 * assignment with a value, nothing left mid-expression at the
 * marker. 80 lines / 60 compact: the skeleton fits, so the loop
 * starts and the board draws before part 2 begins.
 */
export function buildChessPart1Prompt(request: string, compact = false, repairErrors?: string[]): string {
  return (
    `Write PART 1 of a complete single-file HTML 3D holographic chess game for this request: ${request}\n` +
    buildPart1RepairNote(repairErrors) +
    `\nRules:\n` +
    `- ONE file. Start with <!DOCTYPE html>. Inline CSS in <style> only — no external styles, fonts, or images.\n` +
    `- For 3D use the LOCAL three.js runtime — include <script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script> and import from 'three' and 'three/addons/controls/OrbitControls.js'. Never a CDN, never an external script.\n` +
    `- Body HTML: a turn indicator (id turnEl), a move list (id movesEl), a status line (id statusEl), a New Game button (id newGameBtn).\n` +
    `- In <script type="module">: scene, camera, renderer, OrbitControls; a holographic board — 8x8 translucent glowing tiles built by ONE loop over the 64 squares, in a group named boardGroup; 3D pieces built from simple primitives (boxes, cylinders, spheres, cones) — white pieces bright emissive, black pieces dark with a green rim glow.\n` +
    `- Pieces come from ONE compact position array — let START = ["rnbqkbnr","pppppppp","........","........","........","........","PPPPPPPP","RNBQKBNR"] — and ONE loop that calls a small pieceMesh(ch) helper for each non-empty square and stores the mesh in pieceMeshes["r,c"]. Do NOT write 32 separate piece blocks.\n` +
    `- Raycast click to select a piece and highlight its legal destination squares by calling legalMovesFrom(r,c); the click handler calls move(from,to) — both are defined in part 2, so just call them by name.\n` +
    `- START the animation loop in part 1: define function animate(){ requestAnimationFrame(animate); renderer.render(scene, camera); } and call animate() before the split marker — the board MUST be visibly drawn before part 2 begins. A scene that is built but never rendered is a failure: the live round-10 chess app had a scene, a camera and HUD text but no loop, so the board stayed black.\n` +
    `- Never use the name \`board\` for any mesh, group or variable in part 1 — part 2 owns \`board\` for the logical 8x8 array. Name the tile group \`boardGroup\`.\n` +
    `- Do NOT define window.NVKChess in part 1 — part 2 defines it after the rules exist. If you define the hook here as stubs (/* TO BE IMPLEMENTED */, empty bodies), it stays stubbed and the game cannot be played.\n` +
    `- SYNTAX — part 1 is checked on its own and must parse EXACTLY as written: end at a COMPLETE statement with every { [ ( you opened already closed; every assignment has a value on its right-hand side — never write \`let x = ;\`; never end a line with = , ( [ { or an operator. A statement that continues onto the next line is a failure if the split lands inside it. If in doubt, write SHORTER statements.\n` +
    `- Write the <head>, CSS, body HTML, and the FIRST HALF of the <script> — scene, board, pieces, selection — then STOP.\n` +
    `- End part 1 with the exact line ${SPLIT_MARKER} on its own line and stop there. Do NOT write </script>, </body> or </html> in part 1.\n` +
    `- Stop at the end of a COMPLETE statement — never in the middle of an if/for/switch block or an expression.\n` +
    `- Write REAL code for everything part 1 contains — no placeholder comments ('// ...', 'TODO', 'rest of the code here'), no empty stub functions. If the slice does not fit, write less of the page, never a stub.\n` +
    `- Keep part 1 under ${compact ? '60' : '80'} lines, minimal CSS, short names. If it does not fit, draw FEWER piece details — never drop the loop, never leave a statement unfinished.\n` +
    `- Declare every variable with let — never const. A const that is later reassigned throws at runtime.\n` +
`- Never write a literal </script> inside JavaScript (in a string or innerHTML) — it ends the script early and the rest of the code shows as page text. Write <\\/script> instead.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

/**
 * Round 12 (Dec 9, 2026, live failure #2): ROOT CAUSE, part 2. The
 * old prompt demanded the FULL rules (legal moves, check, checkmate,
 * stalemate, castling, en passant, promotion) + minimax depth 2 +
 * mesh updates + HUD + banner + hook in "under 90 lines" — a real
 * chess engine does not fit that budget, so the model dropped the
 * hardest part (the endgame logic) on EVERY attempt, and the repair
 * retry re-issued the same impossible budget and failed identically.
 * This prompt gives the engine a compact shape that fits: ONE 8x8
 * single-character board built from part 1's START, small offset
 * tables instead of per-piece prose, and the endgame as named
 * functions with exact semantics — isCheckmate / isStalemate must
 * be defined AND called after every move. 110 lines: the AI stays
 * depth 2 / material-only, and the budget cut comes from the AI and
 * the CSS, never from the endgame or the hook.
 */
export function buildChessPart2Prompt(request: string, part1Tail: string, declared?: { names: string[]; elementIds: string[] }, repairErrors?: string[]): string {
  const declaredNote =
    declared && (declared.names.length > 0 || declared.elementIds.length > 0)
      ? `\nAlready in part 1 — USE these, do NOT re-declare them:\n` +
        (declared.names.length > 0 ? `- Variables/functions already declared: ${declared.names.join(', ')}\n` : '') +
        (declared.elementIds.length > 0 ? `- Element ids already in the page: ${declared.elementIds.join(', ')} — only call getElementById on these ids\n` : '') +
        `If you need a new variable, give it a name not in the list above.\n`
      : '';
  return (
    `Continue PART 2 of the single-file HTML 3D holographic chess game for this request: ${request}\n\n` +
    `The end of part 1 was:\n${part1Tail}\n` +
    declaredNote +
    buildPart2RepairNote(repairErrors) +
    `\nRules:\n` +
    `- Return ONLY the continuation, starting right after ${SPLIT_MARKER}: finish the <script>, then close </script>, </body> and </html>.\n` +
    `- Do NOT repeat the doctype, <head>, CSS or body HTML from part 1, and do NOT repeat ${SPLIT_MARKER}.\n` +
    `- Part 2 is the RULES ENGINE, and it must fit: use ONE compact representation — let board = START.map(function(row){ return row.split(""); }) (an 8x8 array of single characters: 'r','n','b','q','k','p' black, uppercase white, '.' empty). Do NOT rebuild the 3D pieces — move the meshes already in pieceMeshes.\n` +
    `- SHAPE — pieceMeshes is an OBJECT keyed by 'r,c' strings (pieceMeshes['6,4']) — NOT an array. Never call .forEach/.map/.push/.length on it; iterate with Object.values(pieceMeshes) or Object.keys(pieceMeshes). A .forEach on it throws at load and the game never starts.\n` +
    `- Define these functions by EXACTLY these names — the game cannot end and cannot be tested without them:\n` +
    `  - legalMovesFrom(r,c): pseudo-legal moves for the piece on that square, from small offset tables (KN=[[1,2],[2,1],[-1,2],[-2,1],[1,-2],[2,-1],[-1,-2],[-2,-1]], KI the 8 neighbouring squares, sliding directions for bishop/rook/queen, pawns: one step forward, two from the start row, diagonal captures, en passant via epSquare, promotion to 'Q').\n` +
    `  - inCheck(color): true when the king of that color is attacked by any opponent pseudo-legal move.\n` +
    `  - legalMoves(color): every pseudo-legal move of that color that leaves its own king safe (keep only the moves after which inCheck(color) is false).\n` +
    `  - isCheckmate(color): checkmate — inCheck(color) AND legalMoves(color) is empty.\n` +
    `  - isStalemate(color): stalemate — NOT inCheck(color) AND legalMoves(color) is empty.\n` +
    `  - aiMove(): minimax depth 2 with a material evaluation, playing Black a short moment after White moves.\n` +
    `  - move(from,to): apply a legal move — update board, move the mesh in pieceMeshes to its new square, update the turn indicator, move list and status; after EVERY move call isCheckmate(nextColor) and isStalemate(nextColor), and on either one show a game-end banner with the result; handle castling, en passant and promotion to queen.\n` +
    `- The animation loop MUST be running when part 2 finishes: if part 1 already defined and called animate(), keep it running; if it did not, define and call it here (function animate(){ requestAnimationFrame(animate); renderer.render(scene, camera); } animate();) — the board must keep drawing every frame, or the game shows a black canvas.\n` +
    `- At the end of part 2, define window.NVKChess = { move(from,to), legalMoves(), status(), board(), turn() } WIRED to the real rules you just wrote — move(from,to) must actually move a piece and return true/false, legalMoves() must return the real legal moves (legalMoves(turn)), status() the real game status. The hook must actually play, never return empty values or stubs.\n` +
    `- Never use this.piece / this.board / this.anything inside an object literal — this is undefined there and the game throws on load. Use plain variables and the window.NVKChess hook instead.\n` +
    `- Keep it compact: under 110 lines, short names. Plain JavaScript in the module script only. If it does not fit, shorten the AI (depth 2, material only) and the CSS — never drop isCheckmate/isStalemate, never drop the hook, never drop the loop.\n` +
`- Never write a literal </script> inside JavaScript (in a string or innerHTML) — it ends the script early and the rest of the code shows as page text. Write <\\/script> instead.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

export function buildGamePart1Prompt(request: string, compact = false, repairErrors?: string[]): string {
  return (
    `Write PART 1 of a complete single-file HTML browser arcade game for this request: ${request}\n` +
    buildPart1RepairNote(repairErrors) +
    `\nRules:\n` +
    `- ONE file. Start with <!DOCTYPE html>. Inline CSS in <style> and JavaScript in <script> only — no external scripts, styles, fonts, or images. Canvas 2D only, no WebGL.\n` +
    `- Body HTML: a HUD (score, multiplier, lives/energy, high score), a mute button in the top-right, a start overlay with the controls AND a <button> that starts the game, a game-over overlay with final score and a Play Again button.\n` +
    `- Every element the script queries (getElementById, querySelector) MUST exist in the body HTML — never query for a button, canvas, or overlay you did not put in the HTML. A missing element throws on load and the game never starts.\n` +
    `- The game must be a REAL game, not a demo: a player the user controls, hazards/enemies, scoring, escalating difficulty, a win/lose end state, and instant replay. The first 10 seconds must teach the core mechanic through play, not a wall of rules text.\n` +
    `- Controls: mouse/touch follow AND WASD/arrow keys, plus click-and-hold or Spacebar for boost/overdrive. Touch must work on a phone (thumb reach, no hover-only controls).\n` +
    `- Attach the keyboard listeners in part 1: window.addEventListener('keydown', …) and ('keyup', …) that record pressed keys and move the player from them every frame — keys must work the moment the game starts, inside the preview iframe as well as in a new tab. Part 2's start() must begin the requestAnimationFrame loop immediately and focus the canvas (canvas.focus()) so key input lands in the game, not the page.\n` +
    `- In the script: canvas setup + resize, input handlers, the game loop with delta time, the player entity. Do NOT define window.NVKGame in part 1 — part 2 defines it after the game state exists. A stubbed hook here stays stubbed.\n` +
    `- Write the <head>, CSS, body HTML, and the FIRST HALF of the <script> — setup, input, loop, player — then STOP.\n` +
    `- End part 1 with the exact line ${SPLIT_MARKER} on its own line and stop there. Do NOT write </script>, </body> or </html> in part 1.\n` +
    `- Stop at the end of a COMPLETE statement — never in the middle of an if/for/switch block or an expression.\n` +
    `- Write REAL code for everything part 1 contains — no placeholder comments ('// ...', 'TODO', 'rest of the code here'), no empty stub functions. If the slice does not fit, write less of the page, never a stub.\n` +
    `- Keep part 1 under ${compact ? '70' : '100'} lines, minimal CSS, short names.\n` +
    `- Declare every variable with let — never const. A const that is later reassigned throws at runtime.\n` +
`- Never write a literal </script> inside JavaScript (in a string or innerHTML) — it ends the script early and the rest of the code shows as page text. Write <\\/script> instead.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

export function buildGamePart2Prompt(request: string, part1Tail: string, declared?: { names: string[]; elementIds: string[] }, repairErrors?: string[]): string {
  const declaredNote =
    declared && (declared.names.length > 0 || declared.elementIds.length > 0)
      ? `\nAlready in part 1 — USE these, do NOT re-declare them:\n` +
        (declared.names.length > 0 ? `- Variables/functions already declared: ${declared.names.join(', ')}\n` : '') +
        (declared.elementIds.length > 0 ? `- Element ids already in the page: ${declared.elementIds.join(', ')} — only call getElementById on these ids\n` : '') +
        `If you need a new variable, give it a name not in the list above.\n`
      : '';
  return (
    `Continue PART 2 of the single-file HTML browser arcade game for this request: ${request}\n\n` +
    `The end of part 1 was:\n${part1Tail}\n` +
    declaredNote +
    buildPart2RepairNote(repairErrors) +
    `\nRules:\n` +
    `- Return ONLY the continuation, starting right after ${SPLIT_MARKER}: finish the <script>, then close </script>, </body> and </html>.\n` +
    `- Do NOT repeat the doctype, <head>, CSS or body HTML from part 1, and do NOT repeat ${SPLIT_MARKER}.\n` +
    `- Part 2 must contain: hazards/enemies with clear visual telegraphs before they strike; the FIRST hazard MUST spawn within 2 seconds of start() and hazards must keep spawning continuously — the player must see something to dodge or collect within the first seconds, never an empty canvas. A game that spawns nothing for 15 seconds is a failure. A spawn function that is DEFINED but never called is a validation failure — actually call spawn() on a timer (setInterval) for the whole game, not just once, and make start() begin the requestAnimationFrame loop immediately.
- At the end of part 2, define window.NVKGame = { state(), start(), toggleMute() } WIRED to the real game state — state() must return the live { score, lives, phase, over, muted }, start() must actually start/restart the game, toggleMute() must actually mute. The hook must actually play, never return empty values or stubs. a near-miss GRAZE bonus (skimming a hazard boosts the score multiplier and refills boost energy); a boost/overdrive that lets the player smash hazards for bonus points, with a short hit-stop freeze and screen shake on impact; escalating phases that cycle new hazard patterns every ~15 seconds; procedural Web Audio sound effects (pickup chimes that rise in pitch, graze shimmers, low shatter thumps) with the mute button working; collisions, scoring, game over with final score + high score saved on the device, and Play Again resetting cleanly.\n` +
    `- Create the AudioContext ONCE inside start() as a local variable (const audio = new AudioContext()) and use that variable everywhere — never write this.audio or this.background inside an object literal (this is undefined there and the game throws on load).\n` +
    `- Keep it compact: under 90 lines, short names. Plain JavaScript only.\n` +
`- Never write a literal </script> inside JavaScript (in a string or innerHTML) — it ends the script early and the rest of the code shows as page text. Write <\\/script> instead.\n` +
    `- Return ONLY the HTML code. No explanation, no markdown fences.`
  );
}

/**
 * Game-output validation. A split that produces a flat 2D board for a
 * 3D chess request, or a canvas with no loop/audio/end state for an
 * arcade request, is NOT a pass — it falls through to the normal
 * generation path instead of being returned as a success.
 */
export function validateChessApp(html: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!/three\.sandbox\/three\.module\.min\.js/.test(html) && !/from ['"]three['"]/.test(html)) {
    errors.push('no local three.js import — the board must render in 3D, not 2D');
  }
  if (!/OrbitControls/.test(html)) errors.push('no OrbitControls — the 3D board cannot be inspected');
  if (!/checkmate/i.test(html)) errors.push('no checkmate handling — the game cannot end correctly');
  if (!/stalemate/i.test(html)) errors.push('no stalemate handling');
  if (!/minimax|aiMove|computerMove|bestMove/i.test(html)) errors.push('no AI opponent — the game must play against the AI');
  if (!/window\.NVKChess/.test(html)) errors.push('no window.NVKChess hook — the game is not testable by automation');
  // Round 11 (Dec 9, 2026, live failure #1 — chess draws black):
  // the generated file built a scene, a camera, HUD text and the
  // hook, but never started a render loop — and the mount reporter
  // counted the HUD text as "rendered". A scene that is never drawn
  // is not a game: require a frame loop (requestAnimationFrame or
  // setAnimationLoop) that actually calls renderer.render. The
  // part-1 prompt now demands the loop start in part 1, so a file
  // that passes this check drew before part 2 began.
  if (!/requestAnimationFrame\s*\(|setAnimationLoop\s*\(/.test(html)) {
    errors.push('the 3D scene is never drawn — no animation loop (requestAnimationFrame / setAnimationLoop) starts a render');
  } else if (!/\.render\s*\(/.test(html)) {
    errors.push('the animation loop never calls renderer.render — the scene is built but never drawn');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Round 12 (Dec 9, 2026, live failure #2): the STRUCTURAL endgame
 * contract. validateChessApp above only matches the WORDS
 * "checkmate"/"stalemate" anywhere, so a comment mentioning them
 * passes while a game with no endgame logic fails only when it omits
 * even the words. The part-2 prompt now demands these exact
 * functions, and this check proves they exist AND run: isCheckmate /
 * isStalemate (or the equivalents isMate / isDraw) must be DEFINED
 * and CALLED (a definition alone is a stub), and inCheck must exist
 * (both end states are defined in terms of it).
 *
 * Round 12 (Dec 9, 2026, integration): now WIRED as a hard gate —
 * the round-12 fixtures were upgraded to define the named functions
 * (services/appBuilder_test.ts CHESS_PART2), and buildApp passes
 * validateChessSplit (validateChessApp + this check) as the chess
 * split's extraCheck. os_round6_fail_test.ts CHESS_HEAD still only
 * passes validateChessApp on word mentions — it never flows through
 * the split pipeline, so it is left as-is.
 */
export function validateChessEndgame(html: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const defined = (name: string) =>
    new RegExp(
      `function\\s+${name}\\s*\\(|\\b${name}\\s*[:=]\\s*(function|async\\s+function|\\([^)]*\\)\\s*=>|[A-Za-z_$][\\w$]*\\s*=>)|\\b${name}\\s*\\([^)]*\\)\\s*\\{`,
    ).test(html);
  // A definition occurrence (function declaration or method
  // shorthand) is not a call — subtract it, so "defined but never
  // called" is caught instead of passing on its own declaration.
  const realCalls = (name: string): number => {
    const total = (html.match(new RegExp(`\\b${name}\\s*\\(`, 'g')) ?? []).length;
    const isFnDecl = new RegExp(`function\\s+${name}\\s*\\(`).test(html);
    const isMethod = !isFnDecl && new RegExp(`\\b${name}\\s*\\([^)]*\\)\\s*\\{`).test(html);
    return total - (isFnDecl || isMethod ? 1 : 0);
  };
  const mateDefined = defined('isCheckmate') || defined('isMate');
  const mateCalls = realCalls('isCheckmate') + realCalls('isMate');
  if (!mateDefined) {
    errors.push('no checkmate handling — define isCheckmate(color) (true when the king is in check with no legal move) and call it after every move; a mention in a comment is not handling');
  } else if (mateCalls < 1) {
    errors.push('isCheckmate is defined but never called — call it after every move and show the result in the game-end banner');
  }
  const staleDefined = defined('isStalemate') || defined('isDraw');
  const staleCalls = realCalls('isStalemate') + realCalls('isDraw');
  if (!staleDefined) {
    errors.push('no stalemate handling — define isStalemate(color) (true when not in check with no legal move) and call it after every move; a mention in a comment is not handling');
  } else if (staleCalls < 1) {
    errors.push('isStalemate is defined but never called — call it after every move and show the result in the game-end banner');
  }
  if (!defined('inCheck')) {
    errors.push('no check detection — define inCheck(color); checkmate and stalemate are both defined in terms of it');
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Round 12 (Dec 9, 2026, integration): the chess split's extraCheck.
 * validateChessApp proves the 3D scene + AI hook + words; the
 * structural endgame check proves the endgame functions exist AND
 * run. Merged so the split repair pass gets both failure sets named
 * in one repair prompt.
 */
export function validateChessSplit(html: string): { ok: boolean; errors: string[] } {
  const base = validateChessApp(html);
  const endgame = validateChessEndgame(html);
  return { ok: base.ok && endgame.ok, errors: [...base.errors, ...endgame.errors] };
}

export function validateGameApp(html: string): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!/<canvas/i.test(html)) errors.push('no canvas — the game has no playfield');
  if (!/requestAnimationFrame/.test(html)) errors.push('no game loop (requestAnimationFrame)');
  // Round 11 (Dec 9, 2026, live failure #2 — Aether Drift lone
  // dot): the old check matched the WORD "spawn" anywhere, so a
  // spawn function that was DEFINED but never called passed — the
  // tested artifact had exactly that shape and sat with Score 0
  // for 15s. Require a spawn CALL site (a call, or a timer that
  // references a spawn function), not just the word, and require a
  // keyboard listener — the game prompt demands WASD/arrow control,
  // and the live run's keys did nothing.
  const spawnCalls = (html.match(/spawn\w*\s*\(/gi) || []).length;
  const spawnDefs = (html.match(/function\s+spawn\w*\s*\(/gi) || []).length;
  const spawnScheduled = /(setInterval|setTimeout)\s*\([^)]*\bspawn\w*\b/.test(html);
  if (spawnCalls - spawnDefs < 1 && !spawnScheduled) {
    errors.push('no spawn call — a spawn function is defined but never called, so nothing ever appears (the live Aether Drift run spawned nothing for 15 seconds)');
  }
  if (!/addEventListener\s*\(\s*['"]keydown['"]/.test(html)) {
    errors.push('no keyboard input — WASD/arrow keys must move the player (addEventListener(\'keydown\', …) on window)');
  }
  if (!/AudioContext|webkitAudioContext/.test(html)) errors.push('no procedural audio (Web Audio)');
  if (!/mute/i.test(html)) errors.push('no mute control');
  if (!/game over|gameover|you lose|you lost|game finished|final score|play again/i.test(html)) errors.push('no game-over end state');
  if (!/window\.NVKGame/.test(html)) errors.push('no window.NVKGame hook');
  return { ok: errors.length === 0, errors };
}

/**
 * Round 14 (Dec 9, 2026, live failure — Aether Drift): the split
 * contract told part 2 which names part 1 declared, but the old
 * regex captured only the FIRST name of a `let a = 1, b = 2;`
 * statement — so `lives` in `let score = 0, lives = 3, level = 1;`
 * never reached part 2's "do NOT re-declare" list, part 2
 * re-declared it, and the repair (same blind regex) could not fix
 * it either. Walk the full declarator list, initializer-aware.
 */

/** Skip an initializer starting just past `=`: ends at the first `,`/`;` at depth 0, at a newline ASI would end the statement at, or at EOF. */
function skipDeclaratorInitializer(bare: string, start: number): { end: number; terminator: ',' | ';' | 'newline' | 'eof' } {
  const CONT = new Set(['.', ',', '+', '-', '*', '/', '%', '&', '|', '^', '?', ':', '=', '<', '>', '!', '~', '(', '[']);
  let brace = 0;
  let paren = 0;
  let bracket = 0;
  let i = start;
  while (i < bare.length) {
    const c = bare[i]!;
    if (c === '{') brace++;
    else if (c === '}') {
      brace--;
      if (brace < 0) return { end: i, terminator: 'eof' };
    } else if (c === '(') paren++;
    else if (c === ')') {
      paren--;
      if (paren < 0) return { end: i, terminator: 'eof' };
    } else if (c === '[') bracket++;
    else if (c === ']') {
      bracket--;
      if (bracket < 0) return { end: i, terminator: 'eof' };
    } else if (brace === 0 && paren === 0 && bracket === 0) {
      if (c === ',' || c === ';') return { end: i, terminator: c };
      if (c === '\n') {
        let j = i + 1;
        while (j < bare.length && /\s/.test(bare[j]!)) j++;
        if (j >= bare.length) return { end: i, terminator: 'newline' };
        if (CONT.has(bare[j]!)) {
          i = j;
          continue;
        }
        if (/^(?:instanceof|in)\b/.test(bare.slice(j))) {
          i = j;
          continue;
        }
        return { end: i, terminator: 'newline' };
      }
    }
    i++;
  }
  return { end: i, terminator: 'eof' };
}

/** All names in one `var`/`let`/`const` statement starting just past the keyword. */
function collectDeclaratorNames(bare: string, kwEnd: number): string[] {
  const names: string[] = [];
  const IDENT = /[A-Za-z_$][\w$]*/y;
  let pos = kwEnd;
  for (;;) {
    while (pos < bare.length && /\s/.test(bare[pos]!)) pos++;
    IDENT.lastIndex = pos;
    const id = IDENT.exec(bare);
    if (!id) return names;
    names.push(id[0]);
    pos = id.index + id[0].length;
    while (pos < bare.length && /\s/.test(bare[pos]!)) pos++;
    if (bare[pos] === '=') {
      const s = skipDeclaratorInitializer(bare, pos + 1);
      if (s.terminator === ',') {
        pos = s.end + 1;
        continue;
      }
      return names;
    }
    if (bare[pos] === ',') {
      pos = pos + 1;
      continue;
    }
    return names;
  }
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
  // Strings and comments are stripped first so a `let` inside prose
  // or a comma inside a string cannot confuse the declarator walk.
  // Indices shift, but this function returns names only.
  const bare = stripStringsAndComments(code);
  const kwRe = /\b(?:var|let|const)\s+/g;
  let m: RegExpExecArray | null;
  while ((m = kwRe.exec(bare)) !== null) {
    for (const n of collectDeclaratorNames(bare, kwRe.lastIndex)) names.add(n);
  }
  const fnDecl = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  while ((m = fnDecl.exec(bare)) !== null) names.add(m[1]);
  const fnExpr = /(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*function\b/g;
  while ((m = fnExpr.exec(bare)) !== null) names.add(m[1]);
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
 *
 * Dec 8, 2026 (live failure #2 — chess): two part-2 shapes the old
 * strip mishandled, both reproduced in a node harness before this
 * fix:
 *  - part 2 repeats the WHOLE document: the old strip removed
 *    everything through <body> but left the repeated body's divs
 *    sitting INSIDE part 1's still-open <script> — "Unexpected
 *    token '<'", split failed, the game never built.
 *  - part 2 starts with unfenced prose ("Sure, here is the rest…"):
 *    the prose landed inside the open script — "Unexpected
 *    identifier 'is'", same failure.
 * A repeated document is now cut at its LAST <script> (the game
 * script; part 1 already carries the import map and head), and
 * leading prose lines are dropped until the first code-like line.
 */
export function assembleSplitParts(part1: string, part2: string): string | null {
  if (!part1 || !part2) return null;
  const fenced = (t: string) => {
    const blocks = [...t.matchAll(/```(?:html)?\s*([\s\S]*?)```/gi)];
    if (blocks.length === 0) return t.trim();
    // The block holding the document (or the longest one) wins — the
    // first fence is often a prose snippet, not the file.
    let best: string | null = null;
    for (const m of blocks) {
      const inner = (m[1] ?? '').trim();
      if (/<!doctype html>/i.test(inner) && (best === null || inner.length > best.length)) best = inner;
    }
    return (best ?? blocks[0]?.[1] ?? '').trim();
  };
  let p1 = fenced(part1);
  let p2 = fenced(part2);
  const markerAt = p1.indexOf(SPLIT_MARKER);
  if (markerAt >= 0) p1 = p1.slice(0, markerAt).trimEnd();
  // A repeated whole document in part 2: keep only from its LAST
  // <script> — everything before that (doctype, head, import map,
  // body markup) would otherwise land inside part 1's open script
  // as invalid JavaScript. Part 1 already carries the head.
  if (/<!doctype html>/i.test(p2)) {
    const lastScript = p2.toLowerCase().lastIndexOf('<script');
    if (lastScript >= 0) p2 = p2.slice(lastScript);
  }
  // Part 2 must not re-open the document or the script.
  p2 = p2.replace(/^\s*<!doctype html>[\s\S]*?<body[^>]*>/i, '').replace(/^\s*<script[^>]*>/i, '');
  // Leading prose ("Sure, here is the rest of the code:") is not
  // code: drop leading lines until the first line that starts like
  // JavaScript or markup. A continuation that starts mid-expression
  // (a closing brace, a comma, a string) is code, not prose.
  p2 = stripLeadingProse(p2);
  // If part 1 ended mid-script, part 2 must not close a script it
  // never opened — a leading </script> in part 2 after stripping is
  // kept only when part 1 already closed one (it never does by design).
  const joined = `${p1}\n${p2.trim()}`;
  // A repeated document re-declares its imports: `import * as THREE`
  // twice in one module is a SyntaxError at runtime ("Identifier
  // 'THREE' has already been declared"), and the validator strips
  // import lines before its syntax check, so it cannot catch it.
  // Drop byte-identical single-line import statements after the
  // first — they are always redundant. Multi-line imports never
  // match the pattern and are left alone.
  return dedupeImportLines(joined);
}

/** Drop repeated identical single-line `import … from '…'` lines,
 * keeping the first. A repeated document re-declares its imports;
 * the duplicate is a runtime SyntaxError, not a second import. */
export function dedupeImportLines(html: string): string {
  const seen = new Set<string>();
  return html
    .split('\n')
    .filter((line) => {
      if (!/^\s*import\s+.*\bfrom\s+['"][^'"]+['"]\s*;?\s*$/.test(line)) return true;
      const key = line.trim();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .join('\n');
}

/** Drop leading prose lines from a code continuation. A line counts
 * as code when it starts with a JavaScript/markup token; anything
 * else at the top is the model talking, not the file. */
export function stripLeadingProse(code: string): string {
  const lines = code.split('\n');
  const codeStart =
    /^\s*(\/\/|\/\*|\*|function\b|let\b|const\b|var\b|return\b|if\b|for\b|while\b|switch\b|class\b|import\b|export\b|window\.|document\.|this\.|await\b|async\b|try\b|catch\b|throw\b|new\b|[\}\)\];,=+\-*/<>&|?:!'"`$]|[A-Za-z_$][\w$]*\s*(\(|\.|=|\+|-|;|:))/;
  let i = 0;
  while (i < lines.length && lines[i]!.trim().length > 0 && !codeStart.test(lines[i]!)) i++;
  // Only strip when real code follows — a continuation that is all
  // prose is left alone so validation (not this strip) rejects it.
  if (i > 0 && i < lines.length) return lines.slice(i).join('\n');
  return code;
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
/**
 * Rename one identifier inside a code range, skipping string
 * literals and comments — a blind regex would rename the word
 * inside `'lives'` (an element id in getElementById('lives')) and
 * break the lookup. Template literals are treated as one string:
 * identifiers inside ${} are not renamed (documented limitation —
 * under-renaming a ${} use is safer than renaming a displayed
 * string). Property accesses (obj.lives) are never renamed.
 */
function renameIdentifierInRange(code: string, name: string, newName: string): string {
  const out: string[] = [];
  const isIdent = (c: string | undefined): boolean => c !== undefined && /[\w$]/.test(c);
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i]!;
    // Line comment.
    if (c === '/' && code[i + 1] === '/') {
      let j = code.indexOf('\n', i + 2);
      if (j < 0) j = n;
      out.push(code.slice(i, j));
      i = j;
      continue;
    }
    // Block comment.
    if (c === '/' && code[i + 1] === '*') {
      const j = code.indexOf('*/', i + 2);
      const end = j < 0 ? n : j + 2;
      out.push(code.slice(i, end));
      i = end;
      continue;
    }
    // String or template literal (with escapes).
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < n) {
        if (code[j] === '\\') {
          j += 2;
          continue;
        }
        if (code[j] === c) break;
        if (code[j] === '\n' && c !== '`') break;
        j++;
      }
      const end = j < n ? j + 1 : n;
      out.push(code.slice(i, end));
      i = end;
      continue;
    }
    if (code.startsWith(name, i) && !isIdent(code[i - 1]) && code[i - 1] !== '.' && !isIdent(code[i + name.length])) {
      out.push(newName);
      i += name.length;
      continue;
    }
    out.push(c);
    i++;
  }
  return out.join('');
}

/**
 * Round 7 (Dec 8, 2026, live failure #2): the split chess part 2
 * re-declared `board` (part 1's THREE.Mesh) as its logical board
 * array — "Identifier 'board' has already been declared" — and the
 * whole build failed outright. The part-2 prompt already lists part
 * 1's declarations, but the model re-declares anyway. Targeted
 * repair: rename the SECOND (and later) declaration of a name — and
 * every use of it after that point in the same scope group — to
 * `<name>Part2`. Part 1's binding is untouched; part 2 gets its own
 * variable. Applied ONLY when validation names a duplicate —
 * never a blanket rewrite. A file that parses with a possibly-wrong
 * reference beats a file that cannot parse; the mount reporter
 * (services/appPreview.ts) catches a runtime break honestly.
 *
 * Round 14 (Dec 9, 2026, live failure — Aether Drift): the old
 * repair used a scope-blind regex that captured only the FIRST name
 * of a `let a = 1, b = 2;` statement — so a duplicate `lives` as a
 * later declarator was invisible to it, the repair no-opped, and
 * validation failed on all 3 attempts. It also treated a
 * function-scoped `let lives` as a top-level duplicate and renamed
 * property accesses (obj.lives). The repair now works from the
 * scope-aware declaration map (services/appRepair.ts): only
 * top-level duplicates inside one scope group are renamed, only
 * from the later declaration onward, never inside strings/comments
 * or after a dot. The new name is made unique when `<name>Part2`
 * is already taken.
 */
export function repairDuplicateDeclarations(html: string): string {
  const { dupes, scripts } = findLaterDuplicateNameSpans(html);
  if (dupes.length === 0) return html;
  // A rename target must not collide with a name the file already
  // declares — collect every declared name first so `livesPart2`
  // becomes `livesPart2_2` when `livesPart2` is taken.
  const declared = new Set(declaredInPart1(html).names);
  // Per-script code, edited latest-script-first so HTML offsets
  // stay valid when names lengthen.
  const codeByScript = scripts.map((s) => html.slice(s.codeStart, s.codeEnd));
  // Dupes arrive latest-first (script, then offset).
  for (const d of dupes) {
    let newName = `${d.name}Part2`;
    for (let k = 2; declared.has(newName); k++) newName = `${d.name}Part2_${k}`;
    declared.add(newName);
    // Rename from the duplicate's name to the end of its own script.
    const own = codeByScript[d.scriptIndex]!;
    codeByScript[d.scriptIndex] =
      own.slice(0, d.nameStart) + renameIdentifierInRange(own.slice(d.nameStart), d.name, newName);
    // And across the whole code of every LATER script in the same
    // scope group — their uses bind to this declaration. Scripts in
    // other groups (another module, or the classic group vs a
    // module) are never touched.
    for (let si = d.scriptIndex + 1; si < scripts.length; si++) {
      if (scripts[si]!.group !== d.group) continue;
      codeByScript[si] = renameIdentifierInRange(codeByScript[si]!, d.name, newName);
    }
  }
  // Splice latest-first so earlier offsets stay valid.
  let out = html;
  for (let si = scripts.length - 1; si >= 0; si--) {
    const s = scripts[si]!;
    out = out.slice(0, s.codeStart) + codeByScript[si]! + out.slice(s.codeEnd);
  }
  return out;
}

/**
 * Round 7 (Dec 8, 2026, live failure #2): a single attempt failed
 * with "Cannot use import statement outside a module" — the model
 * put `import` statements in a CLASSIC <script>. Repair: promote
 * any classic script that contains import/export statements to a
 * module script. Applied ONLY when validation names that error.
 */
export function repairModuleScript(html: string): string {
  return html.replace(/<script(?![^>]*\bsrc\b)([^>]*)>([\s\S]*?)<\/script>/gi, (whole, attrs, code) => {
    if (/type\s*=\s*["']module["']/i.test(attrs)) return whole;
    const hasImportExport =
      /\bimport\s+[\s\S]*?\bfrom\s+['"]/.test(code) ||
      /^\s*import\s+['"]/m.test(code) ||
      /\bexport\s+(default\s+)?(function|const|let|var|class|\{)/.test(code);
    if (!hasImportExport) return whole;
    const cleanAttrs = (attrs as string).replace(/\s*type\s*=\s*["'][^"']*["']/i, '');
    return `<script type="module"${cleanAttrs}>${code}</script>`;
  });
}

/**
 * Round 8 (Dec 8, 2026, live failure #2c — chess failed validation
 * with "unbalanced <script> tags (2 open, 3 close)"): the model wrote
 * a literal `</script>` inside its JavaScript (a string, an innerHTML
 * blob). In a real browser that literal closes the script element
 * early and the rest of the code renders as page text. The repair
 * escapes ONLY quote-wrapped occurrences — `'</script>'`,
 * `"</script>"`, `` `</script>` `` — which are always literals inside
 * code, never real closing tags (a real close is never wrapped in
 * quotes). The escaped form `<\/script>` is identical JavaScript.
 * Applied ONLY when validation reports unbalanced tags with more
 * closes than opens.
 */
export function escapeLiteralScriptCloses(html: string): string {
  return html.replace(/(['"`])<\/script\s*>\1/g, '$1<\\/script>$1');
}

/**
 * Targeted repair pass: when validation fails with a
 * duplicate-declaration or a classic-script import error, fix that
 * exact defect and re-validate. Returns the (possibly repaired) html
 * plus which repairs ran. Never weakens validation — the repaired
 * file must still pass the full validator.
 */
export function repairAppHtml(html: string): { html: string; repaired: string[] } {
  let out = html;
  const repaired: string[] = [];
  let check = validateAppHtml(out);
  if (check.errors.some((e) => e.includes('unbalanced <script> tags'))) {
    const fixed = escapeLiteralScriptCloses(out);
    if (fixed !== out) {
      out = fixed;
      repaired.push('literal-script-close');
      check = validateAppHtml(out);
    }
  }
  if (check.errors.some((e) => e.includes('has already been declared'))) {
    const fixed = repairDuplicateDeclarations(out);
    if (fixed !== out) {
      out = fixed;
      repaired.push('duplicate-declaration');
      check = validateAppHtml(out);
    }
  }
  if (check.errors.some((e) => e.includes('import statement outside a module'))) {
    const fixed = repairModuleScript(out);
    if (fixed !== out) {
      out = fixed;
      repaired.push('classic-to-module');
      check = validateAppHtml(out);
    }
  }
  return { html: out, repaired };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface SplitPrompts {
  /** part1's 3rd argument names the failures a previous part 1 must
      fix (round 12) — absent on the first part-1 call, present on
      the compact retry after a failed part 1. */
  part1: (request: string, compact: boolean, repairErrors?: string[]) => string;
  /** part2's 4th argument names the validation failures a previous
      continuation must fix (round 10 repair retry) — absent on the
      first part-2 call, present on the repair call. */
  part2: (request: string, tail: string, declared?: { names: string[]; elementIds: string[] }, repairErrors?: string[]) => string;
}

/**
 * Round 10 (Dec 8, 2026, live failure #2 — chess failed 3/3): the
 * repair block a part-2 prompt carries when a previous continuation
 * failed validation. The model never learns what was wrong unless
 * the failures are NAMED in its prompt — the old code threw the
 * whole split away and re-ran it blind, so the retry repeated the
 * same missing checkmate handling / truncation. Keep it short: the
 * failures are the whole instruction.
 */
export function buildPart2RepairNote(repairErrors?: string[]): string {
  if (!repairErrors || repairErrors.length === 0) return '';
  return (
    `\nREPAIR — a previous continuation FAILED these checks:\n- ${repairErrors.join('\n- ')}\n\n` +
    `Fix every item above in THIS continuation. Keep part 1's structure and declarations; change only what the failures name. ` +
    `If a check says the file was truncated or unbalanced, write SHORTER and stop at a complete statement, then close </script>, </body> and </html>.\n`
  );
}

/**
 * Round 10 (Dec 8, 2026, live failure #2 — chess failed 3/3): the
 * split path now runs the game's own validation here (extraCheck)
 * instead of leaving it to the caller, and a split that fails
 * validation gets ONE repair pass before the attempt is abandoned:
 * part 2 is regenerated with the specific failures named in its
 * prompt, reusing the same part 1 (part 2 is where the rules / AI /
 * NVKChess hook live for chess, and the mechanics / hook for arcade
 * games). The old code threw the whole split away on a validation
 * failure and re-ran it blind — the retry repeated the same missing
 * checkmate handling, and the user watched three identical failures.
 * The repair is bounded to one per split call (not per compact
 * attempt): the compact retry is itself the second chance for a bad
 * part 1. A repair that still fails validation falls through to the
 * compact attempt, then to the caller's honest failure.
 */
export async function trySplitGenerate(
  request: string,
  fetchImpl: FetchFn,
  timeoutMs: number = GATEWAY_TIMEOUT_MS,
  prompts: SplitPrompts = { part1: buildPart1Prompt, part2: buildPart2Prompt },
  onProgress?: (stage: string, attempt: number, detail: string) => void,
  extraCheck?: (html: string) => { ok: boolean; errors: string[] },
): Promise<{ ok: true; html: string; tier?: string; model?: string } | { ok: false; error: string }> {
  const debug = typeof process !== 'undefined' && process.env?.NVK_BUILD_DEBUG === '1';
  // Round 9 (Dec 8, 2026, live failure #6): the first attempt used to
  // fail SILENTLY — every failure path here only wrote to console.error
  // (debug-gated) and `continue`d, so the user saw "split part 1
  // (compact retry)" with no reason the first try died, then a retry
  // that took ~3.5 minutes. A failure that has a retry coming now
  // reports its honest reason through onProgress first (the console
  // feed shows it, same as buildApp's outer retry); the final error
  // carries the last reason instead of a generic message.
  let lastError = 'split generation failed on both attempts (full + compact part 1)';
  const reportAttemptFailure = (compact: boolean, reason: string) => {
    lastError = reason;
    if (!compact) {
      onProgress?.('retry', 1, `attempt 1 failed — ${reason} — retrying compact`);
    }
  };
  // Fetch a part 2 (initial or repair) and, when it truncates, pick
  // up where it stopped with one continuation call (round 7) instead
  // of throwing the whole split away.
  const fetchPart2 = async (promptText: string, compact: boolean): Promise<{ text: string; tier?: string; model?: string }> => {
    const part2 = await callCodexaText(promptText, fetchImpl, timeoutMs, SPLIT_GATEWAY_MAX_TOKENS);
    let part2Text = part2.text;
    if (!part2Text.toLowerCase().includes('</html>')) {
      onProgress?.('split-continue', compact ? 2 : 1, 'part 2 was cut off — asking the model to finish it');
      const cont = await callCodexaText(
        `Continue PART 2 of the HTML file where you stopped — do NOT repeat anything, do NOT start over. The last lines you wrote were:\n${part2Text.slice(-500)}\n\nFinish the remaining JavaScript, then close </script>, </body> and </html>. Return ONLY the continuation code, no explanation.`,
        fetchImpl,
        timeoutMs,
        SPLIT_GATEWAY_MAX_TOKENS,
      );
      part2Text = `${part2Text}\n${cont.text}`;
    }
    return { text: part2Text, tier: part2.tier, model: part2.model };
  };
  // Assemble + targeted repairs + BOTH validations (generic HTML and
  // the game contract when one is threaded in) + the runtime smoke
  // check. Returns the assembled file with every failure named, so
  // the repair pass can quote them.
  //
  // Round 14 (Dec 9, 2026, live failure — fresh chess): the smoke
  // check used to run only in attemptBuild AFTER the split returned
  // — so a file that passed static validation but threw at load
  // (pieceMeshes.forEach is not a function: part 1 built pieceMeshes
  // as an object, part 2 treated it as an array) never got the
  // part-2 repair pass and burned a whole pipeline attempt instead.
  // The smoke failure now joins the error set here, so the repair
  // pass regenerates part 2 with the runtime error named.
  const assembleAndCheck = async (
    part1Text: string,
    part2Text: string,
  ): Promise<{ assembled: string | null; errors: string[] }> => {
    const assembled0 = assembleSplitParts(part1Text, part2Text);
    if (!assembled0) return { assembled: null, errors: ['part 1 + part 2 could not be assembled into one file'] };
    let assembled = assembled0;
    const repaired = repairAppHtml(assembled);
    if (repaired.repaired.length > 0) assembled = repaired.html;
    const errors = [...validateAppHtml(assembled).errors];
    if (extraCheck) errors.push(...extraCheck(assembled).errors);
    if (errors.length === 0) {
      const smoke = await smokeCheckAppHtml(assembled);
      if (!smoke.ok) errors.push(...smoke.errors);
    }
    return { assembled, errors };
  };
  let repairUsed = false;
  // Round 12: the last part-1 failure, threaded into the compact
  // part-1 prompt so the retry knows WHY the full skeleton died
  // instead of rewriting it blind at fewer lines.
  let lastPart1Error: string[] | undefined;
  for (const compact of [false, true]) {
    try {
      onProgress?.('split-part-1', compact ? 2 : 1, compact ? 'split part 1 (compact retry)' : 'split part 1 — skeleton + first half of the script');
      const part1 = await callCodexaText(prompts.part1(request, compact, compact ? lastPart1Error : undefined), fetchImpl, timeoutMs, SPLIT_GATEWAY_MAX_TOKENS);
      const part1Text = extractHtml(part1.text) ?? part1.text.trim();
      if (!part1Text.includes('<!DOCTYPE html>') && !part1Text.toLowerCase().includes('<!doctype html>')) {
        if (debug) console.error(`[split] part 1 (compact=${compact}) contained no HTML; reply head: ${part1.text.slice(0, 120)}`);
        lastPart1Error = ['part 1 contained no HTML (gateway reply was not a page)'];
        reportAttemptFailure(compact, 'part 1 contained no HTML (gateway reply was not a page)');
        continue;
      }
      // Round 5: part 1 MUST end at the marker. The live chess run
      // showed the model ignoring the stop instruction and writing a
      // COMPLETE file (with a "// ..." stub for the script) — calling
      // part 2 after that appends a continuation after </html> and
      // assembles garbage. A marker-less part 1 is a failed attempt:
      // skip part 2 (saves a call) and retry compact.
      if (!part1Text.includes(SPLIT_MARKER)) {
        if (debug) console.error(`[split] part 1 (compact=${compact}) ignored the stop marker — wrote a complete file instead; retrying compact`);
        lastPart1Error = ['part 1 ignored the stop marker — wrote a complete file instead of stopping'];
        reportAttemptFailure(compact, 'part 1 ignored the stop marker — wrote a complete file instead of stopping');
        continue;
      }
      // Round 12 (Dec 9, 2026, live failure #2 — chess failed 3/3
      // with "Unexpected token ';'"): part 1 had no syntax gate, so
      // a broken skeleton burned a part-2 call and the repair pass
      // (which only regenerates part 2) could never fix it. Fail
      // fast here — the compact retry gets the exact error and a
      // smaller skeleton to write — instead of assembling garbage.
      const part1Syntax = validatePart1Script(part1Text);
      if (!part1Syntax.ok) {
        lastPart1Error = [...part1Syntax.errors];
        if (debug) console.error(`[split] part 1 (compact=${compact}) failed its own syntax check: ${part1Syntax.errors.join('; ')}`);
        reportAttemptFailure(compact, `part 1 has a JavaScript syntax error — ${part1Syntax.errors.join('; ').slice(0, 120)} — the skeleton itself is broken, retrying compact`);
        continue;
      }
      const tail = part1Text.slice(-500);
      const declared = declaredInPart1(part1Text);
      onProgress?.('split-part-2', compact ? 2 : 1, compact ? 'split part 2 (compact retry)' : 'split part 2 — rules / mechanics to </html>');
      let part2: { text: string; tier?: string; model?: string };
      try {
        part2 = await fetchPart2(prompts.part2(request, tail, declared), compact);
      } catch (e) {
        if (debug) console.error(`[split] part 2 / continuation call failed (compact=${compact}): ${String((e as Error)?.message || e)}`);
        reportAttemptFailure(compact, `part 2 was cut off and the continuation call failed (${String((e as Error)?.message || e).slice(0, 100)})`);
        continue;
      }
      const part2Text = part2.text;
      let { assembled, errors } = await assembleAndCheck(part1Text, part2Text);
      if (errors.length === 0 && assembled) {
        return { ok: true, html: assembled, tier: part2.tier ?? part1.tier, model: part2.model ?? part1.model };
      }
      // Round 10: ONE repair pass with the failures named — regenerate
      // part 2 from the same part 1 instead of failing outright. The
      // assembled file exists, so the failures are specific (a missing
      // checkmate handler, an unbalanced script, a truncation) and the
      // model can actually fix them; a blind re-run cannot.
      if (!repairUsed && assembled) {
        repairUsed = true;
        onProgress?.('split-repair', compact ? 2 : 1, `split failed validation (${errors.join('; ').slice(0, 100)}) — regenerating part 2 with the failures named`);
        try {
          const repair = await fetchPart2(prompts.part2(request, tail, declared, errors), compact);
          const repaired = await assembleAndCheck(part1Text, repair.text);
          if (repaired.errors.length === 0 && repaired.assembled) {
            return { ok: true, html: repaired.assembled, tier: repair.tier ?? part2.tier ?? part1.tier, model: repair.model ?? part2.model ?? part1.model };
          }
          if (debug) console.error(`[split] repair still failed validation (compact=${compact}): ${repaired.errors.join('; ')}`);
          errors = [...errors, ...repaired.errors.filter((e) => !errors.includes(e))];
        } catch (e) {
          if (debug) console.error(`[split] repair call failed (compact=${compact}): ${String((e as Error)?.message || e)}`);
          errors = [...errors, `repair retry failed (${String((e as Error)?.message || e).slice(0, 100)})`];
        }
      }
      if (debug) console.error(`[split] assembly failed validation (compact=${compact}): ${errors.join('; ')}`);
      reportAttemptFailure(compact, `assembled file failed validation (${errors.join('; ').slice(0, 120)})`);
      continue;
    } catch (e) {
      if (debug) console.error(`[split] transport error (compact=${compact}): ${String((e as Error)?.message || e)}`);
      if (!compact) {
        reportAttemptFailure(compact, `gateway call failed (${String((e as Error)?.message || e).slice(0, 100)})`);
        continue;
      }
      return { ok: false, error: String((e as Error)?.message || e) };
    }
  }
  return { ok: false, error: lastError };
}

export interface BuildAppOptions {
  cloudEnabled?: boolean;
  fetchImpl?: FetchFn;
  timeoutMs?: number;
  /** Real progress for the user: (stage, attempt, detail). The
   * registry publishes these to the live feed so a 1–3 minute build
   * is visibly working, not a silent stall. */
  onProgress?: (stage: string, attempt: number, detail: string) => void;
  /** Outer pipeline attempts (default 3). Each attempt runs the
   * full pipeline (game split + single + repair). */
  maxAttempts?: number;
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
    // Round 5: every other failure (timeout, transport) is a failed
    // ATTEMPT, not a raw throw — the caller turns it into the repair
    // retry and then an honest APP_GENERATION_FAILED. Before this,
    // a gateway timeout escaped buildApp as a raw error and the user
    // got no retry and no honest failure.
    return { error: msg };
  }
}

/**
 * One full build pipeline: games split first, everything else a
 * single attempt, then the split path on truncation, then one repair
 * retry. Throws an honest APP_GENERATION_FAILED on failure — never a
 * placeholder, never a fake success. Called by buildApp, which
 * retries the whole pipeline (round 7: the gateway is flaky, roughly
 * a coin flip per attempt — one pipeline pass is not enough).
 */
async function attemptBuild(prompt: string, opts: BuildAppOptions, attemptNo: number): Promise<BuiltApp> {
  const request = (prompt || '').trim();
  const id = `app-${Date.now()}`;

  const cloudOn = opts.cloudEnabled ?? readCloudEnabled();
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? BUILD_GATEWAY_TIMEOUT_MS;
  const onProgress = opts.onProgress;

  if (!cloudOn) {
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
    throw new Error(
      'APP_BUILD_NO_TEMPLATE: no verified template matches this request and cloud generation is off. ' +
        'Turn cloud generation on in the App Preview panel, or ask for a todo tracker, a calculator, a pomodoro timer, or a 3D particle field.',
    );
  }

  // Games split first. A full game cannot fit one 4096-token gateway
  // call — the Dec 8 live chess attempts truncated mid-file every
  // time — so a game request goes straight to the two-part path with
  // game-aware prompts (rendering first, rules/AI or mechanics
  // second). The split output must pass BOTH the generic HTML
  // validation AND the game validation (3D + AI for chess; loop +
  // audio + end state for arcade).
  let gameSplitError: string | null = null;
  if (isGameRequest(request)) {
    const chess = isChessRequest(request);
    // Round 10: the split runs the game validation itself
    // (validateChessSplit / validateGameApp as extraCheck), so a split
    // that is valid HTML but missing checkmate handling or the
    // NVKChess hook gets the ONE repair pass (part 2 regenerated
    // with the missing pieces named) instead of failing outright.
    // The fail-fast throw below now fires only after that repair
    // also failed — buildApp's outer retry is the last resort, not
    // the first response to a fixable validation failure.
    const split = await trySplitGenerate(request, fetchImpl, timeoutMs, {
      part1: chess ? buildChessPart1Prompt : buildGamePart1Prompt,
      part2: chess ? buildChessPart2Prompt : buildGamePart2Prompt,
    }, onProgress, chess ? validateChessSplit : validateGameApp);
    if (split.ok) {
      const gameCheck = chess ? validateChessSplit(split.html) : validateGameApp(split.html);
      const htmlCheck = validateAppHtml(split.html);
      if (gameCheck.ok && htmlCheck.ok) {
        // Round 12 (Dec 9, 2026, live failure #3 — Aether Drift):
        // validation is static and never executes the file. A game
        // that parses but throws on load used to return here as a
        // success and die in the preview ("Script error."). The
        // smoke check runs it first; a throwing game falls through
        // to gameSplitError (outer retry) with the runtime error
        // named instead of reporting success.
        const smoke = await smokeCheckAppHtml(split.html);
        if (smoke.ok) {
          return {
            id,
            title: titleFromPrompt(request, 'Game'),
            html: split.html,
            engine: 'codexa-gateway',
            engineLabel: 'CODEXA cloud gateway (free tier)',
            templateId: null,
            features: [
              'Single-file HTML app',
              'Validated: parses, complete, no external scripts',
              chess ? '3D holographic board (local three.js) + AI opponent' : 'Playable arcade game — HUD, boost, phases, procedural audio',
              'Built in two parts (split output — gateway truncation)',
            ],
            tier: split.tier,
            model: split.model,
          };
        }
        gameSplitError = `the split output passed validation but failed its runtime smoke check: ${smoke.errors.join('; ')}`;
      } else {
        gameSplitError = `the split output failed validation: ${[...gameCheck.errors, ...htmlCheck.errors].join('; ')}`;
      }
    } else {
      // Round 8: this tsconfig has no strictNullChecks, so discriminant
      // narrowing on `ok` does not apply — narrow with `in` instead.
      gameSplitError = 'error' in split ? split.error : 'unknown split failure';
    }
  }
  // Round 8 (Dec 8, 2026, live failure #2 — chess took 3 attempts,
  // ~18 min): a game pipeline attempt used to fall through to the
  // single attempt + split-on-truncation + repair retry after the
  // split failed — up to 7 more gateway calls per pipeline attempt,
  // and a single call cannot fit a full game anyway (that is why the
  // split exists). The single-attempt output for a game is
  // near-certain to truncate or fail game validation, so those calls
  // only burn time. A failed game split ends the pipeline attempt
  // here; buildApp's outer retry runs the split again. Non-game
  // requests keep the single + repair path below.
  if (gameSplitError !== null) {
    // Name the game contract in the failure so a toy that never
    // becomes a game fails honestly with the missing pieces named
    // (round 5), not a bare "split failed".
    const contract = isChessRequest(request)
      ? 'a 3D holographic chess game needs window.NVKChess = { move(from,to), legalMoves(), status(), board(), turn() } with a 3D board and a minimax AI opponent'
      : 'a playable arcade game needs window.NVKGame = { state(), start(), toggleMute() } with a game loop, controls, scoring, procedural audio and a game-over state';
    throw new Error(
      `APP_GENERATION_FAILED: the cloud model could not produce a valid game for "${titleFromPrompt(request, request)}" ` +
        `in this pipeline pass — ${gameSplitError}. The game contract was not met: ${contract}. The builder will retry the two-part generation.`,
    );
  }

  // Attempt 1 — a content failure here is a failed attempt, not a
  // transport failure: it goes into the repair retry below.
  onProgress?.('single', attemptNo, 'single generation attempt — full file in one call');
  let gen = await tryGenerate(request, fetchImpl, timeoutMs);
  let check =
    'error' in gen
      ? { ok: false, errors: [gen.error] }
      : validateAppHtml(gen.html);
  // Round 7: a single attempt that only fails on a re-declared name
  // or a classic-script import is repaired in place, not thrown
  // away — the model wrote a working file with one fixable defect.
  if (!('error' in gen) && !check.ok) {
    const repaired = repairAppHtml(gen.html);
    if (repaired.repaired.length > 0) {
      gen = { html: repaired.html, tier: gen.tier, model: gen.model };
      check = validateAppHtml(gen.html);
    }
  }
  // Round 5: a game request must ALSO pass game validation on the
  // single-attempt path. The live Aether Drift run returned a
  // valid-HTML toy (no NVKGame, no audio, no end state, const bugs)
  // as a "success" because only validateAppHtml gated this path.
  // A game that fails its own validation is a failed attempt — it
  // goes to the repair retry with the missing pieces named, never
  // out the door as a success.
  const isGame = isGameRequest(request);
  const gameCheckFor = (html: string): { ok: boolean; errors: string[] } =>
    !isGame ? { ok: true, errors: [] } : isChessRequest(request) ? validateChessApp(html) : validateGameApp(html);
  let gameCheck =
    'error' in gen ? { ok: false, errors: [gen.error] } : gameCheckFor(gen.html);
  // Round 12 (Dec 9, 2026, live failure #3): the smoke check runs
  // the first attempt's file before the repair retry decides. A
  // runtime error joins the failure set, so the repair prompt names
  // it (allErrors below) instead of the retry repeating the same
  // broken file blind.
  if (!('error' in gen) && check.ok && gameCheck.ok) {
    const smoke = await smokeCheckAppHtml(gen.html);
    if (!smoke.ok) {
      check = { ok: false, errors: [...check.errors, ...smoke.errors] };
    }
  }
  const failed = () => !check.ok || !gameCheck.ok;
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
    const split = await trySplitGenerate(request, fetchImpl, timeoutMs, undefined, onProgress);
    if (split.ok) {
      gen = { html: split.html, tier: split.tier, model: split.model };
      check = validateAppHtml(gen.html);
      gameCheck = gameCheckFor(gen.html);
      usedSplit = true;
    }
  }
  if (failed()) {
    // Attempt 2 — one repair retry, with the concrete failures fed back.
    // A truncated first attempt gets different instructions: the model
    // must write the file SHORTER, not just fix it — the first file
    // died on output length, and a same-length retry dies the same way.
    // Live Dec 8: a model put `import` statements in a CLASSIC
    // <script> (invalid JS) — the repair must say so explicitly, or
    // the retry repeats the same error.
    // Round 5: a game that failed game validation gets its missing
    // pieces named in the repair, or the retry ships another toy.
    const importError = check.errors.some((e) => e.includes('import statement') || e.includes('export'));
    const allErrors = [...check.errors, ...gameCheck.errors];
    const gameRepairNote =
      !gameCheck.ok && isGame
        ? isChessRequest(request)
          ? `\n- This is a 3D holographic chess game: the board MUST render in 3D with the local three.js import map, pieces as 3D objects, an AI opponent (minimax) that plays Black, and full rules (checkmate, stalemate, castling, en passant, promotion). Expose window.NVKChess = { move(from,to), legalMoves(), status(), board(), turn() }. Do NOT shorten by dropping the import map, the AI, or the rules — shorten the CSS and the piece-drawing code instead.`
          : `\n- This is a PLAYABLE arcade game, not a demo: canvas game loop (requestAnimationFrame), player controls (mouse/touch + keys + boost), hazards, scoring, procedural Web Audio with a working mute button, a real game-over state with high score and Play Again. Expose window.NVKGame = { state(), start(), toggleMute() }. Do NOT shorten by dropping the loop, the audio, or the end state — shorten the CSS and the hazard-drawing code instead.`
        : '';
    const repairPrompt =
      'error' in gen && gen.truncated
        ? `Your last reply was cut off before </html> — the file was incomplete. Write the COMPLETE file again, SHORTER: under 120 lines, minimal CSS, short names, all logic in one small script. It must start with <!DOCTYPE html> and end with </html>. Request: ${request}` + gameRepairNote
        : `Your previous file failed these checks:\n- ${allErrors.join('\n- ')}\n\n` +
          `Return the COMPLETE fixed file for this request: ${request}\n` +
          `Same rules: one self-contained HTML file, inline CSS/JS only, complete, no explanation.` +
          `Use let for every variable — never const (a reassigned const throws at runtime).` +
          (importError ? `\n- Do NOT use import/export statements inside a plain <script> tag — that is invalid JavaScript. Either write plain JavaScript with no imports, or put the code in <script type="module">.` : '') +
          gameRepairNote;
    const gen2 = await tryGenerate(repairPrompt, fetchImpl, timeoutMs);
    if ('error' in gen2) {
      throw new Error(
        `APP_GENERATION_FAILED: the cloud model could not produce a valid app for "${titleFromPrompt(request, request)}" ` +
          `in this pipeline pass — ${gen2.error}. Try a simpler request, or ask for a todo tracker, a calculator, a pomodoro timer, or a 3D particle field (offline templates).`,
      );
    }
    gen = gen2;
    check = validateAppHtml(gen.html);
    // Round 7: same targeted repairs on the repair retry's output.
    if (!check.ok) {
      const repaired = repairAppHtml(gen.html);
      if (repaired.repaired.length > 0) {
        gen = { html: repaired.html, tier: gen.tier, model: gen.model };
        check = validateAppHtml(gen.html);
      }
    }
    gameCheck = gameCheckFor(gen.html);
  }
  // Round 12 (Dec 9, 2026, live failure #3): the repair retry's
  // output gets its own smoke check — a repair can fix the named
  // failure and introduce a new runtime error in the same file. A
  // throwing final file fails here with the runtime error named,
  // never out the door as a success.
  if (!('error' in gen) && check.ok && gameCheck.ok) {
    const smoke = await smokeCheckAppHtml(gen.html);
    if (!smoke.ok) {
      throw new Error(
        `APP_GENERATION_FAILED: the cloud model could not produce a valid app for "${titleFromPrompt(request, request)}" ` +
          `in this pipeline pass — the file failed its runtime smoke check: ${smoke.errors.join('; ')}. Try a simpler request, or ask for a todo tracker, a calculator, a pomodoro timer, or a 3D particle field (offline templates).`,
      );
    }
  }
  if (!check.ok || !gameCheck.ok) {
    throw new Error(
      `APP_GENERATION_FAILED: the cloud model could not produce a valid app for "${titleFromPrompt(request, request)}" ` +
        `in this pipeline pass — ${[...check.errors, ...gameCheck.errors].join('; ')}. Try a simpler request, or ask for a todo tracker, a calculator, a pomodoro timer, or a 3D particle field (offline templates).`,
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

/**
 * Build an app for the prompt. Round 5 (Dec 8, 2026 — NvK):
 * GENERATION, not templates. When cloud generation is on, every
 * request goes through the gateway — a template never satisfies a
 * prompt the model is supposed to prove it can build (chess, Aether
 * Drift, the 50-prompt suite). Templates are the OFFLINE fallback
 * only (cloud off). Games split first (two bounded calls with
 * game-aware prompts); everything else tries a single call, then the
 * split path on truncation, then one repair retry. Throws an honest
 * error on failure — never a placeholder, never a fake success.
 *
 * Round 7 (Dec 8, 2026, live failure #2): the gateway is flaky —
 * chess failed outright twice, Aether Drift failed once then passed
 * on retry, roughly a coin flip per pipeline pass. One pass is not
 * enough. buildApp now retries the WHOLE pipeline up to 3 times
 * with backoff (1.5s, 3s) and reports real progress through
 * onProgress, so the user sees "attempt 2 of 3 — split part 1"
 * instead of a silent stall followed by APP_GENERATION_FAILED.
 * The offline-template path is not retried (it either matches or
 * it does not — retrying changes nothing).
 */
export async function buildApp(prompt: string, opts: BuildAppOptions = {}): Promise<BuiltApp> {
  const request = (prompt || '').trim();
  if (!request) throw new Error('APP_BUILD_EMPTY: no request was given — say what app to build.');
  const cloudOn = opts.cloudEnabled ?? readCloudEnabled();
  if (!cloudOn) return attemptBuild(request, opts, 1);
  const maxAttempts = opts.maxAttempts ?? 3;
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      opts.onProgress?.('generate', attempt, attempt === 1 ? `building "${titleFromPrompt(request, request)}" — attempt 1 of ${maxAttempts}` : `retrying — attempt ${attempt} of ${maxAttempts}`);
      return await attemptBuild(request, opts, attempt);
    } catch (e) {
      lastError = e as Error;
      if (attempt < maxAttempts) {
        const backoffMs = 1500 * attempt;
        opts.onProgress?.('retry', attempt, `attempt ${attempt} failed — ${lastError.message.slice(0, 120)} — retrying in ${backoffMs / 1000}s`);
        await sleep(backoffMs);
      }
    }
  }
  throw new Error(
    `APP_GENERATION_FAILED: the cloud model could not produce a valid app for "${titleFromPrompt(request, request)}" ` +
      `after ${maxAttempts} pipeline attempts — ${lastError?.message ?? 'unknown error'}. Try a simpler request, or ask for a todo tracker, a calculator, a pomodoro timer, or a 3D particle field (offline templates).`,
  );
}

// services/appRepair.ts
// Round-13 stored-app repair (Dec 9, 2026, live failure — stored
// round-11 chess app fails to start).
//
// LIVE SYMPTOM: a stored chess app marked COMPLETED fails in the
// preview with "App failed to start: Uncaught SyntaxError:
// Identifier 'move' has already been declared".
//
// ROOT CAUSE (reproduced in /tmp/r13_repro.mts with `new Function`
// + a shared-scope `vm` eval — the browser equivalent): the
// duplicate is ACROSS two classic <script> blocks. validateAppHtml
// (services/appBuilder.ts) syntax-checks EACH script block
// separately with `new Function`, and each block parses fine alone —
// but in a browser, classic scripts share one global lexical
// environment, so the second block throws when it is evaluated.
// A same-script duplicate could never have passed validation
// (`new Function` rejects it), so a stored app that passed
// validation and still throws this error is cross-script by
// elimination. The round-7 repairDuplicateDeclarations only works
// WITHIN one script block and only runs when validation names a
// duplicate — validation never names a cross-script one, so the
// defect sailed through as COMPLETED.
//
// REPAIR (load-time, read-only — the stored artifact is never
// rewritten, matching the appPreview rule): repairStoredAppHtml
// takes stored app HTML, finds top-level declarations of the same
// identifier across the file's classic inline scripts, and removes
// the LATER duplicate declarations, keeping the FIRST. Only an
// exact duplicate-identifier pair is repaired, and only when the
// pair is actually illegal JavaScript:
//   - a name is a defect iff it is declared twice or more AND at
//     least one declaration is lexical (let/const/class). Two
//     `function move` declarations, `var`+`var`, and `var`+`function`
//     are all LEGAL — the second function wins, nothing throws —
//     so they are left exactly alone. Removing one would break a
//     working app (part 2's real `move` vs part 1's stub).
//   - nested declarations are scoped, not duplicates: a `const move`
//     inside a function or a block never conflicts with a top-level
//     one, and is never touched.
//   - module scripts have their own scope and import-map scripts
//     are JSON — both are skipped; only classic inline scripts
//     share the global lexical environment.
//   - a later declaration is removed ONLY when its full span can be
//     found exactly (balanced braces for function/class bodies, a
//     `;`/`,`/newline terminator for a var-like declarator). If any
//     duplicate cannot be removed safely, the HTML is returned
//     UNCHANGED with a reason — never a half-repair.
//   - after removal the repaired file must pass the SAME checks
//     that caught the defect (per-script + combined `new Function`
//     over all classic scripts). If it does not, the HTML is
//     returned unchanged with a reason.
// A clean app passes through byte-identical. The repair never
// invents code: the first declaration is kept as written, the rest
// are dropped.

export interface AppRepairReport {
  /** true when the returned HTML differs from the input. */
  repaired: boolean;
  /** One entry per repaired name, e.g. "repaired duplicate declaration of 'move'". */
  repairs: string[];
  /** Set when nothing was changed — why the repair did not run. */
  reason?: string;
}

export interface AppRepairResult {
  html: string;
  report: AppRepairReport;
}

type DeclKind = 'const' | 'let' | 'var' | 'function' | 'class';

interface Decl {
  name: string;
  kind: DeclKind;
  /** Script index (document order) and offsets inside that script's code. */
  scriptIndex: number;
  /** Offset of the declaration keyword (`async` for async functions). */
  start: number;
  /** Offset just past the declaration. */
  end: number;
  /** Offsets of the declared NAME inside the script's code. */
  nameStart: number;
  nameEnd: number;
}

interface InlineScript {
  /** Offsets of the script's code inside the full HTML. */
  codeStart: number;
  codeEnd: number;
  code: string;
  /** Module scripts have their own scope; classic scripts share one global scope. */
  isModule: boolean;
}

const SCRIPT_RE = /<script(?![^>]*\bsrc\b)([^>]*)>([\s\S]*?)<\/script>/gi;

/**
 * Round 14 (Dec 9, 2026): every inline script except import maps and
 * src scripts — classic AND module. The round-13 extractor skipped
 * module scripts entirely, so a duplicate inside one module script
 * was invisible to the repair. Scope is modelled where it is used:
 * all classic scripts share one scope group, each module script is
 * its own group (a `let move` in a module can never collide with a
 * `let move` in a classic script, or in another module).
 */
function extractInlineScripts(html: string): InlineScript[] {
  const out: InlineScript[] = [];
  SCRIPT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SCRIPT_RE.exec(html)) !== null) {
    const attrs = m[1] ?? '';
    if (/type\s*=\s*["']importmap["']/i.test(attrs)) continue;
    const openTag = `<script${attrs}>`;
    const codeStart = (m.index ?? 0) + openTag.length;
    const codeEnd = (m.index ?? 0) + m[0].length - '</script>'.length;
    out.push({
      codeStart,
      codeEnd,
      code: html.slice(codeStart, codeEnd),
      isModule: /type\s*=\s*["']module["']/i.test(attrs),
    });
  }
  return out;
}

/** Scope group a script belongs to: one shared group for all classic scripts, one group per module script. */
function scopeGroupOf(script: InlineScript, scriptIndex: number): string {
  return script.isModule ? `module:${scriptIndex}` : 'classic';
}

function checkSyntax(code: string): { ok: boolean; error?: string } {
  try {
    new Function(code);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message || e) };
  }
}

/**
 * Blank strings, template literals, regex literals and comments to
 * spaces, preserving length and newlines, so structural scans see
 * code, not prose — and every index still maps 1:1 onto the
 * original code. Returns null on an unterminated construct: the
 * repair cannot scan safely then, and bails.
 */
function blankCode(code: string): string | null {
  const out: string[] = code.split('');
  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      if (out[i] !== '\n') out[i] = ' ';
    }
  };
  // Is the `/` at i a regex literal (not division)? A `/` starts a
  // regex when the previous significant token cannot end an
  // expression — the standard heuristic. `}` counts as regex-start:
  // a division after a block is vanishingly rare, a regex after a
  // block is common.
  const regexStart = (i: number): boolean => {
    let j = i - 1;
    while (j >= 0 && /\s/.test(code[j]!)) j--;
    if (j < 0) return true;
    const prev = code[j]!;
    if (/[A-Za-z0-9_$]/.test(prev)) {
      // A keyword can still precede a regex (return /re/).
      const kw = /\b(?:return|typeof|case|delete|void|in|of|new|instanceof|yield|await|else|do)\s*$/.test(code.slice(0, j + 1));
      return kw;
    }
    return !/[)\]]/.test(prev);
  };
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i]!;
    if (c === '/' && code[i + 1] === '/') {
      let j = code.indexOf('\n', i + 2);
      if (j < 0) j = n;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '/' && code[i + 1] === '*') {
      const j = code.indexOf('*/', i + 2);
      if (j < 0) return null;
      blank(i, j + 2);
      i = j + 2;
      continue;
    }
    if (c === "'" || c === '"') {
      let j = i + 1;
      let closed = false;
      while (j < n) {
        if (code[j] === '\\') {
          j += 2;
          continue;
        }
        if (code[j] === c) {
          closed = true;
          break;
        }
        if (code[j] === '\n') break; // unterminated string
        j++;
      }
      if (!closed) return null;
      blank(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '`') {
      // Template literal with ${...} nesting: a stack of frames;
      // each ${ pushes a code frame, its } pops back to template.
      type Frame = { kind: 'template' } | { kind: 'interp'; depth: number };
      const stack: Frame[] = [{ kind: 'template' }];
      let j = i + 1;
      let closed = false;
      while (j < n) {
        const top = stack[stack.length - 1]!;
        const ch = code[j]!;
        if (top.kind === 'template') {
          if (ch === '\\') {
            j += 2;
            continue;
          }
          if (ch === '`') {
            stack.pop();
            if (stack.length === 0) {
              closed = true;
              break;
            }
            j++;
            continue;
          }
          if (ch === '$' && code[j + 1] === '{') {
            stack.push({ kind: 'interp', depth: 0 });
            j += 2;
            continue;
          }
          j++;
          continue;
        }
        // Inside ${...}: code again — strings/comments/regexes nest.
        if (ch === '{') {
          top.depth++;
          j++;
          continue;
        }
        if (ch === '}') {
          if (top.depth === 0) {
            stack.pop();
            j++;
            continue;
          }
          top.depth--;
          j++;
          continue;
        }
        if (ch === "'" || ch === '"') {
          let k = j + 1;
          let ok = false;
          while (k < n) {
            if (code[k] === '\\') {
              k += 2;
              continue;
            }
            if (code[k] === ch) {
              ok = true;
              break;
            }
            if (code[k] === '\n') break;
            k++;
          }
          if (!ok) return null;
          j = k + 1;
          continue;
        }
        if (ch === '`') {
          stack.push({ kind: 'template' });
          j++;
          continue;
        }
        if (ch === '/' && code[j + 1] === '/') {
          const k = code.indexOf('\n', j + 2);
          j = k < 0 ? n : k;
          continue;
        }
        if (ch === '/' && code[j + 1] === '*') {
          const k = code.indexOf('*/', j + 2);
          if (k < 0) return null;
          j = k + 2;
          continue;
        }
        j++;
      }
      if (!closed) return null;
      blank(i, j + 1);
      i = j + 1;
      continue;
    }
    if (c === '/' && regexStart(i)) {
      // Regex literal: scan to the closing / (a / inside [...] does
      // not close), then flags.
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n) {
        const ch = code[j]!;
        if (ch === '\\') {
          j += 2;
          continue;
        }
        if (ch === '\n') break;
        if (ch === '[') inClass = true;
        else if (ch === ']') inClass = false;
        else if (ch === '/' && !inClass) {
          closed = true;
          break;
        }
        j++;
      }
      if (!closed) return null;
      j++;
      while (j < n && /[a-z]/i.test(code[j]!)) j++;
      blank(i, j);
      i = j;
      continue;
    }
    i++;
  }
  return out.join('');
}

const IDENT = /[A-Za-z_$][\w$]*/y;

function matchIdentAt(s: string, i: number): { name: string; end: number } | null {
  IDENT.lastIndex = i;
  const m = IDENT.exec(s);
  if (!m) return null;
  return { name: m[0], end: i + m[0].length };
}

function skipWs(s: string, i: number): number {
  while (i < s.length && /\s/.test(s[i]!)) i++;
  return i;
}

/** Match the brace opened at `open` — index just past its `}`. -1 when unbalanced. */
function matchBrace(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

/** Match the paren opened at `open` — index just past its `)`. -1 when unbalanced. */
function matchParen(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(') depth++;
    else if (s[i] === ')') {
      depth--;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
}

interface DeclaratorScan {
  ok: boolean;
  /** Unparseable shape (e.g. destructuring) — not an error, just unrepairable. */
  unparseable?: boolean;
  /** Per declarator, in order. */
  decls?: Array<{
    name: string;
    nameStart: number;
    /** Index of the `,` before this declarator (undefined for the first). */
    commaBefore?: number;
    /** Index of the `,` after this declarator (undefined when the statement ends). */
    commaAfter?: number;
    /** Index just past the declarator (before its `,`/`;`/newline/EOF). */
    end: number;
  }>;
  /** Index just past the statement terminator (`;`, newline, or EOF). */
  stmtEnd?: number;
}

const EXPR_CONTINUATION = new Set(['.', ',', '+', '-', '*', '/', '%', '&', '|', '^', '?', ':', '=', '<', '>', '!', '~', '(', '[']);

/**
 * Scan an initializer from `start` (just past `=`). Ends at the
 * first `,`/`;` at depth 0, at a newline at depth 0 that ASI would
 * end the statement at, or at EOF. The newline rule is what keeps a
 * semicolon-less declarator from swallowing the next statement:
 * `const move = 5\nconst x = 1;` ends at the newline, so removing
 * `move` never deletes `x`. A newline only ends the scan when the
 * next significant token cannot continue the expression (`.`/`(`/`+`
 * … continue it, as do `instanceof`/`in`).
 */
function scanInitializer(s: string, start: number): { ok: boolean; end: number; terminator: ',' | ';' | 'newline' | 'eof' } {
  let brace = 0;
  let paren = 0;
  let bracket = 0;
  let i = start;
  while (i < s.length) {
    const c = s[i]!;
    if (c === '{') brace++;
    else if (c === '}') {
      brace--;
      if (brace < 0) return { ok: false, end: i, terminator: 'eof' };
    } else if (c === '(') paren++;
    else if (c === ')') {
      paren--;
      if (paren < 0) return { ok: false, end: i, terminator: 'eof' };
    } else if (c === '[') bracket++;
    else if (c === ']') {
      bracket--;
      if (bracket < 0) return { ok: false, end: i, terminator: 'eof' };
    } else if (brace === 0 && paren === 0 && bracket === 0) {
      if (c === ',' || c === ';') return { ok: true, end: i, terminator: c };
      if (c === '\n') {
        let j = skipWs(s, i + 1);
        if (j >= s.length) return { ok: true, end: i, terminator: 'newline' };
        const next = s[j]!;
        if (EXPR_CONTINUATION.has(next)) {
          i = j;
          continue;
        }
        const rest = s.slice(j);
        if (/^(?:instanceof|in)\b/.test(rest)) {
          i = j;
          continue;
        }
        return { ok: true, end: i, terminator: 'newline' };
      }
    }
    i++;
  }
  if (brace !== 0 || paren !== 0 || bracket !== 0) return { ok: false, end: i, terminator: 'eof' };
  return { ok: true, end: i, terminator: 'eof' };
}

/**
 * Parse the declarator list of a `const`/`let`/`var` statement whose
 * keyword starts at `kwStart`. `afterKw` is the index just past the
 * keyword. Returns the declarators with their removal geometry, or
 * ok:false when the statement cannot be parsed exactly (then the
 * repair bails rather than guessing).
 */
function parseDeclarators(s: string, afterKw: number): DeclaratorScan {
  const decls: NonNullable<DeclaratorScan['decls']> = [];
  let pos = skipWs(s, afterKw);
  let commaBefore: number | undefined;
  for (;;) {
    if (pos >= s.length) return { ok: false };
    const ch = s[pos]!;
    // Destructuring (`const {move} = …`, `const [move] = …`) binds
    // names the scanner cannot enumerate exactly — unparseable, not
    // an error. The repair bails on any duplicate involving it.
    if (ch === '{' || ch === '[') return { ok: false, unparseable: true };
    const id = matchIdentAt(s, pos);
    if (!id) return { ok: false };
    const nameStart = pos;
    pos = skipWs(s, id.end);
    let end = id.end;
    let terminator: ',' | ';' | 'newline' | 'eof' | null = null;
    if (s[pos] === '=') {
      const scanned = scanInitializer(s, pos + 1);
      if (!scanned.ok) return { ok: false };
      end = scanned.end;
      terminator = scanned.terminator;
    } else {
      // No initializer (`let move;` / `let move, x = 1;`).
      if (pos < s.length) {
        const t = s[pos]!;
        if (t === ',' || t === ';') terminator = t;
        else if (t === '\n') terminator = 'newline';
        else return { ok: false };
        end = pos;
      } else {
        terminator = 'eof';
        end = pos;
      }
    }
    const commaAfter = terminator === ',' ? end : undefined;
    decls.push({ name: id.name, nameStart, commaBefore, commaAfter, end });
    if (terminator === ',') {
      commaBefore = end;
      pos = skipWs(s, end + 1);
      continue;
    }
    const stmtEnd = terminator === ';' ? end + 1 : end;
    return { ok: true, decls, stmtEnd };
  }
}

/**
 * Top-level declarations of one blanked classic script. Only
 * depth-0 declarations count — anything inside a function, block,
 * or parens is scoped and can never collide with another script's
 * globals. `unparseable` is set when a top-level statement could
 * not be parsed exactly (destructuring); such statements are
 * skipped, and the repair refuses any duplicate it cannot map.
 */
function findTopLevelDeclarations(
  blanked: string,
  scriptIndex: number,
): { decls: Decl[]; unparseable: boolean } {
  const decls: Decl[] = [];
  let unparseable = false;
  let brace = 0;
  let paren = 0;
  let bracket = 0;
  let i = 0;
  const n = blanked.length;
  const isIdentChar = (c: string | undefined) => c !== undefined && /[\w$]/.test(c);
  // The char before a keyword (skipping whitespace) must be the
  // start, `;`, `{` or `}` for it to be a declaration — `= function`,
  // `(function`, `: function`, `return function` are expressions.
  const declPreceded = (at: number): boolean => {
    let j = at - 1;
    while (j >= 0 && /\s/.test(blanked[j]!)) j--;
    if (j < 0) return true;
    return blanked[j] === ';' || blanked[j] === '{' || blanked[j] === '}';
  };
  const keywordAt = (word: string, at: number): boolean =>
    blanked.startsWith(word, at) && !isIdentChar(blanked[at + word.length]) && (at === 0 || !isIdentChar(blanked[at - 1]));

  while (i < n) {
    const c = blanked[i]!;
    if (c === '{') {
      brace++;
      i++;
      continue;
    }
    if (c === '}') {
      if (brace > 0) brace--;
      i++;
      continue;
    }
    if (c === '(') {
      paren++;
      i++;
      continue;
    }
    if (c === ')') {
      if (paren > 0) paren--;
      i++;
      continue;
    }
    if (c === '[') {
      bracket++;
      i++;
      continue;
    }
    if (c === ']') {
      if (bracket > 0) bracket--;
      i++;
      continue;
    }
    if (brace === 0 && paren === 0 && bracket === 0) {
      // async function NAME(
      if (keywordAt('async', i) && declPreceded(i)) {
        const afterAsync = skipWs(blanked, i + 'async'.length);
        if (keywordAt('function', afterAsync)) {
          const fn = parseFunctionDecl(blanked, i, afterAsync);
          if (fn) {
            decls.push(fn);
            i = fn.end;
            continue;
          }
        }
      }
      if (keywordAt('function', i) && declPreceded(i)) {
        const fn = parseFunctionDecl(blanked, i, i);
        if (fn) {
          decls.push(fn);
          i = fn.end;
          continue;
        }
      }
      if (keywordAt('class', i) && declPreceded(i)) {
        const cls = parseClassDecl(blanked, i);
        if (cls) {
          decls.push(cls);
          i = cls.end;
          continue;
        }
      }
      let handledKeyword = false;
      for (const kw of ['const', 'let', 'var'] as const) {
        if (keywordAt(kw, i) && declPreceded(i)) {
          const kwEnd = skipWs(blanked, i + kw.length);
          const parsed = parseDeclarators(blanked, kwEnd);
          if (!parsed.ok) {
            if (parsed.unparseable) unparseable = true;
            // Unparseable statement: skip the keyword, keep scanning.
            i = i + kw.length;
            handledKeyword = true;
            break;
          }
          const list = parsed.decls!;
          const sole = list.length === 1;
          for (const d of list) {
            let start: number;
            let end: number;
            if (sole) {
              start = i;
              end = parsed.stmtEnd!;
            } else if (d.commaBefore === undefined) {
              // First of several: drop the declarator, keep the keyword.
              start = d.nameStart;
              end = d.commaAfter! + 1;
            } else {
              // Middle/last: drop the preceding comma with it.
              start = d.commaBefore;
              end = d.end;
            }
            decls.push({ name: d.name, kind: kw, scriptIndex, start, end, nameStart: d.nameStart, nameEnd: d.nameStart + d.name.length });
          }
          i = parsed.stmtEnd!;
          handledKeyword = true;
          break;
        }
      }
      if (handledKeyword) continue;
    }
    i++;
  }
  return { decls, unparseable };

  function parseFunctionDecl(s: string, kwStart: number, fnAt: number): Decl | null {
    let p = skipWs(s, fnAt + 'function'.length);
    if (s[p] === '*') p = skipWs(s, p + 1);
    const nameStart = p;
    const id = matchIdentAt(s, p);
    if (!id) return null;
    p = skipWs(s, id.end);
    if (s[p] !== '(') return null;
    const closeParen = matchParen(s, p);
    if (closeParen < 0) return null;
    p = skipWs(s, closeParen);
    if (s[p] !== '{') return null;
    const closeBrace = matchBrace(s, p);
    if (closeBrace < 0) return null;
    return { name: id.name, kind: 'function', scriptIndex, start: kwStart, end: closeBrace, nameStart, nameEnd: id.end };
  }

  function parseClassDecl(s: string, kwStart: number): Decl | null {
    let p = skipWs(s, kwStart + 'class'.length);
    const nameStart = p;
    const id = matchIdentAt(s, p);
    if (!id) return null;
    // Find the class body `{` — the first brace at depth 0 past the
    // name, so an `extends (…)` clause cannot supply it.
    let braceDepth = 0;
    let parenDepth = 0;
    let bracketDepth = 0;
    let q = skipWs(s, id.end);
    let bodyOpen = -1;
    while (q < s.length) {
      const ch = s[q]!;
      if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth--;
      else if (ch === '[') bracketDepth++;
      else if (ch === ']') bracketDepth--;
      else if (ch === '{' && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
        bodyOpen = q;
        break;
      } else if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth--;
      else if ((ch === ';' || ch === '=') && parenDepth === 0 && bracketDepth === 0 && braceDepth === 0) {
        return null; // no class body — not a declaration we can remove
      }
      q++;
    }
    if (bodyOpen < 0) return null;
    const closeBrace = matchBrace(s, bodyOpen);
    if (closeBrace < 0) return null;
    return { name: id.name, kind: 'class', scriptIndex, start: kwStart, end: closeBrace, nameStart, nameEnd: id.end };
  }
}

const isLexical = (kind: DeclKind): boolean => kind === 'let' || kind === 'const' || kind === 'class';

/**
 * Round 14 (Dec 9, 2026): map every script's top-level declarations,
 * grouped by scope. All classic scripts share one global lexical
 * scope; each module script is its own scope. A script that cannot
 * be scanned (unterminated string/template) or has an unparseable
 * top-level statement (destructuring) is flagged, not fatal: names
 * whose declarations all come from clean scripts are still mapped.
 * Round 13 bailed the WHOLE file on one such statement anywhere —
 * an unrelated `const {x} = y` in a game file blocked the repair of
 * an unrelated duplicate `move`.
 */
interface ScriptDeclMap {
  /** Per script, in document order. */
  decls: Decl[];
  /** True when this script could not be fully mapped. */
  unmapped: boolean;
  /** Why the script could not be mapped (when unmapped). */
  unmappedReason?: 'destructuring' | 'unscannable';
}

function mapScriptDeclarations(scripts: InlineScript[]): ScriptDeclMap[] {
  return scripts.map((script, si) => {
    const blanked = blankCode(script.code);
    if (blanked === null) return { decls: [], unmapped: true, unmappedReason: 'unscannable' };
    const { decls, unparseable } = findTopLevelDeclarations(blanked, si);
    return { decls, unmapped: unparseable, unmappedReason: unparseable ? 'destructuring' : undefined };
  });
}

/**
 * Strip module syntax the same way the builder's validator does, so
 * `new Function` can syntax-check a module script (it rejects
 * import/export). Local copy — appRepair must not import the whole
 * builder.
 */
function stripModuleImports(code: string): string {
  return code
    .replace(/\bimport\s+[\s\S]*?from\s*['"][^'"]+['"];?/g, '')
    .replace(/\bimport\s+['"][^'"]+['"];?/g, '')
    .replace(/\bexport\s+(default\s+)?/g, '');
}

function checkScriptSyntax(code: string, isModule: boolean): { ok: boolean; error?: string } {
  return checkSyntax(isModule ? stripModuleImports(code) : code);
}

/**
 * Names whose top-level declarations actually collide within one
 * scope group: declared twice or more with at least one lexical
 * (let/const/class) side. Pure var/function repeats are legal
 * JavaScript and are not returned. A `move` in a module script and
 * a `move` in a classic script are different scopes and never
 * collide. Returns [] when nothing collides or when the file cannot
 * be scanned.
 */
export function findDuplicateTopLevelDeclarations(html: string): string[] {
  if (typeof html !== 'string' || html.length === 0) return [];
  const scripts = extractInlineScripts(html);
  if (scripts.length === 0) return [];
  const mapped = mapScriptDeclarations(scripts);
  const byGroup = new Map<string, Map<string, Decl[]>>();
  for (let si = 0; si < scripts.length; si++) {
    if (mapped[si]!.unmapped) continue;
    const group = scopeGroupOf(scripts[si]!, si);
    let names = byGroup.get(group);
    if (!names) {
      names = new Map();
      byGroup.set(group, names);
    }
    for (const d of mapped[si]!.decls) {
      const list = names.get(d.name) ?? [];
      list.push(d);
      names.set(d.name, list);
    }
  }
  const dupes: string[] = [];
  for (const names of byGroup.values()) {
    for (const [name, list] of names) {
      if (list.length < 2) continue;
      if (list.some((d) => isLexical(d.kind))) dupes.push(name);
    }
  }
  return dupes;
}

/**
 * Later duplicate declarations with their NAME spans, for the
 * build-path rename repair (services/appBuilder.ts). One entry per
 * later duplicate (2nd, 3rd, …) within its scope group. A name is
 * reported only when every declaration of it in the group comes
 * from a fully-mapped script — an unmapped script might hide
 * another declaration, and renaming blind there could bind uses to
 * the wrong declaration. `scripts` carries the code spans the
 * renamer needs (a rename runs from the duplicate's name to the
 * end of its own script, and across the whole code of every LATER
 * script in the same scope group — never into another group).
 */
export interface LaterDuplicateDecl {
  name: string;
  scriptIndex: number;
  /** Offsets of the duplicate NAME inside its script's code. */
  nameStart: number;
  nameEnd: number;
  /** Scope group: 'classic' (all classic scripts) or `module:<scriptIndex>`. */
  group: string;
}

export interface DuplicateScopeInfo {
  dupes: LaterDuplicateDecl[];
  scripts: Array<{ codeStart: number; codeEnd: number; isModule: boolean; group: string }>;
}

export function findLaterDuplicateNameSpans(html: string): DuplicateScopeInfo {
  const empty: DuplicateScopeInfo = { dupes: [], scripts: [] };
  if (typeof html !== 'string' || html.length === 0) return empty;
  const scripts = extractInlineScripts(html);
  if (scripts.length === 0) return empty;
  const mapped = mapScriptDeclarations(scripts);
  const info: DuplicateScopeInfo = {
    dupes: [],
    scripts: scripts.map((s, si) => ({ codeStart: s.codeStart, codeEnd: s.codeEnd, isModule: s.isModule, group: scopeGroupOf(s, si) })),
  };
  const byGroup = new Map<string, Map<string, Decl[]>>();
  // Names with a VISIBLE declaration in an unmapped script of their
  // group. Only those names are skipped: an unmapped script might
  // hide another declaration of one of them (the unparseable
  // statement could declare it too), so renaming blind there could
  // bind uses to the wrong declaration. A name with no visible
  // declaration in any unmapped script of its group is repairable —
  // the caller's validation + smoke check are the backstop for the
  // residual risk of a wholly invisible declaration.
  const namesInUnmapped = new Map<string, Set<string>>();
  for (let si = 0; si < scripts.length; si++) {
    const group = scopeGroupOf(scripts[si]!, si);
    if (mapped[si]!.unmapped) {
      let blocked = namesInUnmapped.get(group);
      if (!blocked) {
        blocked = new Set();
        namesInUnmapped.set(group, blocked);
      }
      for (const d of mapped[si]!.decls) blocked.add(d.name);
      continue;
    }
    let names = byGroup.get(group);
    if (!names) {
      names = new Map();
      byGroup.set(group, names);
    }
    for (const d of mapped[si]!.decls) {
      const list = names.get(d.name) ?? [];
      list.push(d);
      names.set(d.name, list);
    }
  }
  for (const [group, names] of byGroup) {
    const blocked = namesInUnmapped.get(group);
    for (const [name, list] of names) {
      if (blocked?.has(name)) continue;
      if (list.length < 2) continue;
      const first = list[0]!;
      for (const d of list.slice(1)) {
        if (!isLexical(first.kind) && !isLexical(d.kind)) continue;
        info.dupes.push({ name, scriptIndex: d.scriptIndex, nameStart: d.nameStart, nameEnd: d.nameEnd, group });
      }
    }
  }
  // Latest-first (script, then offset), so the renamer's earlier
  // offsets stay valid as names lengthen.
  info.dupes.sort((a, b) => b.scriptIndex - a.scriptIndex || b.nameStart - a.nameStart);
  return info;
}

/** Classic scripts joined as the browser evaluates them (one shared scope). */
function combinedClassicCheck(scripts: InlineScript[]): { ok: boolean; error?: string } {
  const classic = scripts.filter((s) => !s.isModule);
  if (classic.length === 0) return { ok: true };
  return checkSyntax(classic.map((s) => s.code).join('\n;\n'));
}

/**
 * Repair a stored app's HTML in memory: remove later duplicate
 * top-level declarations of the same identifier across its classic
 * inline scripts, keeping the first. The input is never mutated;
 * the stored artifact is never rewritten — the caller applies the
 * returned HTML to the preview copy only.
 */
/**
 * Repair a stored app's HTML in memory: remove later duplicate
 * top-level declarations of the same identifier within its scope
 * group, keeping the first. Classic scripts share one scope group;
 * each module script is its own group. The input is never mutated;
 * the stored artifact is never rewritten — the caller applies the
 * returned HTML to the preview copy only.
 *
 * Round 14: an unparseable statement (e.g. destructuring) in one
 * script no longer blocks the repair of unrelated duplicates in
 * other scripts — only names touching that script are skipped, and
 * the post-repair verification (per-script + classic-group parse)
 * is the backstop: a repair that does not parse returns the
 * original unchanged.
 */
export function repairStoredAppHtml(html: string): AppRepairResult {
  const unchanged = (reason: string): AppRepairResult => ({ html, report: { repaired: false, repairs: [], reason } });
  if (typeof html !== 'string' || html.trim().length === 0) return unchanged('empty content');
  const scripts = extractInlineScripts(html);
  if (scripts.length === 0) return unchanged('no inline scripts to repair');
  // A script that does not parse at all is broken beyond a duplicate
  // repair — except when the parse error IS the duplicate, which is
  // exactly what this repair removes.
  let duplicateError = false;
  for (const s of scripts) {
    const check = checkScriptSyntax(s.code, s.isModule);
    if (!check.ok) {
      if ((check.error ?? '').includes('has already been declared')) duplicateError = true;
      else return unchanged(`script does not parse (${check.error}) — not a duplicate-declaration defect`);
    }
  }
  const combined = combinedClassicCheck(scripts);
  if (combined.ok && !duplicateError) return unchanged('no duplicate top-level declaration found');
  if (!combined.ok && !(combined.error ?? '').includes('has already been declared')) {
    return unchanged(`stored app does not parse (${combined.error}) — not a duplicate-declaration defect`);
  }

  // Map the duplicates per scope group, then drop every later
  // declaration that collides with the kept first one. Unlike the
  // rename repair, the removal needs NO per-name skip for unmapped
  // scripts: its failure mode is always a parse error — if an
  // unmapped statement secretly declared the same name, the file
  // still throws after the removal, and the post-repair
  // verification below rejects the repair and returns the original
  // unchanged. The destructuring reason survives for the case where
  // no visible pair exists at all.
  const mapped = mapScriptDeclarations(scripts);
  const byGroup = new Map<string, Map<string, Decl[]>>();
  for (let si = 0; si < scripts.length; si++) {
    // Partial declarations from an unmapped script DO participate:
    // the scanner keeps collecting after an unparseable statement,
    // so a `let lives` next to a destructuring is still visible.
    // The verification below is the backstop for anything the
    // unparseable statement secretly declared.
    const group = scopeGroupOf(scripts[si]!, si);
    let names = byGroup.get(group);
    if (!names) {
      names = new Map();
      byGroup.set(group, names);
    }
    for (const d of mapped[si]!.decls) {
      const list = names.get(d.name) ?? [];
      list.push(d);
      names.set(d.name, list);
    }
  }
  const toRemove = new Map<number, Decl[]>();
  const repairs: string[] = [];
  for (const [group, names] of byGroup) {
    for (const [name, list] of names) {
      if (list.length < 2) continue;
      const first = list[0]!;
      const colliding = list.slice(1).filter((d) => isLexical(first.kind) || isLexical(d.kind));
      if (colliding.length === 0) continue;
      for (const d of colliding) {
        const arr = toRemove.get(d.scriptIndex) ?? [];
        arr.push(d);
        toRemove.set(d.scriptIndex, arr);
      }
      repairs.push(`repaired duplicate declaration of '${name}'`);
    }
  }
  if (repairs.length === 0) {
    // Only blame the unmapped script when the file actually carries
    // a duplicate the repair could not map — a clean file with an
    // unrelated destructuring statement is simply "no duplicate".
    const blockedByDestructuring =
      (duplicateError || !combined.ok) &&
      [...mapped.values()].some((m) => m.unmapped && m.unmappedReason === 'destructuring');
    if (blockedByDestructuring) {
      return unchanged('a top-level declaration uses destructuring — the repair cannot map it safely, so the duplicate was left unchanged');
    }
    return unchanged('no duplicate top-level declaration found');
  }
  if (toRemove.size === 0) return unchanged('no duplicate top-level declaration found');

  // Splice latest-first per script, then splice each script back
  // into the HTML latest-first so earlier offsets stay valid.
  let out = html;
  const scriptEdits = [...toRemove.entries()].sort((a, b) => b[0] - a[0]);
  for (const [si, decls] of scriptEdits) {
    const script = scripts[si]!;
    let code = script.code;
    const sorted = [...decls].sort((a, b) => b.start - a.start);
    for (const d of sorted) {
      code = code.slice(0, d.start) + code.slice(d.end);
    }
    out = out.slice(0, script.codeStart) + code + out.slice(script.codeEnd);
  }

  // Verify the repair with the same checks that caught the defect.
  // A repair that does not parse is worse than no repair: return
  // the original unchanged.
  const repairedScripts = extractInlineScripts(out);
  for (const s of repairedScripts) {
    const check = checkScriptSyntax(s.code, s.isModule);
    if (!check.ok) return unchanged(`repair did not parse (${check.error}) — left unchanged`);
  }
  const repairedCombined = combinedClassicCheck(repairedScripts);
  if (!repairedCombined.ok) {
    return unchanged(`repair did not parse (${repairedCombined.error}) — left unchanged`);
  }
  return { html: out, report: { repaired: true, repairs } };
}

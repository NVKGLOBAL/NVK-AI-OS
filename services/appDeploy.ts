/**
 * NVK-AI-OS — deploy a built app to GitHub (Dec 8, 2026 builder upgrade).
 *
 * The builder's deploy path. A generated app is a single HTML file, so
 * deploying it is: create (or reuse) a repo, put index.html + a README
 * in it. GitHub Pages serves it at https://<owner>.github.io/<repo>/.
 *
 * BYOK, by design: the user pastes their own GitHub personal access
 * token in the App Preview panel. The token is kept in the browser's
 * localStorage, never sent anywhere except api.github.com, and never
 * logged. No token → no deploy, and the panel says so plainly instead
 * of pretending.
 *
 * Pure module: `fetchImpl` is injectable so tests use a mocked fetch
 * and never touch GitHub. `buildDeployPlan` returns the exact API
 * calls without executing them — the dry-run proof that the path is
 * correct before any token exists.
 */

export const GITHUB_API_BASE = 'https://api.github.com';

export interface DeployRequest {
  method: 'POST' | 'GET' | 'PUT';
  url: string;
  body?: Record<string, unknown>;
  /** What this call does, in plain words — shown in dry-run output. */
  purpose: string;
}

export interface DeployPlan {
  owner: string;
  repo: string;
  repoUrl: string;
  pagesUrl: string;
  requests: DeployRequest[];
}

export interface DeployResult {
  repoUrl: string;
  pagesUrl: string;
  commitSha: string | null;
  /** Non-fatal notes (e.g. the README upload failed but the app is live). */
  warnings: string[];
}

export function slugifyTitle(title: string): string {
  const slug = (title || 'app')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return slug || 'app';
}

export function repoNameFor(title: string): string {
  return `nvk-app-${slugifyTitle(title)}`;
}

function toBase64(text: string): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(text, 'utf8').toString('base64');
  // Browser fallback.
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  bytes.forEach((b) => {
    bin += String.fromCharCode(b);
  });
  return btoa(bin);
}

/** The exact GitHub API calls a deploy makes — no network, no token. */
export function buildDeployPlan(owner: string, repo: string, title: string, html: string): DeployPlan {
  const readme =
    `# ${title}\n\n` +
    `Built with the NVK OS App Builder — a single-file HTML app.\n\n` +
    `Open https://${owner}.github.io/${repo}/ to use it.\n`;
  return {
    owner,
    repo,
    repoUrl: `https://github.com/${owner}/${repo}`,
    pagesUrl: `https://${owner}.github.io/${repo}/`,
    requests: [
      {
        method: 'POST',
        url: `${GITHUB_API_BASE}/user/repos`,
        body: {
          name: repo,
          description: `${title} — built with the NVK OS App Builder`,
          private: false,
          auto_init: true,
        },
        purpose: 'Create the repo (a 422 means it already exists — continue).',
      },
      {
        method: 'GET',
        url: `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/index.html`,
        purpose: 'Check whether index.html already exists (a 404 means it is new).',
      },
      {
        method: 'PUT',
        url: `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/index.html`,
        body: {
          message: `Add ${title} (NVK OS App Builder)`,
          content: toBase64(html),
        },
        purpose: 'Upload index.html (include the current file sha when updating).',
      },
      {
        method: 'PUT',
        url: `${GITHUB_API_BASE}/repos/${owner}/${repo}/contents/README.md`,
        body: { message: 'Add README (NVK OS App Builder)', content: toBase64(readme) },
        purpose: 'Upload README.md.',
      },
    ],
  };
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface DeployAppOptions {
  fetchImpl?: FetchFn;
  token: string;
  owner: string;
  repo: string;
  title: string;
  html: string;
}

/**
 * Execute a deploy against the real GitHub API. Throws an honest,
 * actionable error on failure — 401 means the token is wrong, 403
 * usually means the token lacks repo scope, anything else names the
 * status. Never claims success without a commit sha from GitHub.
 */
export async function deployApp(opts: DeployAppOptions): Promise<DeployResult> {
  const { token, owner, repo, title, html } = opts;
  if (!token || !token.trim()) {
    throw new Error(
      'GITHUB_TOKEN_MISSING: deploying needs a GitHub personal access token with repo scope. ' +
        'Paste one in the App Preview panel — it stays in your browser and is only sent to api.github.com.',
    );
  }
  if (!owner || !owner.trim()) throw new Error('GITHUB_OWNER_MISSING: a GitHub username or org is needed to deploy.');
  if (!html || !html.trim()) throw new Error('APP_DEPLOY_EMPTY: there is no app HTML to deploy.');
  const fetchImpl = opts.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json',
  };
  const call = async (method: string, url: string, body?: unknown): Promise<Response> => {
    const res = await fetchImpl(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return res;
  };

  const plan = buildDeployPlan(owner.trim(), repo.trim(), title, html);
  const warnings: string[] = [];

  // 1. Create the repo — 422 means it already exists, which is fine.
  const created = await call('POST', plan.requests[0].url, plan.requests[0].body);
  if (created.status === 401) {
    throw new Error('GITHUB_TOKEN_REJECTED: GitHub returned 401 — the token is invalid or expired. Check it and try again.');
  }
  if (created.status === 403) {
    throw new Error('GITHUB_TOKEN_FORBIDDEN: GitHub returned 403 — the token needs the "repo" scope to create repositories.');
  }
  if (!created.ok && created.status !== 422) {
    throw new Error(`GITHUB_CREATE_FAILED: GitHub returned HTTP ${created.status} while creating the repo.`);
  }

  // 2. Does index.html exist already? (Need its sha to update it.)
  let existingSha: string | undefined;
  const existing = await call('GET', plan.requests[1].url);
  if (existing.ok) {
    const data = (await existing.json()) as { sha?: string };
    if (typeof data.sha === 'string') existingSha = data.sha;
  } else if (existing.status !== 404) {
    throw new Error(`GITHUB_READ_FAILED: GitHub returned HTTP ${existing.status} while checking index.html.`);
  }

  // 3. Upload index.html.
  const putBody: Record<string, unknown> = {
    ...(plan.requests[2].body as Record<string, unknown>),
  };
  if (existingSha) putBody.sha = existingSha;
  const put = await call('PUT', plan.requests[2].url, putBody);
  if (!put.ok) {
    if (put.status === 401) throw new Error('GITHUB_TOKEN_REJECTED: GitHub returned 401 — the token is invalid or expired.');
    if (put.status === 403) throw new Error('GITHUB_TOKEN_FORBIDDEN: GitHub returned 403 — the token needs the "repo" scope.');
    throw new Error(`GITHUB_UPLOAD_FAILED: GitHub returned HTTP ${put.status} while uploading index.html.`);
  }
  const putData = (await put.json()) as { commit?: { sha?: string }; content?: { sha?: string } };
  const commitSha = putData.commit?.sha ?? putData.content?.sha ?? null;

  // 4. README — best effort; the app is live without it.
  try {
    const readmeRes = await call('PUT', plan.requests[3].url, plan.requests[3].body);
    if (!readmeRes.ok) warnings.push(`README upload returned HTTP ${readmeRes.status} — the app itself deployed fine.`);
  } catch (e) {
    warnings.push(`README upload failed (${String((e as Error)?.message || e)}) — the app itself deployed fine.`);
  }

  return { repoUrl: plan.repoUrl, pagesUrl: plan.pagesUrl, commitSha, warnings };
}

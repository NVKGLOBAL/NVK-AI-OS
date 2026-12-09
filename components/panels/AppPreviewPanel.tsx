import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { artifactRegistry, Artifact } from '../../src/nvk/artifacts/ArtifactRegistry';
import { nvkEventBus } from '../../src/nvk/events/NVKEventBus';
import { readCloudEnabled, setCloudEnabled } from '../../services/appBuilder';
import { deployApp, repoNameFor } from '../../services/appDeploy';
import { APP_PREVIEW_SELECT_EVENT, readSelectedAppPreviewArtifact } from '../../services/appPreviewSelection';
import { preparePreviewHtml, APP_MOUNTED_MESSAGE, APP_ERROR_MESSAGE, previewIframeNeedsScroll, previewIframeNeedsScrollInRect } from '../../services/appPreview';

/**
 * App Preview panel — the builder's front end (Dec 8, 2026 upgrade).
 *
 * Shows the latest app the builder made, running live in a sandboxed
 * iframe. Every app is labelled with the engine that made it, so a
 * verified template is never mistaken for a cloud generation.
 *
 * Preview is sandboxed (sandbox="allow-scripts", no same-origin):
 * the app's own code runs, but it cannot reach the OS page, open
 * popups, or navigate the top frame. Device storage (localStorage)
 * is OFF inside the preview — the todo app keeps items in memory
 * there. Download or deploy the app for the full experience, where
 * it runs on its own origin with storage working.
 *
 * Deploy needs the user's own GitHub token (BYOK): pasted here, kept
 * in this browser's localStorage, sent only to api.github.com.
 */

const TOKEN_KEY = 'nvk-app-deploy-github-token';
const OWNER_KEY = 'nvk-app-deploy-github-owner';

function engineBadge(engine: unknown): { label: string; cls: string } {
  if (engine === 'verified-template') {
    return { label: 'Verified template — runs fully offline', cls: 'bg-emerald-900/60 text-emerald-300 border-emerald-700' };
  }
  if (engine === 'codexa-gateway') {
    return { label: 'CODEXA cloud gateway (free tier)', cls: 'bg-sky-900/60 text-sky-300 border-sky-700' };
  }
  return { label: 'Unknown engine', cls: 'bg-zinc-800 text-zinc-300 border-zinc-600' };
}

function loadApps(): Artifact[] {
  return artifactRegistry
    .getAllArtifacts()
    .filter((a) => a.type === 'app')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function readStored(key: string): string {
  try {
    if (typeof localStorage === 'undefined') return '';
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function storeStored(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — the field just won't persist */
  }
}

export function AppPreviewPanel() {
  const [apps, setApps] = useState<Artifact[]>(() => loadApps());
  const [selectedId, setSelectedId] = useState<string | null>(() => readSelectedAppPreviewArtifact());
  const [cloudOn, setCloudOn] = useState<boolean>(() => readCloudEnabled());
  const [token, setToken] = useState<string>(() => readStored(TOKEN_KEY));
  const [owner, setOwner] = useState<string>(() => readStored(OWNER_KEY));
  const [repo, setRepo] = useState<string>('');
  const [deployStatus, setDeployStatus] = useState<string>('');
  const [deployUrl, setDeployUrl] = useState<string>('');
  const [deploying, setDeploying] = useState(false);
  // Dec 8, 2026 (live failure #2 — chess): the preview used to show a
  // black page for a broken app with no signal at all. The injected
  // mount reporter (services/appPreview) posts started/error to the
  // parent; this is the honest status line for it. 'waiting' + a 10s
  // timeout covers the silent case (no signal at all). Round 12:
  // 10s, not 5s — a three.js module fetch on a phone routinely
  // takes longer than 5s, and a healthy viz app read as "No start
  // signal" for it. A late mount still flips timeout to started.
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [mountStatus, setMountStatus] = useState<'waiting' | 'started' | 'error' | 'timeout'>('waiting');
  const [mountError, setMountError] = useState<string>('');
  // Round 7 (live failure #3): "Open in new tab" did nothing when
  // the popup was blocked — no signal at all. And a WebGL app's
  // pixels cannot be verified from the preview, so "started" for one
  // carries a qualifier instead of a false pixel claim.
  const [mountNote, setMountNote] = useState<string>('');
  const [openTabNote, setOpenTabNote] = useState<string>('');

  const refresh = useCallback(() => {
    setApps(loadApps());
    // Round 5: a named app can be selected from outside React (the
    // dispatcher, after "open the X visualization in App Preview").
    // The selection arrives as a window event + a stored id; pick it
    // up on every refresh, not just on mount.
    const stored = readSelectedAppPreviewArtifact();
    if (stored) setSelectedId(stored);
  }, []);
  useEffect(() => {
    const unsub = nvkEventBus.subscribe((event) => {
      if (event.type === 'artifact.created') refresh();
    });
    // Round 5: the panel can sit mounted while a new app is built
    // elsewhere, or while the dispatcher selects a named app. The
    // bus event above only fires on creation — a window-focus
    // refresh + the explicit select event cover the other paths, so
    // the list is never stale when the user looks at it.
    const onFocus = () => refresh();
    const onSelect = (e: Event) => {
      const id = (e as CustomEvent<{ artifactId?: string }>).detail?.artifactId;
      refresh();
      if (id) setSelectedId(id);
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener(APP_PREVIEW_SELECT_EVENT, onSelect);
    return () => {
      unsub();
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(APP_PREVIEW_SELECT_EVENT, onSelect);
    };
  }, [refresh]);

  const selected = apps.find((a) => a.id === selectedId) || apps[0] || null;
  const badge = selected ? engineBadge(selected.metadata?.engine) : null;
  const features = (selected?.metadata?.features as string[] | undefined) || [];

  // Instrumented preview copy: <base href> so relative imports
  // (three-sandbox) resolve in srcDoc AND in the blob tab, plus the
  // mount reporter. Invalid content is refused here with its real
  // errors — the panel shows them instead of a black iframe.
  const prepared = useMemo(
    () => (selected?.content ? preparePreviewHtml(selected.content) : { html: '', errors: [] }),
    [selected?.id, selected?.content], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (selected) setRepo(repoNameFor(selected.title));
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mount-status listener: only accept messages from this iframe.
  // R8-2 (2026-12-08, round-8 hardening): this MUST be a layout
  // effect, not a passive effect. A passive effect runs after paint;
  // a small inline-only app (Aether Drift) can parse, fire load, and
  // post its mount message before the listener exists — the message
  // is lost and the 5s timer reports "No start signal" even though
  // the app mounted fine. A layout effect runs synchronously during
  // the commit that creates the iframe, so the listener is attached
  // before the srcdoc document can finish loading.
  useLayoutEffect(() => {
    if (!selected) return;
    setMountStatus('waiting');
    setMountError('');
    setMountNote('');
    const timer = window.setTimeout(() => {
      setMountStatus((s) => (s === 'waiting' ? 'timeout' : s));
    }, 10000);
    const onMessage = (ev: MessageEvent) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      if (ev.data?.type === APP_MOUNTED_MESSAGE) {
        // Round 7 (live failure #3): "started" means pixels actually
        // rendered. rendered === false is a mount FAILURE — the file
        // saved and loaded, but nothing drew — not a ✓. rendered ===
        // null is a WebGL canvas: pixels cannot be read back, so the
        // panel says so instead of claiming pixels it cannot see.
        if (ev.data.rendered === false) {
          setMountStatus('error');
          setMountError(
            `App loaded but rendered nothing${ev.data.renderDetail ? ` (${ev.data.renderDetail})` : ''} — the file saved, but nothing drew. Ask NVK to rebuild it.`,
          );
        } else {
          setMountStatus('started');
          if (ev.data.rendered === null) {
            setMountNote(ev.data.renderDetail ? String(ev.data.renderDetail) : 'WebGL canvas — pixels not verifiable from the preview');
          }
        }
      }
      if (ev.data?.type === APP_ERROR_MESSAGE) {
        setMountStatus('error');
        setMountError(String(ev.data?.message || 'unknown error'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('message', onMessage);
    };
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Round 12 (Dec 9, 2026, live failure #3 — Aether Drift): the
  // game canvas rendered BELOW the viewport in the floating preview
  // panel and the page never scrolled to it, so on a phone the game
  // looked absent. When the selection changes or the mount status
  // settles, scroll the iframe into view — but only when it is
  // actually out of view (previewIframeNeedsScroll), so an
  // already-visible preview never yanks the page.
  //
  // Round 13 (Dec 9, 2026, same live failure — the scroll still did
  // not happen on load): the old check measured the iframe against
  // window.innerHeight, but the panel lives inside an inner
  // overflow-y-auto container (the Workspace2D content area) whose
  // visible bottom sits well above the window bottom on a phone.
  // An iframe below that container's fold but inside the window
  // height read as "in view" and never scrolled. The viewport is
  // now the nearest scrollable ancestor's visible rect (window
  // viewport only when there is no scrollable ancestor), and the
  // scroll uses block:'start' so the canvas top lands at the
  // container top instead of the minimal 'nearest' nudge.
  const scrollPreviewIntoView = useCallback(() => {
    const el = iframeRef.current;
    if (!el || typeof window === 'undefined') return;
    let viewTop = 0;
    let viewBottom = window.innerHeight;
    let node: HTMLElement | null = el.parentElement;
    while (node) {
      let oy = '';
      try {
        oy = window.getComputedStyle(node).overflowY;
      } catch {
        oy = '';
      }
      if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1) {
        const r = node.getBoundingClientRect();
        viewTop = r.top;
        viewBottom = r.bottom;
        break;
      }
      node = node.parentElement;
    }
    const r = el.getBoundingClientRect();
    if (
      previewIframeNeedsScroll(r.top, r.bottom, window.innerHeight) ||
      previewIframeNeedsScrollInRect(r.top, r.bottom, viewTop, viewBottom)
    ) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);
  useEffect(() => {
    scrollPreviewIntoView();
  }, [selected?.id, mountStatus, scrollPreviewIntoView]);
  useEffect(() => {
    // Round 13: layout settles after mount (panel transitions,
    // fonts) — re-check once so a scroll computed mid-transition is
    // corrected when the panel reaches its final position.
    const t = window.setTimeout(scrollPreviewIntoView, 600);
    return () => window.clearTimeout(t);
  }, [selected?.id, scrollPreviewIntoView]);

  const openInNewTab = () => {
    if (!prepared.html) return;
    const blob = new Blob([prepared.html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const w = window.open(url, '_blank', 'noopener');
    // Round 7 (live failure #3): a blocked popup returned null and
    // nothing happened, no signal. Say so — the fix is the browser's
    // popup permission, or Download .html.
    setOpenTabNote(w ? '' : 'Popup blocked — allow popups for this site, or use Download .html instead.');
    // Round 12: "Open in new tab" is not the way in — popups are
    // blocked. When it is blocked, drop the user onto the in-page
    // preview (the view that works) instead of leaving them stuck.
    if (!w) scrollPreviewIntoView();
  };

  const download = () => {
    if (!selected?.content) return;
    const blob = new Blob([selected.content], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${repoNameFor(selected.title)}.html`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const doDeploy = async () => {
    if (!selected?.content) return;
    setDeploying(true);
    setDeployStatus('');
    setDeployUrl('');
    try {
      const res = await deployApp({
        token,
        owner,
        repo: repo || repoNameFor(selected.title),
        title: selected.title,
        html: selected.content,
      });
      storeStored(TOKEN_KEY, token);
      storeStored(OWNER_KEY, owner);
      setDeployStatus(`Deployed — commit ${res.commitSha ? res.commitSha.slice(0, 7) : 'ok'}. Pages can take a minute to go live.`);
      setDeployUrl(res.pagesUrl);
      if (res.warnings.length > 0) setDeployStatus((s) => `${s} Note: ${res.warnings.join(' ')}`);
    } catch (e) {
      setDeployStatus(String((e as Error)?.message || e));
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="p-4 bg-zinc-950 text-white min-h-full">
      <h2 className="text-xl font-bold">App Preview</h2>
      <p className="text-sm text-zinc-400 mt-1">
        Apps built by the NVK builder, running live. Ask NVK to build an app — a todo tracker, a calculator, a game, or anything else.
      </p>

      {apps.length === 0 && (
        <div className="mt-6 rounded-lg border border-zinc-700 bg-zinc-900 p-4">
          <p className="font-semibold">No apps built yet.</p>
          <p className="text-sm text-zinc-400 mt-1">
            Try “Build an app that tracks my daily todos” or “Build a 3D holographic chess game I can play against the AI”. Apps are generated through the CODEXA cloud gateway (free tier); verified templates are only the offline fallback when cloud generation is off.
          </p>
        </div>
      )}

      {apps.length > 0 && (
        <div className="mt-4 flex gap-2 flex-wrap">
          {apps.map((a) => (
            <button
              key={a.id}
              onClick={() => setSelectedId(a.id)}
              className={`px-3 py-1 rounded-full text-sm border ${selected?.id === a.id ? 'bg-amber-400 text-black border-amber-400 font-bold' : 'bg-zinc-800 border-zinc-600 text-zinc-200'}`}
            >
              {a.title}
            </button>
          ))}
        </div>
      )}

      {selected && badge && (
        <div className="mt-4">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="font-bold text-lg">{selected.title}</span>
            <span className={`text-xs px-2 py-1 rounded-full border ${badge.cls}`}>{badge.label}</span>
          </div>
          {features.length > 0 && (
            <p className="text-sm text-zinc-400 mt-1">{features.join(' • ')}</p>
          )}
          <p className="text-xs text-zinc-500 mt-1">
            Preview is sandboxed: the app runs, but device storage is off inside the preview. Download or deploy it for the full experience.
          </p>

          {prepared.errors.length > 0 ? (
            <div className="mt-3 rounded-lg border border-red-800 bg-red-950/60 p-4">
              <p className="font-semibold text-red-300">This app did not pass validation — it is not shown as a blank page.</p>
              <ul className="mt-2 list-disc pl-5 text-sm text-red-200">
                {prepared.errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
              <p className="mt-2 text-sm text-zinc-300">Ask NVK to rebuild “{selected.title}” — the builder will try again with these errors in its repair prompt.</p>
            </div>
          ) : (
            <>
              <p
                className={`mt-3 text-sm font-semibold ${
                  mountStatus === 'started'
                    ? 'text-emerald-400'
                    : mountStatus === 'error' || mountStatus === 'timeout'
                      ? 'text-red-400'
                      : 'text-zinc-400'
                }`}
              >
                {mountStatus === 'started'
                  ? mountNote
                    ? `App started ✓ (${mountNote})`
                    : 'App started ✓ — content rendered'
                  : mountStatus === 'error'
                    ? `App failed to start: ${mountError}`
                    : mountStatus === 'timeout'
                      ? 'No start signal from the app after 10s — it may have failed to load, or a 3D app may still be loading. The panel keeps listening: if the app starts late it will flip to Started. Check the browser console, or rebuild it.'
                      : 'Loading app…'}
              </p>
              <iframe
                key={selected.id}
                ref={iframeRef}
                title={selected.title}
                sandbox="allow-scripts"
                srcDoc={prepared.html}
                className="mt-3 w-full bg-slate-950 rounded-lg border border-zinc-700 scroll-mt-4"
                style={{ height: 520 }}
                // Round 11 (Dec 9, 2026, live failure #2): generated
                // games must receive keyboard input inside the
                // preview iframe. The iframe's contentWindow can
                // take focus even with a srcdoc origin — a click
                // into the game focuses it so WASD/arrows reach
                // the game instead of the page.
                onClick={() => {
                  try {
                    iframeRef.current?.contentWindow?.focus();
                  } catch {
                    /* cross-origin focus is allowed; ignore any error */
                  }
                }}
              />
            </>
          )}

          <div className="mt-3 flex gap-2 flex-wrap">
            <button
              onClick={openInNewTab}
              disabled={!prepared.html}
              className="px-4 py-2 rounded-lg bg-amber-400 text-black font-bold disabled:opacity-50"
              title={prepared.html ? 'Open in new tab' : 'This app failed validation and cannot be opened'}
            >
              Open in new tab
            </button>
            <button onClick={download} className="px-4 py-2 rounded-lg bg-zinc-700 font-bold">
              Download .html
            </button>
          </div>
          {openTabNote && <p className="mt-2 text-sm text-amber-400">{openTabNote}</p>}

          <div className="mt-4 rounded-lg border border-zinc-700 bg-zinc-900 p-3">
            <p className="font-semibold">Deploy to GitHub Pages</p>
            <p className="text-xs text-zinc-400 mt-1">
              Needs your own GitHub personal access token with repo scope. It stays in this browser and is only sent to api.github.com.
            </p>
            <div className="mt-2 flex gap-2 flex-wrap">
              <input
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="GitHub username or org"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-600 text-sm"
              />
              <input
                value={repo}
                onChange={(e) => setRepo(e.target.value)}
                placeholder="repo name"
                className="flex-1 min-w-[180px] px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-600 text-sm"
              />
              <input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="GitHub token (ghp_…)"
                type="password"
                className="flex-1 min-w-[220px] px-3 py-2 rounded-lg bg-zinc-800 border border-zinc-600 text-sm"
              />
              <button onClick={doDeploy} disabled={deploying} className="px-4 py-2 rounded-lg bg-emerald-500 text-black font-bold disabled:opacity-50">
                {deploying ? 'Deploying…' : 'Deploy'}
              </button>
            </div>
            {deployStatus && <p className="text-sm mt-2 text-zinc-300">{deployStatus}</p>}
            {deployUrl && (
              <a href={deployUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-sky-400 underline">
                {deployUrl}
              </a>
            )}
          </div>

          <label className="mt-4 flex items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={cloudOn}
              onChange={(e) => {
                setCloudOn(e.target.checked);
                setCloudEnabled(e.target.checked);
              }}
            />
            Cloud generation (CODEXA gateway, free tier) — every request is generated through the gateway when this is on. Off = verified templates only (offline fallback); other requests fail honestly.
          </label>
        </div>
      )}
    </div>
  );
}

export default AppPreviewPanel;

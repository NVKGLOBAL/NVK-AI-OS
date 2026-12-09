import React, { useState, useEffect, useCallback } from 'react';
import { artifactRegistry, Artifact } from '../../src/nvk/artifacts/ArtifactRegistry';
import { nvkEventBus } from '../../src/nvk/events/NVKEventBus';
import { readCloudEnabled, setCloudEnabled } from '../../services/appBuilder';
import { deployApp, repoNameFor } from '../../services/appDeploy';
import { APP_PREVIEW_SELECT_EVENT, readSelectedAppPreviewArtifact } from '../../services/appPreviewSelection';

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

  useEffect(() => {
    if (selected) setRepo(repoNameFor(selected.title));
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const openInNewTab = () => {
    if (!selected?.content) return;
    const blob = new Blob([selected.content], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener');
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

          <iframe
            key={selected.id}
            title={selected.title}
            sandbox="allow-scripts"
            srcDoc={selected.content || ''}
            className="mt-3 w-full bg-white rounded-lg border border-zinc-700"
            style={{ height: 520 }}
          />

          <div className="mt-3 flex gap-2 flex-wrap">
            <button onClick={openInNewTab} className="px-4 py-2 rounded-lg bg-amber-400 text-black font-bold">
              Open in new tab
            </button>
            <button onClick={download} className="px-4 py-2 rounded-lg bg-zinc-700 font-bold">
              Download .html
            </button>
          </div>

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

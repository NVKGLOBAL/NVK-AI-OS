/**
 * App Preview selection handoff (Dec 8, 2026 — round 5).
 *
 * The dispatcher runs outside React: when a user says "open the
 * Orbiting Particles visualization in App Preview", the dispatcher
 * resolves the built artifact and records the selection HERE
 * (localStorage + a window event). The App Preview panel reads it on
 * mount/refresh and selects that artifact. Without this, the panel
 * always showed apps[0] (newest) and a named app could never be
 * opened by voice/chat.
 */

export const APP_PREVIEW_SELECTED_KEY = 'nvk-app-preview-selected';
export const APP_PREVIEW_SELECT_EVENT = 'nvk:app-preview-select';

export function selectAppPreviewArtifact(artifactId: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(APP_PREVIEW_SELECTED_KEY, artifactId);
  } catch {
    /* storage unavailable — the event below still carries it */
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(APP_PREVIEW_SELECT_EVENT, { detail: { artifactId } }));
    }
  } catch {
    /* non-DOM environment (tests) — the stored value is enough */
  }
}

export function readSelectedAppPreviewArtifact(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(APP_PREVIEW_SELECTED_KEY);
  } catch {
    return null;
  }
}

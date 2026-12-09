export interface Artifact {
  id: string;
  type: string;
  title: string;
  createdAt: string;
  taskId: string;
  status: string;
  location?: string;
  metadata?: Record<string, unknown>;
  content?: string;
}

const STORAGE_KEY = 'nvk-artifacts-v1';
/**
 * localStorage is ~5MB per origin and other keys live there too
 * (workspace state, deploy token). 3.5MB of artifacts leaves
 * headroom; a built app can be up to ~400KB of HTML, so the newest
 * ~8 big apps survive and older ones are dropped, newest-first.
 */
const MAX_PERSISTED_BYTES = 3_500_000;

function storageAvailable(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage !== null;
  } catch {
    return false;
  }
}

export class ArtifactRegistry {
  private artifacts: Map<string, Artifact> = new Map();

  constructor() {
    this.loadPersisted();
  }

  createArtifact(artifact: Artifact): void {
    this.artifacts.set(artifact.id, artifact);
    this.persist();
  }

  getArtifact(id: string): Artifact | undefined {
    return this.artifacts.get(id);
  }

  getAllArtifacts(): Artifact[] {
    return Array.from(this.artifacts.values());
  }

  /**
   * Round 5 (Dec 8, 2026): the registry was in-memory only, so a
   * reload wiped every built app — the live test built a 3D
   * visualization, and after the session's reload App Preview listed
   * only the app built after it. Artifacts now persist to
   * localStorage, newest-first under a byte budget. A corrupt or
   * oversized entry never breaks the registry: load failures fall
   * back to an empty registry, and persist failures are swallowed
   * (the in-memory artifact still exists for this session).
   */
  private loadPersisted(): void {
    if (!storageAvailable()) return;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      for (const item of parsed) {
        const a = item as Partial<Artifact>;
        if (typeof a?.id === 'string' && typeof a?.type === 'string' && typeof a?.title === 'string') {
          this.artifacts.set(a.id, a as Artifact);
        }
      }
    } catch {
      /* corrupt persisted artifacts — start empty, never crash boot */
    }
  }

  private persist(): void {
    if (!storageAvailable()) return;
    try {
      const sorted = this.getAllArtifacts().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
      const kept: Artifact[] = [];
      let bytes = 0;
      for (const a of sorted) {
        const size = JSON.stringify(a).length;
        if (kept.length > 0 && bytes + size > MAX_PERSISTED_BYTES) break;
        kept.push(a);
        bytes += size;
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
    } catch {
      /* quota or private mode — the in-memory artifact still works */
    }
  }
}

export const artifactRegistry = new ArtifactRegistry();

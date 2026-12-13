import { repairStoredAppHtml } from '../../../services/appRepair';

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

/**
 * Round 13 (Dec 9, 2026, live failure — stored round-11 chess app
 * fails to start with "Identifier 'move' has already been
 * declared"). A built app is stored here, not in DocumentStore, so
 * the DocumentStore read-path repair never sees it. Repair on load:
 * duplicate top-level declarations across two classic <script>
 * blocks pass per-script validation but throw in the browser's
 * shared global scope. The repair applies to the in-memory copy
 * only; the stored bytes are left alone until a later persist.
 * Reported honestly via getLastArtifactRepair() and the
 * 'nvk-app-repaired' window event (same event DocumentStore uses).
 */
export const ARTIFACT_REPAIRED_EVENT = 'nvk-app-repaired';

export interface ArtifactRepairNotice {
  artifactId: string;
  title: string;
  repairs: string[];
}

let lastArtifactRepair: ArtifactRepairNotice | null = null;

export function getLastArtifactRepair(): ArtifactRepairNotice | null {
  return lastArtifactRepair;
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

  /**
   * Round 14 (Dec 9, 2026, live failure — stored chess): the load
   * repair in loadPersisted() only runs when the registry is
   * constructed. An artifact built in the SAME session is stored by
   * createArtifact() unrepaired, and the preview renders it without
   * a reload — so the round-11 chess kept crashing on duplicate
   * 'move' all evening even though the load path was fixed. The
   * repair now also runs on READ, like DocumentStore's read path:
   * the in-memory copy the caller gets is repaired, the stored
   * bytes are never rewritten. A repair here is reported the same
   * way (getLastArtifactRepair() + window event).
   */
  private maybeRepairArtifact(artifact: Artifact): Artifact {
    if (typeof artifact.content !== 'string' || !artifact.content.includes('<script')) return artifact;
    const repaired = repairStoredAppHtml(artifact.content);
    if (!repaired.report.repaired) return artifact;
    const notice: ArtifactRepairNotice = { artifactId: artifact.id, title: artifact.title, repairs: repaired.report.repairs };
    lastArtifactRepair = notice;
    try {
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent(ARTIFACT_REPAIRED_EVENT, { detail: notice }));
      }
    } catch {
      /* non-DOM environment — getLastArtifactRepair() is the channel */
    }
    return { ...artifact, content: repaired.html };
  }

  getArtifact(id: string): Artifact | undefined {
    const found = this.artifacts.get(id);
    return found ? this.maybeRepairArtifact(found) : undefined;
  }

  getAllArtifacts(): Artifact[] {
    return Array.from(this.artifacts.values()).map((a) => this.maybeRepairArtifact(a));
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
          let artifact = a as Artifact;
          if (typeof artifact.content === 'string' && artifact.content.includes('<script')) {
            const repaired = repairStoredAppHtml(artifact.content);
            if (repaired.report.repaired) {
              artifact = { ...artifact, content: repaired.html };
              const notice: ArtifactRepairNotice = { artifactId: artifact.id, title: artifact.title, repairs: repaired.report.repairs };
              lastArtifactRepair = notice;
              try {
                if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
                  window.dispatchEvent(new CustomEvent(ARTIFACT_REPAIRED_EVENT, { detail: notice }));
                }
              } catch {
                /* non-DOM environment — getLastArtifactRepair() is the channel */
              }
            }
          }
          this.artifacts.set(artifact.id, artifact);
        }
      }
    } catch {
      /* corrupt persisted artifacts — start empty, never crash boot */
    }
  }

  private persist(): void {
    if (!storageAvailable()) return;
    try {
      // Raw map values, not getAllArtifacts(): the read path repairs
      // copies, but the stored bytes are never rewritten by a repair.
      const sorted = Array.from(this.artifacts.values()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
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

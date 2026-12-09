// services/DocumentStore.ts
// Persistent document storage for documents.create (matrix item 5,
// 2026-11-27). The old path kept created documents only in the
// in-memory ArtifactRegistry Map — a reload wiped them, and there was
// no download at all.
//
// Storage choice: IndexedDB via Dexie — the dependency is already in
// package.json and db.ts (CodexDriftDB) establishes the pattern of a
// Dexie database with an in-memory fallback when IndexedDB is
// unavailable. This store follows it: a dedicated `NVKDocumentsDatabase`
// with one `documents` table, and a module-level in-memory Map shared
// by all store instances as the fallback (Node test runs and browsers
// with IndexedDB blocked). In the browser the Dexie table is the real
// persistence — a document created in one session reads back after a
// reload. The fallback is process memory only and never pretends to be
// durable: it exists so the API keeps working where IndexedDB cannot.
//
// No template content lives here: a document stores exactly the title,
// content, and slides the caller supplied. Download is a pure payload
// builder (filename + MIME + markdown text); the Blob + anchor-click
// step lives in downloadDocument() and is DOM-guarded.

import Dexie, { type Table } from 'dexie';
import { repairStoredAppHtml } from './appRepair';

export interface StoredSlide {
  title: string;
  subtitle: string;
  point: string;
  metrics?: Array<{ label: string; value: string }>;
}

export interface StoredDocument {
  id: string;
  title: string;
  type: 'document' | 'pitch_deck';
  content: string;
  slides?: StoredSlide[];
  createdAt: number;
  updatedAt: number;
  /**
   * Canonical subject key (researchTopicKey) for research reports —
   * the dedupe key for re-runs. Dec 8, 2026 (Phase 2): matching
   * re-runs by display title failed live, because the title is built
   * from the raw prompt and differs by one character of case or
   * framing. Docs written before the key existed have no topicKey
   * and are matched by exact title instead. No Dexie index: the
   * lookup scans listDocuments (the store is tiny) so no schema
   * migration is needed on the live browser's existing database.
   */
  topicKey?: string;
}

export interface NewDocumentInput {
  title: string;
  type?: 'document' | 'pitch_deck';
  content?: string;
  slides?: unknown;
  topicKey?: string;
}

export interface DocumentDownload {
  filename: string;
  mimeType: string;
  content: string;
}

const DB_NAME = 'NVKDocumentsDatabase';

/** Module-level fallback, shared by every store instance in this process. */
const memoryDocuments = new Map<string, StoredDocument>();

function slugifyTitle(title: string): string {
  const slug = title.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  return slug.length > 0 ? slug : 'document';
}

function sanitizeSlides(raw: unknown): StoredSlide[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const slides: StoredSlide[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const title = typeof e.title === 'string' ? e.title : '';
    const subtitle = typeof e.subtitle === 'string' ? e.subtitle : '';
    const point = typeof e.point === 'string' ? e.point : '';
    if (title.trim().length === 0 && point.trim().length === 0) continue;
    const metrics = Array.isArray(e.metrics)
      ? (e.metrics as unknown[])
          .filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null)
          .map((m) => ({
            label: typeof m.label === 'string' ? m.label : '',
            value: typeof m.value === 'string' ? m.value : '',
          }))
          .filter((m) => m.label.length > 0 || m.value.length > 0)
      : undefined;
    slides.push({
      title,
      subtitle,
      point,
      ...(metrics && metrics.length > 0 ? { metrics } : {}),
    });
  }
  return slides.length > 0 ? slides : undefined;
}

/**
 * Render a document as Markdown — the download payload. A pitch deck
 * renders its real slides as sections; a memo renders its real content.
 * Nothing is added that the caller did not supply.
 */
export function documentToMarkdown(
  doc: Pick<StoredDocument, 'title' | 'type' | 'content' | 'slides'>
): string {
  const lines: string[] = [`# ${doc.title}`, ''];
  if (doc.type === 'pitch_deck' && doc.slides && doc.slides.length > 0) {
    doc.slides.forEach((slide, i) => {
      lines.push(`## Slide ${i + 1}: ${slide.title}`);
      if (slide.subtitle) lines.push(`### ${slide.subtitle}`);
      if (slide.point) lines.push('', slide.point);
      if (slide.metrics && slide.metrics.length > 0) {
        lines.push('', ...slide.metrics.map((m) => `- ${m.label}: ${m.value}`));
      }
      lines.push('', '---', '');
    });
    if (doc.content.trim().length > 0) lines.push(doc.content);
  } else {
    lines.push(doc.content);
  }
  return lines.join('\n').trimEnd() + '\n';
}

/** Pure download payload for a stored document (no DOM, no Blob). */
export function documentDownload(doc: StoredDocument): DocumentDownload {
  // Round 11 (Dec 9, 2026): slugifyTitle keeps dots, so a title
  // already ending in ".md" produced "round10_persistence_test.md.md"
  // (seen in both the round-9 and round-10 live tests). Strip one
  // trailing ".md" from the slug before appending — the title is
  // left intact, every caller benefits.
  //
  // Round 12 (Dec 9, 2026, live failure #6): a title carrying an
  // explicit non-.md extension ("notes.txt", typed deliberately in
  // NEW FILE) must keep it — appending ".md" on top produced
  // "notes.txt.md". A trailing ".md" still collapses to exactly
  // one; a bare slug still gains ".md". A trailing dot-letter run
  // counts as an extension; a digit-led tail ("v2.0") does not.
  const slug = slugifyTitle(doc.title);
  const filename = /\.md$/i.test(slug)
    ? `${slug.replace(/\.md$/i, '')}.md`
    : /\.[a-zA-Z][a-zA-Z0-9]*$/.test(slug)
      ? slug
      : `${slug}.md`;
  return {
    filename,
    mimeType: 'text/markdown',
    content: documentToMarkdown(doc),
  };
}

/**
 * Resolve a typed NEW FILE name to the document title the store
 * keeps (Round 12, Dec 9, 2026, live failure #6). The old panel
 * code appended ".txt" to any bare name, and documentDownload then
 * appended ".md" on top — "round11_test" became "round11_test.txt"
 * in the title and "round11_test.txt.md" on disk. The store's files
 * are documents, so the bare-name default is ".md":
 *   "round11_test"    -> "round11_test.md"
 *   "round11_test.md" -> "round11_test.md" (no double extension)
 *   "notes.txt"       -> "notes.txt" (a typed extension is the
 *                         user's deliberate choice — left alone)
 * A trailing dot with no extension ("notes.") is stripped first.
 * An empty/blank name returns '' — the caller guards that.
 */
export function resolveNewFileName(rawName: string): string {
  const name = (rawName || '').trim().replace(/\.+$/, '');
  if (name.length === 0) return '';
  if (/\.md$/i.test(name)) return `${name.replace(/\.md$/i, '')}.md`;
  if (/\.[a-zA-Z][a-zA-Z0-9]*$/.test(name)) return name;
  return `${name}.md`;
}

/**
 * Trigger a real browser download of a stored document via a Blob URL.
 * Throws an honest error outside a DOM (tests use documentDownload()
 * for the payload instead — no fake download is ever reported).
 */
export async function downloadDocument(doc: StoredDocument): Promise<void> {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('DOCUMENT_DOWNLOAD_UNAVAILABLE: no DOM download available in this environment.');
  }
  const payload = documentDownload(doc);
  const blob = new Blob([payload.content], { type: payload.mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = payload.filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(url);
  }
}

class NVKDocumentsDB extends Dexie {
  documents!: Table<StoredDocument, string>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      documents: '&id, title, type, createdAt, updatedAt',
    });
  }
}

export class DocumentStore {
  private db: NVKDocumentsDB | null = null;
  private mode: 'dexie' | 'memory' = 'memory';
  private readyPromise: Promise<void> | null = null;

  /** Open IndexedDB once; on any failure, fall back to process memory. */
  ensureReady(): Promise<void> {
    if (this.readyPromise) return this.readyPromise;
    this.readyPromise = (async () => {
      try {
        if (typeof indexedDB === 'undefined') throw new Error('indexedDB unavailable');
        const db = new NVKDocumentsDB();
        await db.open();
        this.db = db;
        this.mode = 'dexie';
      } catch {
        this.db = null;
        this.mode = 'memory';
      }
    })();
    return this.readyPromise;
  }

  /** 'dexie' in the browser (durable), 'memory' where IndexedDB cannot open. */
  async storageMode(): Promise<'dexie' | 'memory'> {
    await this.ensureReady();
    return this.mode;
  }

  async createDocument(input: NewDocumentInput): Promise<StoredDocument> {
    const title = (input.title || '').trim();
    if (title.length === 0) {
      throw new Error('DOCUMENT_TITLE_REQUIRED: a document needs a title — none was provided.');
    }
    const type = input.type === 'pitch_deck' ? 'pitch_deck' : 'document';
    const slides = sanitizeSlides(input.slides);
    const rawContent = typeof input.content === 'string' ? input.content : '';
    const content =
      rawContent.trim().length > 0
        ? rawContent
        : documentToMarkdown({ title, type, content: '', slides });
    const now = Date.now();
    const doc: StoredDocument = {
      id: `doc-${now}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      type,
      content,
      ...(slides ? { slides } : {}),
      ...(input.topicKey ? { topicKey: input.topicKey } : {}),
      createdAt: now,
      updatedAt: now,
    };
    await this.ensureReady();
    if (this.mode === 'dexie' && this.db) {
      await this.db.documents.put(doc);
    } else {
      memoryDocuments.set(doc.id, doc);
    }
    notifyDocumentUpdated(doc.id);
    notifyDocumentCreated(doc.id);
    return doc;
  }

  async getDocument(id: string): Promise<StoredDocument | undefined> {
    await this.ensureReady();
    const found =
      this.mode === 'dexie' && this.db ? await this.db.documents.get(id) : memoryDocuments.get(id);
    return found ? maybeRepairStoredApp(found) : undefined;
  }

  async getDocumentByTitle(title: string): Promise<StoredDocument | undefined> {
    await this.ensureReady();
    if (this.mode === 'dexie' && this.db) {
      const found = await this.db.documents.where('title').equals(title).toArray();
      const newest = found.sort((a, b) => b.updatedAt - a.updatedAt)[0];
      return newest ? maybeRepairStoredApp(newest) : undefined;
    }
    const found = Array.from(memoryDocuments.values())
      .filter((d) => d.title === title)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return found[0] ? maybeRepairStoredApp(found[0]) : undefined;
  }

  /**
   * All documents carrying a canonical topic key, newest first. Used
   * by research re-runs so the same subject updates ONE document
   * even when the re-run's display title differs (case, framing).
   * Scan-based (no Dexie index on topicKey by design — see the field
   * comment above); the store is tiny.
   */
  async getDocumentsByTopicKey(topicKey: string): Promise<StoredDocument[]> {
    const all = await this.listDocuments();
    return all.filter((d) => d.topicKey === topicKey);
  }

  async listDocuments(): Promise<StoredDocument[]> {
    await this.ensureReady();
    const all =
      this.mode === 'dexie' && this.db
        ? await this.db.documents.toArray()
        : Array.from(memoryDocuments.values());
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async updateDocument(
    id: string,
    patch: Partial<Pick<StoredDocument, 'title' | 'content' | 'slides' | 'type' | 'topicKey'>>
  ): Promise<StoredDocument> {
    const existing = await this.getDocument(id);
    if (!existing) {
      throw new Error(`DOCUMENT_NOT_FOUND: no stored document with id "${id}".`);
    }
    const next: StoredDocument = {
      ...existing,
      ...(patch.title !== undefined ? { title: patch.title.trim() || existing.title } : {}),
      ...(patch.content !== undefined ? { content: patch.content } : {}),
      ...(patch.slides !== undefined ? { slides: sanitizeSlides(patch.slides) } : {}),
      ...(patch.type !== undefined ? { type: patch.type } : {}),
      ...(patch.topicKey !== undefined ? { topicKey: patch.topicKey } : {}),
      updatedAt: Date.now(),
    };
    if (this.mode === 'dexie' && this.db) {
      await this.db.documents.put(next);
    } else {
      memoryDocuments.set(next.id, next);
    }
    notifyDocumentUpdated(next.id);
    return next;
  }

  async deleteDocument(id: string): Promise<boolean> {
    await this.ensureReady();
    if (this.mode === 'dexie' && this.db) {
      const existing = await this.db.documents.get(id);
      if (!existing) return false;
      await this.db.documents.delete(id);
      notifyDocumentUpdated(id);
      return true;
    }
    const deleted = memoryDocuments.delete(id);
    if (deleted) notifyDocumentUpdated(id);
    return deleted;
  }
}

/** Shared store instance used by the capability and the panel. */
export const documentStore = new DocumentStore();

/**
 * Round-13 stored-app repair (Dec 9, 2026, live failure — stored
 * round-11 chess app fails to start with "Identifier 'move' has
 * already been declared"). A document saved through File System can
 * hold a full HTML app; when one is read back, run the load-time
 * repair (services/appRepair.ts) on its content and hand the caller
 * the repaired copy. The STORED document is never rewritten — the
 * repair applies to the read copy only, every read, matching the
 * preview rule that a stored artifact is never modified. Markdown
 * documents never look like an HTML app, so the gate below skips
 * them before any repair runs. A repair is reported honestly: the
 * last notice is readable via getLastStoredAppRepair(), and a
 * window event (APP_REPAIRED_EVENT) fires for subscribers that
 * prefer events — e.g. a panel status line saying "repaired
 * duplicate declaration of 'move'".
 */
export const APP_REPAIRED_EVENT = 'nvk-app-repaired';

export interface StoredAppRepairNotice {
  documentId: string;
  title: string;
  repairs: string[];
}

let lastStoredAppRepair: StoredAppRepairNotice | null = null;

export function getLastStoredAppRepair(): StoredAppRepairNotice | null {
  return lastStoredAppRepair;
}

function looksLikeHtmlApp(content: string): boolean {
  return /<!doctype html>/i.test(content) && /<script[\s>]/i.test(content);
}

function maybeRepairStoredApp(doc: StoredDocument): StoredDocument {
  if (!looksLikeHtmlApp(doc.content)) return doc;
  const { html, report } = repairStoredAppHtml(doc.content);
  if (!report.repaired) return doc;
  const notice: StoredAppRepairNotice = { documentId: doc.id, title: doc.title, repairs: report.repairs };
  lastStoredAppRepair = notice;
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(APP_REPAIRED_EVENT, { detail: notice }));
    }
  } catch {
    /* non-DOM environment — getLastStoredAppRepair() is the channel */
  }
  return { ...doc, content: html };
}

/**
 * Document-update subscription (round 9, Dec 8, 2026, live failure
 * #5): create/update wrote to the store and notified NOBODY, so a
 * Document workspace that was already open kept showing the old
 * content until a reload — run 2 of a research report finished and
 * the workspace did not show the new content. The store now notifies
 * every write: listeners get the document id, and a window event
 * (DOCUMENT_UPDATED_EVENT) fires for subscribers that prefer events.
 * A listener must never break the write — a throwing listener is
 * swallowed. The workspace reloads only the document it has open.
 */
export type DocumentUpdatedListener = (id: string) => void;

const documentUpdatedListeners = new Set<DocumentUpdatedListener>();

export const DOCUMENT_UPDATED_EVENT = 'nvk-document-updated';

export function onDocumentUpdated(listener: DocumentUpdatedListener): () => void {
  documentUpdatedListeners.add(listener);
  return () => {
    documentUpdatedListeners.delete(listener);
  };
}

function notifyDocumentUpdated(id: string): void {
  for (const listener of [...documentUpdatedListeners]) {
    try {
      listener(id);
    } catch {
      /* a listener must never break the write */
    }
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(DOCUMENT_UPDATED_EVENT, { detail: { id } }));
    }
  } catch {
    /* non-DOM environment — listeners above are the channel */
  }
}

/**
 * Document-CREATED subscription (round 10, Dec 8, 2026, live failure
 * #3): the update channel above is same-id-only by design — an
 * update to a DIFFERENT document must never clobber what the user is
 * looking at. But a research run on a NEW topic creates a NEW
 * document id, so the workspace's update subscription ignored it and
 * kept showing the older document until a manual reload (exactly one
 * new .md in the store, workspace stale). A create is a different
 * event from an update: the workspace switches to the newly created
 * document. Fired ONLY by createDocument — updateDocument and
 * deleteDocument never fire it (an update to the open document is
 * still the update channel's job). Same listener-safety rules as the
 * update channel: a throwing listener is swallowed, and a window
 * event (DOCUMENT_CREATED_EVENT) fires alongside.
 */
export type DocumentCreatedListener = (id: string) => void;

const documentCreatedListeners = new Set<DocumentCreatedListener>();

export const DOCUMENT_CREATED_EVENT = 'nvk-document-created';

export function onDocumentCreated(listener: DocumentCreatedListener): () => void {
  documentCreatedListeners.add(listener);
  return () => {
    documentCreatedListeners.delete(listener);
  };
}

function notifyDocumentCreated(id: string): void {
  for (const listener of [...documentCreatedListeners]) {
    try {
      listener(id);
    } catch {
      /* a listener must never break the write */
    }
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(DOCUMENT_CREATED_EVENT, { detail: { id } }));
    }
  } catch {
    /* non-DOM environment — listeners above are the channel */
  }
}

/**
 * Last-opened document pointer (Dec 8, 2026, live failure #6): the
 * documents themselves persist in IndexedDB, but WHICH document the
 * workspace had open lived only in App.tsx React state — a reload
 * reopened the workspace with no id and the default title, so it
 * showed a blank untitled template while the real document sat in
 * the store. The pointer is a localStorage string (sync, read on
 * mount); the document it points at still lives in IndexedDB.
 */
export const LAST_DOCUMENT_KEY = 'nvk-last-document-id';

export function readLastDocumentId(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(LAST_DOCUMENT_KEY);
  } catch {
    return null;
  }
}

export function storeLastDocumentId(id: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LAST_DOCUMENT_KEY, id);
  } catch {
    /* storage unavailable — the workspace just opens blank next time */
  }
}

import Dexie, { type Table } from 'dexie';
import { NVKTask } from '../types';
import { eventBus } from './EventBus';
import { capabilityRegistry } from './CapabilityRegistry';

/**
 * #46 (Dec 8, 2026): Active Tasks persist across reload. The monitor
 * used to reset to "No tasks executed in this session" after a reload
 * while the document persisted — the engine kept tasks in a Map only.
 * Tasks are now stored in localStorage (key below, newest 50 kept)
 * on every mutation and reloaded when the engine is constructed, so a
 * completed run still shows after reload. Node / no-storage
 * environments fall back to memory only and never throw.
 *
 * Dec 8, 2026 (live failure #6 — REGRESSION): tasks vanished on a
 * plain reload while files persisted. localStorage was the ONLY task
 * store, and persist() swallowed every error — a single task whose
 * result/evidence could not be JSON-stringified (circular structure)
 * broke EVERY later persist silently, so the cache went stale and the
 * next boot read nothing. Files survive because DocumentStore uses
 * IndexedDB. Tasks now dual-write: IndexedDB (NVKTasksDatabase) is
 * the source of truth, localStorage stays as a synchronous boot cache,
 * and both writes use a sanitized copy (unserializable result/evidence
 * is dropped, never fatal). Boot hydrates from IndexedDB and merges by
 * id (IndexedDB wins). A persist failure is surfaced via console.warn
 * + getStorageHealth(), never swallowed silently.
 */
export const TASK_STORAGE_KEY = 'nvk-tasks-v1';
export const TASK_IDB_DB_NAME = 'NVKTasksDatabase';
const MAX_PERSISTED_TASKS = 50;

/** JSON-safe deep clone; undefined when the value cannot survive a
 * structured/JSON round-trip (circular refs, BigInt, functions). */
function safeJsonClone<T>(value: T): T | undefined {
  try {
    if (value === undefined) return undefined;
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return undefined;
  }
}

/** The copy that is persisted: unserializable result/evidence is
 * dropped instead of breaking the whole persist. */
export function toPersistedTask(t: NVKTask): NVKTask {
  const copy: NVKTask = { ...t };
  if (t.result !== undefined) {
    const cloned = safeJsonClone(t.result);
    if (cloned === undefined) delete (copy as Partial<NVKTask>).result;
    else copy.result = cloned;
  }
  if (t.evidence !== undefined) {
    const cloned = safeJsonClone(t.evidence);
    if (cloned === undefined) delete (copy as Partial<NVKTask>).evidence;
    else copy.evidence = cloned;
  }
  return copy;
}

class TaskDatabase extends Dexie {
  tasks!: Table<NVKTask, string>;
  constructor() {
    super(TASK_IDB_DB_NAME);
    this.version(1).stores({ tasks: 'id, status, startTime' });
  }
}

let taskDb: TaskDatabase | null = null;
function getTaskDb(): TaskDatabase | null {
  try {
    if (typeof indexedDB === 'undefined') return null;
    if (!taskDb) taskDb = new TaskDatabase();
    return taskDb;
  } catch {
    return null;
  }
}

function readStoredTasks(): NVKTask[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(TASK_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is NVKTask =>
        typeof t === 'object' && t !== null && typeof (t as NVKTask).id === 'string' && typeof (t as NVKTask).objective === 'string',
    );
  } catch {
    return [];
  }
}

export interface TaskStorageHealth {
  localStorageOk: boolean;
  indexedDbOk: boolean;
  lastError: string;
}

export class TaskEngine {
  private tasks: Map<string, NVKTask> = new Map();
  private storageHealth: TaskStorageHealth = { localStorageOk: true, indexedDbOk: true, lastError: '' };
  // Round 7 (Dec 8, 2026, live failure #5): the IndexedDB merge is
  // async, and System Monitor initialized its list to [] — right after
  // a reload it flashed "No tasks executed in this session" before the
  // persisted list hydrated, a false empty state. The constructor
  // already reads the localStorage boot cache synchronously, so the
  // list is never empty when tasks exist; this flag tells the UI
  // whether the durable merge has finished, so it can show "Loading
  // tasks…" instead of a false empty state while waiting.
  private hydrated = false;
  private hydratePromise: Promise<number> | null = null;

  constructor() {
    for (const t of readStoredTasks()) this.tasks.set(t.id, t);
  }

  /** The persisted list: newest 50, sanitized so no single task can
   * break the write for all the others. */
  private persistedList(): NVKTask[] {
    return Array.from(this.tasks.values())
      .sort((a, b) => b.startTime - a.startTime)
      .slice(0, MAX_PERSISTED_TASKS)
      .map(toPersistedTask);
  }

  private persistLocalStorage(all: NVKTask[]): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(all));
      this.storageHealth.localStorageOk = true;
    } catch (e) {
      this.storageHealth.localStorageOk = false;
      this.storageHealth.lastError = String((e as Error)?.message || e);
      console.warn('[TaskEngine] localStorage task persist failed — IndexedDB copy is the fallback:', e);
    }
  }

  private persistIndexedDb(all: NVKTask[]): void {
    const db = getTaskDb();
    if (!db) return;
    db.tasks
      .bulkPut(all)
      .then(() => {
        this.storageHealth.indexedDbOk = true;
        // Prune anything older than the newest-50 window.
        const oldest = all.length > 0 ? all[all.length - 1]!.startTime : 0;
        return db.tasks.where('startTime').below(oldest).delete();
      })
      .catch((e) => {
        this.storageHealth.indexedDbOk = false;
        this.storageHealth.lastError = String((e as Error)?.message || e);
        console.warn('[TaskEngine] IndexedDB task persist failed:', e);
      });
  }

  /** Dual-write: localStorage (sync boot cache) + IndexedDB (durable
   * source of truth). A failure in either is warned + recorded, never
   * swallowed — the silent failure was the live regression. */
  private persist(): void {
    const all = this.persistedList();
    this.persistLocalStorage(all);
    this.persistIndexedDb(all);
  }

  /** Last persist outcome per store. System Monitor / tests read this
   * instead of guessing whether tasks survived. */
  getStorageHealth(): TaskStorageHealth {
    return { ...this.storageHealth };
  }

  /**
   * Async IndexedDB hydration (called once at boot for the shared
   * engine, and directly in tests). Merges by id: an IndexedDB record
   * wins over the localStorage cache when it is newer or when the
   * cache has nothing for that id — the durable copy is authoritative.
   * After merging, the localStorage cache is healed so the next
   * synchronous boot sees the same list. Returns the number of tasks
   * added or updated.
   */
  async hydrateFromIndexedDb(): Promise<number> {
    const db = getTaskDb();
    if (!db) { this.hydrated = true; return 0; }
    try {
      const stored = await db.tasks.toArray();
      let changed = 0;
      for (const t of stored) {
        const existing = this.tasks.get(t.id);
        if (!existing || (t.lastUpdate ?? 0) >= (existing.lastUpdate ?? 0)) {
          this.tasks.set(t.id, t);
          changed++;
        }
      }
      if (changed > 0) this.persistLocalStorage(this.persistedList());
      return changed;
    } catch (e) {
      this.storageHealth.indexedDbOk = false;
      this.storageHealth.lastError = String((e as Error)?.message || e);
      console.warn('[TaskEngine] IndexedDB task hydration failed:', e);
      return 0;
    } finally {
      this.hydrated = true;
    }
  }

  /** True once the IndexedDB merge has finished (or there is no
   * IndexedDB to merge from). False only during the boot window. */
  isHydrated(): boolean {
    return this.hydrated;
  }

  /** Boot entry point: starts the merge once and returns the shared
   * promise, so callers can await the same merge instead of racing
   * it. */
  startHydration(): Promise<number> {
    if (!this.hydratePromise) {
      this.hydratePromise = this.hydrateFromIndexedDb().catch(() => 0);
    }
    return this.hydratePromise;
  }

  /** Test seam: clear the persisted tasks (does not touch live state). */
  static clearPersistedTasks(): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(TASK_STORAGE_KEY);
    } catch {
      /* ignore */
    }
    // Fire-and-forget: the IndexedDB copy must not resurrect tasks a
    // test (or a reset) just cleared. Node tests have no IndexedDB.
    try {
      getTaskDb()?.tasks.clear().catch(() => {});
    } catch {
      /* ignore */
    }
  }

  createTask(objective: string): NVKTask {
    const task: NVKTask = {
      id: `task-${Date.now()}`,
      objective,
      status: 'QUEUED',
      progress: 0,
      startTime: Date.now(),
      lastUpdate: Date.now()
    };
    this.tasks.set(task.id, task);
    this.persist();
    eventBus.publish({ type: 'TASK_STARTED', taskId: task.id });
    return task;
  }

  // A1 follow-up (2026-11-22): the confirmation is the CALLER's to give.
  // It defaults to unconfirmed — previously this hardcoded
  // `confirmedByUser: true`, which silently granted every capability
  // routed through runCapability, including ones that require
  // confirmation. A caller passes confirmedByUser: true only when a real
  // user grant happened (the evidence test models one); the audit guard
  // then stamps hitl_confirmed, and without it the run is blocked with
  // a hitl_rejected ledger entry.
  async runCapability(taskId: string, capabilityId: string, input: any, options: { confirmedByUser?: boolean } = {}) {
    const task = this.tasks.get(taskId);
    if (!task) return;

    task.status = 'RUNNING';
    task.currentAction = `Executing ${capabilityId}...`;
    task.lastUpdate = Date.now();
    
    try {
      const result = await capabilityRegistry.executeWithAudit(capabilityId, input, { cwd: '.', confirmedByUser: options.confirmedByUser === true });
      
      if (result.success) {
        task.status = 'COMPLETED';
        task.result = result.output;
        task.evidence = result.evidence;
        task.progress = 100;
        eventBus.publish({ type: 'TASK_COMPLETED', taskId: task.id });
      } else {
        task.status = 'FAILED';
        task.error = result.error;
        eventBus.publish({ type: 'TASK_FAILED', taskId: task.id, error: result.error || 'Unknown error' });
      }
    } catch (e: any) {
      task.status = 'FAILED';
      task.error = e.message;
      eventBus.publish({ type: 'TASK_FAILED', taskId: task.id, error: e.message });
    }
    
    task.lastUpdate = Date.now();
    this.persist();
  }

  /** Mark a task finished. The runtime (NVKRuntime.execute) is the
      only writer of real runs — without this, System Monitor's Active
      Tasks stayed "No tasks executed in this session" forever even
      after real chess/research runs, because nothing ever fed the
      engine. Only runs that actually execute are recorded: early
      needs-input returns never create a task. */
  completeTask(taskId: string, status: 'COMPLETED' | 'FAILED', result?: unknown, error?: string): void {
    const task = this.tasks.get(taskId);
    if (!task) return;
    task.status = status;
    task.progress = status === 'COMPLETED' ? 100 : task.progress;
    if (result !== undefined) task.result = result;
    if (error !== undefined) task.error = error;
    task.lastUpdate = Date.now();
    this.persist();
    if (status === 'COMPLETED') {
      eventBus.publish({ type: 'TASK_COMPLETED', taskId });
    } else {
      eventBus.publish({ type: 'TASK_FAILED', taskId, error: error ?? 'task failed' });
    }
  }

  getTask(taskId: string): NVKTask | undefined {
    return this.tasks.get(taskId);
  }

  getAllTasks(): NVKTask[] {
    return Array.from(this.tasks.values());
  }
}

export const taskEngine = new TaskEngine();

// Boot hydration: the IndexedDB copy is the source of truth. A fresh
// engine reads the localStorage cache synchronously (tasks visible
// immediately), then merges the durable copy. System Monitor polls
// every 1s, so hydrated tasks appear within a second of load.
taskEngine.startHydration();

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
 */
export const TASK_STORAGE_KEY = 'nvk-tasks-v1';
const MAX_PERSISTED_TASKS = 50;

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

export class TaskEngine {
  private tasks: Map<string, NVKTask> = new Map();

  constructor() {
    for (const t of readStoredTasks()) this.tasks.set(t.id, t);
  }

  private persist(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const all = Array.from(this.tasks.values()).sort((a, b) => b.startTime - a.startTime);
      localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(all.slice(0, MAX_PERSISTED_TASKS)));
    } catch {
      /* storage unavailable — memory-only, never throw */
    }
  }

  /** Test seam: clear the persisted tasks (does not touch live state). */
  static clearPersistedTasks(): void {
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(TASK_STORAGE_KEY);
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

import { NVKTask } from '../types';
import { eventBus } from './EventBus';
import { capabilityRegistry } from './CapabilityRegistry';

class TaskEngine {
  private tasks: Map<string, NVKTask> = new Map();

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

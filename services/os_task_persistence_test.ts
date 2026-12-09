/**
 * NVK OS Active Tasks persistence test (Dec 8, 2026 — Top-50 #46).
 *
 * After a reload the monitor reset to "No tasks executed in this
 * session" while the document persisted. Tasks are now stored in
 * localStorage like the documents, so a completed run still shows
 * after reload. The test models a reload as a fresh TaskEngine
 * instance reading the same localStorage (polyfilled in Node).
 *
 * Run: npx tsx services/os_task_persistence_test.ts
 * (also wired into `npm test`.)
 */

// In-memory localStorage polyfill, installed BEFORE the engine import
// (the engine reads storage in its constructor = page load).
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => void store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
} as Storage;

const { TaskEngine, TASK_STORAGE_KEY } = await import('./TaskEngine');

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

check('storage key is the documented one', TASK_STORAGE_KEY === 'nvk-tasks-v1');

// 1 — create + complete, then "reload" (fresh engine instance).
const engine1 = new TaskEngine();
const task = engine1.createTask('make a chess game');
engine1.completeTask(task.id, 'COMPLETED', { artifact: 'chess' });
check('task completes in the first session', engine1.getTask(task.id)?.status === 'COMPLETED');
check(
  'completed task is written to localStorage',
  (store.get(TASK_STORAGE_KEY) ?? '').includes(task.id) && (store.get(TASK_STORAGE_KEY) ?? '').includes('COMPLETED'),
  store.get(TASK_STORAGE_KEY) ?? '(empty)',
);

const engine2 = new TaskEngine(); // = the page after a reload
const reloaded = engine2.getTask(task.id);
check('completed run still shows after reload', !!reloaded && reloaded.status === 'COMPLETED', JSON.stringify(reloaded));
check(
  'reloaded task keeps its objective and result',
  reloaded?.objective === 'make a chess game' && (reloaded?.result as { artifact?: string } | undefined)?.artifact === 'chess',
  JSON.stringify(reloaded),
);
check('monitor source (getAllTasks) returns the reloaded task', engine2.getAllTasks().some((t) => t.id === task.id));

// 2 — a failed run persists too, with its error.
const failed = engine2.createTask('research impossible topic');
engine2.completeTask(failed.id, 'FAILED', undefined, 'gateway down');
const engine3 = new TaskEngine();
const reloadedFailed = engine3.getTask(failed.id);
check(
  'failed run persists with its error after reload',
  !!reloadedFailed && reloadedFailed.status === 'FAILED' && reloadedFailed.error === 'gateway down',
  JSON.stringify(reloadedFailed),
);

// 3 — corrupted storage never breaks the engine.
store.set(TASK_STORAGE_KEY, 'not-json{{{');
const engine4 = new TaskEngine();
check('corrupted storage loads as an empty task list, not a crash', engine4.getAllTasks().length === 0);
const afterCorrupt = engine4.createTask('still works');
check('engine keeps working after corrupted storage', engine4.getTask(afterCorrupt.id)?.status === 'QUEUED');

// 4 — the System Monitor reads the same engine (no separate copy).
const { readFileSync } = await import('node:fs');
const panel = readFileSync('components/panels/SystemMonitorPanel.tsx', 'utf8');
check(
  'System Monitor reads tasks from taskEngine.getAllTasks',
  panel.includes('taskEngine.getAllTasks()'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll Active Tasks persistence checks passed (#46).');

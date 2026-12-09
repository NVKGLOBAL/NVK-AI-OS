/**
 * NVK OS research-document workspace test (Dec 8, 2026 — Failure 2,
 * round 3).
 *
 * Root cause, proven from the live test: the research chat claimed a
 * document was written (doc-1796770294198), but the Document & Pitch
 * Deck workspace was EMPTY in both views and File System /uploads
 * listed only the 6 pre-existing seed files. The document WAS in the
 * store — nothing ever handed it to the workspace:
 *   1. NVKCommandLayer built the spawn action from the runtime
 *      response but never attached the created document (which the
 *      runtime DID return in `artifacts`).
 *   2. App always rendered the workspace with the default title
 *      ("NVK Global — Living Intelligence OS") and the workspace
 *      loads by title — a title that never matched the created
 *      report's title.
 *   3. File System reads /api/fs/list, which does not exist on the
 *      static Pages deploy, so it only ever showed 6 hard-coded seed
 *      files; DocumentStore documents were never listed.
 *   4. Bonus seam: System Monitor's Active Tasks always read "No
 *      tasks executed in this session" because nothing ever fed the
 *      TaskEngine — real runs were invisible there too.
 *
 * This test proves the fixed chain end to end (no network: stubbed
 * search + stubbed gateway for research, stubbed gateway for the
 * runtime build too — round 5 removed the offline chess template, so
 * the runtime build below goes through the gateway with a mocked
 * fetch, never the network): research writes a document -> it reads
 * back by id -> it appears in the store listing (the File System
 * merge source) -> the runtime records the run in the TaskEngine ->
 * and the source markers for every seam (command layer -> App ->
 * workspace -> file system) are present in the shipped code.
 *
 * Run: npx tsx services/os_research_doc_workspace_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';
import { runResearchReport } from './researchReport';
import { documentStore, onDocumentCreated, onDocumentUpdated } from './DocumentStore';
import { nvkRuntime } from '../src/nvk/runtime/NVKRuntime';
import { taskEngine } from './TaskEngine';
import { artifactRegistry } from '../src/nvk/artifacts/ArtifactRegistry';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const SEARCH_RESULTS = [
  {
    title: 'Commercial solar in Texas',
    url: 'https://example.com/texas-solar',
    snippet: 'Texas added record commercial solar capacity in 2025.',
    source: 'Example',
  },
  {
    title: 'Solar power in the United States',
    url: 'https://example.com/us-solar',
    snippet: 'Utility-scale commercial solar is the fastest-growing power source in Texas.',
    source: 'Example',
  },
];
const stubSearch = async () => ({ results: SEARCH_RESULTS, sourcesUsed: ['Wikipedia'] });
const gatewayFetch = ((async () => ({
  ok: true,
  status: 200,
  json: async () => ({ text: '### Texas\n\nCommercial solar in Texas is growing fast.', tier: 'workers-ai', model: 'test-model' }),
})) as unknown) as typeof fetch;

// 1 — research writes a real document, readable by id (the key the
// workspace now opens by) and present in the store listing (the key
// the File System panel now merges in).
const report = await runResearchReport('commercial solar in Texas', {
  searchFn: stubSearch,
  fetchImpl: gatewayFetch,
});
check('research completes all 3 steps', report.steps.length === 3 && report.steps.every((s) => s.status === 'done'));
const byId = await documentStore.getDocument(report.documentId);
check('report reads back by id', !!byId && byId.title === report.title);
check(
  'report content carries findings + both source URLs',
  !!byId && byId.content.includes('Commercial solar in Texas is growing fast.') &&
    byId.content.includes('https://example.com/texas-solar') &&
    byId.content.includes('https://example.com/us-solar'),
);
const listed = await documentStore.listDocuments();
check('report appears in the store listing (File System merge source)', listed.some((d) => d.id === report.documentId));

// The runtime returns the created document in `artifacts` — the exact
// payload the command layer now forwards to the workspace.
// Round 5: the runtime build goes through the gateway with a mocked
// fetch (the offline chess template is gone) — a minimal valid app
// stands in for model output; the chain under test is runtime ->
// artifact -> TaskEngine, not the model.
const STUB_APP = `<!DOCTYPE html><html><head><title>Todos</title></head><body><h1>Todos</h1><script>var x = 1;</script></body></html>`;
const realFetch = globalThis.fetch;
(globalThis as { fetch: typeof fetch }).fetch = (async () => ({
  ok: true,
  status: 200,
  json: async () => ({ text: STUB_APP, tier: 'workers-ai', model: 'test-model' }),
})) as unknown as typeof fetch;
let runtimeReport;
try {
  runtimeReport = await nvkRuntime.execute({ input: 'Build an app that tracks my daily todos', sessionId: 'workspace-test' });
} finally {
  (globalThis as { fetch: typeof fetch }).fetch = realFetch;
}
check('runtime build run completes', runtimeReport.status === 'complete', runtimeReport.message);
const builtArt = artifactRegistry.getAllArtifacts().find((a) => a.title.toLowerCase().includes('todo'));
check('runtime returns the created artifact with id + title + content', !!builtArt && !!builtArt.id && !!builtArt.title && typeof builtArt.content === 'string');

// 2 — real runs are recorded in the TaskEngine (Active Tasks).
const tasks = taskEngine.getAllTasks();
check(
  'runtime run is recorded as a COMPLETED task',
  tasks.some((t) => t.objective === 'Build an app that tracks my daily todos' && t.status === 'COMPLETED' && t.progress === 100),
  `tasks: ${tasks.map((t) => `${t.objective}:${t.status}`).join(', ')}`,
);

// 3 — the seam markers must be in the shipped source.
const layer = readFileSync('components/spatial/NVKCommandLayer.tsx', 'utf8');
check(
  'command layer forwards the created document as initialData',
  layer.includes('documentId: created.id') && layer.includes('initialData\n      };'),
  'initialData handoff missing',
);
check(
  'command layer only forwards documents for document intents',
  layer.includes("runtimeResponse.intent === 'research_report' || runtimeResponse.intent === 'document_generation'"),
);
const workspace = readFileSync('components/panels/DocumentWorkspace.tsx', 'utf8');
check('workspace accepts a document id prop', workspace.includes('initialDocumentId?: string'));
check(
  // Dec 8, 2026 (round-6 live failure #6): the id now comes from the
  // handed-in id first, then the persisted last-opened pointer
  // (a reload reopens the document that was open), then title.
  'workspace loads by id before falling back to title',
  workspace.includes('initialDocumentId ?? readLastDocumentId()') && workspace.includes('documentStore.getDocument(idToLoad)'),
);
const app = readFileSync('App.tsx', 'utf8');
check(
  'App opens the workspace by the handed-in document id + title',
  app.includes('initialDocumentId={nvkCustomDocData?.documentId}') && app.includes("initialTitle={nvkCustomDocData?.title || 'NVK Global — Living Intelligence OS'}"),
);
check(
  'App remounts the workspace when a different document is handed in',
  app.includes("key={nvkCustomDocData?.documentId ?? 'default-doc'}"),
);
const fs = readFileSync('components/panels/FileSystemPanel.tsx', 'utf8');
check('file system merges stored documents into the uploads listing', fs.includes('documentStore.listDocuments()'));
check(
  'file system shows one row per .md filename (same-named leftovers deduped, newest wins)',
  fs.includes('seenNames') && fs.includes('if (seenNames.has(name)) continue'),
);
check('file system reads a stored document from the store, not /api/fs', fs.includes('documentStore.getDocument(docId)'));
const engine = readFileSync('services/TaskEngine.ts', 'utf8');
check('TaskEngine can complete a task', engine.includes('completeTask(taskId: string'));
const runtime = readFileSync('src/nvk/runtime/NVKRuntime.ts', 'utf8');
check('runtime records executed runs in the TaskEngine', runtime.includes('taskEngine.createTask(req.input)') && runtime.includes("taskEngine.completeTask(runTask.id, 'COMPLETED'"));

// 4 — round 10 (Dec 8, 2026, live failure #3): a research run on a
// NEW topic creates a NEW document id, and the workspace kept showing
// the older document until a manual reload — the update subscription
// is same-id-only by design. The store now fires a separate CREATED
// event (only createDocument fires it), and the workspace subscribes
// and switches to the new document in place.
const createdIds: string[] = [];
const updatedIds: string[] = [];
const stopCreated = onDocumentCreated((id) => {
  createdIds.push(id);
});
const stopUpdated = onDocumentUpdated((id) => {
  updatedIds.push(id);
});
const newTopicReport = await runResearchReport('Texas solar incentives', {
  searchFn: stubSearch,
  fetchImpl: gatewayFetch,
});
check(
  'research on a NEW topic creates a new document id (not an update of the old one)',
  newTopicReport.documentId !== report.documentId,
  `${newTopicReport.documentId} vs ${report.documentId}`,
);
check(
  'create fires the DOCUMENT_CREATED event with the new id',
  createdIds.includes(newTopicReport.documentId),
  `created: ${createdIds.join(', ')}`,
);
check(
  'create also notifies the update channel (round-9 subscribers keep working)',
  updatedIds.includes(newTopicReport.documentId),
  `updated: ${updatedIds.join(', ')}`,
);
const createdBeforeUpdate = createdIds.length;
await documentStore.updateDocument(newTopicReport.documentId, { content: `${(await documentStore.getDocument(newTopicReport.documentId))?.content || ''}\n\nUpdated.` });
check(
  'updateDocument does NOT fire the created event',
  createdIds.length === createdBeforeUpdate,
  `created grew ${createdBeforeUpdate} -> ${createdIds.length}`,
);
check(
  'updateDocument still fires the update event',
  updatedIds.filter((id) => id === newTopicReport.documentId).length >= 2,
  `updated: ${updatedIds.join(', ')}`,
);
stopCreated();
stopUpdated();
check(
  'workspace subscribes to the created event and switches to the new document',
  workspace.includes('onDocumentCreated(async (id)') &&
    workspace.includes('if (id === docIdRef.current) return;') &&
    workspace.includes('setDocId(stored.id)') &&
    workspace.includes('setDocTitle(stored.title)'),
  'created subscription / switch missing in DocumentWorkspace',
);
check(
  'workspace shows the switched-in title from state, not the stale prop',
  workspace.includes('const [docTitle, setDocTitle] = useState<string>(initialTitle)') &&
    workspace.includes('<span className="truncate" title={docTitle}>{docTitle}</span>') &&
    workspace.includes('title: docTitle,'),
  'docTitle state missing in DocumentWorkspace',
);
check(
  'created event constant is exported for window-event subscribers',
  readFileSync('services/DocumentStore.ts', 'utf8').includes("DOCUMENT_CREATED_EVENT = 'nvk-document-created'"),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll research-document workspace checks passed.');

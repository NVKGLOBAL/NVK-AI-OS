/**
 * NVK OS local-model Load test (Dec 8, 2026 — Top-50 #47).
 *
 * "OFFLINE — not downloaded" read as "the AI is broken". It must be a
 * one-tap action: a visible Load button for gemma-3-1b in the System
 * Monitor, with live download progress while it loads and an honest
 * retry state on failure. The loader itself (WebLLM, gemma-3-1b) is
 * pre-existing — this pins the wiring: the panel calls loadModel(),
 * shows loadProgress as a progress bar, and never presents the
 * OFFLINE label without the Load action beside it.
 *
 * Source-pin + context-contract test (no WebGPU / no download in Node).
 * Run: npx tsx services/os_model_load_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

const panel = readFileSync('components/panels/SystemMonitorPanel.tsx', 'utf8');
check('panel pulls loadModel from the local-LLM context', panel.includes('loadModel') && panel.includes('useLocalLLM'));
check(
  'panel has a visible Load button wired to loadModel()',
  panel.includes('Load local model') && panel.includes('loadModel()'),
  'no Load button calling loadModel in SystemMonitorPanel',
);
check(
  'Load button names the model (gemma-3-1b)',
  panel.includes('gemma-3-1b'),
);
check(
  'panel shows a live progress bar from loadProgress while loading',
  panel.includes('loadProgress') && panel.includes('width:') && panel.includes('Math.round(loadProgress)'),
);
check(
  'panel shows the loader status text while loading',
  panel.includes('loadStatus') && panel.includes("loadStatus || 'Loading…'"),
);
check(
  'panel shows an honest failure + retry state (not a dead label)',
  panel.includes("loadStatus === 'Error'") && panel.includes('Load failed'),
);
check(
  'OFFLINE label is never shown without the Load action nearby',
  panel.includes('OFFLINE — not downloaded') && panel.includes('Load local model'),
);
check(
  'panel explains the free cloud gateway answers meanwhile',
  panel.includes('free cloud gateway answers'),
);

const ctx = readFileSync('context/LocalLLMContext.tsx', 'utf8');
check(
  'context default model is gemma-3-1b',
  ctx.includes('gemma-3-1b-it-q4f16_1-MLC'),
);
check(
  'context loadModel reports progress via initProgressCallback',
  ctx.includes('initProgressCallback') && ctx.includes('setLoadProgress(report.progress * 100)'),
);
check(
  'context loadModel guards WebGPU honestly instead of hanging',
  ctx.includes('WebGPU is not enabled'),
);
// Round 5 (Dec 8, 2026): the live test tapped Load, saw no percentage
// for 20s, then a bare "Load failed (Error)". Root causes: progress
// UI keyed off loadProgress > 0 (no callback fires until the worker
// + adapter + cache probe finish), the guard only checked that
// navigator.gpu EXISTS (headless Chrome has it with no adapter), and
// the panel printed loadStatus ("Error") instead of the real message.
check(
  'round 5: context sets isLoading at the tap (progress UI from 0%)',
  ctx.includes('setIsLoading(true)') && ctx.includes('setLoadProgress(0)') && ctx.includes('Checking WebGPU'),
  'no isLoading-at-tap in loadModel',
);
check(
  'round 5: context preflights WebGPU with requestAdapter (not just navigator.gpu)',
  ctx.includes('requestAdapter') && ctx.includes('no GPU adapter'),
  'no requestAdapter preflight in loadModel',
);
check(
  'round 5: context exposes isLoading for the panel',
  ctx.includes('isLoading,') && ctx.includes('const [isLoading, setIsLoading]'),
);
check(
  'round 5: panel keys loading off isLoading (not loadProgress > 0)',
  panel.includes('isLoading') && panel.includes('!isModelLoaded && isLoading'),
  'panel still keys loading off loadProgress',
);
check(
  'round 5: panel shows the named load error, not bare (Error)',
  panel.includes('loadError?.message') && panel.includes('Load failed —'),
  'panel still prints loadStatus as the failure text',
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll local-model Load checks passed (#47).');

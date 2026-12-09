/**
 * NVK OS theater-label test (Dec 8, 2026 — Top-50 #37).
 *
 * The spatial benchmark found three panels presenting fake data as
 * live: PeptideSimulationPanel (placeholder div), WorkflowWorkspace
 * (hardcoded fake Texas-solar workflow with invented numbers) and
 * SubAgentConstellation ("spawn records — not live executions" while
 * the registry called it real-time telemetry). Zero panels may present
 * fake data as live: the fake workflow is REMOVED (no default), and
 * the other two are badged PROCEDURAL DEMO.
 *
 * Run: npx tsx services/os_theater_labels_test.ts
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

const peptide = readFileSync('components/panels/PeptideSimulationPanel.tsx', 'utf8');
check('peptide panel carries a PROCEDURAL DEMO badge', peptide.includes('PROCEDURAL DEMO'));
check('peptide panel says no simulation runs here', /No simulation runs here/i.test(peptide));

const workflow = readFileSync('components/panels/WorkflowWorkspace.tsx', 'utf8');
check('fake Texas-solar default workflow is gone', !workflow.includes('Commercial Solar Opportunity Radar'));
check('invented ROI / payback figures are gone', !workflow.includes('24.2%') && !workflow.includes('2.1 MWp') && !workflow.includes('3.8-year'));
check('invented hub names are gone', !workflow.includes('Alliance DFW') && !workflow.includes('Houston Ship Channel'));
check(
  'empty state says honestly that no workflow is running',
  workflow.includes('No workflow is running') && workflow.includes('no workflow engine yet'),
);
check('empty state is badged PROCEDURAL DEMO', workflow.includes('PROCEDURAL DEMO'));
check('a caller-supplied workflow still renders (real input, not invented)', workflow.includes('useState<NVKWorkflow | null>'));

const fleet = readFileSync('components/panels/SubAgentConstellation.tsx', 'utf8');
check('sub-agent fleet carries a PROCEDURAL DEMO badge', fleet.includes('PROCEDURAL DEMO'));
check('fleet still says spawn records — not live executions', fleet.includes('Spawn records — not live executions'));

const constants = readFileSync('constants.ts', 'utf8');
check('registry no longer calls the fleet real-time telemetry', !constants.includes('Real-time telemetry and task delegation'));
check('registry no longer promises persistent autonomous workflows', !constants.includes('Persistent autonomous workflows'));
check('registry no longer promises peptide simulation', !constants.includes('Simulate the folding of Buga-derived peptides'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll theater-label checks passed (#37).');

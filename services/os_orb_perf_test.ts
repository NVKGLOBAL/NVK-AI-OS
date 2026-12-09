/**
 * NVK OS orb performance test (Dec 8, 2026 — Top-50 #33 + #48).
 *
 * #33: profile the WebGL cost and cut idle cost until the budget
 * supports 30+ FPS. The cost model (services/orbPerformance) is
 * calibrated so the pre-fix config is over budget and the new full
 * config is inside it. Live FPS itself can only be measured in a real
 * browser — this test pins the budget changes; the FPS number is the
 * parent's live test (DEPLOY-CHECKLIST.md §1/§4).
 * #48: performance guard — FPS under 15 automatically reduces
 * bloom/particle cost and says so in System Monitor.
 *
 * Run: npx tsx services/os_orb_perf_test.ts
 * (also wired into `npm test`.)
 */
import { readFileSync } from 'node:fs';
import {
  estimateOrbCost,
  OrbPerfGuard,
  ORB_QUALITY_CONFIGS,
  ORB_LEGACY_CONFIG,
  ORB_COST_BUDGET,
  ORB_TARGET_FPS,
  ORB_GUARD_FPS,
} from './orbPerformance';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

// #33 — the budget.
check('FPS target is 30', ORB_TARGET_FPS === 30);
check('guard floor is 15', ORB_GUARD_FPS === 15);
const legacy = estimateOrbCost(ORB_LEGACY_CONFIG);
check(
  '#33 pre-fix config is OVER the cost budget (matches the 3–10 FPS live reading)',
  !legacy.withinBudget && legacy.cost > ORB_COST_BUDGET,
  `legacy cost ${legacy.cost} vs budget ${ORB_COST_BUDGET}`,
);
const full = estimateOrbCost(ORB_QUALITY_CONFIGS.full);
check(
  '#33 new full config is INSIDE the cost budget',
  full.withinBudget,
  `full cost ${full.cost} vs budget ${ORB_COST_BUDGET}`,
);
const reduced = estimateOrbCost(ORB_QUALITY_CONFIGS.reduced);
const minimal = estimateOrbCost(ORB_QUALITY_CONFIGS.minimal);
check('#33 reduced costs less than full', reduced.cost < full.cost, `${reduced.cost} vs ${full.cost}`);
check('#33 minimal costs less than reduced', minimal.cost < reduced.cost, `${minimal.cost} vs ${reduced.cost}`);
check('#33 minimal disables bloom entirely', ORB_QUALITY_CONFIGS.minimal.bloomStrength === 0);
check('#33 full halves the legacy particle count', ORB_QUALITY_CONFIGS.full.particles === 600 && ORB_LEGACY_CONFIG.particles === 1200);
check('#33 full cuts bloom strength vs legacy', ORB_QUALITY_CONFIGS.full.bloomStrength < ORB_LEGACY_CONFIG.bloomStrength);
check('#33 full caps DPR at 1.0 (legacy 1.25)', ORB_QUALITY_CONFIGS.full.dpr === 1.0);

// #48 — the guard.
const guard = new OrbPerfGuard();
check('guard starts at full quality', guard.qualityNow === 'full' && guard.state.degraded === false);
guard.observe(60);
check('one good window keeps full quality', guard.qualityNow === 'full');
guard.observe(8);
check('one bad window does NOT step down (needs two)', guard.qualityNow === 'full');
guard.observe(10);
check(
  '#48 two consecutive windows under 15 step down to reduced',
  guard.qualityNow === 'reduced' && guard.state.degraded === true,
  `quality ${guard.qualityNow}`,
);
check(
  '#48 degraded state names the trigger FPS and the reduction',
  guard.state.reason.includes('15') && guard.state.reason.includes('reduced'),
  guard.state.reason,
);
guard.observe(5);
guard.observe(4);
check('#48 sustained low FPS steps down again to minimal', guard.qualityNow === 'minimal');
guard.observe(60);
guard.observe(60);
check('two good windows do NOT step back up (needs three)', guard.qualityNow === 'minimal');
guard.observe(60);
check('#48 three consecutive windows at 28+ step back up', guard.qualityNow === 'reduced');
guard.observe(30);
guard.observe(30);
guard.observe(30);
check('#48 recovery returns to full quality', guard.qualityNow === 'full' && guard.state.degraded === false);
const guard2 = new OrbPerfGuard();
guard2.observe(20);
guard2.observe(20);
check('mid-range FPS (15–27) neither steps down nor up', guard2.qualityNow === 'full');
guard2.reset();
check('reset returns the guard to full', guard2.qualityNow === 'full' && guard2.state.lastFps === null);

// #33 + #48 — the wiring is real, not just the module.
const jarvis = readFileSync('components/three/JarvisDesktop3D.tsx', 'utf8');
check('Jarvis reports FPS into the shared guard', jarvis.includes('reportOrbFps') && jarvis.includes("from '../../services/orbPerformance'"));
check('Jarvis applies the guard quality (DPR + tier)', jarvis.includes('ORB_QUALITY_CONFIGS') && jarvis.includes('perfQuality'));
check('Jarvis star field is halved from the legacy 3000', jarvis.includes('count={localPerformanceTier === \'low\' ? 150 : 1500}'));
const codex = readFileSync('components/CodexOrbSystem.tsx', 'utf8');
check('Codex background particles are halved (1200 -> 600)', codex.includes('IS_MOBILE ? 400 : 600'));
check('Codex bloom strength is cut (0.9 -> 0.7)', codex.includes('bloomPass.strength = 0.7'));
const agentCore = readFileSync('components/three/AgentCore.tsx', 'utf8');
check('AgentCore particles are cut (1000 -> 600)', agentCore.includes("performanceTier === 'low' ? 300 : 600"));
const monitor = readFileSync('components/panels/SystemMonitorPanel.tsx', 'utf8');
check(
  '#48 System Monitor shows the guard state (degraded + reason)',
  monitor.includes('getOrbPerfState') && monitor.includes('Orb performance') && monitor.includes('perfState.reason'),
);

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll orb performance checks passed (#33 + #48).');

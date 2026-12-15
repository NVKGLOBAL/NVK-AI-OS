import fs from 'node:fs'; import assert from 'node:assert';
const boot=fs.readFileSync(new URL('../components/core/BootSequence.tsx',import.meta.url),'utf8');
const app=fs.readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
assert(boot.includes('>Enter<')||boot.includes('\n          Enter\n'),'Enter button');
assert(boot.includes('min-h-[72px]'),'big tap target');
assert(!boot.includes('Launch Workspace')&&!boot.includes('Evidence ledger'),'minimal text');
assert(boot.includes('100dvh'),'dvh');
assert(!app.includes('if (firstLoad) setShowTutorial(true)'),'no auto tour blocker');
console.log('os_start_screen_test ok');

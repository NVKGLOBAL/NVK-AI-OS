import { readFileSync, writeFileSync } from 'node:fs';
// Import the real TS service via tsx
const { preparePreviewHtml, MOUNT_REPORTER_SCRIPT } = await import('/home/hatch/workspace/nvk-ai-os-catchup/services/appPreview.ts');

const sampleChess = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Chess</title>
<script type="importmap">{"imports":{"three":"./three-sandbox/three.module.min.js","three/addons/":"./three-sandbox/addons/"}}</script>
<style>body{background:#000;color:#fff}</style>
</head><body>
<div id="turn">Turn: White</div><button id="newgame">New Game</button><div id="moves"></div>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
let scene = new THREE.Scene();
document.getElementById('turn').textContent = 'Turn: White';
window.NVKChess = { move(){return true;}, legalMoves(){return [];}, status(){return 'playing';}, board(){return [];}, turn(){return 'w';} };
</script>
</body></html>`;

const prepared = preparePreviewHtml(sampleChess);
console.log('errors:', JSON.stringify(prepared.errors));
console.log('html length:', prepared.html.length);
// Extract the reporter script (first <script> block)
const m = prepared.html.match(/<script>([\s\S]*?)<\/script>/);
if (!m) { console.log('NO REPORTER SCRIPT FOUND'); process.exit(1); }
const reporterCode = m[1];
console.log('reporter length:', reporterCode.length);
console.log('--- reporter first 300 chars ---');
console.log(reporterCode.slice(0, 300));
console.log('--- reporter last 300 chars ---');
console.log(reporterCode.slice(-300));
// Syntax check
try {
  new Function(reporterCode);
  console.log('SYNTAX: OK');
} catch (e) {
  console.log('SYNTAX ERROR:', e.message);
}
// Check for balanced script tags in prepared html
const opens = (prepared.html.match(/<script[\s>]/gi) ?? []).length;
const closes = (prepared.html.match(/<\/script\s*>/gi) ?? []).length;
console.log('script opens:', opens, 'closes:', closes);
// Where is the reporter relative to <head>?
console.log('head index:', prepared.html.indexOf('<head>'), 'reporter index:', prepared.html.indexOf('<script>\nfunction'));
// Does the reporter contain any "${" leftover or "</script>" inside?
console.log('contains ${ :', reporterCode.includes('${'));
console.log('contains </script> inside reporter:', reporterCode.includes('</script>'));
writeFileSync('/tmp/reporter_code.js', reporterCode);
writeFileSync('/tmp/prepared_chess.html', prepared.html);

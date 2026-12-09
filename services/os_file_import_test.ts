/**
 * NVK OS file-import test (Dec 8, 2026 — Top-50 #41).
 *
 * Real .json / .csv / .stl / .gltf pipeline in FileSystemPanel,
 * exposing parsed datasets to the workspace and the 3D viewer:
 *   - an uploaded STL renders: parse succeeds, geometry produced
 *     (vertices + triangles + bounding box, via the local STLLoader);
 *   - an uploaded CSV plots: parsed rows → data, numeric columns
 *     detected, plot series produced;
 *   - .json parses to rows/keys; .gltf/.glb parse to mesh/node counts;
 *   - unparsable files fail honestly, never as a fake "uploaded" row.
 *
 * Run: npx tsx services/os_file_import_test.ts
 * (also wired into `npm test`.)
 */
import {
  parseCsv,
  parseCsvText,
  csvPlotSeries,
  parseJson,
  parseStl,
  parseGltf,
  parseImportedFile,
  importKindFor,
} from './fileImport';
import { registerImportedDataset, getImportedDataset, datasetSummary, clearImportedDatasets } from './importedDatasets';

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (ok) {
    console.log(`  PASS ${name}`);
  } else {
    failures++;
    console.error(`  FAIL ${name} ${detail}`);
  }
};

check('kind detection: .csv/.json/.stl/.gltf/.glb', importKindFor('a.csv') === 'csv' && importKindFor('a.JSON') === 'json' && importKindFor('a.stl') === 'stl' && importKindFor('a.gltf') === 'gltf' && importKindFor('a.glb') === 'gltf');
check('kind detection: unsupported returns null', importKindFor('a.exe') === null && importKindFor('a.png') === null);

// CSV — quoted fields, embedded commas, CRLF.
const CSV = 'month,sales,region\r\n"Jan, 2026",1200,"North, East"\r\nFeb,1500,South\r\nMar,900,"West"\r\n';
const csv = parseCsv('sales.csv', CSV);
check('CSV parses headers', JSON.stringify(csv.headers) === JSON.stringify(['month', 'sales', 'region']), JSON.stringify(csv.headers));
check('CSV parses 3 rows', csv.rowCount === 3, `${csv.rowCount} rows`);
check('CSV keeps a quoted comma inside a field', csv.rows[0].month === 'Jan, 2026' && csv.rows[0].region === 'North, East', JSON.stringify(csv.rows[0]));
check('CSV detects the numeric column', JSON.stringify(csv.numericColumns) === JSON.stringify(['sales']), JSON.stringify(csv.numericColumns));
const series = csvPlotSeries(csv);
check(
  'CSV plots: labels + values from the parsed rows',
  JSON.stringify(series.labels) === JSON.stringify(['Jan, 2026', 'Feb', 'Mar']) &&
    JSON.stringify(series.values) === JSON.stringify([1200, 1500, 900]) &&
    series.valueColumn === 'sales',
  JSON.stringify(series),
);
check('CSV raw parser handles escaped quotes', parseCsvText('"a""b",2')[0][0] === 'a"b');
let csvThrew = '';
try {
  parseCsv('empty.csv', '');
} catch (e) {
  csvThrew = String((e as Error)?.message || e);
}
check('empty CSV fails honestly', csvThrew.includes('CSV_IMPORT_EMPTY'), csvThrew);

// JSON.
const json = parseJson('habits.json', JSON.stringify([{ habit: 'run', days: 5 }, { habit: 'read', days: 3 }]));
check('JSON array parses to rows + keys', json.shape === 'array' && json.rowCount === 2 && json.keys.includes('habit'), JSON.stringify(json));
const jsonObj = parseJson('config.json', '{"theme":"dark","fps":30}');
check('JSON object parses to keys', jsonObj.shape === 'object' && jsonObj.keys.includes('theme'));
let jsonThrew = '';
try {
  parseJson('bad.json', '{not json');
} catch (e) {
  jsonThrew = String((e as Error)?.message || e);
}
check('invalid JSON fails honestly', jsonThrew.includes('JSON_IMPORT_INVALID'), jsonThrew);

// STL — ASCII, two triangles; the geometry is what the viewer renders.
const STL = `solid test
 facet normal 0 0 1
  outer loop
   vertex 0 0 0
   vertex 1 0 0
   vertex 0 1 0
  endloop
 endfacet
 facet normal 0 0 1
  outer loop
   vertex 1 0 0
   vertex 1 1 0
   vertex 0 1 0
  endloop
 endfacet
endsolid test`;
const stl = parseStl('tri.stl', STL);
check('STL parses: geometry produced', !!stl.geometry && stl.geometry.getAttribute('position') !== undefined);
check('STL renders: 2 triangles, 6 vertices', stl.triangles === 2 && stl.vertices === 6, `${stl.triangles} tris, ${stl.vertices} verts`);
check(
  'STL bounding box covers the unit square',
  stl.boundingBox.min[0] === 0 && stl.boundingBox.max[0] === 1 && stl.boundingBox.max[1] === 1,
  JSON.stringify(stl.boundingBox),
);
let stlThrew = '';
try {
  parseStl('bad.stl', 'this is not an stl file at all');
} catch (e) {
  stlThrew = String((e as Error)?.message || e);
}
check('garbage STL fails honestly', stlThrew.includes('STL_IMPORT'), stlThrew);

// glTF JSON + GLB binary.
const GLTF = JSON.stringify({
  asset: { version: '2.0' },
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }, { attributes: { POSITION: 1 } }] }],
  nodes: [{ mesh: 0 }, {}],
  materials: [{ name: 'mat' }],
});
const gltf = parseGltf('model.gltf', GLTF);
check('glTF parses: 1 mesh, 2 primitives, 2 nodes, 1 material', gltf.meshes === 1 && gltf.primitives === 2 && gltf.nodes === 2 && gltf.materials === 1, JSON.stringify(gltf));
check('glTF reports asset version 2.0', gltf.assetVersion === '2.0');
{
  const jsonBytes = new TextEncoder().encode(GLTF);
  const buf = new ArrayBuffer(20 + jsonBytes.length);
  const view = new DataView(buf);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 20 + jsonBytes.length, true);
  view.setUint32(12, jsonBytes.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(buf, 20).set(jsonBytes);
  const glb = parseGltf('model.glb', buf);
  check('GLB binary parses to the same summary', glb.format === 'glb' && glb.meshes === 1 && glb.primitives === 2, JSON.stringify(glb));
}
let gltfThrew = '';
try {
  parseGltf('bad.gltf', '{nope');
} catch (e) {
  gltfThrew = String((e as Error)?.message || e);
}
check('invalid glTF fails honestly', gltfThrew.includes('GLTF_IMPORT_INVALID'), gltfThrew);

// Dispatch + registry.
const viaDispatch = parseImportedFile('sales.csv', CSV);
check('parseImportedFile dispatches by extension', viaDispatch.kind === 'csv' && viaDispatch.rowCount === 3);
let unsupported = '';
try {
  parseImportedFile('x.exe', 'x');
} catch (e) {
  unsupported = String((e as Error)?.message || e);
}
check('unsupported extension fails honestly', unsupported.includes('IMPORT_UNSUPPORTED'), unsupported);
clearImportedDatasets();
const entry = registerImportedDataset(stl);
check('STL registers in the dataset registry', getImportedDataset(entry.id)?.dataset.kind === 'stl');
check('STL registry entry is NOT persisted (geometry is in-memory only)', entry.persisted === false);
const csvEntry = registerImportedDataset(csv);
check('CSV registry entry IS persisted (plain data)', csvEntry.persisted === true);
check('dataset summary names the STL render', datasetSummary(stl).includes('2 triangles'));
check('dataset summary names the CSV plot columns', datasetSummary(csv).includes('plottable: sales'));

// Panel wiring: the upload path parses before any /api/fs call.
import { readFileSync } from 'node:fs';
const panel = readFileSync('components/panels/FileSystemPanel.tsx', 'utf8');
check('panel imports the local file-import parsers', panel.includes("from '../../services/fileImport'") && panel.includes('parseImportedFile'));
check('panel routes uploads through the import pipeline first', panel.includes('importKindFor(file.name)') && panel.includes('registerImportedDataset'));
check('panel upload accepts the import extensions', panel.includes('accept=".json,.csv,.stl,.gltf,.glb"'));
check('panel uses the local three.js loaders (no CDN import)', readFileSync('services/fileImport.ts', 'utf8').includes("from 'three/examples/jsm/loaders/STLLoader.js'") && !readFileSync('services/fileImport.ts', 'utf8').includes('cdn'));

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll file-import checks passed (#41).');

/**
 * NVK OS real file import (Dec 8, 2026 — Top-50 #41).
 *
 * Every "import this" prompt failed before it started: the File System
 * panel's upload only POSTed to /api/fs/upload (which does not exist
 * on the static deploy) and then faked success in a session sandbox.
 * This module parses the file for real, in the browser, with local
 * loaders only — no CDN:
 *   .json — JSON.parse, normalized to rows when it is an array of
 *     objects (the plottable shape);
 *   .csv  — a real CSV parser (quoted fields, embedded commas and
 *     newlines), headers + rows, numeric columns detected for plotting;
 *   .stl  — three.js STLLoader (local, from node_modules/three):
 *     ASCII or binary, returns a BufferGeometry + vertex/triangle
 *     counts + bounding box — an uploaded STL renders in the 3D viewer;
 *   .gltf/.glb — JSON glTF structure parsed (meshes, nodes, materials,
 *     primitives) or a GLB binary header + JSON chunk parsed; the
 *     browser viewer loads it with the local GLTFLoader.
 * Nothing here fetches anything. A file that cannot be parsed throws
 * an honest error naming the file and the reason — never a fake
 * "uploaded" row.
 */
import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

export type ImportKind = 'json' | 'csv' | 'stl' | 'gltf';

export interface CsvDataset {
  kind: 'csv';
  name: string;
  headers: string[];
  rows: Record<string, string>[];
  rowCount: number;
  /** Columns whose values are all numeric (plottable). */
  numericColumns: string[];
}

export interface JsonDataset {
  kind: 'json';
  name: string;
  data: unknown;
  shape: 'array' | 'object' | 'scalar';
  rowCount: number | null;
  keys: string[];
}

export interface StlDataset {
  kind: 'stl';
  name: string;
  vertices: number;
  triangles: number;
  boundingBox: { min: [number, number, number]; max: [number, number, number] };
  /** The parsed geometry, for the 3D viewer. Not serializable. */
  geometry: THREE.BufferGeometry;
}

export interface GltfDataset {
  kind: 'gltf';
  name: string;
  format: 'gltf' | 'glb';
  meshes: number;
  nodes: number;
  materials: number;
  primitives: number;
  assetVersion: string;
  /** The parsed JSON chunk (glTF) — the viewer loads from this. */
  json: Record<string, unknown>;
}

export type ImportedDataset = CsvDataset | JsonDataset | StlDataset | GltfDataset;

export function importKindFor(name: string): ImportKind | null {
  const lower = (name || '').toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.stl')) return 'stl';
  if (lower.endsWith('.gltf') || lower.endsWith('.glb')) return 'gltf';
  return null;
}

/** Minimal correct CSV parse: quoted fields, "" escapes, CRLF/LF. */
export function parseCsvText(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      pushField();
    } else if (c === '\n') {
      pushRow();
    } else if (c === '\r') {
      // CRLF: the \n that follows ends the row.
    } else {
      field += c;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();
  // Drop a trailing empty row from a final newline.
  while (rows.length > 0 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') rows.pop();
  return rows;
}

export function parseCsv(name: string, text: string): CsvDataset {
  const raw = parseCsvText(text).filter((r) => r.some((c) => c.trim() !== ''));
  if (raw.length === 0) throw new Error(`CSV_IMPORT_EMPTY: "${name}" has no rows.`);
  const headers = raw[0].map((h, i) => (h.trim() === '' ? `column_${i + 1}` : h.trim()));
  const rows: Record<string, string>[] = [];
  for (const r of raw.slice(1)) {
    const rec: Record<string, string> = {};
    headers.forEach((h, i) => {
      rec[h] = r[i] ?? '';
    });
    rows.push(rec);
  }
  const numericColumns = headers.filter(
    (h) => rows.length > 0 && rows.every((r) => r[h].trim() !== '' && Number.isFinite(Number(r[h]))),
  );
  return { kind: 'csv', name, headers, rows, rowCount: rows.length, numericColumns };
}

/** Plottable series for a CSV: labels from the first column, values from the first numeric column. */
export function csvPlotSeries(csv: CsvDataset): { labels: string[]; values: number[]; valueColumn: string | null } {
  const valueColumn = csv.numericColumns[0] ?? null;
  const labelColumn = csv.headers[0];
  return {
    labels: csv.rows.map((r) => r[labelColumn] ?? ''),
    values: valueColumn ? csv.rows.map((r) => Number(r[valueColumn])) : [],
    valueColumn,
  };
}

export function parseJson(name: string, text: string): JsonDataset {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`JSON_IMPORT_INVALID: "${name}" is not valid JSON — ${String((e as Error)?.message || e)}`);
  }
  if (Array.isArray(data)) {
    const keys = data.length > 0 && typeof data[0] === 'object' && data[0] !== null ? Object.keys(data[0] as Record<string, unknown>) : [];
    return { kind: 'json', name, data, shape: 'array', rowCount: data.length, keys };
  }
  if (typeof data === 'object' && data !== null) {
    return { kind: 'json', name, data, shape: 'object', rowCount: null, keys: Object.keys(data as Record<string, unknown>) };
  }
  return { kind: 'json', name, data, shape: 'scalar', rowCount: null, keys: [] };
}

export function parseStl(name: string, content: string | ArrayBuffer): StlDataset {
  let geometry: THREE.BufferGeometry;
  try {
    geometry = new STLLoader().parse(content);
  } catch (e) {
    throw new Error(`STL_IMPORT_INVALID: "${name}" could not be parsed as STL — ${String((e as Error)?.message || e)}`);
  }
  const position = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!position || position.count === 0) {
    throw new Error(`STL_IMPORT_EMPTY: "${name}" parsed but contains no vertices.`);
  }
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const min: [number, number, number] = box ? [box.min.x, box.min.y, box.min.z] : [0, 0, 0];
  const max: [number, number, number] = box ? [box.max.x, box.max.y, box.max.z] : [0, 0, 0];
  return {
    kind: 'stl',
    name,
    vertices: position.count,
    triangles: Math.floor(position.count / 3),
    boundingBox: { min, max },
    geometry,
  };
}

function gltfSummary(name: string, format: 'gltf' | 'glb', json: Record<string, unknown>): GltfDataset {
  const meshes = Array.isArray(json.meshes) ? json.meshes.length : 0;
  const nodes = Array.isArray(json.nodes) ? json.nodes.length : 0;
  const materials = Array.isArray(json.materials) ? json.materials.length : 0;
  let primitives = 0;
  if (Array.isArray(json.meshes)) {
    for (const m of json.meshes as { primitives?: unknown[] }[]) {
      if (Array.isArray(m.primitives)) primitives += m.primitives.length;
    }
  }
  const asset = (json.asset ?? {}) as { version?: unknown };
  return {
    kind: 'gltf',
    name,
    format,
    meshes,
    nodes,
    materials,
    primitives,
    assetVersion: typeof asset.version === 'string' ? asset.version : 'unknown',
    json,
  };
}

export function parseGltf(name: string, content: string | ArrayBuffer): GltfDataset {
  if (typeof content === 'string') {
    let json: Record<string, unknown>;
    try {
      json = JSON.parse(content) as Record<string, unknown>;
    } catch (e) {
      throw new Error(`GLTF_IMPORT_INVALID: "${name}" is not valid glTF JSON — ${String((e as Error)?.message || e)}`);
    }
    return gltfSummary(name, 'gltf', json);
  }
  // GLB: 12-byte header (magic, version, length) + chunks.
  const view = new DataView(content);
  if (content.byteLength < 20) throw new Error(`GLB_IMPORT_INVALID: "${name}" is too short to be a GLB file.`);
  const magic = view.getUint32(0, true);
  if (magic !== 0x46546c67) throw new Error(`GLB_IMPORT_INVALID: "${name}" does not start with the glTF magic — not a GLB file.`);
  const jsonChunkLength = view.getUint32(12, true);
  const jsonChunkType = view.getUint32(16, true);
  if (jsonChunkType !== 0x4e4f534a) throw new Error(`GLB_IMPORT_INVALID: "${name}" has no JSON chunk.`);
  const jsonText = new TextDecoder().decode(new Uint8Array(content, 20, jsonChunkLength));
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(jsonText) as Record<string, unknown>;
  } catch (e) {
    throw new Error(`GLB_IMPORT_INVALID: "${name}" has an unparsable JSON chunk — ${String((e as Error)?.message || e)}`);
  }
  return gltfSummary(name, 'glb', json);
}

/** Parse an uploaded file by extension. Throws an honest error on anything it cannot parse. */
export function parseImportedFile(name: string, content: string | ArrayBuffer): ImportedDataset {
  const kind = importKindFor(name);
  if (!kind) {
    throw new Error(`IMPORT_UNSUPPORTED: "${name}" — supported: .json, .csv, .stl, .gltf, .glb.`);
  }
  if (kind === 'csv') {
    if (typeof content !== 'string') throw new Error(`CSV_IMPORT_INVALID: "${name}" — expected text.`);
    return parseCsv(name, content);
  }
  if (kind === 'json') {
    if (typeof content !== 'string') throw new Error(`JSON_IMPORT_INVALID: "${name}" — expected text.`);
    return parseJson(name, content);
  }
  if (kind === 'stl') return parseStl(name, content);
  return parseGltf(name, content);
}

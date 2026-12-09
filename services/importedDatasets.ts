/**
 * NVK OS imported-dataset registry (Dec 8, 2026 — Top-50 #41).
 *
 * Parsed uploads live here so the workspace and the 3D viewer can
 * reach them: FileSystemPanel registers a parsed file, the viewer
 * reads the STL geometry / CSV series back by id. JSON + CSV datasets
 * also persist to localStorage (they are plain data); STL geometry
 * and glTF JSON stay in memory only — a geometry cannot be
 * localStorage'd, and the panel says so instead of pretending the
 * mesh survives a reload. A reload re-imports the file.
 */
import type { ImportedDataset } from './fileImport';

export interface RegisteredDataset {
  id: string;
  dataset: ImportedDataset;
  importedAt: number;
  /** False for STL/glTF: geometry lives in memory only. */
  persisted: boolean;
}

const DATASETS_KEY = 'nvk-imported-datasets-v1';
const registry = new Map<string, RegisteredDataset>();

function isBrowserStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

function persistable(d: ImportedDataset): boolean {
  return d.kind === 'json' || d.kind === 'csv';
}

export function registerImportedDataset(dataset: ImportedDataset): RegisteredDataset {
  const id = `import-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const entry: RegisteredDataset = { id, dataset, importedAt: Date.now(), persisted: persistable(dataset) };
  registry.set(id, entry);
  if (entry.persisted && isBrowserStorage()) {
    try {
      const stored = JSON.parse(localStorage.getItem(DATASETS_KEY) ?? '[]') as unknown[];
      stored.push({ id, dataset, importedAt: entry.importedAt });
      localStorage.setItem(DATASETS_KEY, JSON.stringify(stored.slice(-20)));
    } catch {
      /* storage unavailable — memory-only */
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('nvk-dataset-imported', { detail: { id, kind: dataset.kind, name: dataset.name } }));
    } catch {
      /* event dispatch is best-effort */
    }
  }
  return entry;
}

export function getImportedDataset(id: string): RegisteredDataset | undefined {
  return registry.get(id);
}

export function listImportedDatasets(): RegisteredDataset[] {
  return [...registry.values()].sort((a, b) => b.importedAt - a.importedAt);
}

export function clearImportedDatasets(): void {
  registry.clear();
  if (isBrowserStorage()) {
    try {
      localStorage.removeItem(DATASETS_KEY);
    } catch {
      /* ignore */
    }
  }
}

/** Human-readable one-liner for the upload notification. */
export function datasetSummary(d: ImportedDataset): string {
  switch (d.kind) {
    case 'csv': {
      const numeric = d.numericColumns.length > 0 ? ` — plottable: ${d.numericColumns.join(', ')}` : ' — no numeric column to plot';
      return `${d.name}: ${d.rowCount} rows × ${d.headers.length} columns (${d.headers.join(', ')})${numeric}`;
    }
    case 'json':
      return `${d.name}: JSON ${d.shape}${d.rowCount !== null ? `, ${d.rowCount} rows` : ''}${d.keys.length > 0 ? ` (keys: ${d.keys.join(', ')})` : ''}`;
    case 'stl':
      return `${d.name}: STL with ${d.triangles} triangles, ${d.vertices} vertices — renders in the 3D viewer (in-memory only, re-import after reload)`;
    case 'gltf':
      return `${d.name}: ${d.format.toUpperCase()} with ${d.meshes} mesh(es), ${d.primitives} primitive(s), ${d.materials} material(s)`;
    default:
      return d.name;
  }
}

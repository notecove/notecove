/**
 * Test helpers for property-based CRDT tests.
 *
 * Provides utilities for creating Y.Docs from generated operations,
 * comparing documents by observable state, and setting up in-memory
 * file systems for applyLogRecords integration tests.
 */

import * as Y from 'yjs';
import type { YOp, YMapOp, YTextOp } from './generators.js';
import type { FileSystemAdapter, FileStats } from '../../types.js';

// ── Document fragment names (matches production code) ──────────────────

const MAP_FRAGMENT = 'metadata';
const TEXT_FRAGMENT = 'content';

// ── Apply operations to a Y.Doc ────────────────────────────────────────

/** Apply a single Y.Map operation to a doc's metadata map */
function applyMapOp(doc: Y.Doc, op: YMapOp): void {
  const map = doc.getMap(MAP_FRAGMENT);
  switch (op.type) {
    case 'map-set':
      map.set(op.key, op.value);
      break;
    case 'map-delete':
      map.delete(op.key);
      break;
  }
}

/** Apply a single Y.Text operation to a doc's content text */
function applyTextOp(doc: Y.Doc, op: YTextOp): void {
  const text = doc.getText(TEXT_FRAGMENT);
  const len = text.length;
  switch (op.type) {
    case 'text-insert': {
      const idx = Math.min(op.index, len);
      text.insert(idx, op.content);
      break;
    }
    case 'text-delete': {
      const idx = Math.min(op.index, len);
      const delLen = Math.min(op.length, len - idx);
      if (delLen > 0) {
        text.delete(idx, delLen);
      }
      break;
    }
  }
}

/** Apply a sequence of operations to a Y.Doc */
export function applyOps(doc: Y.Doc, ops: YOp[]): void {
  for (const op of ops) {
    switch (op.type) {
      case 'map-set':
      case 'map-delete':
        applyMapOp(doc, op);
        break;
      case 'text-insert':
      case 'text-delete':
        applyTextOp(doc, op);
        break;
    }
  }
}

/**
 * Create a Y.Doc with the given operations applied, and return the
 * encoded state update (diff from empty doc).
 */
export function createDocWithOps(ops: YOp[]): { doc: Y.Doc; update: Uint8Array } {
  const doc = new Y.Doc();
  applyOps(doc, ops);
  const update = Y.encodeStateAsUpdate(doc);
  return { doc, update };
}

// ── Document comparison ────────────────────────────────────────────────

/**
 * Stringify an object with sorted keys for deterministic comparison.
 * JSON.stringify output depends on key insertion order, which varies
 * based on Yjs update application order. Sorting keys eliminates this.
 */
function sortedStringify(obj: Record<string, unknown>): string {
  return JSON.stringify(obj, Object.keys(obj).sort());
}

/**
 * Extract the observable state of a Y.Doc for comparison.
 *
 * We compare observable state (map entries, text content) rather than
 * encoded bytes because Yjs encoding order depends on internal clientID
 * which is random per Y.Doc instance.
 */
export function extractObservableState(doc: Y.Doc): {
  map: Record<string, unknown>;
  text: string;
} {
  return {
    map: doc.getMap(MAP_FRAGMENT).toJSON(),
    text: doc.getText(TEXT_FRAGMENT).toString(),
  };
}

/** Check if two Y.Docs have identical observable state */
export function docsAreEqual(a: Y.Doc, b: Y.Doc): boolean {
  const stateA = extractObservableState(a);
  const stateB = extractObservableState(b);
  return sortedStringify(stateA.map) === sortedStringify(stateB.map) && stateA.text === stateB.text;
}

/**
 * Create a fresh Y.Doc and merge multiple updates into it.
 * Returns the merged doc.
 */
export function mergeUpdates(updates: Uint8Array[]): Y.Doc {
  const doc = new Y.Doc();
  for (const update of updates) {
    Y.applyUpdate(doc, update);
  }
  return doc;
}

// ── Permutation utility ────────────────────────────────────────────────

/** Generate all permutations of an array (for small arrays only!) */
export function permutations<T>(arr: T[]): T[][] {
  if (arr.length <= 1) return [arr];
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    const rest = [...arr.slice(0, i), ...arr.slice(i + 1)];
    for (const perm of permutations(rest)) {
      result.push([arr[i], ...perm]);
    }
  }
  return result;
}

// ── In-memory FileSystemAdapter ────────────────────────────────────────

export interface MockFs extends FileSystemAdapter {
  files: Map<string, Uint8Array>;
  directories: Set<string>;
}

/** Create an in-memory FileSystemAdapter for testing */
export function createMockFs(): MockFs {
  const files = new Map<string, Uint8Array>();
  const directories = new Set<string>();

  return {
    files,
    directories,

    async exists(path: string): Promise<boolean> {
      return files.has(path) || directories.has(path);
    },

    async mkdir(path: string): Promise<void> {
      directories.add(path);
    },

    async readFile(path: string): Promise<Uint8Array> {
      const data = files.get(path);
      if (!data) {
        const err = new Error(`ENOENT: ${path}`) as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      }
      return data;
    },

    async writeFile(path: string, data: Uint8Array): Promise<void> {
      files.set(path, new Uint8Array(data));
    },

    async appendFile(path: string, data: Uint8Array): Promise<void> {
      const existing = files.get(path) || new Uint8Array(0);
      const combined = new Uint8Array(existing.length + data.length);
      combined.set(existing, 0);
      combined.set(data, existing.length);
      files.set(path, combined);
    },

    async deleteFile(path: string): Promise<void> {
      files.delete(path);
    },

    async listFiles(dirPath: string): Promise<string[]> {
      const result: string[] = [];
      const prefix = dirPath.endsWith('/') ? dirPath : dirPath + '/';
      for (const filePath of files.keys()) {
        if (filePath.startsWith(prefix)) {
          const relative = filePath.substring(prefix.length);
          if (!relative.includes('/')) {
            result.push(relative);
          }
        }
      }
      return result.sort();
    },

    async stat(path: string): Promise<FileStats> {
      const data = files.get(path);
      if (!data) {
        const err = new Error(`ENOENT: ${path}`) as NodeJS.ErrnoException;
        err.code = 'ENOENT';
        throw err;
      }
      return { size: data.length, mtimeMs: Date.now(), ctimeMs: Date.now() };
    },

    joinPath(...segments: string[]): string {
      return segments.join('/');
    },

    basename(filePath: string): string {
      return filePath.split('/').pop() || '';
    },

    async rename(oldPath: string, newPath: string): Promise<void> {
      const data = files.get(oldPath);
      if (data) {
        files.set(newPath, data);
        files.delete(oldPath);
      }
    },
  };
}

// ── fast-check configuration ───────────────────────────────────────────

/** Get the configured number of runs (default 100, override with FAST_CHECK_NUM_RUNS) */
export function getNumRuns(): number {
  const envVal = process.env.FAST_CHECK_NUM_RUNS;
  if (envVal) {
    const parsed = parseInt(envVal, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return 100;
}

/**
 * Shared test helpers for history tests
 */

import type { FileSystemAdapter } from '../../storage/types.js';
import { writeLogHeader, writeLogRecord } from '../../storage/binary-format.js';
import type { HistoryUpdate } from '../timeline-builder.js';

/**
 * Creates a minimal mock FileSystemAdapter.
 *
 * When called with no arguments (or an empty array), all list methods return
 * empty arrays and reads throw ENOENT — suitable for tests that don't need
 * real log data.
 *
 * When called with an updates array, it encodes those updates into proper
 * .crdtlog binary files (matching the format expected by LogReader) so that
 * TimelineBuilder.buildTimeline() can read them back.
 *
 * Filenames use the legacy format: {instanceId}_0.crdtlog (timestamp=0).
 */
export function createMockFsAdapter(updates: HistoryUpdate[] = []): FileSystemAdapter {
  const logsDir = '/mock/logs';

  // Stub for the empty-FS case — reused in both branches
  const noop = async (): Promise<void> => {};
  const noopData = async (): Promise<Uint8Array> => {
    throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
  };

  if (updates.length === 0) {
    return {
      exists: async () => false,
      mkdir: noop,
      readFile: noopData,
      writeFile: noop,
      appendFile: noop,
      deleteFile: noop,
      rename: noop,
      listFiles: async () => [],
      joinPath: (...segs) => segs.join('/'),
      basename: (p) => p.split('/').pop() ?? p,
      stat: async () => ({ size: 0, mtimeMs: 0, ctimeMs: 0 }),
    };
  }

  // Group updates by instanceId to create one log file per instance
  const byInstance = new Map<string, HistoryUpdate[]>();
  for (const u of updates) {
    const list = byInstance.get(u.instanceId) ?? [];
    list.push(u);
    byInstance.set(u.instanceId, list);
  }

  // Build in-memory file contents per instance using the real binary format
  const fileContents = new Map<string, Uint8Array>();
  for (const [instanceId, instUpdates] of byInstance) {
    const chunks: Uint8Array[] = [writeLogHeader()];
    for (const u of instUpdates) {
      chunks.push(writeLogRecord(u.timestamp, u.sequence, u.data));
    }
    const total = chunks.reduce((s, c) => s + c.length, 0);
    const buf = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      buf.set(c, offset);
      offset += c.length;
    }
    // Use legacy filename format: {instanceId}_0.crdtlog (timestamp=0 placeholder)
    const filename = `${instanceId}_0.crdtlog`;
    fileContents.set(filename, buf);
  }

  return {
    exists: async () => false,
    mkdir: noop,
    readFile: async (path: string) => {
      const filename = path.split('/').pop() ?? '';
      const contents = fileContents.get(filename);
      if (!contents) {
        throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
      }
      return contents;
    },
    writeFile: noop,
    appendFile: noop,
    deleteFile: noop,
    rename: noop,
    listFiles: async (dir: string) => {
      if (!dir.startsWith(logsDir)) return [];
      return Array.from(fileContents.keys());
    },
    joinPath: (...segs) => segs.join('/'),
    basename: (p) => p.split('/').pop() ?? p,
    stat: async (path: string) => {
      const filename = path.split('/').pop() ?? '';
      const contents = fileContents.get(filename);
      return { size: contents?.length ?? 0, mtimeMs: 0, ctimeMs: 0 };
    },
  };
}

/**
 * Cross-SD CRDT Migration Round-Trip Test
 *
 * Verifies that migration metadata ops (written with MIGRATION_CLIENT_ID)
 * are correctly persisted and win Yjs conflict resolution when a second
 * instance loads the migrated note from disk.
 *
 * This is a unit-level reproduction of the e2e Suite B scenario:
 *   Instance A: copies X's CRDT to Y's path, updates Y's metadata, writes delta
 *   Instance B: loads Y from disk → must see migration metadata, not X's original
 */

import * as Y from 'yjs';
import { AppendLogManager } from '../append-log-manager.js';
import { NoteDoc } from '../../crdt/note-doc.js';
import type { FileSystemAdapter, FileStats } from '../types.js';
import type { NoteSyncState } from '../../database/schema.js';

const MIGRATION_CLIENT_ID = 0xfffe_ffff;

// Minimal in-memory filesystem
function createMockFs(): FileSystemAdapter & {
  files: Map<string, Uint8Array>;
  directories: Set<string>;
  copyFiles(srcPrefix: string, dstPrefix: string): void;
} {
  const files = new Map<string, Uint8Array>();
  const directories = new Set<string>();

  return {
    files,
    directories,

    copyFiles(srcPrefix: string, dstPrefix: string): void {
      for (const [path, data] of files.entries()) {
        if (path.startsWith(srcPrefix + '/')) {
          const rel = path.slice(srcPrefix.length);
          files.set(dstPrefix + rel, new Uint8Array(data));
        }
      }
      for (const dir of directories) {
        if (dir.startsWith(srcPrefix + '/') || dir === srcPrefix) {
          const rel = dir.slice(srcPrefix.length);
          directories.add(dstPrefix + rel);
        }
      }
    },

    async exists(path: string): Promise<boolean> {
      return files.has(path) || directories.has(path);
    },

    async mkdir(path: string): Promise<void> {
      directories.add(path);
    },

    async readFile(path: string): Promise<Uint8Array> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return new Uint8Array(data);
    },

    async writeFile(path: string, data: Uint8Array): Promise<void> {
      files.set(path, new Uint8Array(data));
    },

    async appendFile(path: string, data: Uint8Array): Promise<void> {
      const existing = files.get(path) || new Uint8Array(0);
      const newData = new Uint8Array(existing.length + data.length);
      newData.set(existing, 0);
      newData.set(data, existing.length);
      files.set(path, newData);
    },

    async deleteFile(path: string): Promise<void> {
      files.delete(path);
    },

    async listFiles(path: string): Promise<string[]> {
      const result: string[] = [];
      for (const filePath of files.keys()) {
        if (filePath.startsWith(path + '/')) {
          const filename = filePath.substring(path.length + 1);
          if (!filename.includes('/')) {
            result.push(filename);
          }
        }
      }
      return result;
    },

    joinPath(...segments: string[]): string {
      return segments.join('/');
    },

    basename(path: string): string {
      return path.split('/').pop() || '';
    },

    async stat(path: string): Promise<FileStats> {
      const data = files.get(path);
      if (!data) throw new Error(`ENOENT: ${path}`);
      return { size: data.length, mtimeMs: Date.now(), ctimeMs: Date.now() };
    },
  };
}

function createMockDb() {
  const states = new Map<string, NoteSyncState>();
  return {
    async getNoteSyncState(noteId: string, sdId: string): Promise<NoteSyncState | null> {
      return states.get(`${sdId}:${noteId}`) || null;
    },
    async upsertNoteSyncState(state: NoteSyncState): Promise<void> {
      states.set(`${state.sdId}:${state.noteId}`, state);
    },
  };
}

describe('Cross-SD CRDT migration round-trip', () => {
  const SD1 = '/sd1';
  const SD2 = '/sd2';
  const SD1_ID = 'sd1-id';
  const SD2_ID = 'sd2-id';
  const X_ID = 'xnote000000000000000000000';
  const Y_ID = 'ynote111111111111111111111';
  const PROFILE = 'profile1';
  const INSTANCE_A = 'instanceA';
  const INSTANCE_B = 'instanceB';

  // Sharded note path helper (matches getShardedPath)
  function notePath(sdPath: string, noteId: string): string {
    return `${sdPath}/notes/${noteId[0]}/${noteId[1]}/${noteId}`;
  }

  it('Instance B sees migration metadata (title, sdId, modified) after loading Y from disk', async () => {
    const fs = createMockFs();
    const dbA = createMockDb();
    const dbB = createMockDb();

    // ── Instance A: Create note X in SD1 ──────────────────────────────────
    const managerA = new AppendLogManager(fs, dbA, PROFILE, INSTANCE_A);
    managerA.registerSD(SD1_ID, SD1);
    managerA.registerSD(SD2_ID, SD2);

    // Create X's initial CRDT
    const xDoc = new Y.Doc();
    const xNoteDoc = new NoteDoc(X_ID, xDoc);
    const now = Date.now();
    xNoteDoc.initializeNote({
      id: X_ID,
      sdId: SD1_ID,
      created: now,
      modified: now,
      deleted: false,
      pinned: false,
      isTask: false,
      title: null,
      folderId: null,
      projectId: null,
      stateId: null,
      priority: null,
      typeId: null,
      parentTaskId: null,
      boardPositions: null,
      listPosition: null,
      folderListPosition: null,
    });

    // Write X's initial CRDT to SD1
    const xInitialUpdate = Y.encodeStateAsUpdate(xDoc);
    await managerA.writeNoteUpdate(SD1_ID, X_ID, xInitialUpdate);
    xDoc.destroy();

    // Verify X's metadata in SD1
    const xLoadResult = await managerA.loadNote(SD1_ID, X_ID);
    const xLoadedDoc = new NoteDoc(X_ID, xLoadResult.doc);
    expect(xLoadedDoc.hasMetadata()).toBe(true);
    expect(xLoadedDoc.getMetadata().title).toBeNull();
    xLoadResult.doc.destroy();

    // ── Instance A: Migration — Copy X's CRDT to Y's path in SD2 ──────────
    // Simulate copyDir: copy X's log/snapshot files to Y's directory in SD2
    const xCrdtPath = notePath(SD1, X_ID);
    const yCrdtPath = notePath(SD2, Y_ID);
    fs.copyFiles(xCrdtPath, yCrdtPath);

    // ── Instance A: Load Y from SD2 (loads X's copied data) ───────────────
    const yLoadResult = await managerA.loadNote(SD2_ID, Y_ID);
    const yDoc = yLoadResult.doc;
    const yNoteDoc = new NoteDoc(Y_ID, yDoc);

    expect(yNoteDoc.hasMetadata()).toBe(true);
    expect(yNoteDoc.getMetadata().title).toBeNull(); // X's original title=null

    // ── Instance A: Apply migration metadata with MIGRATION_CLIENT_ID ──────
    const MIGRATION_TITLE = 'Cross-SD Migration Visibility Test';
    const migrationModified = Date.now() + 100;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (yDoc as any).clientID = MIGRATION_CLIENT_ID;

    let capturedDelta: Uint8Array | null = null;
    yDoc.on('update', (update: Uint8Array) => {
      capturedDelta = update;
    });

    yNoteDoc.updateMetadata({
      sdId: SD2_ID,
      modified: migrationModified,
      folderId: null,
      title: MIGRATION_TITLE,
    });

    // Verify the metadata was updated in-memory
    const afterMeta = yNoteDoc.getMetadata();
    expect(afterMeta.title).toBe(MIGRATION_TITLE);
    expect(afterMeta.sdId).toBe(SD2_ID);
    expect(afterMeta.modified).toBe(migrationModified);

    // Write migration delta to SD2 (simulates handleUpdate)
    expect(capturedDelta).not.toBeNull();
    await managerA.writeNoteUpdate(SD2_ID, Y_ID, capturedDelta!);
    yDoc.destroy();

    // ── Instance B: Load Y fresh from SD2 (no cache, no prior knowledge) ──
    const managerB = new AppendLogManager(fs, dbB, PROFILE, INSTANCE_B);
    managerB.registerSD(SD2_ID, SD2);

    const yBResult = await managerB.loadNote(SD2_ID, Y_ID);
    const yBDoc = new NoteDoc(Y_ID, yBResult.doc);

    const bMeta = yBDoc.getMetadata();
    console.log('[Test] Instance B sees Y metadata:', JSON.stringify(bMeta));

    expect(bMeta.title).toBe(MIGRATION_TITLE);
    expect(bMeta.sdId).toBe(SD2_ID);
    expect(bMeta.modified).toBe(migrationModified);

    yBResult.doc.destroy();
    await managerA.shutdown();
    await managerB.shutdown();
  });
});

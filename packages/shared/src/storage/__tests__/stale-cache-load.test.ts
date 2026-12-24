/**
 * Stale cache-assisted load regression tests (issue #12)
 *
 * A cold load that goes through the DB cache (cached doc state + vector clock +
 * "records the clock doesn't cover") must always converge to the same document
 * as a full replay of the log files on disk.
 */

import * as Y from 'yjs';
import { NoteStorageManager } from '../note-storage-manager.js';
import { createLogFile } from '../binary-format.js';
import type { NoteSyncState } from '../../database/schema.js';
import type { NotePaths } from '../types.js';
import { createMockFs } from './property-based/test-helpers.js';

const sdId = 'sd-1';
const noteId = 'note-1';
const paths: NotePaths = {
  crdt: '/sd/notes/note-1/crdt',
  logs: '/sd/notes/note-1/logs',
  assets: '/sd/notes/note-1/assets',
  snapshots: '/sd/notes/note-1/snapshots',
};

function createDb() {
  const states = new Map<string, NoteSyncState>();
  return {
    states,
    getNoteSyncState: (nId: string, sId: string) =>
      Promise.resolve(states.get(`${sId}:${nId}`) ?? null),
    upsertNoteSyncState: (s: NoteSyncState) => {
      states.set(`${s.sdId}:${s.noteId}`, s);
      return Promise.resolve();
    },
  };
}

/** Build a source doc and return the incremental updates for each insert. */
function buildUpdates(clientId: number, texts: string[]): Uint8Array[] {
  const doc = new Y.Doc();
  doc.clientID = clientId;
  const updates: Uint8Array[] = [];
  doc.on('update', (u: Uint8Array) => updates.push(u));
  const text = doc.getText('content');
  for (const t of texts) {
    text.insert(text.length, t);
  }
  return updates;
}

function textOf(doc: Y.Doc): string {
  return doc.getText('content').toString();
}

describe('cache-assisted load converges with full replay', () => {
  /**
   * Seeds `logs/` with an inherited log file (as left by Duplicate Note's
   * verbatim copy, or by a copied/restored profile), then lets the local
   * instance load, snapshot to the DB cache, and write one more edit.
   */
  async function scenario(opts: {
    inheritedProfile: string;
    localProfile: string;
    localInstance: string;
    inheritedInstance: string;
  }) {
    const fs = createMockFs();
    const db = createDb();
    fs.directories.add(paths.logs);
    fs.directories.add(paths.snapshots);

    const base = buildUpdates(11, ['Hello ', 'World']);
    const inherited = createLogFile(
      base.map((data, i) => ({ timestamp: 1000 + i, sequence: i + 1, data }))
    );
    fs.files.set(
      `${paths.logs}/${opts.inheritedProfile}.${opts.inheritedInstance}.1000.crdtlog`,
      inherited
    );

    const manager = new NoteStorageManager(fs, db, opts.localProfile, opts.localInstance);

    // First (full) load, then the app caches the doc + clock in the DB.
    const first = await manager.loadNote(sdId, noteId, paths);
    await manager.saveDbSnapshot(sdId, noteId, Y.encodeStateAsUpdate(first.doc), first.vectorClock);

    // The user edits the note: the update is appended to the local instance's log.
    const edit = new Y.Doc();
    Y.applyUpdate(edit, Y.encodeStateAsUpdate(first.doc));
    edit.clientID = 22;
    let editUpdate: Uint8Array | undefined;
    edit.on('update', (u: Uint8Array) => (editUpdate = u));
    edit.getText('content').insert(edit.getText('content').length, ' EDITED');
    await manager.saveUpdate(sdId, noteId, paths, editUpdate!);
    await manager.finalize();

    // A later cold load (e.g. CLI `note show` on a note not open in an editor)
    // in a fresh manager, as after a restart.
    const cold = new NoteStorageManager(fs, db, opts.localProfile, opts.localInstance);
    const viaCache = await cold.loadNoteFromCache(sdId, noteId, paths);
    const viaDisk = await cold.loadNote(sdId, noteId, paths);
    return { viaCache, viaDisk };
  }

  it('control: inherited log from another instance, same profile', async () => {
    const { viaCache, viaDisk } = await scenario({
      inheritedProfile: 'profile-a',
      localProfile: 'profile-a',
      inheritedInstance: 'inst-other',
      localInstance: 'inst-local',
    });
    expect(textOf(viaDisk.doc)).toBe('Hello World EDITED');
    expect(textOf(viaCache!.doc)).toBe('Hello World EDITED');
  });

  it('control: inherited log from the same instance and profile (writer appends)', async () => {
    const { viaCache, viaDisk } = await scenario({
      inheritedProfile: 'profile-a',
      localProfile: 'profile-a',
      inheritedInstance: 'inst-local',
      localInstance: 'inst-local',
    });
    expect(textOf(viaDisk.doc)).toBe('Hello World EDITED');
    expect(textOf(viaCache!.doc)).toBe('Hello World EDITED');
  });

  it('inherited log from the same instance under a lexically LARGER profile id', async () => {
    // Profile copied/restored: the same instance id appears under two profile
    // prefixes. The newer file ("aaa...") sorts below the cached one ("zzz...").
    const { viaCache, viaDisk } = await scenario({
      inheritedProfile: 'zzz-profile',
      localProfile: 'aaa-profile',
      inheritedInstance: 'inst-local',
      localInstance: 'inst-local',
    });
    expect(textOf(viaDisk.doc)).toBe('Hello World EDITED');
    expect(textOf(viaCache!.doc)).toBe('Hello World EDITED');
  });
});

describe('cached vector clock validation', () => {
  /** Disk holds the full truth; the DB cache holds an older doc and a clock that disagrees with the files. */
  async function seed(clock: Record<string, { sequence: number; offset: number; file: string }>) {
    const fs = createMockFs();
    const db = createDb();
    fs.directories.add(paths.logs);
    fs.directories.add(paths.snapshots);

    const updates = buildUpdates(11, ['Hello ', 'World', '!']);
    const logName = 'profile-a.inst-a.1000.crdtlog';
    fs.files.set(
      `${paths.logs}/${logName}`,
      createLogFile(updates.map((data, i) => ({ timestamp: 1000 + i, sequence: i + 1, data })))
    );

    // Stale cache: only the first update, but a clock supplied by the test.
    const stale = new Y.Doc();
    Y.applyUpdate(stale, updates[0]!);
    db.states.set(`${sdId}:${noteId}`, {
      noteId,
      sdId,
      vectorClock: JSON.stringify(clock),
      documentState: Y.encodeStateAsUpdate(stale),
      updatedAt: Date.now(),
    });
    return { fs, db, logName };
  }

  it('falls back to a full disk load when the clock offset lies beyond the end of the file', async () => {
    const { fs, db, logName } = await seed({
      'inst-a': { sequence: 1, offset: 10_000_000, file: 'profile-a.inst-a.1000.crdtlog' },
    });
    const manager = new NoteStorageManager(fs, db, 'profile-a', 'inst-a');
    const result = await manager.loadNoteFromCache(sdId, noteId, paths);
    expect(logName).toBeDefined();
    expect(textOf(result!.doc)).toBe('Hello World!');
  });

  it('still picks up newer files when the clock names an older file that no longer exists', async () => {
    const { fs, db } = await seed({
      'inst-a': { sequence: 1, offset: 100, file: 'profile-a.inst-a.999.crdtlog' },
    });
    const manager = new NoteStorageManager(fs, db, 'profile-a', 'inst-a');
    const result = await manager.loadNoteFromCache(sdId, noteId, paths);
    expect(textOf(result!.doc)).toBe('Hello World!');
  });

  it('uses the cache normally when the clock is consistent with the files', async () => {
    const { fs, db } = await seed({});
    const manager = new NoteStorageManager(fs, db, 'profile-a', 'inst-a');
    const result = await manager.loadNoteFromCache(sdId, noteId, paths);
    expect(textOf(result!.doc)).toBe('Hello World!');
  });
});

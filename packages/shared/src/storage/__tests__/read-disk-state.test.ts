/**
 * AppendLogManager.readDiskState tests (issue #12)
 *
 * readDiskState is a side-effect-free read of what is on disk for a note/task:
 * latest complete snapshot, then logs rolled forward from its vector clock.
 * It must never consult the DB cache (the cache is what may be wrong).
 */

import * as Y from 'yjs';
import { AppendLogManager, type AppendLogManagerDb } from '../append-log-manager.js';
import {
  createLogFile,
  createSnapshotFile,
  writeLogRecord,
  LOG_HEADER_SIZE,
} from '../binary-format.js';
import { getShardedPath } from '../../utils/sharding.js';
import { createMockFs } from './property-based/test-helpers.js';

const SD_ID = 'sd-1';
const SD_PATH = '/sd';
const ITEM_ID = 'abcdef123456';

function paragraphUpdate(text: string): Uint8Array {
  const doc = new Y.Doc();
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment('content').insert(0, [p]);
  return Y.encodeStateAsUpdate(doc);
}

function contentOf(doc: Y.Doc): string {
  return doc.getXmlFragment('content').toString();
}

/** A db whose every method throws: readDiskState must not touch the cache. */
const explodingDb = new Proxy(
  {},
  {
    get: (_t, prop) => () => {
      throw new Error(`readDiskState must not use the DB cache (${String(prop)})`);
    },
  }
) as unknown as AppendLogManagerDb;

function setup(kind: 'notes' | 'tasks' | 'channels') {
  const fs = createMockFs();
  const manager = new AppendLogManager(fs, explodingDb, 'profile-1', 'inst-1');
  manager.registerSD(SD_ID, SD_PATH);
  const root = `${SD_PATH}/${getShardedPath(kind, ITEM_ID).replace(/\/$/, '')}`;
  fs.directories.add(`${root}/logs`);
  fs.directories.add(`${root}/snapshots`);
  return { fs, manager, root };
}

describe('AppendLogManager.readDiskState', () => {
  it('reads logs only when there is no snapshot', async () => {
    const { fs, manager, root } = setup('notes');
    fs.files.set(
      `${root}/logs/profile-1.inst-1.1000.crdtlog`,
      createLogFile([{ timestamp: 1000, sequence: 1, data: paragraphUpdate('one') }])
    );

    const doc = await manager.readDiskState(SD_ID, ITEM_ID, 'note');

    expect(contentOf(doc)).toContain('one');
  });

  it('starts from the latest snapshot and rolls forward only logs past its clock', async () => {
    const { fs, manager, root } = setup('notes');
    const history = paragraphUpdate('history');
    const tail = paragraphUpdate('tail');
    const snap = paragraphUpdate('snap');
    const logName = 'profile-1.inst-1.1000.crdtlog';
    fs.files.set(
      `${root}/logs/${logName}`,
      createLogFile([
        { timestamp: 1000, sequence: 1, data: history },
        { timestamp: 1001, sequence: 2, data: tail },
      ])
    );
    const afterRecord1 = LOG_HEADER_SIZE + writeLogRecord(1000, 1, history).length;
    fs.files.set(
      `${root}/snapshots/inst-1_5000.snapshot`,
      createSnapshotFile(
        [{ instanceId: 'inst-1', sequence: 1, offset: afterRecord1, filename: logName }],
        snap,
        true
      )
    );

    const text = contentOf(await manager.readDiskState(SD_ID, ITEM_ID, 'note'));

    expect(text).toContain('snap');
    expect(text).toContain('tail');
    expect(text).not.toContain('history'); // covered by the snapshot's clock
  });

  it('uses the tasks storage path for tasks', async () => {
    const { fs, manager, root } = setup('tasks');
    fs.files.set(
      `${root}/logs/profile-1.inst-1.1000.crdtlog`,
      createLogFile([{ timestamp: 1000, sequence: 1, data: paragraphUpdate('task body') }])
    );

    const doc = await manager.readDiskState(SD_ID, ITEM_ID, 'task');

    expect(contentOf(doc)).toContain('task body');
  });

  it('uses the channels storage path for channels', async () => {
    const { fs, manager, root } = setup('channels');
    fs.files.set(
      `${root}/logs/profile-1.inst-1.1000.crdtlog`,
      createLogFile([{ timestamp: 1000, sequence: 1, data: paragraphUpdate('channel body') }])
    );

    const doc = await manager.readDiskState(SD_ID, ITEM_ID, 'channel');

    expect(contentOf(doc)).toContain('channel body');
  });

  it('returns an empty doc when the item has no files', async () => {
    const { manager } = setup('notes');

    const doc = await manager.readDiskState(SD_ID, 'zzzzzz999999', 'note');

    expect(contentOf(doc)).toBe('');
  });
});

/**
 * DiagnosticsManager against an encrypted SD: raw fs reads would see ciphertext and
 * fail to apply the Yjs updates / parse the activity log (plan step 2.3).
 */

import * as Y from 'yjs';
import { NoteDoc } from '@notecove/shared';
import { DiagnosticsManager } from '../diagnostics-manager';
import { createEncryptedSd, type EncryptedSdFixture } from './helpers/encrypted-sd';
import type { Database } from '@notecove/shared';

function noteUpdate(noteId: string, text: string): Uint8Array {
  const nd = new NoteDoc(noteId);
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  nd.content.insert(0, [p]);
  return Y.encodeStateAsUpdate(nd.doc);
}

describe('DiagnosticsManager on an encrypted SD', () => {
  let sd: EncryptedSdFixture;
  let adapter: { exec: jest.Mock; get: jest.Mock; all: jest.Mock };
  let manager: DiagnosticsManager;

  beforeEach(async () => {
    sd = await createEncryptedSd();
    adapter = { exec: jest.fn(), get: jest.fn(), all: jest.fn() };
    adapter.all.mockResolvedValue([{ id: 1, name: 'Enc SD', path: sd.root }]);
    manager = new DiagnosticsManager({ getAdapter: () => adapter } as unknown as Database);
  });

  afterEach(async () => {
    await sd.cleanup();
  });

  it('reads snapshot and update content of an orphaned CRDT', async () => {
    // Built once: each Y.Doc gets a random clientID, so two encodings differ in size
    const update = noteUpdate('orphan-note', 'Snapshot body');
    await sd.write('notes/o/r/orphan-note/snapshot.yjs', update);
    adapter.get.mockResolvedValue(null); // not in DB

    const orphaned = await manager.detectOrphanedCRDTFiles();

    expect(orphaned).toHaveLength(1);
    expect(orphaned[0]?.preview).toContain('Snapshot body');
    // size comes from the decrypted stat, not the larger ciphertext file
    expect(orphaned[0]?.size).toBe(update.length);
  });

  it('applies encrypted update files when there is no snapshot', async () => {
    await sd.write('notes/u/p/upd-note/updates/0001.yjs', noteUpdate('upd-note', 'From update'));
    adapter.get.mockResolvedValue(null);

    const orphaned = await manager.detectOrphanedCRDTFiles();

    expect(orphaned[0]?.preview).toContain('From update');
  });

  it('importOrphanedCRDT derives the title from encrypted content', async () => {
    await sd.write('notes/t/i/title-note/snapshot.yjs', noteUpdate('title-note', 'Imported title'));
    adapter.get.mockResolvedValue({ path: sd.root });

    await manager.importOrphanedCRDT('title-note', 1);

    const insert = adapter.exec.mock.calls.find((c) => String(c[0]).includes('INSERT INTO notes'));
    expect(insert?.[1][2]).toContain('Imported title');
  });

  it('parses the last timestamp from an encrypted activity log', async () => {
    const old = Date.now() - 40 * 24 * 60 * 60 * 1000;
    await sd.write('activity/old-instance.log', `${old}|event|data\n`);

    const logs = await manager.detectOrphanedActivityLogs();

    expect(logs).toHaveLength(1);
    expect(logs[0]?.instanceId).toBe('old-instance');
  });
});

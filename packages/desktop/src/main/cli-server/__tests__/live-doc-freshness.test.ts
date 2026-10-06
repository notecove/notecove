/**
 * @jest-environment node
 */

import * as Y from 'yjs';
import { liveDocMissesDiskState } from '../live-doc-freshness';

function cloneDoc(doc: Y.Doc): Y.Doc {
  const copy = new Y.Doc();
  Y.applyUpdate(copy, Y.encodeStateAsUpdate(doc));
  return copy;
}

describe('liveDocMissesDiskState', () => {
  it('is false for identical docs', () => {
    const disk = new Y.Doc();
    disk.getText('t').insert(0, 'hello');
    expect(liveDocMissesDiskState(cloneDoc(disk), disk)).toBe(false);
  });

  it('is true when disk has inserts the live doc lacks', () => {
    const live = new Y.Doc();
    live.getText('t').insert(0, 'hello');
    const disk = cloneDoc(live);
    disk.getText('t').insert(5, ' world');
    expect(liveDocMissesDiskState(live, disk)).toBe(true);
  });

  it('is true when disk has deletes the live doc lacks', () => {
    const live = new Y.Doc();
    live.getText('t').insert(0, 'hello');
    const disk = cloneDoc(live);
    disk.getText('t').delete(0, 2);
    expect(liveDocMissesDiskState(live, disk)).toBe(true);
  });

  it('is false when the live doc is ahead of disk', () => {
    const disk = new Y.Doc();
    disk.getText('t').insert(0, 'hello');
    const live = cloneDoc(disk);
    live.getText('t').insert(5, '!');
    expect(liveDocMissesDiskState(live, disk)).toBe(false);
  });

  it('is false when disk is empty', () => {
    const live = new Y.Doc();
    live.getText('t').insert(0, 'hello');
    expect(liveDocMissesDiskState(live, new Y.Doc())).toBe(false);
  });
});

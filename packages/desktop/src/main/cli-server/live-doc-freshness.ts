/**
 * Detects a live Y.Doc that is behind the note's log files on disk.
 *
 * CLI edits are read-modify-write, so editing a doc that lacks updates already
 * on disk would overwrite current content with stale content (issue #12).
 */

import * as Y from 'yjs';

/**
 * True when merging `disk` into `live` would change `live`, i.e. the disk state
 * contains inserts or deletes the live doc does not have. A live doc that is
 * merely ahead of disk (edits not flushed yet) is not stale.
 */
export function liveDocMissesDiskState(live: Y.Doc, disk: Y.Doc): boolean {
  const merged = new Y.Doc();
  Y.applyUpdate(merged, Y.encodeStateAsUpdate(live));
  Y.applyUpdate(merged, Y.encodeStateAsUpdate(disk));
  return !Y.equalSnapshots(Y.snapshot(live), Y.snapshot(merged));
}

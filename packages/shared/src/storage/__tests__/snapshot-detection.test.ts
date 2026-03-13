/**
 * Snapshot Detection Tests
 *
 * Tests for detecting full-state snapshots in Yjs updates.
 * A full-state snapshot is an update that contains state from multiple Yjs clients,
 * as opposed to an incremental update from a single client.
 */

import * as Y from 'yjs';
import { isFullStateSnapshot } from '../snapshot-detection.js';

describe('isFullStateSnapshot', () => {
  it('returns false for an incremental update from a single client', () => {
    const doc = new Y.Doc();
    doc.getArray('items').insert(0, ['item1', 'item2']);

    let capturedUpdate: Uint8Array | undefined;
    doc.on('update', (update: Uint8Array) => {
      capturedUpdate = update;
    });
    doc.getArray('items').insert(2, ['item3']);

    expect(capturedUpdate).toBeDefined();
    expect(isFullStateSnapshot(capturedUpdate!)).toBe(false);
  });

  it('returns false for a full-state encode of a single-client doc', () => {
    const doc = new Y.Doc();
    doc.getArray('items').insert(0, ['item1', 'item2', 'item3']);

    const fullState = Y.encodeStateAsUpdate(doc);
    expect(isFullStateSnapshot(fullState)).toBe(false);
  });

  it('returns true for a full-state encode of a multi-client doc', () => {
    const doc1 = new Y.Doc();
    doc1.getArray('items').insert(0, ['from-client-1']);

    const doc2 = new Y.Doc();
    doc2.getArray('items').insert(0, ['from-client-2']);

    // Merge both docs into a third
    const merged = new Y.Doc();
    Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc1));
    Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc2));

    // Full-state snapshot of merged doc contains both clients
    const fullState = Y.encodeStateAsUpdate(merged);
    expect(isFullStateSnapshot(fullState)).toBe(true);
  });

  it('returns false for an incremental update on a multi-client doc', () => {
    const doc1 = new Y.Doc();
    doc1.getArray('items').insert(0, ['from-client-1']);

    const doc2 = new Y.Doc();
    doc2.getArray('items').insert(0, ['from-client-2']);

    // Merge both into a third doc
    const merged = new Y.Doc();
    Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc1));
    Y.applyUpdate(merged, Y.encodeStateAsUpdate(doc2));

    // Now make an incremental edit — should only contain one client
    let capturedUpdate: Uint8Array | undefined;
    merged.on('update', (update: Uint8Array) => {
      capturedUpdate = update;
    });
    merged.getArray('items').insert(0, ['local-edit']);

    expect(capturedUpdate).toBeDefined();
    expect(isFullStateSnapshot(capturedUpdate!)).toBe(false);
  });

  it('returns true for a differential update covering multiple clients', () => {
    // doc1 has changes from client A
    const doc1 = new Y.Doc();
    doc1.getArray('items').insert(0, ['a1']);

    // doc2 has changes from client B
    const doc2 = new Y.Doc();
    doc2.getArray('items').insert(0, ['b1']);

    // Merge A and B into a combined doc
    const combined = new Y.Doc();
    Y.applyUpdate(combined, Y.encodeStateAsUpdate(doc1));
    Y.applyUpdate(combined, Y.encodeStateAsUpdate(doc2));

    // Generate a differential update from empty state vector — this is a full snapshot
    const emptyDoc = new Y.Doc();
    const diff = Y.encodeStateAsUpdate(combined, Y.encodeStateVector(emptyDoc));
    expect(isFullStateSnapshot(diff)).toBe(true);
  });

  it('returns false for a differential update from a single client', () => {
    const doc = new Y.Doc();
    doc.getArray('items').insert(0, ['item1']);

    // Capture state vector
    const sv = Y.encodeStateVector(doc);

    // Make another edit
    doc.getArray('items').insert(1, ['item2']);

    // Diff from previous state — single client
    const diff = Y.encodeStateAsUpdate(doc, sv);
    expect(isFullStateSnapshot(diff)).toBe(false);
  });

  it('handles an empty/no-op update gracefully', () => {
    const doc = new Y.Doc();
    // Encode state of empty doc — produces a minimal update
    const emptyState = Y.encodeStateAsUpdate(doc);
    // Should not throw, and should return false (0 or 1 clients)
    expect(isFullStateSnapshot(emptyState)).toBe(false);
  });
});

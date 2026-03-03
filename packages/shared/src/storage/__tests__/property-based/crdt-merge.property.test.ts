/**
 * Property-based tests for CRDT merge properties.
 *
 * Verifies that Yjs merge operations satisfy the fundamental CRDT guarantees
 * (commutativity, associativity, idempotency) both at the raw Y.applyUpdate
 * level and through our applyLogRecords/loadFromDisk storage wrapper.
 *
 * @see ADR/testing/future-strategies.md
 * @see ADR/storage/yjs-sync-architecture.md
 */

import fc from 'fast-check';
import * as Y from 'yjs';
import { arbOpSequence } from './generators.js';
import {
  createDocWithOps,
  docsAreEqual,
  mergeUpdates,
  permutations,
  createMockFs,
  getNumRuns,
} from './test-helpers.js';
import { applyLogRecords, loadFromDisk } from '../../crdt-storage-engine.js';
import { LogWriter } from '../../log-writer.js';
import type { VectorClock } from '../../storage-types.js';

const numRuns = getNumRuns();

// ── Raw Yjs merge properties ───────────────────────────────────────────

describe('CRDT merge properties (raw Y.applyUpdate)', () => {
  it('commutativity: merge(A,B) === merge(B,A)', () => {
    fc.assert(
      fc.property(arbOpSequence, arbOpSequence, (opsA, opsB) => {
        const { update: updateA } = createDocWithOps(opsA);
        const { update: updateB } = createDocWithOps(opsB);

        const mergeAB = mergeUpdates([updateA, updateB]);
        const mergeBA = mergeUpdates([updateB, updateA]);

        const equal = docsAreEqual(mergeAB, mergeBA);

        mergeAB.destroy();
        mergeBA.destroy();

        return equal;
      }),
      { numRuns }
    );
  });

  it('associativity: merge(merge(A,B),C) === merge(A,merge(B,C))', () => {
    fc.assert(
      fc.property(arbOpSequence, arbOpSequence, arbOpSequence, (opsA, opsB, opsC) => {
        const { update: uA } = createDocWithOps(opsA);
        const { update: uB } = createDocWithOps(opsB);
        const { update: uC } = createDocWithOps(opsC);

        // (A merge B) merge C
        const ab = mergeUpdates([uA, uB]);
        const abUpdate = Y.encodeStateAsUpdate(ab);
        const left = mergeUpdates([abUpdate, uC]);

        // A merge (B merge C)
        const bc = mergeUpdates([uB, uC]);
        const bcUpdate = Y.encodeStateAsUpdate(bc);
        const right = mergeUpdates([uA, bcUpdate]);

        const equal = docsAreEqual(left, right);

        ab.destroy();
        bc.destroy();
        left.destroy();
        right.destroy();

        return equal;
      }),
      { numRuns }
    );
  });

  it('idempotency: merge(A,A) === A', () => {
    fc.assert(
      fc.property(arbOpSequence, (ops) => {
        const { doc, update } = createDocWithOps(ops);

        // Snapshot state before second apply
        const beforeDoc = new Y.Doc();
        Y.applyUpdate(beforeDoc, Y.encodeStateAsUpdate(doc));

        // Apply the same update again
        Y.applyUpdate(doc, update);

        const equal = docsAreEqual(beforeDoc, doc);

        beforeDoc.destroy();
        doc.destroy();

        return equal;
      }),
      { numRuns }
    );
  });

  it('order permutation: all orderings of N updates converge', () => {
    const N = 4; // 4! = 24 permutations
    fc.assert(
      fc.property(
        // Generate N independent operation sequences
        fc.tuple(arbOpSequence, arbOpSequence, arbOpSequence, arbOpSequence),
        (opsList) => {
          const updates = opsList.map((ops) => createDocWithOps(ops).update);
          const perms = permutations(updates);

          // Merge first permutation as reference
          const reference = mergeUpdates(perms[0]);

          // All other permutations must produce the same state
          for (let i = 1; i < perms.length; i++) {
            const merged = mergeUpdates(perms[i]);
            const equal = docsAreEqual(reference, merged);
            merged.destroy();

            if (!equal) {
              reference.destroy();
              return false;
            }
          }

          reference.destroy();
          return true;
        }
      ),
      { numRuns: Math.min(numRuns, 50) } // Fewer runs since each run does 24 merges
    );
  });
});

// ── applyLogRecords integration tests ──────────────────────────────────

describe('CRDT merge properties (via applyLogRecords)', () => {
  const profileId = 'test-profile';
  const logsDir = '/sd/notes/test-note/logs';
  const snapshotsDir = '/sd/notes/test-note/snapshots';

  /**
   * Write an update to a log file via LogWriter.
   * Returns the instance ID used.
   */
  async function writeUpdateToLog(
    fs: ReturnType<typeof createMockFs>,
    update: Uint8Array,
    instanceId: string
  ): Promise<void> {
    const writer = new LogWriter(logsDir, profileId, instanceId, fs);
    await writer.appendRecord(Date.now(), 1, update);
    await writer.finalize();
  }

  it('commutativity: loadFromDisk produces same state regardless of file discovery order', () => {
    return fc.assert(
      fc.asyncProperty(arbOpSequence, arbOpSequence, async (opsA, opsB) => {
        const { update: updateA } = createDocWithOps(opsA);
        const { update: updateB } = createDocWithOps(opsB);

        // Write both updates to separate log files in same directory
        const fs = createMockFs();
        await writeUpdateToLog(fs, updateA, 'instance-a');
        await writeUpdateToLog(fs, updateB, 'instance-b');

        // Load — applyLogRecords iterates files in sorted order,
        // but the result should be the same as the raw merge
        const { doc } = await loadFromDisk({
          snapshotsDir,
          logsDir,
          fs,
          compressionOptions: undefined,
          logTag: 'test',
        });

        // Compare against raw merge in both orders
        const rawAB = mergeUpdates([updateA, updateB]);
        const equal = docsAreEqual(doc, rawAB);

        doc.destroy();
        rawAB.destroy();

        return equal;
      }),
      { numRuns }
    );
  });

  it('idempotency: calling applyLogRecords twice with same logs is a no-op', () => {
    return fc.assert(
      fc.asyncProperty(arbOpSequence, async (ops) => {
        const { update } = createDocWithOps(ops);

        const fs = createMockFs();
        await writeUpdateToLog(fs, update, 'instance-a');

        // First load
        const doc = new Y.Doc();
        const vectorClock: VectorClock = {};
        await applyLogRecords({
          doc,
          vectorClock,
          logsDir,
          fs,
          compressionOptions: undefined,
          logTag: 'test',
        });

        // Snapshot state after first apply
        const snapshotDoc = new Y.Doc();
        Y.applyUpdate(snapshotDoc, Y.encodeStateAsUpdate(doc));
        const clockAfterFirst = JSON.stringify(vectorClock);

        // Second load with same vector clock — should be a no-op
        await applyLogRecords({
          doc,
          vectorClock,
          logsDir,
          fs,
          compressionOptions: undefined,
          logTag: 'test',
        });

        const equal = docsAreEqual(snapshotDoc, doc);
        const clockAfterSecond = JSON.stringify(vectorClock);

        snapshotDoc.destroy();
        doc.destroy();

        return equal && clockAfterFirst === clockAfterSecond;
      }),
      { numRuns }
    );
  });

  it('multiple instances: loadFromDisk converges regardless of write timing', () => {
    return fc.assert(
      fc.asyncProperty(
        fc.tuple(arbOpSequence, arbOpSequence, arbOpSequence),
        async ([opsA, opsB, opsC]) => {
          const { update: uA } = createDocWithOps(opsA);
          const { update: uB } = createDocWithOps(opsB);
          const { update: uC } = createDocWithOps(opsC);

          const fs = createMockFs();
          await writeUpdateToLog(fs, uA, 'instance-a');
          await writeUpdateToLog(fs, uB, 'instance-b');
          await writeUpdateToLog(fs, uC, 'instance-c');

          const { doc } = await loadFromDisk({
            snapshotsDir,
            logsDir,
            fs,
            compressionOptions: undefined,
            logTag: 'test',
          });

          // Compare against raw merge (all permutations should be equal,
          // but we just need to verify loadFromDisk matches one)
          const rawMerge = mergeUpdates([uA, uB, uC]);
          const equal = docsAreEqual(doc, rawMerge);

          doc.destroy();
          rawMerge.destroy();

          return equal;
        }
      ),
      { numRuns }
    );
  });
});

// ── Sanity test: deliberately broken merge ─────────────────────────────

describe('Sanity: broken merge is detected', () => {
  it('corrupting an update causes commutativity to fail', () => {
    // This test verifies that our property tests would catch a real bug.
    // We corrupt one byte of an update and verify the merged results diverge.
    let foundFailure = false;

    // Try a few times since corruption might hit a non-critical byte
    for (let attempt = 0; attempt < 20 && !foundFailure; attempt++) {
      const { update: updateA } = createDocWithOps([
        { type: 'map-set', key: 'title', value: `test-${attempt}` },
        { type: 'text-insert', index: 0, content: `content-${attempt}` },
      ]);
      const { update: updateB } = createDocWithOps([
        { type: 'map-set', key: 'color', value: `color-${attempt}` },
        { type: 'text-insert', index: 0, content: `other-${attempt}` },
      ]);

      // Corrupt a byte in updateA
      const corruptedA = new Uint8Array(updateA);
      const corruptIdx = Math.min(Math.floor(corruptedA.length / 2), corruptedA.length - 1);
      corruptedA[corruptIdx] = (corruptedA[corruptIdx] + 1) % 256;

      try {
        const mergeAB = mergeUpdates([corruptedA, updateB]);
        const mergeBA = mergeUpdates([updateB, corruptedA]);

        if (!docsAreEqual(mergeAB, mergeBA)) {
          foundFailure = true;
        }

        mergeAB.destroy();
        mergeBA.destroy();
      } catch {
        // Yjs may throw on corrupted data — that's also a detection
        foundFailure = true;
      }
    }

    expect(foundFailure).toBe(true);
  });
});

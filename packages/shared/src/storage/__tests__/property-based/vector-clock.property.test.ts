/**
 * Property-based tests for vector clock monotonicity.
 *
 * Verifies that after any sequence of applyLogRecords calls,
 * vector clock sequence numbers never decrease for any instance.
 */

import fc from 'fast-check';
import * as Y from 'yjs';
import { arbOpSequence } from './generators.js';
import { createDocWithOps, createMockFs, getNumRuns } from './test-helpers.js';
import { applyLogRecords } from '../../crdt-storage-engine.js';
import { LogWriter } from '../../log-writer.js';
import type { VectorClock } from '../../storage-types.js';

const numRuns = getNumRuns();
const profileId = 'test-profile';
const logsDir = '/sd/notes/test-note/logs';

describe('Vector clock monotonicity', () => {
  it('sequence numbers never decrease after applyLogRecords', () => {
    return fc.assert(
      fc.asyncProperty(
        // Generate 2-4 batches of operations, each from a different instance
        fc.array(fc.tuple(fc.constantFrom('inst-a', 'inst-b', 'inst-c'), arbOpSequence), {
          minLength: 2,
          maxLength: 6,
        }),
        async (batches) => {
          const fs = createMockFs();
          const doc = new Y.Doc();
          const vectorClock: VectorClock = {};

          // Track sequence numbers after each call to applyLogRecords
          const seqHistory: Array<Record<string, number>> = [];

          // Write and apply batches incrementally
          for (let i = 0; i < batches.length; i++) {
            const [instanceId, ops] = batches[i];
            const { update } = createDocWithOps(ops);

            // Write to a log file for this instance
            const writer = new LogWriter(logsDir, profileId, instanceId, fs);
            await writer.appendRecord(Date.now() + i, i + 1, update);
            await writer.finalize();

            // Apply logs
            await applyLogRecords({
              doc,
              vectorClock,
              logsDir,
              fs,
              compressionOptions: undefined,
              logTag: 'test',
            });

            // Record current sequence numbers
            const snapshot: Record<string, number> = {};
            for (const [id, entry] of Object.entries(vectorClock)) {
              snapshot[id] = entry.sequence;
            }
            seqHistory.push(snapshot);
          }

          // Verify monotonicity: for each instance, sequence never decreases
          for (let i = 1; i < seqHistory.length; i++) {
            const prev = seqHistory[i - 1];
            const curr = seqHistory[i];

            for (const instanceId of Object.keys(prev)) {
              const prevSeq = prev[instanceId] ?? 0;
              const currSeq = curr[instanceId] ?? 0;
              if (currSeq < prevSeq) {
                doc.destroy();
                return false;
              }
            }
          }

          doc.destroy();
          return true;
        }
      ),
      { numRuns }
    );
  });

  it('vector clock entries are present for all instances that wrote logs', () => {
    return fc.assert(
      fc.asyncProperty(
        fc.tuple(arbOpSequence, arbOpSequence, arbOpSequence),
        async ([opsA, opsB, opsC]) => {
          const fs = createMockFs();

          // Write logs from three instances
          for (const [instanceId, ops] of [
            ['inst-a', opsA],
            ['inst-b', opsB],
            ['inst-c', opsC],
          ] as const) {
            const { update } = createDocWithOps(ops);
            const writer = new LogWriter(logsDir, profileId, instanceId, fs);
            await writer.appendRecord(Date.now(), 1, update);
            await writer.finalize();
          }

          // Load and check vector clock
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

          doc.destroy();

          // All three instances should be tracked
          return (
            'inst-a' in vectorClock &&
            'inst-b' in vectorClock &&
            'inst-c' in vectorClock &&
            vectorClock['inst-a'].sequence >= 1 &&
            vectorClock['inst-b'].sequence >= 1 &&
            vectorClock['inst-c'].sequence >= 1
          );
        }
      ),
      { numRuns }
    );
  });
});

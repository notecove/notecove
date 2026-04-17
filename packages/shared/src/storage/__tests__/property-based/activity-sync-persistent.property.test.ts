/**
 * Property-based tests for ActivitySync persistence (Phase 2, P2.1-P2.5).
 *
 * Tests invariants INV-1..INV-6 from the design note under random inputs.
 * Uses InMemoryActivitySyncPersistence as the oracle; the SQLite implementation
 * must pass the same properties (tested separately via integration tests).
 *
 * See Design note [[N:gdbcxfx8nfjqggfwhk2rt9eh90]] for full invariant definitions.
 */

import fc from 'fast-check';
import { ActivitySync, type ActivitySyncCallbacks } from '../../activity-sync.js';
import {
  InMemoryActivitySyncPersistence,
  type PendingItemSyncRow,
} from '../../activity-sync-persistence.js';
import type { FileSystemAdapter } from '../../types.js';
import { getNumRuns } from './test-helpers.js';

const numRuns = getNumRuns();

// ── Constants ─────────────────────────────────────────────────────────────

const SD_ID = 'sd-prop-test-00000000001';
const INSTANCE_SELF = 'selfSELFselfSELFselfSE';
const PROFILE_SELF = 'profSELFprofSELFprofSE';

// ── Arbitraries ────────────────────────────────────────────────────────────

/** Fixed pool of source instance IDs to increase collision probability */
const SOURCE_INSTANCES = [
  'srcInstAAAAsrcInstAAAA1',
  'srcInstBBBBsrcInstBBBB2',
  'srcInstCCCCsrcInstCCCC3',
];

const PROFILE_A = 'profAAAAprofAAAAprofAAA';

/** Generate a filename for a source instance */
const fileForInstance = (instanceId: string) => `${PROFILE_A}.${instanceId}.log`;

/** Generate a list of activity log lines for one source instance with monotonically
 *  increasing sequences. Each line covers 1-3 items that may repeat across epochs
 *  (increasing sequence simulates additional edits to the same item). */
const arbActivityLogFile = (sourceInstanceId: string) =>
  fc
    .array(
      fc.record({
        itemType: fc.constantFrom('note' as const, 'task' as const),
        itemId: fc.stringMatching(/^[a-z0-9]{10,16}$/),
        sequence: fc.nat({ max: 20 }),
      }),
      { minLength: 1, maxLength: 30 }
    )
    .map((entries) => {
      // Ensure monotonically increasing sequence per (itemId, source) by
      // keeping only the max sequence seen so far for each itemId.
      const maxSeen = new Map<string, number>();
      const deduped: typeof entries = [];
      for (const e of entries) {
        const prev = maxSeen.get(e.itemId) ?? 0;
        const seq = prev + e.sequence + 1; // always strictly greater
        maxSeen.set(e.itemId, seq);
        deduped.push({ ...e, sequence: seq });
      }
      const lines = deduped.map((e) => `${e.itemType}|${e.itemId}|${e.sequence}`).join('\n') + '\n';
      return {
        sourceInstanceId,
        filename: fileForInstance(sourceInstanceId),
        lines,
        entries: deduped,
      };
    });

/** Generate a set of activity log files from 1-3 source instances */
const arbMultiInstanceLogSet = fc
  .subarray(SOURCE_INSTANCES, { minLength: 1, maxLength: 3 })
  .chain((instances) =>
    fc.tuple(...instances.map((id) => arbActivityLogFile(id))).map((files) => files as typeof files)
  );

/** A "CRDT delivery pattern": which sequences for each (itemId, sourceInstanceId)
 *  have actually synced to disk. true = delivered, false = missing (hole). */
const arbCrdtDeliveryPattern = (
  entries: Array<{ itemId: string; sourceInstanceId: string; sequence: number }>
) =>
  fc.array(fc.boolean(), { minLength: entries.length, maxLength: entries.length }).map((mask) =>
    entries.map((e, i) => ({
      ...e,
      delivered: mask[i] ?? true,
    }))
  );

// ── Helper: build mock filesystem from log files ───────────────────────────

interface LogFileSet {
  sourceInstanceId: string;
  filename: string;
  lines: string;
  entries: Array<{ itemType: 'note' | 'task'; itemId: string; sequence: number }>;
}

function buildMockFs(logFiles: LogFileSet[]): jest.Mocked<FileSystemAdapter> {
  const fileContents = new Map<string, Uint8Array>(
    logFiles.map((f) => [f.filename, new TextEncoder().encode(f.lines)])
  );

  const fs: jest.Mocked<FileSystemAdapter> = {
    readFile: jest.fn((path: string) => {
      const filename = path.split('/').pop()!;
      const data = fileContents.get(filename);
      return data ? Promise.resolve(data) : Promise.reject(new Error(`ENOENT: ${path}`));
    }),
    writeFile: jest.fn().mockResolvedValue(undefined),
    listFiles: jest.fn().mockResolvedValue(logFiles.map((f) => f.filename)),
    mkdir: jest.fn().mockResolvedValue(undefined),
    exists: jest.fn().mockResolvedValue(true),
    joinPath: jest.fn((...parts: string[]) => parts.join('/')),
    stat: jest.fn((path: string) => {
      const filename = path.split('/').pop()!;
      const data = fileContents.get(filename);
      const size = data?.byteLength ?? 0;
      return Promise.resolve({ size, mtimeMs: 0, ctimeMs: 0 });
    }),
  } as jest.Mocked<FileSystemAdapter>;

  return fs;
}

function makeCallbacks(): jest.Mocked<ActivitySyncCallbacks> {
  return {
    reloadNote: jest.fn().mockResolvedValue(undefined),
    reloadItem: jest.fn().mockResolvedValue(undefined),
    getLoadedNotes: jest.fn().mockReturnValue([]),
    checkCRDTLogExists: jest.fn().mockResolvedValue(true),
    checkItemExists: jest.fn().mockResolvedValue(true),
    onHandoffToPollingGroup: jest.fn(),
  } as unknown as jest.Mocked<ActivitySyncCallbacks>;
}

/** Run a single syncFromOtherInstances pass and wait briefly for async chains */
async function runSync(sync: ActivitySync, forInitialSync = false, waitMs = 5): Promise<void> {
  await sync.syncFromOtherInstances(forInitialSync);
  await new Promise((r) => setTimeout(r, waitMs));
}

/** Build all (itemId, sourceInstanceId, maxSequence) tuples from a log set */
function allExpectedTuples(
  logFiles: LogFileSet[]
): Array<{ itemId: string; sourceInstanceId: string; maxSeq: number }> {
  const map = new Map<string, { itemId: string; sourceInstanceId: string; maxSeq: number }>();
  for (const f of logFiles) {
    for (const e of f.entries) {
      const key = `${e.itemId}\0${f.sourceInstanceId}`;
      const existing = map.get(key);
      if (!existing || e.sequence > existing.maxSeq) {
        map.set(key, {
          itemId: e.itemId,
          sourceInstanceId: f.sourceInstanceId,
          maxSeq: e.sequence,
        });
      }
    }
  }
  return Array.from(map.values());
}

// ── Properties ─────────────────────────────────────────────────────────────

describe('ActivitySync persistence — property-based (P2.1-P2.5)', () => {
  /* ------------------------------------------------------------------ */
  /* P2.1 — INV-1: every (item, source, seq) covered by pending or VC   */
  /* ------------------------------------------------------------------ */
  it('P2.1 (INV-1, sequential): after sync, every activity entry is covered by a pending row or VC', async () => {
    await fc.assert(
      fc.asyncProperty(arbMultiInstanceLogSet, async (logFiles) => {
        const persistence = new InMemoryActivitySyncPersistence();
        const mockFs = buildMockFs(logFiles);
        const sync = new ActivitySync(
          mockFs,
          INSTANCE_SELF,
          '/act',
          SD_ID,
          makeCallbacks(),
          persistence
        );
        sync.setProfileId(PROFILE_SELF);

        await runSync(sync);

        const pendingRows = persistence.getPendingRows();
        const pendingIndex = new Map(
          pendingRows.map((r) => [`${r.itemId}\0${r.sourceInstanceId}`, r.expectedSequence])
        );

        const tuples = allExpectedTuples(logFiles);
        // INV-1: every tuple must appear in pending OR be "caught up" (no VC
        // simulation here, so ALL must be in pending after first pass).
        for (const t of tuples) {
          const key = `${t.itemId}\0${t.sourceInstanceId}`;
          const pendingSeq = pendingIndex.get(key);
          // Pending row must exist with expected_sequence >= maxSeq seen in log
          if (pendingSeq === undefined || pendingSeq < t.maxSeq) {
            return false;
          }
        }
        return true;
      }),
      { numRuns, verbose: false }
    );
  }, 30_000);

  /* ------------------------------------------------------------------ */
  /* P2.2 — INV-2: crash + restart doesn't lose pending items           */
  /* ------------------------------------------------------------------ */
  it('P2.2 (INV-2, crash-resilient): INV-1 holds after any number of crash-restart cycles', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbMultiInstanceLogSet,
        fc.integer({ min: 1, max: 4 }),
        async (logFiles, crashCount) => {
          // Shared persistence survives across "restarts" (simulates durable SQL).
          const persistence = new InMemoryActivitySyncPersistence();
          const mockFs = buildMockFs(logFiles);
          const makeSync = () => {
            const s = new ActivitySync(
              mockFs,
              INSTANCE_SELF,
              '/act',
              SD_ID,
              makeCallbacks(),
              persistence
            );
            s.setProfileId(PROFILE_SELF);
            return s;
          };

          for (let i = 0; i <= crashCount; i++) {
            const sync = makeSync();
            // On final pass use forInitialSync=true to re-seed from persistent rows
            await runSync(sync, i === crashCount);
          }

          const pendingRows = persistence.getPendingRows();
          const pendingIndex = new Map(
            pendingRows.map((r) => [`${r.itemId}\0${r.sourceInstanceId}`, r.expectedSequence])
          );

          const tuples = allExpectedTuples(logFiles);
          for (const t of tuples) {
            const key = `${t.itemId}\0${t.sourceInstanceId}`;
            const pendingSeq = pendingIndex.get(key);
            if (pendingSeq === undefined || pendingSeq < t.maxSeq) {
              return false;
            }
          }
          return true;
        }
      ),
      { numRuns, verbose: false }
    );
  }, 60_000);

  /* ------------------------------------------------------------------ */
  /* P2.3 — INV-4: idempotence — second run with no changes is a no-op  */
  /* ------------------------------------------------------------------ */
  it('P2.3 (INV-4, idempotence): re-running sync with no new file data changes nothing', async () => {
    await fc.assert(
      fc.asyncProperty(arbMultiInstanceLogSet, async (logFiles) => {
        const persistence = new InMemoryActivitySyncPersistence();
        const mockFs = buildMockFs(logFiles);
        const sync = new ActivitySync(
          mockFs,
          INSTANCE_SELF,
          '/act',
          SD_ID,
          makeCallbacks(),
          persistence
        );
        sync.setProfileId(PROFILE_SELF);

        await runSync(sync);

        const rowsAfterFirst = JSON.stringify(
          persistence
            .getPendingRows()
            .sort((a, b) =>
              `${a.itemId}${a.sourceInstanceId}`.localeCompare(`${b.itemId}${b.sourceInstanceId}`)
            )
        );

        // Capture advanceWatermark calls to verify none happen second pass
        const advanceSpy = jest.spyOn(persistence, 'advanceWatermark');
        await runSync(sync);
        const rowsAfterSecond = JSON.stringify(
          persistence
            .getPendingRows()
            .sort((a, b) =>
              `${a.itemId}${a.sourceInstanceId}`.localeCompare(`${b.itemId}${b.sourceInstanceId}`)
            )
        );

        advanceSpy.mockRestore();
        return rowsAfterFirst === rowsAfterSecond && advanceSpy.mock.calls.length === 0;
      }),
      { numRuns, verbose: false }
    );
  }, 30_000);

  /* ------------------------------------------------------------------ */
  /* P2.4 — INV-6: startup cost bound — second launch calls no new sync  */
  /* ------------------------------------------------------------------ */
  it('P2.4 (INV-6, cost bound): after first sync, second launch triggers 0 new pending-row writes', async () => {
    await fc.assert(
      fc.asyncProperty(arbMultiInstanceLogSet, async (logFiles) => {
        const persistence = new InMemoryActivitySyncPersistence();
        const mockFs = buildMockFs(logFiles);

        // First launch: full scan
        const sync1 = new ActivitySync(
          mockFs,
          INSTANCE_SELF,
          '/act',
          SD_ID,
          makeCallbacks(),
          persistence
        );
        sync1.setProfileId(PROFILE_SELF);
        await runSync(sync1);

        const pendingAfterFirst = persistence.getPendingRows().length;

        // Second launch (same files, same persistence): only re-seeds from SQL,
        // must not trigger new advanceWatermark calls (INV-4 + INV-6).
        const advanceSpy = jest.spyOn(persistence, 'advanceWatermark');
        const sync2 = new ActivitySync(
          mockFs,
          INSTANCE_SELF,
          '/act',
          SD_ID,
          makeCallbacks(),
          persistence
        );
        sync2.setProfileId(PROFILE_SELF);
        await runSync(sync2, true); // forInitialSync=true re-seeds from SQL

        const pendingAfterSecond = persistence.getPendingRows().length;
        advanceSpy.mockRestore();

        // No new advance calls, pending count unchanged
        return advanceSpy.mock.calls.length === 0 && pendingAfterSecond === pendingAfterFirst;
      }),
      { numRuns, verbose: false }
    );
  }, 30_000);

  /* ------------------------------------------------------------------ */
  /* P2.5 — INV-5: pending rows empty iff all sequences delivered        */
  /* ------------------------------------------------------------------ */
  it('P2.5 (INV-5, hole tolerance): pending rows empty iff every sequence in every delivery pattern is delivered', async () => {
    await fc.assert(
      fc.asyncProperty(
        arbMultiInstanceLogSet.chain((logFiles) => {
          const tuples = allExpectedTuples(logFiles);
          return arbCrdtDeliveryPattern(tuples).map((delivery) => ({
            logFiles,
            delivery,
          }));
        }),
        async ({ logFiles, delivery }) => {
          const persistence = new InMemoryActivitySyncPersistence();
          const mockFs = buildMockFs(logFiles);
          const sync = new ActivitySync(
            mockFs,
            INSTANCE_SELF,
            '/act',
            SD_ID,
            makeCallbacks(),
            persistence
          );
          sync.setProfileId(PROFILE_SELF);
          await runSync(sync);

          // Simulate CRDT delivery for items marked as delivered.
          // For delivered items: remove pending row (VC caught up to maxSeq).
          // For undelivered items: do nothing (or attempt but VC still behind).
          for (const d of delivery) {
            if (d.delivered) {
              persistence.removePendingRowIfCaughtUp(d.itemId, d.sourceInstanceId, d.maxSeq);
            }
          }

          const remaining = persistence.getPendingRows();

          // Determine which (item, source) are fully delivered:
          // all must be delivered (i.e. the max-sequence entry is delivered).
          const deliveredKeys = new Set(
            delivery.filter((d) => d.delivered).map((d) => `${d.itemId}\0${d.sourceInstanceId}`)
          );
          const allTuples = allExpectedTuples(logFiles);
          const allDelivered = allTuples.every((t) =>
            deliveredKeys.has(`${t.itemId}\0${t.sourceInstanceId}`)
          );

          if (allDelivered) {
            // All sequences delivered — pending table must be empty.
            if (remaining.length > 0) return false;
          } else {
            // At least one undelivered — pending table must be non-empty.
            // (It may have more rows than just the undelivered ones because
            //  partial delivery of lower sequences doesn't satisfy a higher
            //  expected_sequence. Only the max sequence gate matters.)
            if (remaining.length === 0) return false;
          }

          return true;
        }
      ),
      { numRuns, verbose: false }
    );
  }, 60_000);
});

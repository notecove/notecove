/**
 * Property-based tests for binary format round-trips.
 *
 * Verifies that encode/decode cycles are lossless for varints,
 * log records, and snapshot vector clocks.
 *
 * @see ADR/storage/format-design.md
 */

import fc from 'fast-check';
import {
  encodeVarint,
  decodeVarint,
  writeLogRecord,
  readLogRecord,
  writeVectorClock,
  readVectorClock,
  createLogFile,
  parseLogFile,
  createSnapshotFile,
  parseSnapshotFile,
  type VectorClockEntry,
} from '../../binary-format.js';
import { LogWriter } from '../../log-writer.js';
import { LogReader } from '../../log-reader.js';
import { createMockFs, getNumRuns } from './test-helpers.js';

const numRuns = getNumRuns();

describe('Binary format round-trip properties', () => {
  describe('Varint encoding', () => {
    it('decodeVarint(encodeVarint(n)) === n for all valid values', () => {
      fc.assert(
        fc.property(fc.nat({ max: Number.MAX_SAFE_INTEGER }), (value) => {
          const encoded = encodeVarint(value);
          const decoded = decodeVarint(encoded, 0);
          return decoded.value === value;
        }),
        { numRuns }
      );
    });

    it('encoded length is minimal (no leading zero bytes after first)', () => {
      fc.assert(
        fc.property(fc.nat({ max: Number.MAX_SAFE_INTEGER }), (value) => {
          const encoded = encodeVarint(value);
          // Verify decoded bytesRead equals encoded length (no wasted bytes)
          const decoded = decodeVarint(encoded, 0);
          return decoded.bytesRead === encoded.length;
        }),
        { numRuns }
      );
    });

    it('encoding is deterministic (same input always gives same output)', () => {
      fc.assert(
        fc.property(fc.nat({ max: Number.MAX_SAFE_INTEGER }), (value) => {
          const a = encodeVarint(value);
          const b = encodeVarint(value);
          if (a.length !== b.length) return false;
          for (let i = 0; i < a.length; i++) {
            if (a[i] !== b[i]) return false;
          }
          return true;
        }),
        { numRuns }
      );
    });
  });

  describe('Log record encoding', () => {
    it('writeLogRecord/readLogRecord round-trips data, timestamp, and sequence', () => {
      fc.assert(
        fc.property(
          fc.nat({ max: 2 ** 48 - 1 }), // timestamp (fits in 8 bytes)
          fc.nat({ max: 2 ** 32 - 1 }), // sequence
          fc.uint8Array({ minLength: 1, maxLength: 100 }), // data
          (timestamp, sequence, data) => {
            const record = writeLogRecord(timestamp, sequence, data);
            const parsed = readLogRecord(record, 0);

            if (!parsed) return false;

            return (
              parsed.timestamp === timestamp &&
              parsed.sequence === sequence &&
              parsed.data.length === data.length &&
              parsed.data.every((b, i) => b === data[i])
            );
          }
        ),
        { numRuns }
      );
    });
  });

  describe('Vector clock encoding', () => {
    const arbVectorClockEntry: fc.Arbitrary<VectorClockEntry> = fc.record({
      instanceId: fc.stringMatching(/^[a-zA-Z0-9_-]{8,24}$/),
      sequence: fc.nat({ max: 2 ** 32 - 1 }),
      offset: fc.nat({ max: 2 ** 32 - 1 }),
      filename: fc.stringMatching(/^[a-zA-Z0-9._-]{10,40}\.crdtlog$/),
    });

    it('writeVectorClock/readVectorClock round-trips all entries', () => {
      fc.assert(
        fc.property(fc.array(arbVectorClockEntry, { minLength: 0, maxLength: 10 }), (entries) => {
          const encoded = writeVectorClock(entries);
          const decoded = readVectorClock(encoded, 0);

          if (decoded.entries.length !== entries.length) return false;

          for (let i = 0; i < entries.length; i++) {
            const orig = entries[i];
            const parsed = decoded.entries[i];
            if (
              parsed.instanceId !== orig.instanceId ||
              parsed.sequence !== orig.sequence ||
              parsed.offset !== orig.offset ||
              parsed.filename !== orig.filename
            ) {
              return false;
            }
          }

          return true;
        }),
        { numRuns }
      );
    });
  });

  describe('LogWriter/LogReader round-trip', () => {
    it('records written by LogWriter are readable by LogReader', () => {
      return fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              timestamp: fc.nat({ max: 2 ** 48 - 1 }),
              data: fc.uint8Array({ minLength: 1, maxLength: 50 }),
            }),
            { minLength: 1, maxLength: 10 }
          ),
          async (records) => {
            const fs = createMockFs();
            const logsDir = '/test/logs';

            const writer = new LogWriter(logsDir, 'profile', 'instance', fs);

            // Write all records
            for (let i = 0; i < records.length; i++) {
              await writer.appendRecord(records[i].timestamp, i + 1, records[i].data);
            }
            await writer.finalize();

            // Read them back
            const logFiles = await LogReader.listLogFiles(logsDir, fs);
            const readRecords: Array<{ timestamp: number; sequence: number; data: Uint8Array }> =
              [];

            for (const logFile of logFiles) {
              for await (const record of LogReader.readRecords(logFile.path, fs)) {
                readRecords.push({
                  timestamp: record.timestamp,
                  sequence: record.sequence,
                  data: record.data,
                });
              }
            }

            // Verify count matches
            if (readRecords.length !== records.length) return false;

            // Verify data matches
            for (let i = 0; i < records.length; i++) {
              const orig = records[i];
              const read = readRecords[i];
              if (read.timestamp !== orig.timestamp) return false;
              if (read.sequence !== i + 1) return false;
              if (read.data.length !== orig.data.length) return false;
              for (let j = 0; j < orig.data.length; j++) {
                if (read.data[j] !== orig.data[j]) return false;
              }
            }

            return true;
          }
        ),
        { numRuns }
      );
    });
  });

  describe('Full log file round-trip', () => {
    it('createLogFile/parseLogFile preserves all records', () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.record({
              timestamp: fc.nat({ max: 2 ** 48 - 1 }),
              sequence: fc.nat({ max: 2 ** 32 - 1 }),
              data: fc.uint8Array({ minLength: 1, maxLength: 50 }),
            }),
            { minLength: 1, maxLength: 10 }
          ),
          (records) => {
            const logFile = createLogFile(records);
            const parsed = parseLogFile(logFile);

            if (parsed.records.length !== records.length) return false;

            for (let i = 0; i < records.length; i++) {
              const orig = records[i];
              const read = parsed.records[i];
              if (read.timestamp !== orig.timestamp) return false;
              if (read.sequence !== orig.sequence) return false;
              if (read.data.length !== orig.data.length) return false;
              for (let j = 0; j < orig.data.length; j++) {
                if (read.data[j] !== orig.data[j]) return false;
              }
            }

            return true;
          }
        ),
        { numRuns }
      );
    });
  });

  describe('Full snapshot file round-trip', () => {
    it('createSnapshotFile/parseSnapshotFile preserves vector clock and document state', () => {
      const arbVCEntry: fc.Arbitrary<VectorClockEntry> = fc.record({
        instanceId: fc.stringMatching(/^[a-zA-Z0-9_-]{8,24}$/),
        sequence: fc.nat({ max: 2 ** 32 - 1 }),
        offset: fc.nat({ max: 2 ** 32 - 1 }),
        filename: fc.stringMatching(/^[a-zA-Z0-9._-]{10,40}\.crdtlog$/),
      });

      fc.assert(
        fc.property(
          fc.array(arbVCEntry, { minLength: 0, maxLength: 5 }),
          fc.uint8Array({ minLength: 1, maxLength: 200 }),
          (vectorClock, documentState) => {
            const snapshot = createSnapshotFile(vectorClock, documentState, true);
            const parsed = parseSnapshotFile(snapshot);

            if (!parsed.complete) return false;
            if (parsed.vectorClock.length !== vectorClock.length) return false;

            for (let i = 0; i < vectorClock.length; i++) {
              const orig = vectorClock[i];
              const read = parsed.vectorClock[i];
              if (
                read.instanceId !== orig.instanceId ||
                read.sequence !== orig.sequence ||
                read.offset !== orig.offset ||
                read.filename !== orig.filename
              ) {
                return false;
              }
            }

            if (parsed.documentState.length !== documentState.length) return false;
            for (let i = 0; i < documentState.length; i++) {
              if (parsed.documentState[i] !== documentState[i]) return false;
            }

            return true;
          }
        ),
        { numRuns }
      );
    });
  });
});

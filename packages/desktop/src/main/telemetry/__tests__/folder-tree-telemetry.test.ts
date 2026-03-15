/**
 * Tests for FolderTreeTelemetry
 *
 * Verifies that folder tree lifecycle events are captured
 * to a persistent JSONL log file for post-mortem diagnosis.
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { FolderTreeTelemetry, type FolderTreeEvent } from '../folder-tree-telemetry';

describe('FolderTreeTelemetry', () => {
  let tmpDir: string;
  let logPath: string;
  let telemetry: FolderTreeTelemetry;

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nc-telemetry-test-'));
    logPath = path.join(tmpDir, 'folder-tree.jsonl');
    telemetry = new FolderTreeTelemetry(logPath);
  });

  afterEach(async () => {
    await telemetry.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  });

  async function readEvents(): Promise<FolderTreeEvent[]> {
    const content = await fs.readFile(logPath, 'utf-8');
    return content
      .trim()
      .split('\n')
      .filter((line) => line.length > 0)
      .map((line) => JSON.parse(line) as FolderTreeEvent);
  }

  describe('event logging', () => {
    it('should log a load event with entry count and duration', async () => {
      await telemetry.logLoad('sd-1', 42, 150, 'disk');

      const events = await readEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: 'load',
        sdId: 'sd-1',
        entryCount: 42,
        durationMs: 150,
        source: 'disk',
      });
      expect(events[0]!.timestamp).toBeDefined();
    });

    it('should log a load_error event with error details', async () => {
      const error = new Error('Truncated record at offset 1234');
      await telemetry.logLoadError('sd-1', error);

      const events = await readEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: 'load_error',
        sdId: 'sd-1',
        errorMessage: 'Truncated record at offset 1234',
        errorName: 'Error',
      });
    });

    it('should log a reload event with before/after counts', async () => {
      await telemetry.logReload('sd-1', 42, 45, 200, 'activity_sync');

      const events = await readEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: 'reload',
        sdId: 'sd-1',
        entriesBefore: 42,
        entriesAfter: 45,
        durationMs: 200,
        trigger: 'activity_sync',
      });
    });

    it('should log an integrity_violation event', async () => {
      await telemetry.logIntegrityViolation('sd-1', 40, 42, 'entry count dropped');

      const events = await readEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: 'integrity_violation',
        sdId: 'sd-1',
        currentCount: 40,
        highWaterMark: 42,
        details: 'entry count dropped',
      });
    });

    it('should log an update event', async () => {
      await telemetry.logUpdate('sd-1', 'create', 43);

      const events = await readEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: 'update',
        sdId: 'sd-1',
        operation: 'create',
        entryCount: 43,
      });
    });

    it('should log a cache_miss event', async () => {
      await telemetry.logCacheMiss('sd-1', 37);

      const events = await readEvents();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        event: 'cache_miss',
        sdId: 'sd-1',
        logFileCount: 37,
      });
    });
  });

  describe('multiple events', () => {
    it('should append events to the same file', async () => {
      await telemetry.logLoad('sd-1', 42, 100, 'disk');
      await telemetry.logUpdate('sd-1', 'create', 43);
      await telemetry.logUpdate('sd-1', 'rename', 43);

      const events = await readEvents();
      expect(events).toHaveLength(3);
      expect(events[0]!.event).toBe('load');
      expect(events[1]!.event).toBe('update');
      expect(events[2]!.event).toBe('update');
    });

    it('should include monotonically increasing timestamps', async () => {
      await telemetry.logLoad('sd-1', 42, 100, 'disk');
      await telemetry.logUpdate('sd-1', 'create', 43);

      const events = await readEvents();
      expect(events[1]!.timestamp).toBeGreaterThanOrEqual(events[0]!.timestamp);
    });
  });

  describe('file rotation', () => {
    it('should rotate when file exceeds max size', async () => {
      // Create telemetry with very small max size to force rotation
      await telemetry.close();
      telemetry = new FolderTreeTelemetry(logPath, { maxFileSizeBytes: 200 });

      // Write enough events to exceed 200 bytes
      for (let i = 0; i < 10; i++) {
        await telemetry.logLoad('sd-1', i, 100, 'disk');
      }

      // Old file should exist as .1
      const rotatedPath = logPath + '.1';
      const rotatedExists = await fs
        .access(rotatedPath)
        .then(() => true)
        .catch(() => false);
      expect(rotatedExists).toBe(true);

      // Current file should have recent events
      const currentEvents = await readEvents();
      expect(currentEvents.length).toBeGreaterThan(0);
      expect(currentEvents.length).toBeLessThan(10);
    });
  });

  describe('directory creation', () => {
    it('should create parent directories if they do not exist', async () => {
      const deepPath = path.join(tmpDir, 'a', 'b', 'c', 'folder-tree.jsonl');
      await telemetry.close();
      telemetry = new FolderTreeTelemetry(deepPath);

      await telemetry.logLoad('sd-1', 42, 100, 'disk');

      const events = await fs.readFile(deepPath, 'utf-8');
      expect(events.trim().length).toBeGreaterThan(0);
    });
  });

  describe('error resilience', () => {
    it('should not throw if logging fails', async () => {
      await telemetry.close();
      // Point to a read-only location
      telemetry = new FolderTreeTelemetry('/dev/null/impossible/path.jsonl');

      // Should not throw
      await expect(telemetry.logLoad('sd-1', 42, 100, 'disk')).resolves.not.toThrow();
    });
  });
});

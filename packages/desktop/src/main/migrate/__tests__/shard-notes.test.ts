/**
 * Note Directory Sharding Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { shardNoteDirectories, verifyNoteSharding } from '../shard-notes';
import { createIdMapping } from '../id-mapping';
import { renameNoteDirectories } from '../rename-notes';
import { MigrationLog } from '../log';

describe('Note Directory Sharding', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shard-notes-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('shardNoteDirectories', () => {
    it('should shard flat note directories', async () => {
      // Create notes in flat structure with Base64 IDs
      const noteIds = ['abc123def456ghi789jklm', 'xyz789uvw456rst123opq'];

      for (const noteId of noteIds) {
        const notePath = path.join(testDir, 'notes', noteId);
        const logsPath = path.join(notePath, 'logs');
        await fs.mkdir(logsPath, { recursive: true });

        // Create a dummy file
        await fs.writeFile(path.join(logsPath, 'test.log'), 'test');
      }

      // Create ID mapping and rename to Base32
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      // Shard the notes
      const result = await shardNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesSharded).toBe(2);
      expect(result.notesFailed).toBe(0);

      // Verify sharding
      const verification = await verifyNoteSharding(testDir, idMap);
      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should preserve all files during sharding', async () => {
      // Create note with multiple files
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      const logsPath = path.join(notePath, 'logs');
      const snapshotsPath = path.join(notePath, 'snapshots');
      await fs.mkdir(logsPath, { recursive: true });
      await fs.mkdir(snapshotsPath, { recursive: true });

      await fs.writeFile(path.join(logsPath, 'log1.crdtlog'), 'log1');
      await fs.writeFile(path.join(logsPath, 'log2.crdtlog'), 'log2');
      await fs.writeFile(path.join(snapshotsPath, 'snap1.snapshot'), 'snap1');

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await shardNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      // Verify files exist in sharded location
      const newNoteId = idMap.notes[noteId]!.newId;
      const shardedPath = path.join(
        testDir,
        'notes',
        newNoteId.charAt(0),
        newNoteId.charAt(1),
        newNoteId
      );
      const shardedLogsPath = path.join(shardedPath, 'logs');
      const shardedSnapshotsPath = path.join(shardedPath, 'snapshots');

      const log1 = await fs.readFile(path.join(shardedLogsPath, 'log1.crdtlog'), 'utf8');
      const log2 = await fs.readFile(path.join(shardedLogsPath, 'log2.crdtlog'), 'utf8');
      const snap1 = await fs.readFile(path.join(shardedSnapshotsPath, 'snap1.snapshot'), 'utf8');

      expect(log1).toBe('log1');
      expect(log2).toBe('log2');
      expect(snap1).toBe('snap1');
    });

    it('should skip notes already in sharded structure', async () => {
      // Create note with Base64 ID first
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      await fs.mkdir(notePath, { recursive: true });

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      // Create ID mapping (will find the note)
      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename to Base32
      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      const newNoteId = idMap.notes[noteId]!.newId;

      // Manually move to sharded structure
      const flatPath = path.join(testDir, 'notes', newNoteId);
      const shardedPath = path.join(
        testDir,
        'notes',
        newNoteId.charAt(0),
        newNoteId.charAt(1),
        newNoteId
      );
      await fs.mkdir(path.dirname(shardedPath), { recursive: true });
      await fs.rename(flatPath, shardedPath);

      // Try to shard (should skip)
      const result = await shardNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesSharded).toBe(0);
      expect(result.notesAlreadySharded).toBe(1);
    });

    it('should not shard in dry-run mode', async () => {
      // Create note in flat structure
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      await fs.mkdir(notePath, { recursive: true });

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      // Dry-run mode
      const result = await shardNoteDirectories(testDir, idMap, log, {
        dryRun: true,
        verbose: false,
      });

      await log.close();

      expect(result.success).toBe(true);
      expect(result.notesSharded).toBe(1);

      // Verify note NOT actually sharded (still in flat structure)
      const newNoteId = idMap.notes[noteId]!.newId;
      const flatPath = path.join(testDir, 'notes', newNoteId);
      const flatExists = await fs
        .access(flatPath)
        .then(() => true)
        .catch(() => false);

      expect(flatExists).toBe(true);
    });

    it('should support resume by skipping completed sharding', async () => {
      // Create note
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      await fs.mkdir(notePath, { recursive: true });

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      // First run
      const result1 = await shardNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      expect(result1.success).toBe(true);
      expect(result1.notesSharded).toBe(1);

      // Second run (should skip)
      const result2 = await shardNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(result2.success).toBe(true);
      expect(result2.notesSharded).toBe(0);
    });
  });

  describe('verifyNoteSharding', () => {
    it('should pass if all notes are sharded', async () => {
      // Create note and shard it
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      await fs.mkdir(notePath, { recursive: true });

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await shardNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const verification = await verifyNoteSharding(testDir, idMap);

      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should fail if notes remain in flat structure', async () => {
      // Create note but don't shard it
      const noteId = 'abc123def456ghi789jklm';
      const notePath = path.join(testDir, 'notes', noteId);
      await fs.mkdir(notePath, { recursive: true });

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      // Don't shard, just verify
      const verification = await verifyNoteSharding(testDir, idMap);

      expect(verification.valid).toBe(false);
      expect(verification.errors.length).toBeGreaterThan(0);
    });
  });
});

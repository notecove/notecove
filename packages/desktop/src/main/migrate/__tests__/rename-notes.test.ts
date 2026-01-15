/**
 * Note Renaming Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { renameNoteDirectories, verifyNoteRenames } from '../rename-notes';
import { createIdMapping } from '../id-mapping';
import { MigrationLog } from '../log';
import type { IdMigrationMap } from '../types';

describe('Note Renaming', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-rename-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('renameNoteDirectories', () => {
    it('should rename Base64 notes to Base32', async () => {
      // Create test notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      const base64Id = 'abc123def456ghi789jklm';
      await fs.mkdir(path.join(notesPath, base64Id));

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename notes
      const results = await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(results.total).toBe(1);
      expect(results.renamed).toBe(1);
      expect(results.skipped).toBe(0);
      expect(results.failed).toBe(0);

      // Verify old directory is gone
      const oldExists = await fs
        .access(path.join(notesPath, base64Id))
        .then(() => true)
        .catch(() => false);
      expect(oldExists).toBe(false);

      // Verify new directory exists
      const noteMapping = idMap.notes[base64Id];
      expect(noteMapping).toBeDefined();
      const newId = noteMapping!.newId;
      const newExists = await fs
        .access(path.join(notesPath, newId))
        .then(() => true)
        .catch(() => false);
      expect(newExists).toBe(true);
    });

    it('should skip Base32 notes', async () => {
      // Create test notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      const base32Id = '0123456789abcdefghjkmnpqrs';
      await fs.mkdir(path.join(notesPath, base32Id));

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename notes (should be none)
      const results = await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(results.total).toBe(0);
      expect(results.renamed).toBe(0);
    });

    it('should work with sharded structure', async () => {
      // Create sharded note structure
      const notesPath = path.join(testDir, 'notes', 'a', 'b');
      await fs.mkdir(notesPath, { recursive: true });

      const base64Id = 'abc123def456ghi789jklm';
      await fs.mkdir(path.join(notesPath, base64Id));

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename notes
      const results = await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(results.renamed).toBe(1);

      // Verify old directory is gone in shard
      const oldExists = await fs
        .access(path.join(notesPath, base64Id))
        .then(() => true)
        .catch(() => false);
      expect(oldExists).toBe(false);

      // Verify new directory exists in same shard
      const newId = idMap.notes[base64Id]!.newId;
      const newExists = await fs
        .access(path.join(notesPath, newId))
        .then(() => true)
        .catch(() => false);
      expect(newExists).toBe(true);
    });

    it('should not rename in dry-run mode', async () => {
      // Create test notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      const base64Id = 'abc123def456ghi789jklm';
      await fs.mkdir(path.join(notesPath, base64Id));

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Rename notes in dry-run mode
      const results = await renameNoteDirectories(testDir, idMap, log, {
        dryRun: true,
        verbose: false,
      });

      await log.close();

      expect(results.total).toBe(1);
      expect(results.skipped).toBe(1);

      // Old directory should still exist
      const oldExists = await fs
        .access(path.join(notesPath, base64Id))
        .then(() => true)
        .catch(() => false);
      expect(oldExists).toBe(true);
    });

    it('should handle missing note directories', async () => {
      // Create empty notes directory
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      // Create a fake ID mapping with a note that doesn't exist
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const fakeIdMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          abc123def456ghi789jklm: {
            oldId: 'abc123def456ghi789jklm',
            newId: '0123456789abcdefghjkmnpqrs',
            alreadyBase32: false,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      // Try to rename (should fail gracefully)
      const results = await renameNoteDirectories(testDir, fakeIdMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(results.total).toBe(1);
      expect(results.failed).toBe(1);
      expect(results.results[0]!.error).toContain('not found');
    });

    it('should handle target directory already exists', async () => {
      // Create test notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      const base64Id = 'abc123def456ghi789jklm';
      await fs.mkdir(path.join(notesPath, base64Id));

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Create the target directory manually
      const newId = idMap.notes[base64Id]!.newId;
      await fs.mkdir(path.join(notesPath, newId));

      // Try to rename (should fail)
      const results = await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(results.total).toBe(1);
      expect(results.failed).toBe(1);
      expect(results.results[0]!.error).toContain('already exists');
    });

    it('should support resume by skipping completed renames', async () => {
      // Create test notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      const base64Id = 'abc123def456ghi789jklm';
      await fs.mkdir(path.join(notesPath, base64Id));

      // Create ID mapping
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // First run - should rename
      const results1 = await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      expect(results1.renamed).toBe(1);

      // Second run - should skip (already completed in log)
      const results2 = await renameNoteDirectories(testDir, idMap, log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(results2.total).toBe(1);
      expect(results2.skipped).toBe(1);
      expect(results2.results[0]!.reason).toBe('already completed');
    });
  });

  describe('verifyNoteRenames', () => {
    it('should pass if all notes renamed correctly', async () => {
      // Create and rename notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      const base64Id = 'abc123def456ghi789jklm';
      await fs.mkdir(path.join(notesPath, base64Id));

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

      // Verify
      const verification = await verifyNoteRenames(testDir, idMap);

      expect(verification.valid).toBe(true);
      expect(verification.errors).toHaveLength(0);
    });

    it('should fail if old directories still exist', async () => {
      // Create notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      const base64Id = 'abc123def456ghi789jklm';
      await fs.mkdir(path.join(notesPath, base64Id));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      // Don't actually rename - just verify
      const verification = await verifyNoteRenames(testDir, idMap);

      expect(verification.valid).toBe(false);
      expect(verification.errors.length).toBeGreaterThan(0);
      expect(verification.errors.some((e) => e.includes('still exists'))).toBe(true);
    });

    it('should fail if new directories do not exist', async () => {
      // Create empty ID map
      const log = new MigrationLog(testDir);
      await log.initialize(false);
      await log.close();

      const fakeIdMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          abc123def456ghi789jklm: {
            oldId: 'abc123def456ghi789jklm',
            newId: '0123456789abcdefghjkmnpqrs',
            alreadyBase32: false,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const verification = await verifyNoteRenames(testDir, fakeIdMap);

      expect(verification.valid).toBe(false);
      expect(verification.errors.some((e) => e.includes('not found'))).toBe(true);
    });
  });
});

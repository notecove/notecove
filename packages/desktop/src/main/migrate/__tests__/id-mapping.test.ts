/**
 * ID Mapping Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import {
  scanNotes,
  scanFolders,
  createIdMapping,
  loadIdMapping,
  getNewId,
  getOldId,
  hasMigrationMap,
  deleteMigrationMap,
} from '../id-mapping';
import { MigrationLog } from '../log';
import type { IdMigrationMap } from '../types';

describe('ID Mapping', () => {
  let testDir: string;

  beforeEach(async () => {
    // Create a temporary test directory
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'migrate-test-'));
  });

  afterEach(async () => {
    // Clean up test directory
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('scanNotes', () => {
    it('should scan flat note structure', async () => {
      // Create test notes directory with flat structure
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      // Create a Base64 ID note (22 chars)
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      // Create a Base32 ID note (26 chars)
      await fs.mkdir(path.join(notesPath, '0123456789abcdefghjkmnpqrs'));

      const results = await scanNotes(testDir);

      expect(results).toHaveLength(2);

      const base64Note = results.find((n) => n.noteId === 'abc123def456ghi789jklm');
      expect(base64Note).toBeDefined();
      expect(base64Note?.isBase64).toBe(true);
      expect(base64Note?.isBase32).toBe(false);

      const base32Note = results.find((n) => n.noteId === '0123456789abcdefghjkmnpqrs');
      expect(base32Note).toBeDefined();
      expect(base32Note?.isBase32).toBe(true);
      expect(base32Note?.isBase64).toBe(false);
    });

    it('should scan sharded note structure', async () => {
      // Create sharded structure: notes/a/b/noteId/
      const notesPath = path.join(testDir, 'notes', 'a', 'b');
      await fs.mkdir(notesPath, { recursive: true });

      await fs.mkdir(path.join(notesPath, '0123456789abcdefghjkmnpqrs'));

      const results = await scanNotes(testDir);

      expect(results).toHaveLength(1);
      expect(results[0]!.noteId).toBe('0123456789abcdefghjkmnpqrs');
      expect(results[0]!.isBase32).toBe(true);
    });

    it('should return empty array if notes directory does not exist', async () => {
      const results = await scanNotes(testDir);
      expect(results).toHaveLength(0);
    });

    it('should handle mixed flat and sharded structures', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });

      // Flat note
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      // Sharded note
      const shardPath = path.join(notesPath, 'x', 'y');
      await fs.mkdir(shardPath, { recursive: true });
      await fs.mkdir(path.join(shardPath, '0123456789abcdefghjkmnpqrs'));

      const results = await scanNotes(testDir);

      expect(results).toHaveLength(2);
    });
  });

  describe('scanFolders', () => {
    it('should return empty array for now (not yet implemented)', async () => {
      const results = await scanFolders(testDir);
      expect(results).toHaveLength(0);
    });
  });

  describe('createIdMapping', () => {
    it('should create ID mapping for notes', async () => {
      // Create test notes
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm')); // Base64
      await fs.mkdir(path.join(notesPath, '0123456789abcdefghjkmnpqrs')); // Base32

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(Object.keys(idMap.notes)).toHaveLength(2);

      // Base64 note should get a new ID
      const base64Mapping = idMap.notes['abc123def456ghi789jklm'];
      expect(base64Mapping).toBeDefined();
      expect(base64Mapping!.oldId).toBe('abc123def456ghi789jklm');
      expect(base64Mapping!.newId).not.toBe('abc123def456ghi789jklm');
      expect(base64Mapping!.alreadyBase32).toBe(false);

      // Base32 note should keep the same ID
      const base32Mapping = idMap.notes['0123456789abcdefghjkmnpqrs'];
      expect(base32Mapping).toBeDefined();
      expect(base32Mapping!.oldId).toBe('0123456789abcdefghjkmnpqrs');
      expect(base32Mapping!.newId).toBe('0123456789abcdefghjkmnpqrs');
      expect(base32Mapping!.alreadyBase32).toBe(true);
    });

    it('should save ID mapping to file', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const mapPath = path.join(testDir, '.migration-id-map.json');
      const mapExists = await fs
        .access(mapPath)
        .then(() => true)
        .catch(() => false);

      expect(mapExists).toBe(true);

      const savedMap = JSON.parse(await fs.readFile(mapPath, 'utf-8')) as IdMigrationMap;
      expect(savedMap.version).toBe(1);
      expect(savedMap.profileId).toBe('test-profile');
      expect(Object.keys(savedMap.notes)).toHaveLength(1);
    });

    it('should not save ID mapping in dry-run mode', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      await createIdMapping(testDir, 'test-profile', log, {
        dryRun: true,
        verbose: false,
      });

      await log.close();

      const mapPath = path.join(testDir, '.migration-id-map.json');
      const mapExists = await fs
        .access(mapPath)
        .then(() => true)
        .catch(() => false);

      expect(mapExists).toBe(false);
    });

    it('should reuse existing ID mapping if present', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      // Create first mapping
      const idMap1 = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      // Create second mapping (should reuse)
      const idMap2 = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      expect(idMap1.notes['abc123def456ghi789jklm']!.newId).toBe(
        idMap2.notes['abc123def456ghi789jklm']!.newId
      );
    });
  });

  describe('loadIdMapping', () => {
    it('should load existing ID mapping', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const loadedMap = await loadIdMapping(testDir);

      expect(loadedMap).not.toBeNull();
      expect(loadedMap?.version).toBe(1);
      expect(Object.keys(loadedMap?.notes ?? {})).toHaveLength(1);
    });

    it('should return null if mapping does not exist', async () => {
      const loadedMap = await loadIdMapping(testDir);
      expect(loadedMap).toBeNull();
    });
  });

  describe('getNewId', () => {
    it('should return new ID for mapped note', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const newId = getNewId(idMap, 'abc123def456ghi789jklm');
      expect(newId).toBe(idMap.notes['abc123def456ghi789jklm']!.newId);
    });

    it('should return same ID if not in map', async () => {
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const newId = getNewId(idMap, 'unknown-id-not-in-map');
      expect(newId).toBe('unknown-id-not-in-map');
    });
  });

  describe('getOldId', () => {
    it('should return old ID for new ID', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const newId = idMap.notes['abc123def456ghi789jklm']!.newId;
      const oldId = getOldId(idMap, newId);
      expect(oldId).toBe('abc123def456ghi789jklm');
    });

    it('should return same ID if not in reverse map', async () => {
      const log = new MigrationLog(testDir);
      await log.initialize(false);

      const idMap = await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const oldId = getOldId(idMap, 'unknown-new-id');
      expect(oldId).toBe('unknown-new-id');
    });
  });

  describe('hasMigrationMap', () => {
    it('should return true if map exists', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      const exists = await hasMigrationMap(testDir);
      expect(exists).toBe(true);
    });

    it('should return false if map does not exist', async () => {
      const exists = await hasMigrationMap(testDir);
      expect(exists).toBe(false);
    });
  });

  describe('deleteMigrationMap', () => {
    it('should delete the migration map', async () => {
      const notesPath = path.join(testDir, 'notes');
      await fs.mkdir(notesPath, { recursive: true });
      await fs.mkdir(path.join(notesPath, 'abc123def456ghi789jklm'));

      const log = new MigrationLog(testDir);
      await log.initialize(false);

      await createIdMapping(testDir, 'test-profile', log, {
        dryRun: false,
        verbose: false,
      });

      await log.close();

      let exists = await hasMigrationMap(testDir);
      expect(exists).toBe(true);

      await deleteMigrationMap(testDir);

      exists = await hasMigrationMap(testDir);
      expect(exists).toBe(false);
    });

    it('should not throw if map does not exist', async () => {
      await expect(deleteMigrationMap(testDir)).resolves.not.toThrow();
    });
  });
});

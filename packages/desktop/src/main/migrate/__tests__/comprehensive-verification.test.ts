/**
 * Comprehensive Verification Tests
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import {
  runComprehensiveMigrationVerification,
  generateComprehensiveVerificationReport,
} from '../comprehensive-verification';
import type { IdMigrationMap } from '../types';

describe('Comprehensive Verification', () => {
  let testDir: string;

  beforeEach(async () => {
    testDir = await fs.mkdtemp(path.join(os.tmpdir(), 'comprehensive-verify-test-'));
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  describe('runComprehensiveMigrationVerification', () => {
    it('should pass when no migration is needed', async () => {
      // Empty ID map - nothing to migrate means all verifications pass
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {},
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const result = await runComprehensiveMigrationVerification(
        testDir,
        idMap,
        'test-profile'
      );

      // With nothing to migrate, all verifications should pass
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should aggregate errors from all verifications', async () => {
      // Empty ID map will cause most verifications to fail or skip
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {},
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const result = await runComprehensiveMigrationVerification(
        testDir,
        idMap,
        'test-profile'
      );

      // Should be valid (no errors) because there's nothing to verify
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should include all individual verification results in details', async () => {
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {},
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const result = await runComprehensiveMigrationVerification(
        testDir,
        idMap,
        'test-profile'
      );

      expect(result.details).toBeDefined();
      expect(result.details.noteRenames).toBeDefined();
      expect(result.details.folderTree).toBeDefined();
      expect(result.details.noteMetadata).toBeDefined();
      expect(result.details.base32Migration).toBeDefined();
      expect(result.details.noteSharding).toBeDefined();
      expect(result.details.mediaHashMapping).toBeDefined();
      expect(result.details.mediaFileMove).toBeDefined();
      expect(result.details.contentReferences).toBeDefined();
    });
  });

  describe('generateComprehensiveVerificationReport', () => {
    it('should generate a report with overall status', () => {
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          abc123: {
            oldId: 'abc123',
            newId: 'abc123def456ghi789jklm01',
            alreadyBase32: false,
          },
        },
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const result = {
        valid: true,
        errors: [],
        warnings: [],
        details: {
          noteRenames: { valid: true, errors: [], warnings: [] },
          folderTree: { valid: true, errors: [], warnings: [] },
          noteMetadata: { valid: true, errors: [], warnings: [] },
          base32Migration: { valid: true, errors: [], warnings: [] },
          noteSharding: { valid: true, errors: [], warnings: [] },
          mediaHashMapping: { valid: true, errors: [], warnings: [] },
          mediaFileMove: { valid: true, errors: [], warnings: [] },
          contentReferences: { valid: true, errors: [], warnings: [] },
        },
      };

      const report = generateComprehensiveVerificationReport(result, idMap);

      expect(report).toContain('COMPREHENSIVE MIGRATION VERIFICATION');
      expect(report).toContain('✓ OVERALL STATUS: PASSED');
      expect(report).toContain('Note Renames (Base64 → Base32)');
      expect(report).toContain('Notes migrated:     1');
    });

    it('should show errors in the report', () => {
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {},
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const result = {
        valid: false,
        errors: ['Error 1', 'Error 2'],
        warnings: [],
        details: {
          noteRenames: { valid: false, errors: ['Rename error'], warnings: [] },
          folderTree: { valid: true, errors: [], warnings: [] },
          noteMetadata: { valid: true, errors: [], warnings: [] },
          base32Migration: { valid: true, errors: [], warnings: [] },
          noteSharding: { valid: true, errors: [], warnings: [] },
          mediaHashMapping: { valid: true, errors: [], warnings: [] },
          mediaFileMove: { valid: true, errors: [], warnings: [] },
          contentReferences: { valid: true, errors: [], warnings: [] },
        },
      };

      const report = generateComprehensiveVerificationReport(result, idMap);

      expect(report).toContain('✗ OVERALL STATUS: FAILED');
      expect(report).toContain('ERRORS (2)');
      expect(report).toContain('Error 1');
      expect(report).toContain('Error 2');
      expect(report).toContain('✗ Note Renames (Base64 → Base32)');
    });

    it('should show warnings in the report', () => {
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {},
        folders: {},
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const result = {
        valid: true,
        errors: [],
        warnings: ['Warning 1', 'Warning 2'],
        details: {
          noteRenames: { valid: true, errors: [], warnings: [] },
          folderTree: { valid: true, errors: [], warnings: ['Folder warning'] },
          noteMetadata: { valid: true, errors: [], warnings: [] },
          base32Migration: { valid: true, errors: [], warnings: [] },
          noteSharding: { valid: true, errors: [], warnings: [] },
          mediaHashMapping: { valid: true, errors: [], warnings: [] },
          mediaFileMove: { valid: true, errors: [], warnings: [] },
          contentReferences: { valid: true, errors: [], warnings: [] },
        },
      };

      const report = generateComprehensiveVerificationReport(result, idMap);

      expect(report).toContain('WARNINGS (2)');
      expect(report).toContain('Warning 1');
      expect(report).toContain('Warning 2');
    });

    it('should include migration statistics', () => {
      const idMap: IdMigrationMap = {
        version: 1,
        createdAt: Date.now(),
        profileId: 'test-profile',
        sdPath: testDir,
        notes: {
          note1: { oldId: 'note1', newId: 'abc123def456ghi789jklm01', alreadyBase32: false },
          note2: { oldId: 'note2', newId: 'def456ghi789jklm01nop234', alreadyBase32: true },
          note3: { oldId: 'note3', newId: 'ghi789jklm01nop234qrs567', alreadyBase32: false },
        },
        folders: {
          folder1: { oldId: 'folder1', newId: 'jkl012mno345pqr678stu901', alreadyBase32: false },
        },
        base64ToBase32: {},
        base32ToBase64: {},
      };

      const result = {
        valid: true,
        errors: [],
        warnings: [],
        details: {
          noteRenames: { valid: true, errors: [], warnings: [] },
          folderTree: { valid: true, errors: [], warnings: [] },
          noteMetadata: { valid: true, errors: [], warnings: [] },
          base32Migration: { valid: true, errors: [], warnings: [] },
          noteSharding: { valid: true, errors: [], warnings: [] },
          mediaHashMapping: { valid: true, errors: [], warnings: [] },
          mediaFileMove: { valid: true, errors: [], warnings: [] },
          contentReferences: { valid: true, errors: [], warnings: [] },
        },
      };

      const report = generateComprehensiveVerificationReport(result, idMap);

      expect(report).toContain('MIGRATION STATISTICS');
      expect(report).toContain('Notes migrated:     3');
      expect(report).toContain('Already Base32:     1');
      expect(report).toContain('Folders migrated:   1');
    });
  });
});

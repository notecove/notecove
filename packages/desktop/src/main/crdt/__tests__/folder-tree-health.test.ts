/**
 * Tests for FolderTreeHealthChecker
 *
 * Verifies detection of CRDT ↔ SQL inconsistencies and repair logic.
 */

import { FolderTreeDoc } from '@shared/crdt';
import { FolderTreeHealthChecker, type FolderHealthReport } from '../folder-tree-health';

describe('FolderTreeHealthChecker', () => {
  function createFolderTree(sdId: string): FolderTreeDoc {
    return new FolderTreeDoc(sdId);
  }

  function makeSqlFolders(
    entries: Array<{
      id: string;
      name: string;
      parentId: string | null;
      sdId: string;
      order: number;
      deleted: boolean;
    }>
  ) {
    return entries;
  }

  describe('checkHealth', () => {
    it('should report healthy when CRDT and SQL match', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'Folder 1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      const sqlFolders = makeSqlFolders([
        { id: 'f1', name: 'Folder 1', parentId: null, sdId, order: 0, deleted: false },
      ]);

      const checker = new FolderTreeHealthChecker();
      const report = checker.checkHealth(folderTree, sqlFolders, sdId);

      expect(report.healthy).toBe(true);
      expect(report.missingFromSql).toHaveLength(0);
      expect(report.missingFromCrdt).toHaveLength(0);
      expect(report.nameMismatches).toHaveLength(0);
      expect(report.parentMismatches).toHaveLength(0);

      folderTree.destroy();
    });

    it('should detect folders in CRDT but missing from SQL', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'Folder 1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: 'f2',
        name: 'Folder 2',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      });

      // SQL only has f1
      const sqlFolders = makeSqlFolders([
        { id: 'f1', name: 'Folder 1', parentId: null, sdId, order: 0, deleted: false },
      ]);

      const checker = new FolderTreeHealthChecker();
      const report = checker.checkHealth(folderTree, sqlFolders, sdId);

      expect(report.healthy).toBe(false);
      expect(report.missingFromSql).toHaveLength(1);
      expect(report.missingFromSql[0]!.id).toBe('f2');

      folderTree.destroy();
    });

    it('should detect folders in SQL but missing from CRDT', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'Folder 1',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      // SQL has f1 and f2
      const sqlFolders = makeSqlFolders([
        { id: 'f1', name: 'Folder 1', parentId: null, sdId, order: 0, deleted: false },
        { id: 'f2', name: 'Orphan', parentId: null, sdId, order: 1, deleted: false },
      ]);

      const checker = new FolderTreeHealthChecker();
      const report = checker.checkHealth(folderTree, sqlFolders, sdId);

      expect(report.healthy).toBe(false);
      expect(report.missingFromCrdt).toHaveLength(1);
      expect(report.missingFromCrdt[0]!.id).toBe('f2');

      folderTree.destroy();
    });

    it('should detect name mismatches between CRDT and SQL', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'CRDT Name',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      const sqlFolders = makeSqlFolders([
        { id: 'f1', name: 'SQL Name', parentId: null, sdId, order: 0, deleted: false },
      ]);

      const checker = new FolderTreeHealthChecker();
      const report = checker.checkHealth(folderTree, sqlFolders, sdId);

      expect(report.healthy).toBe(false);
      expect(report.nameMismatches).toHaveLength(1);
      expect(report.nameMismatches[0]).toEqual({
        folderId: 'f1',
        crdtName: 'CRDT Name',
        sqlName: 'SQL Name',
      });

      folderTree.destroy();
    });

    it('should detect parent mismatches between CRDT and SQL', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'Parent',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: 'f2',
        name: 'Child',
        parentId: 'f1',
        sdId,
        order: 0,
        deleted: false,
      });

      const sqlFolders = makeSqlFolders([
        { id: 'f1', name: 'Parent', parentId: null, sdId, order: 0, deleted: false },
        { id: 'f2', name: 'Child', parentId: null, sdId, order: 0, deleted: false }, // wrong parent
      ]);

      const checker = new FolderTreeHealthChecker();
      const report = checker.checkHealth(folderTree, sqlFolders, sdId);

      expect(report.healthy).toBe(false);
      expect(report.parentMismatches).toHaveLength(1);

      folderTree.destroy();
    });

    it('should skip deleted folders in CRDT when comparing', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'Active',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });
      folderTree.createFolder({
        id: 'f2',
        name: 'Deleted',
        parentId: null,
        sdId,
        order: 1,
        deleted: false,
      });
      folderTree.deleteFolder('f2');

      // SQL only has active folder
      const sqlFolders = makeSqlFolders([
        { id: 'f1', name: 'Active', parentId: null, sdId, order: 0, deleted: false },
      ]);

      const checker = new FolderTreeHealthChecker();
      const report = checker.checkHealth(folderTree, sqlFolders, sdId);

      // f2 is deleted in CRDT, so it shouldn't count as missing from SQL
      expect(report.healthy).toBe(true);

      folderTree.destroy();
    });
  });

  describe('generateRepairActions', () => {
    it('should generate upsert actions for folders missing from SQL', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'Missing',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      const report: FolderHealthReport = {
        sdId,
        healthy: false,
        crdtCount: 1,
        sqlCount: 0,
        missingFromSql: [
          { id: 'f1', name: 'Missing', parentId: null, sdId, order: 0, deleted: false },
        ],
        missingFromCrdt: [],
        nameMismatches: [],
        parentMismatches: [],
        deletedMismatches: [],
      };

      const checker = new FolderTreeHealthChecker();
      const actions = checker.generateRepairActions(report, folderTree);

      expect(actions).toHaveLength(1);
      expect(actions[0]).toEqual({
        type: 'upsert_sql',
        folder: expect.objectContaining({ id: 'f1', name: 'Missing' }),
      });

      folderTree.destroy();
    });

    it('should generate upsert actions for name/parent mismatches (CRDT wins)', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);
      folderTree.createFolder({
        id: 'f1',
        name: 'CRDT Name',
        parentId: null,
        sdId,
        order: 0,
        deleted: false,
      });

      const report: FolderHealthReport = {
        sdId,
        healthy: false,
        crdtCount: 1,
        sqlCount: 1,
        missingFromSql: [],
        missingFromCrdt: [],
        nameMismatches: [{ folderId: 'f1', crdtName: 'CRDT Name', sqlName: 'SQL Name' }],
        parentMismatches: [],
        deletedMismatches: [],
      };

      const checker = new FolderTreeHealthChecker();
      const actions = checker.generateRepairActions(report, folderTree);

      expect(actions).toHaveLength(1);
      expect(actions[0]!.type).toBe('upsert_sql');

      folderTree.destroy();
    });

    it('should generate delete actions for SQL-only folders', () => {
      const sdId = 'sd-1';
      const folderTree = createFolderTree(sdId);

      const report: FolderHealthReport = {
        sdId,
        healthy: false,
        crdtCount: 0,
        sqlCount: 1,
        missingFromSql: [],
        missingFromCrdt: [{ id: 'orphan', name: 'Orphan' }],
        nameMismatches: [],
        parentMismatches: [],
        deletedMismatches: [],
      };

      const checker = new FolderTreeHealthChecker();
      const actions = checker.generateRepairActions(report, folderTree);

      expect(actions).toHaveLength(1);
      expect(actions[0]).toEqual({
        type: 'delete_sql',
        folderId: 'orphan',
      });

      folderTree.destroy();
    });
  });
});

/**
 * Folder Tree Health Checker
 *
 * Compares CRDT folder tree state against SQL cache to detect
 * inconsistencies and generate repair actions.
 * CRDT is always the source of truth — repairs update SQL to match CRDT.
 */

import type { FolderTreeDoc } from '@shared/crdt';

export interface FolderHealthReport {
  sdId: string;
  healthy: boolean;
  crdtCount: number;
  sqlCount: number;
  missingFromSql: Array<{
    id: string;
    name: string;
    parentId: string | null;
    sdId: string;
    order: number;
    deleted: boolean;
  }>;
  missingFromCrdt: Array<{ id: string; name: string }>;
  nameMismatches: Array<{
    folderId: string;
    crdtName: string;
    sqlName: string;
  }>;
  parentMismatches: Array<{
    folderId: string;
    crdtParentId: string | null;
    sqlParentId: string | null;
  }>;
  deletedMismatches: Array<{
    folderId: string;
    crdtDeleted: boolean;
    sqlDeleted: boolean;
  }>;
}

export type RepairAction =
  | {
      type: 'upsert_sql';
      folder: {
        id: string;
        name: string;
        parentId: string | null;
        sdId: string;
        order: number;
        deleted: boolean;
      };
    }
  | {
      type: 'delete_sql';
      folderId: string;
    };

export class FolderTreeHealthChecker {
  /**
   * Compare CRDT folder tree against SQL folders to detect inconsistencies.
   * Only considers non-deleted CRDT folders for the comparison.
   */
  checkHealth(
    folderTree: FolderTreeDoc,
    sqlFolders: Array<{
      id: string;
      name: string;
      parentId: string | null;
      sdId: string;
      order: number;
      deleted: boolean;
    }>,
    sdId: string
  ): FolderHealthReport {
    const crdtFolders = folderTree.getAllFolders().filter((f) => !f.deleted);
    const crdtMap = new Map(crdtFolders.map((f) => [f.id, f]));
    const sqlMap = new Map(sqlFolders.map((f) => [f.id, f]));

    const missingFromSql: FolderHealthReport['missingFromSql'] = [];
    const missingFromCrdt: FolderHealthReport['missingFromCrdt'] = [];
    const nameMismatches: FolderHealthReport['nameMismatches'] = [];
    const parentMismatches: FolderHealthReport['parentMismatches'] = [];
    const deletedMismatches: FolderHealthReport['deletedMismatches'] = [];

    // Check each non-deleted CRDT folder against SQL
    for (const [id, crdtFolder] of crdtMap) {
      const sqlFolder = sqlMap.get(id);
      if (!sqlFolder) {
        missingFromSql.push(crdtFolder);
        continue;
      }
      if (crdtFolder.name !== sqlFolder.name) {
        nameMismatches.push({
          folderId: id,
          crdtName: crdtFolder.name,
          sqlName: sqlFolder.name,
        });
      }
      if (crdtFolder.parentId !== sqlFolder.parentId) {
        parentMismatches.push({
          folderId: id,
          crdtParentId: crdtFolder.parentId,
          sqlParentId: sqlFolder.parentId,
        });
      }
      if (crdtFolder.deleted !== sqlFolder.deleted) {
        deletedMismatches.push({
          folderId: id,
          crdtDeleted: crdtFolder.deleted,
          sqlDeleted: sqlFolder.deleted,
        });
      }
    }

    // Check for SQL folders not in CRDT
    for (const [id, sqlFolder] of sqlMap) {
      if (!crdtMap.has(id)) {
        missingFromCrdt.push({ id, name: sqlFolder.name });
      }
    }

    const healthy =
      missingFromSql.length === 0 &&
      missingFromCrdt.length === 0 &&
      nameMismatches.length === 0 &&
      parentMismatches.length === 0 &&
      deletedMismatches.length === 0;

    return {
      sdId,
      healthy,
      crdtCount: crdtFolders.length,
      sqlCount: sqlFolders.length,
      missingFromSql,
      missingFromCrdt,
      nameMismatches,
      parentMismatches,
      deletedMismatches,
    };
  }

  /**
   * Generate repair actions from a health report.
   * CRDT is source of truth — all repairs update SQL to match CRDT.
   */
  generateRepairActions(report: FolderHealthReport, folderTree: FolderTreeDoc): RepairAction[] {
    const actions: RepairAction[] = [];

    // Folders in CRDT but missing from SQL → upsert into SQL
    for (const folder of report.missingFromSql) {
      actions.push({ type: 'upsert_sql', folder });
    }

    // Name or parent mismatches → upsert SQL with CRDT data
    const mismatchIds = new Set<string>();
    for (const m of report.nameMismatches) {
      mismatchIds.add(m.folderId);
    }
    for (const m of report.parentMismatches) {
      mismatchIds.add(m.folderId);
    }
    for (const m of report.deletedMismatches) {
      mismatchIds.add(m.folderId);
    }

    for (const folderId of mismatchIds) {
      const folder = folderTree.getFolder(folderId);
      if (folder) {
        actions.push({ type: 'upsert_sql', folder });
      }
    }

    // Folders in SQL but not in CRDT → delete from SQL
    for (const entry of report.missingFromCrdt) {
      actions.push({ type: 'delete_sql', folderId: entry.id });
    }

    return actions;
  }
}

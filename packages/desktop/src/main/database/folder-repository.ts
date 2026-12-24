/**
 * Folder Repository
 * Handles all folder cache operations
 */

import type { DatabaseAdapter, FolderCache, EntityId } from '@notecove/shared';

export class FolderRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async upsertFolder(folder: FolderCache): Promise<void> {
    await this.adapter.exec(
      `INSERT INTO folders (id, name, parent_id, sd_id, "order", deleted)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         parent_id = excluded.parent_id,
         sd_id = excluded.sd_id,
         "order" = excluded."order",
         deleted = excluded.deleted`,
      [folder.id, folder.name, folder.parentId, folder.sdId, folder.order, folder.deleted ? 1 : 0]
    );
  }

  async getFolder(folderId: EntityId): Promise<FolderCache | null> {
    const row = await this.adapter.get<{
      id: string;
      name: string;
      parent_id: string | null;
      sd_id: string;
      order: number;
      deleted: number;
    }>('SELECT * FROM folders WHERE id = ?', [folderId]);

    return row ? this.mapFolderRow(row) : null;
  }

  async getFoldersBySd(sdId: string): Promise<FolderCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      parent_id: string | null;
      sd_id: string;
      order: number;
      deleted: number;
    }>('SELECT * FROM folders WHERE sd_id = ? AND deleted = 0 ORDER BY "order"', [sdId]);

    return rows.map((row) => this.mapFolderRow(row));
  }

  async getRootFolders(sdId: string): Promise<FolderCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      parent_id: string | null;
      sd_id: string;
      order: number;
      deleted: number;
    }>(
      'SELECT * FROM folders WHERE sd_id = ? AND parent_id IS NULL AND deleted = 0 ORDER BY "order"',
      [sdId]
    );

    return rows.map((row) => this.mapFolderRow(row));
  }

  async getChildFolders(parentId: EntityId): Promise<FolderCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      parent_id: string | null;
      sd_id: string;
      order: number;
      deleted: number;
    }>('SELECT * FROM folders WHERE parent_id = ? AND deleted = 0 ORDER BY "order"', [parentId]);

    return rows.map((row) => this.mapFolderRow(row));
  }

  async getVisibleFoldersBySd(sdId: string): Promise<FolderCache[]> {
    // Recursive CTE: start from non-deleted root folders, then walk down to non-deleted children.
    // This excludes orphaned folders (children of deleted parents) without fetching all rows.
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      parent_id: string | null;
      sd_id: string;
      order: number;
      deleted: number;
    }>(
      `WITH RECURSIVE visible AS (
        SELECT id, name, parent_id, sd_id, "order", deleted
        FROM folders
        WHERE sd_id = ? AND parent_id IS NULL AND deleted = 0
        UNION ALL
        SELECT f.id, f.name, f.parent_id, f.sd_id, f."order", f.deleted
        FROM folders f
        INNER JOIN visible v ON f.parent_id = v.id
        WHERE f.deleted = 0
      )
      SELECT * FROM visible ORDER BY "order", name COLLATE NOCASE`,
      [sdId]
    );

    return rows.map((row) => this.mapFolderRow(row));
  }

  async getDescendants(folderId: EntityId): Promise<FolderCache[]> {
    // Recursive CTE: start from non-deleted direct children, then walk down.
    // Does not include the folder itself.
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      parent_id: string | null;
      sd_id: string;
      order: number;
      deleted: number;
    }>(
      `WITH RECURSIVE descendants AS (
        SELECT id, name, parent_id, sd_id, "order", deleted
        FROM folders
        WHERE parent_id = ? AND deleted = 0
        UNION ALL
        SELECT f.id, f.name, f.parent_id, f.sd_id, f."order", f.deleted
        FROM folders f
        INNER JOIN descendants d ON f.parent_id = d.id
        WHERE f.deleted = 0
      )
      SELECT * FROM descendants`,
      [folderId]
    );

    return rows.map((row) => this.mapFolderRow(row));
  }

  async deleteFolder(folderId: EntityId): Promise<void> {
    await this.adapter.exec('DELETE FROM folders WHERE id = ?', [folderId]);
  }

  private mapFolderRow(row: {
    id: string;
    name: string;
    parent_id: string | null;
    sd_id: string;
    order: number;
    deleted: number;
  }): FolderCache {
    return {
      id: row.id,
      name: row.name,
      parentId: row.parent_id,
      sdId: row.sd_id,
      order: row.order,
      deleted: row.deleted === 1,
    };
  }
}

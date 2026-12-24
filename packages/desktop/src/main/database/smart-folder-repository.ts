/**
 * Smart Folder Repository
 *
 * SQLite cache operations for smart folders.
 * The CRDT (SmartFolderDoc) is the source of truth;
 * this repository maintains a SQLite mirror for fast queries.
 *
 * @see plans/virtual-folders/plan-final.md Phase 3.1
 */

import type { DatabaseAdapter } from '@notecove/shared';

/** Row shape for the smart_folders SQLite cache table */
export interface SmartFolderCache {
  id: string;
  sdId: string;
  name: string;
  icon: string;
  filterJson: string;
  sortJson: string;
  created: number;
  modified: number;
  deleted: boolean;
  order: number;
}

/** Row shape for the smart_folder_item_positions table */
interface ItemPositionCache {
  smartFolderId: string;
  itemId: string;
  itemType: string;
  position: string;
}

/** Data from SmartFolderDoc CRDT for syncing to cache */
interface SmartFolderCRDTData {
  id: string;
  sdId: string;
  name: string;
  icon: string;
  filter: Record<string, unknown>;
  sort: Record<string, unknown>;
  created: number;
  modified: number;
  deleted: boolean;
  order: number;
}

/** Raw row from SQLite for smart_folders */
interface SmartFolderRow {
  id: string;
  sd_id: string;
  name: string;
  icon: string;
  filter_json: string;
  sort_json: string;
  created: number;
  modified: number;
  deleted: number;
  sort_order: number;
}

/** Raw row from SQLite for smart_folder_item_positions */
interface ItemPositionRow {
  smart_folder_id: string;
  item_id: string;
  item_type: string;
  position: string;
}

export class SmartFolderRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async upsertSmartFolder(sf: SmartFolderCache): Promise<void> {
    await this.adapter.exec(
      `INSERT OR REPLACE INTO smart_folders (id, sd_id, name, icon, filter_json, sort_json, created, modified, deleted, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        sf.id,
        sf.sdId,
        sf.name,
        sf.icon,
        sf.filterJson,
        sf.sortJson,
        sf.created,
        sf.modified,
        sf.deleted ? 1 : 0,
        sf.order,
      ]
    );
  }

  async getSmartFolder(id: string): Promise<SmartFolderCache | null> {
    const row = await this.adapter.get<SmartFolderRow>(
      `SELECT * FROM smart_folders WHERE id = ? AND deleted = 0`,
      [id]
    );
    return row ? this.mapRow(row) : null;
  }

  async getSmartFoldersBySd(sdId: string): Promise<SmartFolderCache[]> {
    const rows = await this.adapter.all<SmartFolderRow>(
      `SELECT * FROM smart_folders WHERE sd_id = ? AND deleted = 0 ORDER BY sort_order ASC, name COLLATE NOCASE`,
      [sdId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async getAllSmartFolders(): Promise<SmartFolderCache[]> {
    const rows = await this.adapter.all<SmartFolderRow>(
      `SELECT * FROM smart_folders WHERE deleted = 0 ORDER BY sort_order ASC, name COLLATE NOCASE`
    );
    return rows.map((r) => this.mapRow(r));
  }

  async deleteSmartFolder(id: string): Promise<void> {
    await this.adapter.exec(`DELETE FROM smart_folders WHERE id = ?`, [id]);
  }

  async upsertItemPosition(
    smartFolderId: string,
    itemId: string,
    itemType: string,
    position: string
  ): Promise<void> {
    await this.adapter.exec(
      `INSERT OR REPLACE INTO smart_folder_item_positions (smart_folder_id, item_id, item_type, position)
       VALUES (?, ?, ?, ?)`,
      [smartFolderId, itemId, itemType, position]
    );
  }

  async deleteItemPosition(smartFolderId: string, itemId: string): Promise<void> {
    await this.adapter.exec(
      `DELETE FROM smart_folder_item_positions WHERE smart_folder_id = ? AND item_id = ?`,
      [smartFolderId, itemId]
    );
  }

  async deleteAllItemPositions(smartFolderId: string): Promise<void> {
    await this.adapter.exec(`DELETE FROM smart_folder_item_positions WHERE smart_folder_id = ?`, [
      smartFolderId,
    ]);
  }

  async getItemPositions(smartFolderId: string): Promise<ItemPositionCache[]> {
    const rows = await this.adapter.all<ItemPositionRow>(
      `SELECT * FROM smart_folder_item_positions WHERE smart_folder_id = ?`,
      [smartFolderId]
    );
    return rows.map((r) => ({
      smartFolderId: r.smart_folder_id,
      itemId: r.item_id,
      itemType: r.item_type,
      position: r.position,
    }));
  }

  /**
   * Execute a pre-built query and return result rows.
   * The query should be built by buildSmartFolderQuery() from @notecove/shared.
   */
  async executeQuery(sql: string, params: (string | number)[]): Promise<Record<string, unknown>[]> {
    return this.adapter.all<Record<string, unknown>>(sql, params);
  }

  /**
   * Execute a pre-built query wrapped in COUNT(*) to get result count.
   */
  async getQueryCount(sql: string, params: (string | number)[]): Promise<number> {
    const countSql = `SELECT COUNT(*) as count FROM (${sql})`;
    const row = await this.adapter.get<{ count: number }>(countSql, params);
    return row?.count ?? 0;
  }

  /**
   * Check whether a specific item ID appears in the pre-built query results.
   * More efficient than fetchng all results — uses `SELECT 1 ... WHERE id = ? LIMIT 1`.
   */
  async isItemInResults(
    sql: string,
    params: (string | number)[],
    itemId: string
  ): Promise<boolean> {
    const checkSql = `SELECT 1 FROM (${sql}) WHERE id = ? LIMIT 1`;
    const row = await this.adapter.get<{ 1: number }>(checkSql, [...params, itemId]);
    return row != null;
  }

  /**
   * Sync a smart folder from CRDT data into the SQLite cache.
   */
  async reorderSmartFolders(folderIds: string[]): Promise<void> {
    await this.adapter.beginTransaction();
    try {
      for (let i = 0; i < folderIds.length; i++) {
        await this.adapter.exec('UPDATE smart_folders SET sort_order = ? WHERE id = ?', [
          i,
          folderIds[i],
        ]);
      }
      await this.adapter.commit();
    } catch (error) {
      await this.adapter.rollback();
      throw error;
    }
  }

  async syncFromCRDT(sf: SmartFolderCRDTData): Promise<void> {
    await this.upsertSmartFolder({
      id: sf.id,
      sdId: sf.sdId,
      name: sf.name,
      icon: sf.icon,
      filterJson: JSON.stringify(sf.filter),
      sortJson: JSON.stringify(sf.sort),
      created: sf.created,
      modified: sf.modified,
      deleted: sf.deleted,
      order: sf.order,
    });
  }

  private mapRow(row: SmartFolderRow): SmartFolderCache {
    return {
      id: row.id,
      sdId: row.sd_id,
      name: row.name,
      icon: row.icon,
      filterJson: row.filter_json,
      sortJson: row.sort_json,
      created: row.created,
      modified: row.modified,
      deleted: row.deleted !== 0,
      order: row.sort_order,
    };
  }
}

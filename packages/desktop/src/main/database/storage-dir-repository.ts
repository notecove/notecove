/**
 * Storage Directory Repository
 * Handles all storage directory operations
 */

import * as fs from 'fs/promises';
import * as path from 'path';
import type { DatabaseAdapter, StorageDirCache } from '@notecove/shared';

export class StorageDirRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async createStorageDir(id: string, name: string, sdPath: string): Promise<StorageDirCache> {
    const created = Date.now();

    // Check if this is the first SD - if so, make it active
    const existing = await this.getAllStorageDirs();
    const isActive = existing.length === 0;

    // Create the directory and required subdirectories on disk
    await fs.mkdir(sdPath, { recursive: true });
    await fs.mkdir(path.join(sdPath, 'notes'), { recursive: true });

    // Note: SD_ID file is already created/migrated by handleCreateStorageDir
    // using migrateAndGetSdId(). We use the same id for both columns.
    await this.adapter.exec(
      'INSERT INTO storage_dirs (id, name, path, uuid, created, is_active) VALUES (?, ?, ?, ?, ?, ?)',
      [id, name, sdPath, id, created, isActive ? 1 : 0]
    );

    return { id, name, path: sdPath, uuid: id, created, isActive };
  }

  async getStorageDir(id: string): Promise<StorageDirCache | null> {
    const row = await this.adapter.get<{
      id: string;
      name: string;
      path: string;
      uuid: string | null;
      created: number;
      is_active: number;
      encrypted?: number;
      key_id?: string | null;
    }>('SELECT * FROM storage_dirs WHERE id = ?', [id]);

    return row ? this.mapStorageDirRow(row) : null;
  }

  async getStorageDirByUuid(uuid: string): Promise<StorageDirCache | null> {
    const row = await this.adapter.get<{
      id: string;
      name: string;
      path: string;
      uuid: string | null;
      created: number;
      is_active: number;
      encrypted?: number;
      key_id?: string | null;
    }>('SELECT * FROM storage_dirs WHERE uuid = ?', [uuid]);

    return row ? this.mapStorageDirRow(row) : null;
  }

  async getAllStorageDirs(): Promise<StorageDirCache[]> {
    const rows = await this.adapter.all<{
      id: string;
      name: string;
      path: string;
      uuid: string | null;
      created: number;
      is_active: number;
      encrypted?: number;
      key_id?: string | null;
    }>('SELECT * FROM storage_dirs ORDER BY created ASC');

    return rows.map((row) => this.mapStorageDirRow(row));
  }

  async getActiveStorageDir(): Promise<StorageDirCache | null> {
    const row = await this.adapter.get<{
      id: string;
      name: string;
      path: string;
      uuid: string | null;
      created: number;
      is_active: number;
      encrypted?: number;
      key_id?: string | null;
    }>('SELECT * FROM storage_dirs WHERE is_active = 1 LIMIT 1');

    return row ? this.mapStorageDirRow(row) : null;
  }

  async setActiveStorageDir(id: string): Promise<void> {
    // First, deactivate all SDs
    await this.adapter.exec('UPDATE storage_dirs SET is_active = 0');

    // Then activate the specified SD
    await this.adapter.exec('UPDATE storage_dirs SET is_active = 1 WHERE id = ?', [id]);
  }

  async setStorageDirEncryption(
    id: string,
    encrypted: boolean,
    keyId: string | null
  ): Promise<void> {
    await this.adapter.exec('UPDATE storage_dirs SET encrypted = ?, key_id = ? WHERE id = ?', [
      encrypted ? 1 : 0,
      keyId,
      id,
    ]);
  }

  async deleteStorageDir(id: string): Promise<void> {
    // Delete sync state tables
    await this.adapter.exec('DELETE FROM note_sync_state WHERE sd_id = ?', [id]);
    await this.adapter.exec('DELETE FROM task_sync_state WHERE sd_id = ?', [id]);
    await this.adapter.exec('DELETE FROM folder_sync_state WHERE sd_id = ?', [id]);
    await this.adapter.exec('DELETE FROM smart_folder_sync_state WHERE sd_id = ?', [id]);
    await this.adapter.exec('DELETE FROM projects_sync_state WHERE sd_id = ?', [id]);
    await this.adapter.exec('DELETE FROM activity_log_state WHERE sd_id = ?', [id]);
    await this.adapter.exec('DELETE FROM sequence_state WHERE sd_id = ?', [id]);
    await this.adapter.exec('DELETE FROM profile_presence_cache WHERE sd_id = ?', [id]);

    // Delete smart folder item positions (no CASCADE from smart_folders)
    await this.adapter.exec(
      'DELETE FROM smart_folder_item_positions WHERE smart_folder_id IN (SELECT id FROM smart_folders WHERE sd_id = ?)',
      [id]
    );

    // Delete smart folders
    await this.adapter.exec('DELETE FROM smart_folders WHERE sd_id = ?', [id]);

    // Delete notes BEFORE projects: tasks.note_id has CASCADE but tasks.project_id does NOT.
    // Deleting notes cascades to tasks, which must happen before projects can be deleted.
    await this.adapter.exec('DELETE FROM notes WHERE sd_id = ?', [id]);

    // Delete projects (cascades to project_states, project_types, kanban_boards, etc.)
    // Safe now because tasks were already cascade-deleted via notes above.
    await this.adapter.exec('DELETE FROM projects WHERE sd_id = ?', [id]);

    // Delete all folders from this SD
    await this.adapter.exec('DELETE FROM folders WHERE sd_id = ?', [id]);

    // Delete the SD itself
    await this.adapter.exec('DELETE FROM storage_dirs WHERE id = ?', [id]);
  }

  /**
   * Clean up orphaned data (notes/folders/tags from deleted SDs)
   * This should be called on startup to ensure database integrity
   */
  async cleanupOrphanedData(): Promise<{
    notesDeleted: number;
    foldersDeleted: number;
    tagAssociationsDeleted: number;
    unusedTagsDeleted: number;
    projectsDeleted: number;
    smartFoldersDeleted: number;
  }> {
    console.log('[Database] Cleaning up orphaned data...');

    // Cast adapter to a type with run() method
    const adapter = this.adapter as DatabaseAdapter & {
      run(sql: string, params?: unknown[]): Promise<{ changes: number }>;
    };

    const orphanCondition = 'sd_id NOT IN (SELECT id FROM storage_dirs)';

    // Delete orphaned sync state tables
    await adapter.run(`DELETE FROM note_sync_state WHERE ${orphanCondition}`);
    await adapter.run(`DELETE FROM task_sync_state WHERE ${orphanCondition}`);
    await adapter.run(`DELETE FROM folder_sync_state WHERE ${orphanCondition}`);
    await adapter.run(`DELETE FROM smart_folder_sync_state WHERE ${orphanCondition}`);
    await adapter.run(`DELETE FROM projects_sync_state WHERE ${orphanCondition}`);
    await adapter.run(`DELETE FROM activity_log_state WHERE ${orphanCondition}`);
    await adapter.run(`DELETE FROM sequence_state WHERE ${orphanCondition}`);
    await adapter.run(`DELETE FROM profile_presence_cache WHERE ${orphanCondition}`);

    // Delete orphaned smart folder item positions
    await adapter.run(
      `DELETE FROM smart_folder_item_positions WHERE smart_folder_id IN (SELECT id FROM smart_folders WHERE ${orphanCondition})`
    );

    // Delete orphaned smart folders
    const smartFoldersResult = await adapter.run(
      `DELETE FROM smart_folders WHERE ${orphanCondition}`
    );

    // Delete orphaned notes BEFORE projects: tasks.project_id has no CASCADE,
    // but tasks.note_id does. Deleting notes cascades to tasks first.
    const notesResult = await adapter.run(`DELETE FROM notes WHERE ${orphanCondition}`);

    // Delete orphaned projects (safe now — tasks already cascade-deleted via notes)
    const projectsResult = await adapter.run(`DELETE FROM projects WHERE ${orphanCondition}`);

    // Delete orphaned folders
    const foldersResult = await adapter.run(`DELETE FROM folders WHERE ${orphanCondition}`);

    // Delete orphaned tag associations (tags for notes that no longer exist)
    const tagAssociationsResult = await adapter.run(
      'DELETE FROM note_tags WHERE note_id NOT IN (SELECT id FROM notes)'
    );

    // Delete unused tags (tags with no note associations AND not referenced by any smart folder filter)
    const unusedTagsResult = await adapter.run(
      `DELETE FROM tags WHERE id NOT IN (SELECT DISTINCT tag_id FROM note_tags)
         AND id NOT IN (
           SELECT DISTINCT j.value
           FROM smart_folders sf, json_each(json_extract(sf.filter_json, '$.tagFilter.includeTagIds')) j
           WHERE json_extract(sf.filter_json, '$.tagFilter.includeTagIds') IS NOT NULL
           UNION
           SELECT DISTINCT j.value
           FROM smart_folders sf, json_each(json_extract(sf.filter_json, '$.tagFilter.excludeTagIds')) j
           WHERE json_extract(sf.filter_json, '$.tagFilter.excludeTagIds') IS NOT NULL
         )`
    );

    const notesDeleted = notesResult.changes;
    const foldersDeleted = foldersResult.changes;
    const tagAssociationsDeleted = tagAssociationsResult.changes;
    const unusedTagsDeleted = unusedTagsResult.changes;
    const projectsDeleted = projectsResult.changes;
    const smartFoldersDeleted = smartFoldersResult.changes;

    const result = {
      notesDeleted,
      foldersDeleted,
      tagAssociationsDeleted,
      unusedTagsDeleted,
      projectsDeleted,
      smartFoldersDeleted,
    };

    if (
      result.notesDeleted > 0 ||
      result.foldersDeleted > 0 ||
      result.tagAssociationsDeleted > 0 ||
      result.unusedTagsDeleted > 0 ||
      result.projectsDeleted > 0 ||
      result.smartFoldersDeleted > 0
    ) {
      console.log(
        `[Database] Cleaned up ${result.notesDeleted} orphaned note(s), ${result.foldersDeleted} orphaned folder(s), ${result.tagAssociationsDeleted} orphaned tag association(s), ${result.unusedTagsDeleted} unused tag(s), ${result.projectsDeleted} orphaned project(s), ${result.smartFoldersDeleted} orphaned smart folder(s)`
      );
    } else {
      console.log('[Database] No orphaned data found');
    }

    return result;
  }

  async updateStorageDirPath(id: string, newPath: string): Promise<void> {
    await this.adapter.exec('UPDATE storage_dirs SET path = ? WHERE id = ?', [newPath, id]);
  }

  /**
   * Rename a storage directory
   * @param id Storage directory ID
   * @param newName New name (1-255 chars, will be trimmed)
   * @throws Error if name is empty, whitespace-only, too long, already exists, or SD not found
   */
  async updateStorageDirName(id: string, newName: string): Promise<void> {
    // Trim whitespace from name
    const trimmedName = newName.trim();

    // Validate: non-empty
    if (trimmedName.length === 0) {
      throw new Error('Storage directory name cannot be empty');
    }

    // Validate: max length
    if (trimmedName.length > 255) {
      throw new Error('Storage directory name cannot exceed 255 characters');
    }

    // Check that the SD exists
    const existing = await this.getStorageDir(id);
    if (!existing) {
      throw new Error('Storage directory not found');
    }

    // Check for duplicate name (excluding self)
    const duplicate = await this.adapter.get<{ id: string }>(
      'SELECT id FROM storage_dirs WHERE name = ? AND id != ?',
      [trimmedName, id]
    );
    if (duplicate) {
      throw new Error('A storage directory with this name already exists');
    }

    // Update the name
    await this.adapter.exec('UPDATE storage_dirs SET name = ? WHERE id = ?', [trimmedName, id]);
  }

  private mapStorageDirRow(row: {
    id: string;
    name: string;
    path: string;
    uuid: string | null;
    created: number;
    is_active: number;
    encrypted?: number;
    key_id?: string | null;
  }): StorageDirCache {
    return {
      id: row.id,
      name: row.name,
      path: row.path,
      uuid: row.uuid,
      created: row.created,
      isActive: row.is_active === 1,
      encrypted: row.encrypted === 1,
      keyId: row.key_id ?? null,
    };
  }
}

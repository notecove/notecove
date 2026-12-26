import Foundation
import GRDB

// MARK: - Storage Directory Operations

extension DatabaseManager {
    /// Fetch all storage directories
    nonisolated func fetchStorageDirs() throws -> [StorageDirRecord] {
        guard isInitializedForCRUD else {
            return []
        }
        return try poolForCRUD.read { db in
            try StorageDirRecord.fetchAll(db)
        }
    }

    /// Fetch the active storage directory
    nonisolated func fetchActiveStorageDir() throws -> StorageDirRecord? {
        guard isInitializedForCRUD else {
            return nil
        }
        return try poolForCRUD.read { db in
            try StorageDirRecord
                .filter(StorageDirRecord.Columns.isActive == true)
                .fetchOne(db)
        }
    }

    /// Set a storage directory as active (deactivates others)
    nonisolated func setActiveStorageDir(id: String) throws {
        try poolForCRUD.write { db in
            // Deactivate all
            try db.execute(sql: "UPDATE storage_dirs SET is_active = 0")
            // Activate the specified one
            try db.execute(sql: "UPDATE storage_dirs SET is_active = 1 WHERE id = ?", arguments: [id])
        }
    }

    /// Insert or update a storage directory
    nonisolated func upsertStorageDir(_ sd: StorageDirRecord) throws {
        NSLog("[DatabaseManager] upsertStorageDir called for: %@ (%@), isInitialized: %@",
              sd.id, sd.name, isInitializedForCRUD ? "YES" : "NO")
        guard isInitializedForCRUD else {
            NSLog("[DatabaseManager] ERROR: Cannot upsert storage dir - database not initialized!")
            throw DatabaseError.notInitialized
        }
        do {
            try poolForCRUD.write { db in
                try sd.save(db)
            }
            NSLog("[DatabaseManager] Successfully saved storage dir: %@ (%@)", sd.id, sd.name)
        } catch {
            NSLog("[DatabaseManager] Failed to save storage dir %@: %@", sd.id, error.localizedDescription)
            throw error
        }
    }

    /// Fetch a single storage directory by ID
    nonisolated func fetchStorageDir(id: String) throws -> StorageDirRecord? {
        guard isInitializedForCRUD else {
            return nil
        }
        return try poolForCRUD.read { db in
            try StorageDirRecord.fetchOne(db, key: id)
        }
    }

    /// Delete a storage directory record
    /// Note: This only removes the database record, not the actual files
    nonisolated func deleteStorageDir(id: String) throws {
        guard isInitializedForCRUD else {
            return
        }
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM storage_dirs WHERE id = ?", arguments: [id])
        }
    }

    /// Delete all database records associated with a specific SD.
    /// Used by TestDataSetup to clean up stale data from previous test runs before
    /// creating fresh test data (avoids accumulation when using a fixed SD GUID).
    nonisolated func deleteAllDataForSD(id sdId: String) throws {
        guard isInitializedForCRUD else { return }
        try poolForCRUD.write { db in
            // Tasks: tasks table has no sd_id — join via notes to find tasks for this SD.
            // The ON DELETE CASCADE on tasks.note_id means deleting notes also deletes tasks,
            // but we delete tasks first to satisfy the FK constraint ordering.
            try db.execute(sql: "DELETE FROM tasks WHERE note_id IN (SELECT id FROM notes WHERE sd_id = ?)", arguments: [sdId])
            // Project-related tables
            try db.execute(sql: "DELETE FROM project_states WHERE project_id IN (SELECT id FROM projects WHERE sd_id = ?)", arguments: [sdId])
            try db.execute(sql: "DELETE FROM project_types WHERE project_id IN (SELECT id FROM projects WHERE sd_id = ?)", arguments: [sdId])
            try db.execute(sql: "DELETE FROM projects WHERE sd_id = ?", arguments: [sdId])
            // Notes and folders
            try db.execute(sql: "DELETE FROM notes WHERE sd_id = ?", arguments: [sdId])
            try db.execute(sql: "DELETE FROM folders WHERE sd_id = ?", arguments: [sdId])
            // Smart folders
            try db.execute(sql: "DELETE FROM smart_folders WHERE sd_id = ?", arguments: [sdId])
        }
        NSLog("[DatabaseManager] Deleted all data for SD: \(sdId)")
    }
}

// MARK: - App State Operations

extension DatabaseManager {
    /// Get an app state value
    nonisolated func getAppState(key: AppStateKey) throws -> String? {
        guard isInitializedForCRUD else { return nil }
        return try poolForCRUD.read { db in
            try AppStateRecord
                .filter(AppStateRecord.Columns.key == key.rawValue)
                .fetchOne(db)?
                .value
        }
    }

    /// Set an app state value
    nonisolated func setAppState(key: AppStateKey, value: String) throws {
        try poolForCRUD.write { db in
            let record = AppStateRecord(key: key.rawValue, value: value)
            try record.save(db)
        }
    }

    /// Whether semantic search is enabled. Defaults to true (opt-out model: unset == enabled).
    nonisolated func isSemanticSearchEnabled() throws -> Bool {
        let stored = try getAppState(key: .semanticSearchEnabled)
        return stored != "false"
    }

    nonisolated func setSemanticSearchEnabled(_ enabled: Bool) throws {
        try setAppState(key: .semanticSearchEnabled, value: enabled ? "true" : "false")
    }
}

// MARK: - Profile Presence Cache Operations

extension DatabaseManager {
    /// Upsert a profile presence cache entry
    nonisolated func upsertProfilePresence(_ presence: CachedProfilePresence) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: """
                INSERT INTO profile_presence_cache (
                    profile_id, sd_id, profile_name, user, username, hostname,
                    platform, app_version, last_updated, cached_at, instance_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (profile_id, sd_id) DO UPDATE SET
                    profile_name = excluded.profile_name,
                    user = excluded.user,
                    username = excluded.username,
                    hostname = excluded.hostname,
                    platform = excluded.platform,
                    app_version = excluded.app_version,
                    last_updated = excluded.last_updated,
                    cached_at = excluded.cached_at,
                    instance_id = excluded.instance_id
            """, arguments: [
                presence.profileId,
                presence.sdId,
                presence.profileName,
                presence.user,
                presence.username,
                presence.hostname,
                presence.platform,
                presence.appVersion,
                presence.lastUpdated.map { Int64($0.timeIntervalSince1970 * 1000) },
                Int64(presence.cachedAt.timeIntervalSince1970 * 1000),
                presence.instanceId
            ])
        }
    }

    /// Get profile presence by profileId and sdId
    nonisolated func getProfilePresence(profileId: String, sdId: String) throws -> CachedProfilePresence? {
        try poolForCRUD.read { db in
            let row = try Row.fetchOne(db, sql: """
                SELECT * FROM profile_presence_cache
                WHERE profile_id = ? AND sd_id = ?
            """, arguments: [profileId, sdId])

            return row.map { row in
                var dict: [String: Any] = [:]
                for (column, _) in row {
                    dict[column] = row[column]
                }
                return CachedProfilePresence(row: dict)
            }
        }
    }

    /// Get all profile presences for a storage directory
    nonisolated func getProfilePresencesBySd(sdId: String) throws -> [CachedProfilePresence] {
        try poolForCRUD.read { db in
            let rows = try Row.fetchAll(db, sql: """
                SELECT * FROM profile_presence_cache
                WHERE sd_id = ?
            """, arguments: [sdId])

            return rows.map { row in
                var dict: [String: Any] = [:]
                for (column, _) in row {
                    dict[column] = row[column]
                }
                return CachedProfilePresence(row: dict)
            }
        }
    }

    /// Get all profile presences
    nonisolated func getAllProfilePresences() throws -> [CachedProfilePresence] {
        try poolForCRUD.read { db in
            let rows = try Row.fetchAll(db, sql: "SELECT * FROM profile_presence_cache")
            return rows.map { row in
                var dict: [String: Any] = [:]
                for (column, _) in row {
                    dict[column] = row[column]
                }
                return CachedProfilePresence(row: dict)
            }
        }
    }

    /// Clear profile presence cache for a storage directory (for testing)
    nonisolated func clearProfilePresenceCache(sdId: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM profile_presence_cache WHERE sd_id = ?", arguments: [sdId])
        }
    }

    /// Clear all profile presence cache (for testing)
    nonisolated func clearAllProfilePresenceCache() throws {
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM profile_presence_cache")
        }
    }
}

// MARK: - Bulk Operations

extension DatabaseManager {
    /// Clear all cached data (for re-sync from CRDT)
    nonisolated func clearCache() throws {
        try poolForCRUD.write { db in
            // Delete tasks first (foreign key constraint)
            try db.execute(sql: "DELETE FROM tasks")
            try db.execute(sql: "DELETE FROM notes")
            try db.execute(sql: "DELETE FROM folders")
            // Clear projects and related tables
            try db.execute(sql: "DELETE FROM kanban_boards")
            try db.execute(sql: "DELETE FROM kanban_columns")
            try db.execute(sql: "DELETE FROM project_types")
            try db.execute(sql: "DELETE FROM project_states")
            try db.execute(sql: "DELETE FROM projects")
            // Clear sync state
            try db.execute(sql: "DELETE FROM note_sync_state")
            try db.execute(sql: "DELETE FROM folder_sync_state")
            try db.execute(sql: "DELETE FROM projects_sync_state")
        }
    }

    /// Get database statistics
    nonisolated func getStats() throws -> DatabaseStats {
        try poolForCRUD.read { db in
            let noteCount = try NoteRecord.filter(NoteRecord.Columns.deleted == false).fetchCount(db)
            let folderCount = try FolderRecord.filter(FolderRecord.Columns.deleted == false).fetchCount(db)
            let sdCount = try StorageDirRecord.fetchCount(db)
            return DatabaseStats(noteCount: noteCount, folderCount: folderCount, sdCount: sdCount)
        }
    }

    /// Get row count for a table (for debug purposes)
    nonisolated func getRowCount(tableName: String) throws -> Int {
        try poolForCRUD.read { db in
            // Sanitize table name to prevent SQL injection
            let validTables = ["notes", "notes_fts", "folders", "storage_dirs", "tags", "note_tags",
                               "app_state", "schema_version", "note_sync_state", "folder_sync_state",
                               "activity_log_state", "images", "tasks", "smart_folders",
                               "project_states", "project_types", "projects", "task_board_positions",
                               "task_relationships"]
            guard validTables.contains(tableName) else {
                return 0
            }
            let count = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM \(tableName)")
            return count ?? 0
        }
    }
}

// MARK: - Bulk Vector Clock Fetch

extension DatabaseManager {
    /// Fetch all note sync states for an SD (covers both notes and tasks)
    nonisolated func fetchAllNoteSyncStates(sdId: String) throws -> [NoteSyncStateRecord] {
        try poolForCRUD.read { db in
            try NoteSyncStateRecord
                .filter(NoteSyncStateRecord.Columns.sdId == sdId)
                .fetchAll(db)
        }
    }
}

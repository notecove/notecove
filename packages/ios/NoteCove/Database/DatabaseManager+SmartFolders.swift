import Foundation
import GRDB

// MARK: - Smart Folder Operations

/// Smart folder database methods for DatabaseManager
extension DatabaseManager {

    /// Save (upsert) a smart folder record
    func saveSmartFolder(_ record: SmartFolderRecord) throws {
        try pool.write { db in
            try record.save(db)
        }
    }

    /// Fetch all smart folders for an SD (non-deleted only)
    func fetchSmartFolders(sdId: String) throws -> [SmartFolderRecord] {
        try pool.read { db in
            try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.sdId == sdId)
                .filter(SmartFolderRecord.Columns.deleted == false)
                .order(SmartFolderRecord.Columns.sortOrder.asc, SmartFolderRecord.Columns.name)
                .fetchAll(db)
        }
    }

    /// Fetch all smart folders across all SDs (non-deleted only)
    func fetchAllSmartFolders() throws -> [SmartFolderRecord] {
        try pool.read { db in
            try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.deleted == false)
                .order(SmartFolderRecord.Columns.sortOrder.asc, SmartFolderRecord.Columns.name)
                .fetchAll(db)
        }
    }

    /// Fetch a single smart folder by ID
    func fetchSmartFolder(id: String) throws -> SmartFolderRecord? {
        try pool.read { db in
            try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.id == id)
                .fetchOne(db)
        }
    }

    /// Delete a smart folder from database (hard delete, used when CRDT marks as deleted)
    func deleteSmartFolder(id: String) throws {
        try pool.write { db in
            _ = try SmartFolderRecord.deleteOne(db, key: id)
        }
    }

    /// Fetch smart folder sync state for an SD
    func fetchSmartFolderSyncState(sdId: String) throws -> SmartFolderSyncStateRecord? {
        try pool.read { db in
            try SmartFolderSyncStateRecord
                .filter(SmartFolderSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Upsert smart folder sync state
    func upsertSmartFolderSyncState(_ record: SmartFolderSyncStateRecord) throws {
        try pool.write { db in
            try record.save(db)
        }
    }

    // MARK: - Tag Queries

    /// Fetch all tags (for smart folder editor)
    func fetchAllTags() throws -> [TagRecord] {
        try pool.read { db in
            try TagRecord
                .order(TagRecord.Columns.name)
                .fetchAll(db)
        }
    }

    // MARK: - Smart Folder Query Execution

    /// Execute a smart folder query and return matching note records
    func executeSmartFolderQuery(smartFolderId: String) throws -> [NoteRecord] {
        guard let record = try fetchSmartFolder(id: smartFolderId) else {
            NSLog("[DatabaseManager] Smart folder not found: \(smartFolderId)")
            return []
        }

        guard let query = SmartFolderQueryBuilder.buildQuery(
            filterJson: record.filterJson,
            sortJson: record.sortJson,
            sdId: record.sdId
        ) else {
            NSLog("[DatabaseManager] Failed to build smart folder query")
            return []
        }

        return try pool.read { db in
            try NoteRecord.fetchAll(db, sql: query.sql, arguments: StatementArguments(query.params))
        }
    }

    /// Observe smart folder results for reactive updates
    func observeSmartFolderResults(smartFolderId: String) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { [self] db in
            guard let record = try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.id == smartFolderId)
                .fetchOne(db) else {
                return []
            }

            guard let query = SmartFolderQueryBuilder.buildQuery(
                filterJson: record.filterJson,
                sortJson: record.sortJson,
                sdId: record.sdId
            ) else {
                return []
            }

            return try NoteRecord.fetchAll(db, sql: query.sql, arguments: StatementArguments(query.params))
        }
    }
}

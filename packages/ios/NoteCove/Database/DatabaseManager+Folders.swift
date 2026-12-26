import Foundation
import GRDB

// MARK: - Folder Operations

extension DatabaseManager {
    /// Fetch all folders
    nonisolated func fetchFolders(sdId: String? = nil, includeDeleted: Bool = false) throws -> [FolderRecord] {
        try poolForCRUD.read { db in
            var request = FolderRecord.all()
            if !includeDeleted {
                request = request.filter(FolderRecord.Columns.deleted == false)
            }
            if let sdId {
                request = request.filter(FolderRecord.Columns.sdId == sdId)
            }
            return try request
                .order(FolderRecord.Columns.order.asc)
                .fetchAll(db)
        }
    }

    /// Fetch a single folder by ID
    nonisolated func fetchFolder(id: String) throws -> FolderRecord? {
        try poolForCRUD.read { db in
            try FolderRecord.fetchOne(db, key: id)
        }
    }

    /// Insert or update a folder
    nonisolated func upsertFolder(_ folder: FolderRecord) throws {
        try poolForCRUD.write { db in
            try folder.save(db)
        }
    }
}

// MARK: - Folder Sync State

extension DatabaseManager {
    /// Fetch folder sync state for an SD
    nonisolated func fetchFolderSyncState(sdId: String) throws -> FolderSyncStateRecord? {
        try poolForCRUD.read { db in
            try FolderSyncStateRecord
                .filter(FolderSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Upsert folder sync state (insert or update)
    nonisolated func upsertFolderSyncState(_ record: FolderSyncStateRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }
}

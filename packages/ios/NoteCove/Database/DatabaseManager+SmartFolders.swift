import Foundation
import GRDB

// MARK: - Smart Folder Operations

/// Smart folder database methods for DatabaseManager
extension DatabaseManager {

    /// Save (upsert) a smart folder record
    nonisolated func saveSmartFolder(_ record: SmartFolderRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }

    /// Fetch all smart folders for an SD (non-deleted only)
    nonisolated func fetchSmartFolders(sdId: String) throws -> [SmartFolderRecord] {
        try poolForCRUD.read { db in
            try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.sdId == sdId)
                .filter(SmartFolderRecord.Columns.deleted == false)
                .order(SmartFolderRecord.Columns.sortOrder.asc, SmartFolderRecord.Columns.name)
                .fetchAll(db)
        }
    }

    /// Fetch all smart folders across all SDs (non-deleted only)
    nonisolated func fetchAllSmartFolders() throws -> [SmartFolderRecord] {
        try poolForCRUD.read { db in
            try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.deleted == false)
                .order(SmartFolderRecord.Columns.sortOrder.asc, SmartFolderRecord.Columns.name)
                .fetchAll(db)
        }
    }

    /// Fetch a single smart folder by ID
    nonisolated func fetchSmartFolder(id: String) throws -> SmartFolderRecord? {
        try poolForCRUD.read { db in
            try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.id == id)
                .fetchOne(db)
        }
    }

    /// Delete a smart folder from database (hard delete, used when CRDT marks as deleted)
    nonisolated func deleteSmartFolder(id: String) throws {
        try poolForCRUD.write { db in
            _ = try SmartFolderRecord.deleteOne(db, key: id)
        }
    }

    /// Fetch smart folder sync state for an SD
    nonisolated func fetchSmartFolderSyncState(sdId: String) throws -> SmartFolderSyncStateRecord? {
        try poolForCRUD.read { db in
            try SmartFolderSyncStateRecord
                .filter(SmartFolderSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Upsert smart folder sync state
    nonisolated func upsertSmartFolderSyncState(_ record: SmartFolderSyncStateRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }

    // MARK: - Debug Diagnostics

    /// Count tasks in the `tasks` table for a given SD
    nonisolated func getTaskCountForSD(sdId: String) throws -> Int {
        try poolForCRUD.read { db in
            let count = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM tasks t INNER JOIN notes n ON t.note_id = n.id WHERE n.sd_id = ?", arguments: [sdId])
            return count ?? 0
        }
    }

    /// Count note_tags entries for notes in a given SD
    nonisolated func getTagCountForSD(sdId: String) throws -> Int {
        try poolForCRUD.read { db in
            let count = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM note_tags nt INNER JOIN notes n ON nt.note_id = n.id WHERE n.sd_id = ?", arguments: [sdId])
            return count ?? 0
        }
    }

    /// Count task notes that have at least one tag (for this SD)
    nonisolated func getTaggedTaskCountForSD(sdId: String) throws -> Int {
        try poolForCRUD.read { db in
            let count = try Int.fetchOne(db, sql: """
                SELECT COUNT(DISTINCT n.id) FROM notes n
                INNER JOIN tasks t ON t.note_id = n.id
                INNER JOIN note_tags nt ON nt.note_id = n.id
                WHERE n.sd_id = ?
                """, arguments: [sdId])
            return count ?? 0
        }
    }

    /// Count task notes with empty content_text (for this SD)
    nonisolated func getEmptyContentTaskCountForSD(sdId: String) throws -> Int {
        try poolForCRUD.read { db in
            let count = try Int.fetchOne(db, sql: """
                SELECT COUNT(*) FROM notes n
                INNER JOIN tasks t ON t.note_id = n.id
                WHERE n.sd_id = ? AND (n.content_text IS NULL OR n.content_text = '')
                """, arguments: [sdId])
            return count ?? 0
        }
    }

    /// Sample content_text from a task note (first 200 chars, for debugging)
    nonisolated func sampleTaskContentText(sdId: String) throws -> String {
        try poolForCRUD.read { db in
            let row = try Row.fetchOne(db, sql: """
                SELECT n.title, n.content_text FROM notes n
                INNER JOIN tasks t ON t.note_id = n.id
                WHERE n.sd_id = ? AND n.content_text IS NOT NULL AND n.content_text != ''
                LIMIT 1
                """, arguments: [sdId])
            guard let row = row else { return "(no task notes with content)" }
            let title: String = row["title"] ?? ""
            let ct: String = row["content_text"] ?? ""
            return "title=[\(title.prefix(60))] content=[\(ct.prefix(120))]"
        }
    }

    /// Count notes with a specific tag name (for this SD)
    nonisolated func getNoteCountForTagName(_ tagName: String, sdId: String) throws -> Int {
        try poolForCRUD.read { db in
            let count = try Int.fetchOne(db, sql: """
                SELECT COUNT(DISTINCT n.id) FROM notes n
                INNER JOIN note_tags nt ON nt.note_id = n.id
                INNER JOIN tags tg ON tg.id = nt.tag_id
                WHERE n.sd_id = ? AND tg.name = ?
                """, arguments: [sdId, tagName])
            return count ?? 0
        }
    }

    // MARK: - Tag Queries

    /// Fetch all tags (for smart folder editor)
    nonisolated func fetchAllTags() throws -> [TagRecord] {
        try poolForCRUD.read { db in
            try TagRecord
                .order(TagRecord.Columns.name)
                .fetchAll(db)
        }
    }

    // MARK: - Smart Folder Query Execution

    /// Execute a smart folder query and return matching note records
    nonisolated func executeSmartFolderQuery(smartFolderId: String) throws -> [NoteRecord] {
        guard let record = try fetchSmartFolder(id: smartFolderId) else {
            NSLog("[DatabaseManager] Smart folder not found: \(smartFolderId)")
            return []
        }
        return try executeSmartFolderQuery(record: record)
    }

    /// Execute a smart folder query from a pre-fetched record
    nonisolated func executeSmartFolderQuery(record: SmartFolderRecord) throws -> [NoteRecord] {
        guard let query = SmartFolderQueryBuilder.buildQuery(
            filterJson: record.filterJson,
            sortJson: record.sortJson,
            sdId: record.sdId
        ) else {
            NSLog("[DatabaseManager] Failed to build smart folder query for '\(record.name)'")
            NSLog("[DatabaseManager]   filterJson: \(record.filterJson)")
            return []
        }

        NSLog("[DatabaseManager] Smart folder '\(record.name)' SQL: \(query.sql)")
        NSLog("[DatabaseManager] Smart folder '\(record.name)' params: \(query.params)")

        let results = try poolForCRUD.read { db in
            try NoteRecord.fetchAll(db, sql: query.sql, arguments: StatementArguments(query.params))
        }
        NSLog("[DatabaseManager] Smart folder '\(record.name)' returned \(results.count) results")
        return results
    }

    /// Observe smart folder results for reactive updates
    nonisolated func observeSmartFolderResults(smartFolderId: String) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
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

    // MARK: - Smart Folder Separated Results

    /// Items returned by a smart folder query, separated into notes and tasks.
    struct SmartFolderItems {
        let notes: [NoteRecord]
        let tasks: [TaskRecord]
    }

    /// Observe smart folder results, splitting results into notes and task records.
    /// Task notes are returned as `TaskRecord` (joined with tasks table) so they
    /// can be displayed correctly as tasks rather than plain notes.
    nonisolated func observeSmartFolderItemsSeparated(smartFolderId: String) -> ValueObservation<ValueReducers.Fetch<SmartFolderItems>> {
        ValueObservation.tracking { db in
            guard let record = try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.id == smartFolderId)
                .fetchOne(db) else {
                NSLog("[SmartFolder] observeSmartFolderItemsSeparated: record not found for id=\(smartFolderId)")
                return SmartFolderItems(notes: [], tasks: [])
            }

            guard let query = SmartFolderQueryBuilder.buildQuery(
                filterJson: record.filterJson,
                sortJson: record.sortJson,
                sdId: record.sdId
            ) else {
                NSLog("[SmartFolder] observeSmartFolderItemsSeparated: buildQuery returned nil for '\(record.name)'")
                NSLog("[SmartFolder]   filterJson: \(record.filterJson)")
                NSLog("[SmartFolder]   sortJson: \(record.sortJson)")
                return SmartFolderItems(notes: [], tasks: [])
            }

            NSLog("[SmartFolder] '\(record.name)' SQL: \(query.sql)")
            NSLog("[SmartFolder] '\(record.name)' params: \(query.params)")

            let allNoteRecords = try NoteRecord.fetchAll(db, sql: query.sql, arguments: StatementArguments(query.params))
            NSLog("[SmartFolder] '\(record.name)' allNoteRecords count: \(allNoteRecords.count)")
            guard !allNoteRecords.isEmpty else {
                return SmartFolderItems(notes: [], tasks: [])
            }

            // Find which result IDs are tasks
            let ids = allNoteRecords.map { $0.id }
            let placeholders = ids.map { _ in "?" }.joined(separator: ", ")
            let taskNoteIds = try String.fetchAll(
                db,
                sql: "SELECT note_id FROM tasks WHERE note_id IN (\(placeholders))",
                arguments: StatementArguments(ids)
            )
            let taskNoteIdSet = Set(taskNoteIds)

            // Separate note records
            let noteRecords = allNoteRecords.filter { !taskNoteIdSet.contains($0.id) }

            // Fetch full task records for the task IDs
            let taskRecords: [TaskRecord]
            if taskNoteIds.isEmpty {
                taskRecords = []
            } else {
                let taskPlaceholders = taskNoteIds.map { _ in "?" }.joined(separator: ", ")
                let taskSQL = """
                    SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                           t.project_id, t.state_id, t.type_id, t.priority,
                           t.parent_task_id, t.assignee_id, t.position, t.list_position,
                           t.slug_short, t.slug_full,
                           t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                           t.created, t.modified,
                           CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                    FROM tasks t
                    INNER JOIN notes n ON t.note_id = n.id
                    WHERE t.note_id IN (\(taskPlaceholders))
                    """
                NSLog("[SmartFolder] Fetching task records SQL: \(taskSQL)")
                taskRecords = try TaskRecord.fetchAll(db, sql: taskSQL, arguments: StatementArguments(taskNoteIds))
            }

            NSLog("[SmartFolder] '\(record.name)' taskNoteIds: \(taskNoteIds.count), noteRecords: \(noteRecords.count), taskRecords: \(taskRecords.count)")
            return SmartFolderItems(notes: noteRecords, tasks: taskRecords)
        }
    }
}

import Foundation
import GRDB

/// Lightweight read-only database accessor for the widget extension.
/// Opens the shared app group database as a DatabaseQueue (read-only).
struct WidgetDatabaseReader {

    // MARK: - Types

    struct SmartFolderItems {
        let notes: [NoteRecord]
        let tasks: [TaskRecord]
    }

    // MARK: - Properties

    private let dbQueue: DatabaseQueue

    // MARK: - Init

    /// Opens the database at the given URL for reading.
    /// Throws if the file does not exist or cannot be opened.
    init(databaseURL: URL) throws {
        guard FileManager.default.fileExists(atPath: databaseURL.path) else {
            throw CocoaError(.fileNoSuchFile)
        }
        var config = Configuration()
        config.readonly = true
        dbQueue = try DatabaseQueue(path: databaseURL.path, configuration: config)
    }

    // MARK: - Projects

    /// Returns all non-deleted, non-purged projects ordered by sort_order ascending.
    func fetchProjects() throws -> [ProjectRecord] {
        try dbQueue.read { db in
            try ProjectRecord
                .filter(ProjectRecord.Columns.deleted == false)
                .filter(ProjectRecord.Columns.purged == false)
                .order(ProjectRecord.Columns.sortOrder)
                .fetchAll(db)
        }
    }

    // MARK: - Folders

    /// Returns all non-deleted folders ordered by `order` ascending.
    func fetchFolders() throws -> [FolderRecord] {
        try dbQueue.read { db in
            try FolderRecord
                .filter(FolderRecord.Columns.deleted == false)
                .order(FolderRecord.Columns.order)
                .fetchAll(db)
        }
    }

    // MARK: - Smart Folders

    /// Returns all non-deleted smart folders ordered by sort_order ascending.
    func fetchSmartFolders() throws -> [SmartFolderRecord] {
        try dbQueue.read { db in
            try SmartFolderRecord
                .filter(SmartFolderRecord.Columns.deleted == false)
                .order(SmartFolderRecord.Columns.sortOrder)
                .fetchAll(db)
        }
    }

    // MARK: - Smart Folder Items

    /// Executes the smart folder query and returns notes and tasks separately.
    func fetchSmartFolderItems(record: SmartFolderRecord) throws -> SmartFolderItems {
        try dbQueue.read { db in
            guard let query = SmartFolderQueryBuilder.buildQuery(
                filterJson: record.filterJson,
                sortJson: record.sortJson,
                sdId: record.sdId
            ) else {
                return SmartFolderItems(notes: [], tasks: [])
            }

            let allNoteRecords = try NoteRecord.fetchAll(
                db,
                sql: query.sql,
                arguments: StatementArguments(query.params)
            )
            guard !allNoteRecords.isEmpty else {
                return SmartFolderItems(notes: [], tasks: [])
            }

            // Identify which results are tasks
            let ids = allNoteRecords.map { $0.id }
            let placeholders = ids.map { _ in "?" }.joined(separator: ", ")
            let taskNoteIds = try String.fetchAll(
                db,
                sql: "SELECT note_id FROM tasks WHERE note_id IN (\(placeholders))",
                arguments: StatementArguments(ids)
            )
            let taskNoteIdSet = Set(taskNoteIds)

            let noteRecords = allNoteRecords.filter { !taskNoteIdSet.contains($0.id) }

            let taskRecords: [TaskRecord]
            if taskNoteIds.isEmpty {
                taskRecords = []
            } else {
                let taskPlaceholders = taskNoteIds.map { _ in "?" }.joined(separator: ", ")
                taskRecords = try TaskRecord.fetchAll(db, sql: """
                    SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                           t.project_id, t.state_id, t.type_id, t.priority,
                           t.parent_task_id, t.assignee_id, t.position, t.list_position,
                           t.slug_short, t.slug_full,
                           t.child_count, t.blocker_count, t.discovered_from_count,
                           t.created, t.modified,
                           CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '')
                                  OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '')
                                THEN 1 ELSE 0 END AS has_description
                    FROM tasks t
                    INNER JOIN notes n ON t.note_id = n.id
                    WHERE t.note_id IN (\(taskPlaceholders))
                """, arguments: StatementArguments(taskNoteIds))
            }

            return SmartFolderItems(notes: noteRecords, tasks: taskRecords)
        }
    }

    // MARK: - Ordered Widget Items

    /// Returns items in query order (preserving the sort defined by the smart folder),
    /// enriched with state color for task items. Capped at `maxItems`.
    func fetchOrderedWidgetItems(for record: SmartFolderRecord, maxItems: Int) throws -> [WidgetDisplayItem] {
        try dbQueue.read { db in
            guard let query = SmartFolderQueryBuilder.buildQuery(
                filterJson: record.filterJson,
                sortJson: record.sortJson,
                sdId: record.sdId
            ) else {
                return []
            }

            let allNoteRecords = try NoteRecord.fetchAll(
                db,
                sql: query.sql,
                arguments: StatementArguments(query.params)
            )
            guard !allNoteRecords.isEmpty else { return [] }

            // Identify task IDs
            let ids = allNoteRecords.map { $0.id }
            let placeholders = ids.map { _ in "?" }.joined(separator: ", ")

            // Fetch task records with state info in one pass
            struct TaskStateRow: FetchableRecord {
                let noteId: String
                let stateColor: String?
                let stateName: String?
                init(row: Row) {
                    noteId = row["note_id"]
                    stateColor = row["state_color"]
                    stateName = row["state_name"]
                }
            }
            let taskRows = try TaskStateRow.fetchAll(db, sql: """
                SELECT t.note_id,
                       ps.color  AS state_color,
                       ps.name   AS state_name
                FROM tasks t
                LEFT JOIN project_states ps ON ps.id = t.state_id AND ps.project_id = t.project_id
                WHERE t.note_id IN (\(placeholders))
            """, arguments: StatementArguments(ids))

            let taskMap = Dictionary(uniqueKeysWithValues: taskRows.map { ($0.noteId, $0) })

            // Build display items in query order
            return allNoteRecords.prefix(maxItems).map { note in
                if let taskRow = taskMap[note.id] {
                    return WidgetDisplayItem(
                        id: note.id,
                        title: note.title,
                        preview: note.contentPreview.isEmpty ? nil : note.contentPreview,
                        kind: .task(stateColor: taskRow.stateColor, stateName: taskRow.stateName)
                    )
                } else {
                    return WidgetDisplayItem(
                        id: note.id,
                        title: note.title,
                        preview: note.contentPreview.isEmpty ? nil : note.contentPreview,
                        kind: .note
                    )
                }
            }
        }
    }
}

import Foundation
import GRDB

// MARK: - Note Operations

extension DatabaseManager {
    /// Fetch a single note by ID
    nonisolated func getNote(id: String) throws -> NoteRecord? {
        try poolForCRUD.read { db in
            try NoteRecord.fetchOne(db, key: id)
        }
    }

    /// Fetch notes by folder (for folder view)
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesByFolder(folderId)
    nonisolated func getNotesByFolder(folderId: String?) throws -> [NoteRecord] {
        try poolForCRUD.read { db in
            if let folderId {
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.note_id
                    WHERE n.deleted = 0 AND t.note_id IS NULL AND n.folder_id = ?
                    ORDER BY n.pinned DESC, n.modified DESC
                """, arguments: [folderId])
            } else {
                // folderId is nil means root level notes (no folder)
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.note_id
                    WHERE n.deleted = 0 AND t.note_id IS NULL AND n.folder_id IS NULL
                    ORDER BY n.pinned DESC, n.modified DESC
                """)
            }
        }
    }

    /// Fetch all notes in a storage directory (for "All Notes" view)
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesBySd(sdId)
    nonisolated func getNotesBySd(sdId: String) throws -> [NoteRecord] {
        try poolForCRUD.read { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE n.deleted = 0 AND t.note_id IS NULL AND n.sd_id = ?
                ORDER BY n.pinned DESC, n.modified DESC
            """, arguments: [sdId])
        }
    }

    /// Fetch all notes across all SDs (for global "All Notes" view)
    /// Excludes notes that are actually tasks
    nonisolated func getAllNotes() throws -> [NoteRecord] {
        try poolForCRUD.read { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE n.deleted = 0 AND t.note_id IS NULL
                ORDER BY n.pinned DESC, n.modified DESC
            """)
        }
    }

    /// Count deleted notes across all SDs (excludes task-backed notes).
    nonisolated func countDeletedNotes() throws -> Int {
        try poolForCRUD.read { db in
            try Int.fetchOne(db, sql: """
                SELECT COUNT(*) FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE n.deleted = 1 AND t.note_id IS NULL
            """) ?? 0
        }
    }

    /// Fetch all note IDs for a storage directory (lightweight, for reconciliation)
    nonisolated func getNoteIds(sdId: String) throws -> Set<String> {
        try poolForCRUD.read { db in
            let ids = try String.fetchAll(db, sql: """
                SELECT notes.id FROM notes
                LEFT JOIN tasks ON tasks.note_id = notes.id
                WHERE notes.sd_id = ? AND notes.deleted = 0 AND tasks.note_id IS NULL
            """, arguments: [sdId])
            return Set(ids)
        }
    }

    /// Fetch all task IDs (lightweight, for reconciliation)
    nonisolated func getTaskIds() throws -> Set<String> {
        try poolForCRUD.read { db in
            let ids = try String.fetchAll(db, sql: """
                SELECT t.note_id FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0
            """)
            return Set(ids)
        }
    }

    /// Fetch all task IDs for a specific storage directory (for multi-SD sync)
    nonisolated func getTaskIds(sdId: String) throws -> Set<String> {
        try poolForCRUD.read { db in
            let ids = try String.fetchAll(db, sql: """
                SELECT t.note_id FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.sd_id = ? AND n.deleted = 0
            """, arguments: [sdId])
            return Set(ids)
        }
    }

    /// Check if the database has no item records (notes or tasks).
    /// Used for cold start detection per ADR/storage/startup-sync-strategy.md.
    /// Returns true only when both notes and tasks tables are empty.
    nonisolated func isColdStart() throws -> Bool {
        try poolForCRUD.read { db in
            let noteCount = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM notes WHERE deleted = 0") ?? 0
            let taskCount = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM tasks") ?? 0
            return noteCount == 0 && taskCount == 0
        }
    }

    /// Find notes whose title contains the given string (case-insensitive LIKE).
    /// Excludes deleted notes and task-backed notes.
    nonisolated func fetchNotesByTitle(title: String, folderId: String? = nil, sdId: String? = nil) throws -> [NoteRecord] {
        try poolForCRUD.read { db in
            var sql = """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE n.title LIKE ? ESCAPE '\\'
                  AND n.deleted = 0
                  AND t.note_id IS NULL
            """
            var arguments: [any DatabaseValueConvertible] = ["%\(title.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "%", with: "\\%").replacingOccurrences(of: "_", with: "\\_"))%"]

            if let folderId {
                sql += " AND n.folder_id = ?"
                arguments.append(folderId)
            }
            if let sdId {
                sql += " AND n.sd_id = ?"
                arguments.append(sdId)
            }

            sql += " ORDER BY n.pinned DESC, n.modified DESC"

            return try NoteRecord.fetchAll(db, sql: sql, arguments: StatementArguments(arguments))
        }
    }

    /// Legacy method - use getNotesByFolder, getNotesBySd, or getAllNotes instead
    nonisolated func fetchNotes(folderId: String? = nil, sdId: String? = nil, includeDeleted: Bool = false) throws -> [NoteRecord] {
        try poolForCRUD.read { db in
            var request = NoteRecord.all()
            if !includeDeleted {
                request = request.filter(NoteRecord.Columns.deleted == false)
            }
            if let folderId {
                request = request.filter(NoteRecord.Columns.folderId == folderId)
            }
            if let sdId {
                request = request.filter(NoteRecord.Columns.sdId == sdId)
            }
            return try request
                .order(NoteRecord.Columns.pinned.desc, NoteRecord.Columns.modified.desc)
                .fetchAll(db)
        }
    }

    /// Fetch a single note by ID
    nonisolated func fetchNote(id: String) throws -> NoteRecord? {
        try poolForCRUD.read { db in
            try NoteRecord.fetchOne(db, key: id)
        }
    }

    /// Insert or update a note
    nonisolated func upsertNote(_ note: NoteRecord) throws {
        let tagNames = TagExtractor.extractTags(from: note.title + " " + note.contentText)
        try poolForCRUD.write { db in
            try note.save(db)
            try syncNoteTags(db: db, noteId: note.id, tagNames: tagNames)
        }
    }

    /// Sync content-extracted tags for a note within an existing write transaction.
    /// Finds or creates tag records by name, then replaces this note's note_tags entries.
    nonisolated func syncNoteTags(db: Database, noteId: String, tagNames: [String]) throws {
        // Remove existing tags for this note
        try db.execute(sql: "DELETE FROM note_tags WHERE note_id = ?", arguments: [noteId])

        guard !tagNames.isEmpty else { return }

        for name in tagNames {
            // Find or create the tag by name
            let tagId: String
            if let existing = try TagRecord.filter(TagRecord.Columns.name == name).fetchOne(db) {
                tagId = existing.id
            } else {
                let newTag = TagRecord(id: Base32IdGenerator.generate(), name: name)
                try newTag.insert(db)
                tagId = newTag.id
            }

            // Link note to tag
            try db.execute(
                sql: "INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)",
                arguments: [noteId, tagId]
            )
        }
    }

    /// Delete a note (soft delete)
    nonisolated func softDeleteNote(id: String) throws {
        try poolForCRUD.write { db in
            if var note = try NoteRecord.fetchOne(db, key: id) {
                note.deleted = true
                try note.update(db)
            }
        }
    }

    /// Permanently delete a note from the database (hard delete)
    nonisolated func deleteNote(id: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM notes WHERE id = ?", arguments: [id])
        }
    }

    /// Update only the modified timestamp for a note
    /// This is a lightweight operation for local auto-saves that doesn't require
    /// loading the full CRDT state just to extract title
    nonisolated func updateNoteModifiedTimestamp(id: String) throws {
        try poolForCRUD.write { db in
            let modified = Int64(Date().timeIntervalSince1970 * 1000)
            try db.execute(
                sql: "UPDATE notes SET modified = ? WHERE id = ?",
                arguments: [modified, id]
            )
        }
    }
}

// MARK: - Search Operations

extension DatabaseManager {
    /// Search notes using FTS5
    nonisolated func searchNotes(query: String, limit: Int = 50) throws -> [SearchResult] {
        try poolForCRUD.read { db in
            // Escape FTS5 query for safety - wrap in quotes for phrase search
            let escapedQuery = query.replacingOccurrences(of: "\"", with: "\"\"")

            let sql = """
                SELECT
                    notes.id AS note_id,
                    notes.title,
                    snippet(notes_fts, -1, '<mark>', '</mark>', '...', 32) AS snippet,
                    bm25(notes_fts) AS rank
                FROM notes_fts
                JOIN notes ON notes.id = notes_fts.note_id
                WHERE notes_fts MATCH ?
                  AND notes.deleted = 0
                ORDER BY rank
                LIMIT ?
            """

            return try SearchResult.fetchAll(db, sql: sql, arguments: ["\"\(escapedQuery)\"*", limit])
        }
    }

    /// Search notes using FTS5 and return full note records with snippets
    /// Returns notes with searchSnippet and searchRank populated
    nonisolated func searchNotesFullRecords(query: String, folderId: String? = nil, searchDeleted: Bool = false, limit: Int = 50) throws -> [NoteWithSearchInfo] {
        try poolForCRUD.read { db in
            // Escape FTS5 query for safety - wrap in quotes for phrase search
            let escapedQuery = query.replacingOccurrences(of: "\"", with: "\"\"")

            var sql = """
                SELECT
                    notes.*,
                    snippet(notes_fts, -1, '<mark>', '</mark>', '...', 32) AS search_snippet,
                    bm25(notes_fts) AS search_rank
                FROM notes_fts
                JOIN notes ON notes.id = notes_fts.note_id
                WHERE notes_fts MATCH ?
                  AND notes.deleted = ?
                  AND NOT EXISTS (SELECT 1 FROM tasks WHERE tasks.note_id = notes.id)
            """

            var arguments: [any DatabaseValueConvertible] = ["\"\(escapedQuery)\"*", searchDeleted ? 1 : 0]

            // Optionally filter by folder
            if let folderId {
                sql += " AND notes.folder_id = ?"
                arguments.append(folderId)
            }

            sql += " ORDER BY search_rank LIMIT ?"
            arguments.append(limit)

            return try NoteWithSearchInfo.fetchAll(db, sql: sql, arguments: StatementArguments(arguments))
        }
    }
}

// MARK: - Note Sync State Operations

extension DatabaseManager {
    /// Fetch the cached sync state for a note
    nonisolated func fetchNoteSyncState(noteId: String, sdId: String) throws -> NoteSyncStateRecord? {
        try poolForCRUD.read { db in
            try NoteSyncStateRecord
                .filter(NoteSyncStateRecord.Columns.noteId == noteId)
                .filter(NoteSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Save or update the sync state for a note
    nonisolated func saveNoteSyncState(_ record: NoteSyncStateRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }

    /// Delete the sync state for a note (e.g., when note is deleted or cache is invalidated)
    nonisolated func deleteNoteSyncState(noteId: String, sdId: String) throws {
        try poolForCRUD.write { db in
            try db.execute(
                sql: "DELETE FROM note_sync_state WHERE note_id = ? AND sd_id = ?",
                arguments: [noteId, sdId]
            )
        }
    }
}


// MARK: - Note Headings Cache

extension DatabaseManager {
    /// Get headings for a note from the cached headings_json column
    nonisolated func getHeadingsForNote(id: String) throws -> [HeadingInfo] {
        try poolForCRUD.read { db in
            guard let jsonString = try String.fetchOne(db, sql: """
                SELECT headings_json FROM notes WHERE id = ?
            """, arguments: [id]) else {
                return []
            }
            guard let data = jsonString.data(using: .utf8),
                  let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
                return []
            }
            return array.compactMap { dict in
                guard let headingId = dict["id"] as? String,
                      let text = dict["text"] as? String,
                      let level = dict["level"] as? Int else {
                    return nil
                }
                return HeadingInfo(id: headingId, text: text, level: level)
            }
        }
    }

    /// Check whether headings_json has been populated (non-NULL) for a note.
    /// Returns true if the column has any value (including "[]"), false if NULL or note not found.
    nonisolated func hasHeadingsJson(noteId: String) throws -> Bool {
        try poolForCRUD.read { db in
            let count = try Int.fetchOne(db, sql: """
                SELECT COUNT(*) FROM notes WHERE id = ? AND headings_json IS NOT NULL
            """, arguments: [noteId]) ?? 0
            return count > 0
        }
    }

    /// Update just the headings_json for a note (lightweight, no full upsert needed)
    nonisolated func upsertNoteHeadings(noteId: String, headingsJson: String?) throws {
        try poolForCRUD.write { db in
            try db.execute(
                sql: "UPDATE notes SET headings_json = ? WHERE id = ?",
                arguments: [headingsJson, noteId]
            )
        }
    }
}

// MARK: - Comments

extension DatabaseManager {
    /// Get comment threads for a note/task
    nonisolated func getCommentThreads(noteId: String) throws -> [CommentThreadRecord] {
        try poolForCRUD.read { db in
            try CommentThreadRecord
                .filter(CommentThreadRecord.Columns.noteId == noteId)
                .order(CommentThreadRecord.Columns.created.asc)
                .fetchAll(db)
        }
    }

    /// Get replies for a comment thread
    nonisolated func getCommentReplies(threadId: String) throws -> [CommentReplyRecord] {
        try poolForCRUD.read { db in
            try CommentReplyRecord
                .filter(CommentReplyRecord.Columns.threadId == threadId)
                .order(CommentReplyRecord.Columns.created.asc)
                .fetchAll(db)
        }
    }

    /// Get comment count for a note/task
    nonisolated func getCommentCount(noteId: String) throws -> Int {
        try poolForCRUD.read { db in
            try Int.fetchOne(db, sql: """
                SELECT COUNT(*) FROM comment_threads WHERE note_id = ?
            """, arguments: [noteId]) ?? 0
        }
    }

    /// Upsert a comment thread
    nonisolated func upsertCommentThread(_ record: CommentThreadRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }

    /// Delete a comment thread by ID (cascades to replies)
    nonisolated func deleteCommentThread(id: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM comment_threads WHERE id = ?", arguments: [id])
        }
    }

    /// Delete all comment threads for a note (for sync refresh)
    nonisolated func deleteCommentThreadsForNote(noteId: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM comment_threads WHERE note_id = ?", arguments: [noteId])
        }
    }

    /// Upsert a comment reply
    nonisolated func upsertCommentReply(_ record: CommentReplyRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }

    /// Delete all replies for a thread
    nonisolated func deleteCommentRepliesForThread(threadId: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM comment_replies WHERE thread_id = ?", arguments: [threadId])
        }
    }
}

// MARK: - Database Observation (Notes & Folders)

extension DatabaseManager {
    /// Observe notes in a specific folder
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesByFolder observation
    nonisolated func observeNotesByFolder(folderId: String?) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            if let folderId {
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.note_id
                    WHERE n.deleted = 0 AND t.note_id IS NULL AND n.folder_id = ?
                    ORDER BY n.pinned DESC, n.modified DESC
                """, arguments: [folderId])
            } else {
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.note_id
                    WHERE n.deleted = 0 AND t.note_id IS NULL AND n.folder_id IS NULL
                    ORDER BY n.pinned DESC, n.modified DESC
                """)
            }
        }
    }

    /// Observe all notes in a storage directory
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesBySd observation
    nonisolated func observeNotesBySd(sdId: String) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE n.deleted = 0 AND t.note_id IS NULL AND n.sd_id = ?
                ORDER BY n.pinned DESC, n.modified DESC
            """, arguments: [sdId])
        }
    }

    /// Observe all notes across all SDs
    /// Excludes notes that are actually tasks
    nonisolated func observeAllNotes() -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE n.deleted = 0 AND t.note_id IS NULL
                ORDER BY n.pinned DESC, n.modified DESC
            """)
        }
    }

    /// Observe deleted notes (Recently Deleted folder)
    /// Excludes notes that are actually tasks (those with a corresponding tasks table entry)
    nonisolated func observeDeletedNotes() -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            // Use SQL to exclude notes that have a task record
            // This prevents tasks from appearing in both the notes and tasks lists
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE n.deleted = 1 AND t.note_id IS NULL
                ORDER BY n.modified DESC
            """)
        }
    }

    /// Legacy observation method - use specific observe methods instead
    /// Excludes notes that are actually tasks (those with a corresponding tasks table entry)
    nonisolated func observeNotes(folderId: String? = nil, sdId: String? = nil) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            // Build SQL query to exclude notes that have a task record
            var conditions = ["n.deleted = 0", "t.note_id IS NULL"]
            var arguments: [DatabaseValueConvertible] = []

            if let folderId {
                conditions.append("n.folder_id = ?")
                arguments.append(folderId)
            }
            if let sdId {
                conditions.append("n.sd_id = ?")
                arguments.append(sdId)
            }

            let whereClause = conditions.joined(separator: " AND ")
            let sql = """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.note_id
                WHERE \(whereClause)
                ORDER BY n.pinned DESC, n.modified DESC
            """

            return try NoteRecord.fetchAll(db, sql: sql, arguments: StatementArguments(arguments))
        }
    }

    /// Observe folders for reactive updates
    nonisolated func observeFolders(sdId: String? = nil) -> ValueObservation<ValueReducers.Fetch<[FolderRecord]>> {
        ValueObservation.tracking { db in
            var request = FolderRecord.filter(FolderRecord.Columns.deleted == false)
            if let sdId {
                request = request.filter(FolderRecord.Columns.sdId == sdId)
            }
            return try request
                .order(FolderRecord.Columns.order.asc)
                .fetchAll(db)
        }
    }

    // MARK: - Tag Queries

    /// Fetch tag names with their usage counts (non-deleted notes only).
    /// Sorted by count descending, then name ascending.
    nonisolated func fetchTagCounts() throws -> [(name: String, count: Int)] {
        try poolForCRUD.read { db in
            let rows = try Row.fetchAll(db, sql: """
                SELECT t.name, COUNT(nt.note_id) as cnt
                FROM tags t
                JOIN note_tags nt ON t.id = nt.tag_id
                JOIN notes n ON nt.note_id = n.id
                WHERE n.deleted = 0
                GROUP BY t.id, t.name
                ORDER BY cnt DESC, t.name ASC
            """)
            return rows.map { row in
                (name: row["name"] as String, count: row["cnt"] as Int)
            }
        }
    }

    /// Tag names (as stored in `tags`) for the given notes, keyed by note ID.
    /// Notes without tags are absent from the result.
    nonisolated func fetchTagNames(forNoteIds noteIds: [String]) throws -> [String: [String]] {
        guard !noteIds.isEmpty else { return [:] }
        return try poolForCRUD.read { db in
            var result: [String: [String]] = [:]
            // Chunk to stay under SQLite's bound-variable limit
            for start in stride(from: 0, to: noteIds.count, by: 500) {
                let chunk = Array(noteIds[start..<min(start + 500, noteIds.count)])
                let placeholders = chunk.map { _ in "?" }.joined(separator: ",")
                let rows = try Row.fetchAll(db, sql: """
                    SELECT nt.note_id, t.name
                    FROM note_tags nt
                    JOIN tags t ON t.id = nt.tag_id
                    WHERE nt.note_id IN (\(placeholders))
                """, arguments: StatementArguments(chunk))
                for row in rows {
                    result[row["note_id"] as String, default: []].append(row["name"] as String)
                }
            }
            return result
        }
    }
}

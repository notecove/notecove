import Foundation
import GRDB

// MARK: - Embedding Operations

extension DatabaseManager {

    /// Fetch all embeddings for a given note (used by tests).
    nonisolated func fetchEmbeddings(noteId: String) throws -> [NoteEmbeddingRecord] {
        try poolForCRUD.read { db in
            try NoteEmbeddingRecord
                .filter(NoteEmbeddingRecord.Columns.noteId == noteId)
                .fetchAll(db)
        }
    }

    /// Fetch a single embedding row by its composite ID.
    nonisolated func fetchEmbedding(id: String) throws -> NoteEmbeddingRecord? {
        try poolForCRUD.read { db in
            try NoteEmbeddingRecord.fetchOne(db, key: id)
        }
    }

    /// Upsert (insert or replace) an embedding record.
    nonisolated func upsertEmbedding(_ record: NoteEmbeddingRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }

    /// Fetch all non-deleted notes that have no rows in note_section_embeddings.
    /// Mirrors the desktop `indexNotesWithMissingEmbeddings` query.
    nonisolated func fetchNotesWithoutEmbeddings() throws -> [NoteRecord] {
        try poolForCRUD.read { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN note_section_embeddings nse ON n.id = nse.note_id
                WHERE n.deleted = 0 AND nse.note_id IS NULL
            """)
        }
    }

    /// Fetch all embeddings for non-deleted notes, optionally filtered by folder or SD.
    /// Used by SemanticSearchService for brute-force cosine similarity ranking.
    nonisolated func fetchEmbeddingsForSearch(folderId: String? = nil, sdId: String? = nil) throws -> [NoteEmbeddingRecord] {
        try poolForCRUD.read { db in
            var sql = """
                SELECT nse.* FROM note_section_embeddings nse
                JOIN notes n ON n.id = nse.note_id
                WHERE n.deleted = 0
            """
            var arguments: [DatabaseValueConvertible] = []
            if let folderId {
                sql += " AND n.folder_id = ?"
                arguments.append(folderId)
            }
            if let sdId {
                sql += " AND n.sd_id = ?"
                arguments.append(sdId)
            }
            return try NoteEmbeddingRecord.fetchAll(db, sql: sql, arguments: StatementArguments(arguments))
        }
    }
}

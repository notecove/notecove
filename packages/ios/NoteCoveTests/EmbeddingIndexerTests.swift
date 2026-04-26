import XCTest
@testable import NoteCove
import GRDB

/// Tests for EmbeddingIndexer using an in-memory database and a mock embedder.
@MainActor
final class EmbeddingIndexerTests: XCTestCase {

    var testDatabaseURL: URL!
    var mockEmbedder: MockEmbedder!
    var indexer: EmbeddingIndexer!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("embedding-test-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        mockEmbedder = MockEmbedder()
        indexer = EmbeddingIndexer(embedder: mockEmbedder)

        // Insert a test note
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-1",
            title: "Test Note",
            sdId: "sd-1",
            folderId: nil,
            created: 1_000_000,
            modified: 1_000_000,
            deleted: false,
            pinned: false,
            contentPreview: "Test content",
            contentText: "Test content for embedding."
        ))
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - indexNote stores embeddings

    func testIndexNoteStoresEmbedding() async throws {
        try await indexer.indexNote(id: "note-1", sdId: "sd-1",
                                     content: "Test content for embedding.")

        let stored = try DatabaseManager.shared.fetchEmbeddings(noteId: "note-1")
        XCTAssertFalse(stored.isEmpty, "Embedding should be stored after indexing")
        XCTAssertEqual(stored.first?.noteId, "note-1")
        XCTAssertEqual(stored.first?.modelVersion, EmbeddingService.modelVersion)
        XCTAssertEqual(mockEmbedder.callCount, 1)
    }

    // MARK: - Content hash deduplication

    func testReindexSameContentSkipsEmbedding() async throws {
        let content = "Test content for embedding."
        try await indexer.indexNote(id: "note-1", sdId: "sd-1", content: content)
        XCTAssertEqual(mockEmbedder.callCount, 1)

        // Second call with same content should skip
        try await indexer.indexNote(id: "note-1", sdId: "sd-1", content: content)
        XCTAssertEqual(mockEmbedder.callCount, 1, "Same content hash should skip re-embedding")
    }

    func testReindexChangedContentUpdatesEmbedding() async throws {
        try await indexer.indexNote(id: "note-1", sdId: "sd-1",
                                     content: "Original content.")
        XCTAssertEqual(mockEmbedder.callCount, 1)

        try await indexer.indexNote(id: "note-1", sdId: "sd-1",
                                     content: "Updated content is different.")
        XCTAssertEqual(mockEmbedder.callCount, 2, "Changed content should trigger re-embedding")
    }

    // MARK: - indexMissingNotes

    func testIndexMissingNotesIndexesUnindexedNotes() async throws {
        // note-1 has no embedding yet
        try await indexer.indexMissingNotes()
        let stored = try DatabaseManager.shared.fetchEmbeddings(noteId: "note-1")
        XCTAssertFalse(stored.isEmpty, "indexMissingNotes should index unindexed notes")
    }

    func testIndexMissingNotesSkipsAlreadyIndexed() async throws {
        try await indexer.indexNote(id: "note-1", sdId: "sd-1",
                                     content: "Test content for embedding.")
        let countAfterFirst = mockEmbedder.callCount

        try await indexer.indexMissingNotes()
        XCTAssertEqual(mockEmbedder.callCount, countAfterFirst,
                       "indexMissingNotes should skip already-indexed notes")
    }

    // MARK: - Respects semanticSearchEnabled

    func testIndexNoteRespectsDisabledSetting() async throws {
        try DatabaseManager.shared.setSemanticSearchEnabled(false)
        defer { try? DatabaseManager.shared.setSemanticSearchEnabled(true) }

        try await indexer.indexNote(id: "note-1", sdId: "sd-1",
                                     content: "Test content for embedding.")
        XCTAssertEqual(mockEmbedder.callCount, 0, "Should not embed when semantic search is disabled")
    }

    func testIndexMissingNotesRespectsDisabledSetting() async throws {
        try DatabaseManager.shared.setSemanticSearchEnabled(false)
        defer { try? DatabaseManager.shared.setSemanticSearchEnabled(true) }

        try await indexer.indexMissingNotes()
        XCTAssertEqual(mockEmbedder.callCount, 0, "Should not embed when semantic search is disabled")
    }
}

// MARK: - Mock

final class MockEmbedder: EmbedderProtocol, @unchecked Sendable {
    var callCount = 0
    var vectorToReturn: [Float] = [Float](repeating: 0.1, count: 384)

    func embed(_ text: String) async throws -> [Float] {
        callCount += 1
        return vectorToReturn
    }
}

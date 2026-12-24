import XCTest
@testable import NoteCove
import GRDB

@MainActor
final class SemanticSearchServiceTests: XCTestCase {

    var testDatabaseURL: URL!
    var mockEmbedder: MockEmbedder!
    var service: SemanticSearchService!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("semantic-search-test-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        mockEmbedder = MockEmbedder()
        service = SemanticSearchService(embedder: mockEmbedder)

        // Insert two non-deleted notes
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-A", title: "Alpha", sdId: "sd-1", folderId: nil,
            created: 1_000_000, modified: 1_000_000, deleted: false, pinned: false,
            contentPreview: "Alpha content", contentText: "Alpha content"
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-B", title: "Beta", sdId: "sd-1", folderId: "folder-1",
            created: 1_000_001, modified: 1_000_001, deleted: false, pinned: false,
            contentPreview: "Beta content", contentText: "Beta content"
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-deleted", title: "Deleted", sdId: "sd-1", folderId: nil,
            created: 1_000_002, modified: 1_000_002, deleted: true, pinned: false,
            contentPreview: "Deleted content", contentText: "Deleted content"
        ))

        // note-A embedding: unit vector along dim 0
        let vecA = makeUnitVector(dim: 384, hotIndex: 0)
        try DatabaseManager.shared.upsertEmbedding(NoteEmbeddingRecord(
            id: "note-A-0", noteId: "note-A", sdId: "sd-1",
            heading: nil, headingId: nil, sectionIndex: 0,
            contentHash: "hash-A", modelVersion: EmbeddingService.modelVersion,
            embedding: NoteEmbeddingRecord.data(from: vecA),
            embeddedAt: 1_000_000
        ))

        // note-B embedding: unit vector along dim 1
        let vecB = makeUnitVector(dim: 384, hotIndex: 1)
        try DatabaseManager.shared.upsertEmbedding(NoteEmbeddingRecord(
            id: "note-B-0", noteId: "note-B", sdId: "sd-1",
            heading: nil, headingId: nil, sectionIndex: 0,
            contentHash: "hash-B", modelVersion: EmbeddingService.modelVersion,
            embedding: NoteEmbeddingRecord.data(from: vecB),
            embeddedAt: 1_000_001
        ))

        // note-deleted embedding: should be excluded from results
        let vecD = makeUnitVector(dim: 384, hotIndex: 2)
        try DatabaseManager.shared.upsertEmbedding(NoteEmbeddingRecord(
            id: "note-deleted-0", noteId: "note-deleted", sdId: "sd-1",
            heading: nil, headingId: nil, sectionIndex: 0,
            contentHash: "hash-D", modelVersion: EmbeddingService.modelVersion,
            embedding: NoteEmbeddingRecord.data(from: vecD),
            embeddedAt: 1_000_002
        ))
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Basic ranking

    func testSearchReturnsNotesRankedBySimilarity() async throws {
        // Query embedding aligns with note-A (hot at dim 0)
        mockEmbedder.vectorToReturn = makeUnitVector(dim: 384, hotIndex: 0)

        let results = try await service.search(query: "anything")
        XCTAssertFalse(results.isEmpty, "Should return at least one result")
        XCTAssertEqual(results.first?.noteId, "note-A", "note-A should rank first")
        XCTAssertEqual(mockEmbedder.callCount, 1)
    }

    func testTopResultHasSimilarityNearOne() async throws {
        mockEmbedder.vectorToReturn = makeUnitVector(dim: 384, hotIndex: 0)

        let results = try await service.search(query: "anything")
        XCTAssertEqual(Double(results.first?.similarity ?? 0), 1.0, accuracy: 0.001,
                       "Exact match should have cosine similarity ≈ 1.0")
    }

    func testResultsAreSortedDescendingBySimilarity() async throws {
        mockEmbedder.vectorToReturn = makeUnitVector(dim: 384, hotIndex: 0)

        let results = try await service.search(query: "anything")
        for i in 0..<(results.count - 1) {
            XCTAssertGreaterThanOrEqual(results[i].similarity, results[i + 1].similarity,
                                        "Results should be sorted by similarity descending")
        }
    }

    // MARK: - Deleted note exclusion

    func testDeletedNotesAreExcluded() async throws {
        mockEmbedder.vectorToReturn = makeUnitVector(dim: 384, hotIndex: 2)  // Matches deleted note

        let results = try await service.search(query: "anything")
        let noteIds = results.map { $0.noteId }
        XCTAssertFalse(noteIds.contains("note-deleted"), "Deleted notes must be excluded")
    }

    // MARK: - Folder filtering

    func testFolderFilterRestrictsResults() async throws {
        mockEmbedder.vectorToReturn = makeUnitVector(dim: 384, hotIndex: 0)  // Prefers note-A (no folder)

        let results = try await service.search(query: "anything", folderId: "folder-1")
        let noteIds = results.map { $0.noteId }
        XCTAssertFalse(noteIds.contains("note-A"), "note-A is not in folder-1 and should be excluded")
        XCTAssertTrue(noteIds.contains("note-B"), "note-B is in folder-1 and should be included")
    }

    // MARK: - Limit

    func testLimitCapsResults() async throws {
        mockEmbedder.vectorToReturn = makeUnitVector(dim: 384, hotIndex: 0)

        let results = try await service.search(query: "anything", limit: 1)
        XCTAssertLessThanOrEqual(results.count, 1, "Limit should cap results")
    }

    // MARK: - Respects semanticSearchEnabled

    func testSearchRespectsDisabledSetting() async throws {
        try DatabaseManager.shared.setSemanticSearchEnabled(false)
        defer { try? DatabaseManager.shared.setSemanticSearchEnabled(true) }

        mockEmbedder.vectorToReturn = makeUnitVector(dim: 384, hotIndex: 0)
        let results = try await service.search(query: "anything")
        XCTAssertTrue(results.isEmpty, "Should return no results when semantic search is disabled")
        XCTAssertEqual(mockEmbedder.callCount, 0, "Should not embed when semantic search is disabled")
    }

    // MARK: - Helpers

    private func makeUnitVector(dim: Int, hotIndex: Int) -> [Float] {
        var v = [Float](repeating: 0, count: dim)
        v[hotIndex] = 1.0
        return v
    }
}

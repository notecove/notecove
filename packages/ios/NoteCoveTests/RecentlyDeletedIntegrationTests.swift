import XCTest
@testable import NoteCove

@MainActor
final class RecentlyDeletedIntegrationTests: XCTestCase {
    var testDatabaseURL: URL!
    var crdtManager: CRDTManager!
    var dbManager: DatabaseManager!

    override func setUpWithError() throws {
        // Create a temporary database for testing
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-recently-deleted-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        dbManager = DatabaseManager.shared
        crdtManager = CRDTManager.shared
    }

    override func tearDownWithError() throws {
        // Clean up test database
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Recently Deleted Tests

    /// Test that observeDeletedNotes returns only deleted notes
    func testRecentlyDeletedFolderShowsOnlyDeletedNotes() throws {
        // Create two notes: one active, one deleted
        let activeNote = NoteRecord(
            id: "active-note",
            title: "Active Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "This is an active note",
            contentText: "This is an active note content"
        )

        let deletedNote = NoteRecord(
            id: "deleted-note",
            title: "Deleted Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,
            pinned: false,
            contentPreview: "This is a deleted note",
            contentText: "This is a deleted note content"
        )

        try dbManager.upsertNote(activeNote)
        try dbManager.upsertNote(deletedNote)

        // Verify active notes query excludes deleted
        let activeNotes = try dbManager.getAllNotes()
        XCTAssertEqual(activeNotes.count, 1, "getAllNotes should return 1 active note")
        XCTAssertEqual(activeNotes.first?.id, "active-note")

        // Verify deleted notes query includes only deleted
        let observation = dbManager.observeDeletedNotes()
        let expectation = XCTestExpectation(description: "Observe deleted notes")
        var receivedNotes: [NoteRecord] = []

        let cancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                XCTFail("Observation error: \(error)")
            },
            onChange: { notes in
                receivedNotes = notes
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        cancellable.cancel()

        XCTAssertEqual(receivedNotes.count, 1, "Recently Deleted should show 1 deleted note")
        XCTAssertEqual(receivedNotes.first?.id, "deleted-note")
        XCTAssertEqual(receivedNotes.first?.deleted, true)
    }

    /// Test that Recently Deleted folder ID is correctly identified
    func testRecentlyDeletedFolderIdIsIdentified() {
        let bridge = SharedUtilitiesBridge.shared

        // Get Recently Deleted folder ID
        let recentlyDeletedId = bridge.getRecentlyDeletedFolderId(sdId: nil)
        print("[Test] Recently Deleted folder ID: \(recentlyDeletedId)")

        // Verify it's identified as Recently Deleted
        let isRecentlyDeleted = bridge.isRecentlyDeletedFolder(folderId: recentlyDeletedId)
        XCTAssertTrue(isRecentlyDeleted, "Recently Deleted folder ID should be identified as such")

        // Verify regular folder IDs are not identified as Recently Deleted
        let regularFolderId = "folder-123"
        let isRegularFolder = bridge.isRecentlyDeletedFolder(folderId: regularFolderId)
        XCTAssertFalse(isRegularFolder, "Regular folder should not be identified as Recently Deleted")
    }

    /// Test the full flow: create note -> delete -> verify it appears in Recently Deleted
    func testNoteAppearsInRecentlyDeletedAfterDeletion() throws {
        // Create a storage directory record
        let sd = StorageDirRecord(
            id: "test-sd",
            name: "Test SD",
            path: "/tmp/test",
            uuid: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: true
        )
        try dbManager.upsertStorageDir(sd)

        // Create a note
        let note = NoteRecord(
            id: "test-note",
            title: "Test Note",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Test content",
            contentText: "Test content"
        )
        try dbManager.upsertNote(note)

        // Verify it's in active notes
        let activeNotesBefore = try dbManager.getAllNotes()
        XCTAssertEqual(activeNotesBefore.count, 1)
        XCTAssertEqual(activeNotesBefore.first?.deleted, false)

        // Delete the note
        var deletedNote = note
        deletedNote.deleted = true
        deletedNote.modified = Int64(Date().timeIntervalSince1970 * 1000)
        try dbManager.upsertNote(deletedNote)

        // Verify it's no longer in active notes
        let activeNotesAfter = try dbManager.getAllNotes()
        XCTAssertEqual(activeNotesAfter.count, 0, "Active notes should be empty after deletion")

        // Verify it appears in Recently Deleted
        let observation = dbManager.observeDeletedNotes()
        let expectation = XCTestExpectation(description: "Observe deleted notes")
        var receivedNotes: [NoteRecord] = []

        let cancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                XCTFail("Observation error: \(error)")
            },
            onChange: { notes in
                receivedNotes = notes
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        cancellable.cancel()

        XCTAssertEqual(receivedNotes.count, 1, "Recently Deleted should contain the deleted note")
        XCTAssertEqual(receivedNotes.first?.id, "test-note")
        XCTAssertEqual(receivedNotes.first?.deleted, true)
    }

    /// Test that search respects the deleted flag
    func testSearchInRecentlyDeleted() throws {
        // Create searchable notes
        let activeNote = NoteRecord(
            id: "active-searchable",
            title: "Active Searchable Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "keyword",
            contentText: "This note contains the keyword"
        )

        let deletedNote = NoteRecord(
            id: "deleted-searchable",
            title: "Deleted Searchable Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,
            pinned: false,
            contentPreview: "keyword",
            contentText: "This deleted note contains the keyword"
        )

        try dbManager.upsertNote(activeNote)
        try dbManager.upsertNote(deletedNote)

        // Search in active notes (searchDeleted = false)
        let activeResults = try dbManager.searchNotesFullRecords(
            query: "keyword",
            searchDeleted: false
        )
        XCTAssertEqual(activeResults.count, 1, "Active search should find 1 note")
        XCTAssertEqual(activeResults.first?.id, "active-searchable")

        // Search in Recently Deleted (searchDeleted = true)
        let deletedResults = try dbManager.searchNotesFullRecords(
            query: "keyword",
            searchDeleted: true
        )
        XCTAssertEqual(deletedResults.count, 1, "Deleted search should find 1 note")
        XCTAssertEqual(deletedResults.first?.id, "deleted-searchable")
    }

    /// Test the navigation title logic for Recently Deleted
    func testNavigationTitleForRecentlyDeleted() {
        let bridge = SharedUtilitiesBridge.shared
        let recentlyDeletedId = bridge.getRecentlyDeletedFolderId(sdId: nil)

        // Create a synthetic Recently Deleted folder (like FolderTreeView does)
        let recentlyDeletedFolder = Folder(
            id: recentlyDeletedId,
            sdId: "",
            name: "Recently Deleted",
            parentId: nil,
            order: 0
        )

        // Verify it's identified correctly
        let isRecentlyDeleted = bridge.isRecentlyDeletedFolder(folderId: recentlyDeletedFolder.id)
        XCTAssertTrue(isRecentlyDeleted, "Synthetic folder should be identified as Recently Deleted")

        print("[Test] Created synthetic folder with ID: \(recentlyDeletedFolder.id)")
        print("[Test] Is Recently Deleted: \(isRecentlyDeleted)")
        print("[Test] Folder name: \(recentlyDeletedFolder.name)")
    }
}

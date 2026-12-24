import XCTest
@testable import NoteCove
import GRDB

@MainActor
final class DatabaseTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        // Create a temporary database for testing
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        // Clean up test database
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Note Tests

    func testInsertAndFetchNote() throws {
        let note = NoteRecord(
            id: "note-1",
            title: "Test Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Preview text",
            contentText: "Full content text for searching"
        )

        try DatabaseManager.shared.upsertNote(note)

        let fetched = try DatabaseManager.shared.fetchNote(id: "note-1")
        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.title, "Test Note")
        XCTAssertEqual(fetched?.contentPreview, "Preview text")
    }

    func testFetchNotesFilteredByFolder() throws {
        let note1 = NoteRecord(
            id: "note-1",
            title: "Note in folder",
            sdId: "sd-1",
            folderId: "folder-1",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )

        let note2 = NoteRecord(
            id: "note-2",
            title: "Note without folder",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )

        try DatabaseManager.shared.upsertNote(note1)
        try DatabaseManager.shared.upsertNote(note2)

        let allNotes = try DatabaseManager.shared.fetchNotes()
        XCTAssertEqual(allNotes.count, 2)

        let folderNotes = try DatabaseManager.shared.fetchNotes(folderId: "folder-1")
        XCTAssertEqual(folderNotes.count, 1)
        XCTAssertEqual(folderNotes.first?.title, "Note in folder")
    }

    func testPinnedNotesOrderedFirst() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        let unpinnedNote = NoteRecord(
            id: "note-1",
            title: "Unpinned",
            sdId: "sd-1",
            folderId: nil,
            created: now,
            modified: now + 1000, // Modified later
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )

        let pinnedNote = NoteRecord(
            id: "note-2",
            title: "Pinned",
            sdId: "sd-1",
            folderId: nil,
            created: now,
            modified: now, // Modified earlier
            deleted: false,
            pinned: true,
            contentPreview: "",
            contentText: ""
        )

        try DatabaseManager.shared.upsertNote(unpinnedNote)
        try DatabaseManager.shared.upsertNote(pinnedNote)

        let notes = try DatabaseManager.shared.fetchNotes()
        XCTAssertEqual(notes.count, 2)
        XCTAssertEqual(notes.first?.title, "Pinned") // Pinned comes first despite older modified
    }

    func testSoftDeleteNote() throws {
        let note = NoteRecord(
            id: "note-1",
            title: "To Delete",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )

        try DatabaseManager.shared.upsertNote(note)
        try DatabaseManager.shared.softDeleteNote(id: "note-1")

        // Should not appear in normal fetch
        let notes = try DatabaseManager.shared.fetchNotes()
        XCTAssertEqual(notes.count, 0)

        // Should appear when including deleted
        let allNotes = try DatabaseManager.shared.fetchNotes(includeDeleted: true)
        XCTAssertEqual(allNotes.count, 1)
        XCTAssertTrue(allNotes.first?.deleted ?? false)
    }

    // MARK: - Folder Tests

    func testInsertAndFetchFolder() throws {
        let folder = FolderRecord(
            id: "folder-1",
            name: "Work",
            parentId: nil,
            sdId: "sd-1",
            order: 0,
            deleted: false
        )

        try DatabaseManager.shared.upsertFolder(folder)

        let fetched = try DatabaseManager.shared.fetchFolder(id: "folder-1")
        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.name, "Work")
    }

    func testFoldersOrderedByOrder() throws {
        let folder1 = FolderRecord(id: "f1", name: "Third", parentId: nil, sdId: "sd-1", order: 2, deleted: false)
        let folder2 = FolderRecord(id: "f2", name: "First", parentId: nil, sdId: "sd-1", order: 0, deleted: false)
        let folder3 = FolderRecord(id: "f3", name: "Second", parentId: nil, sdId: "sd-1", order: 1, deleted: false)

        try DatabaseManager.shared.upsertFolder(folder1)
        try DatabaseManager.shared.upsertFolder(folder2)
        try DatabaseManager.shared.upsertFolder(folder3)

        let folders = try DatabaseManager.shared.fetchFolders()
        XCTAssertEqual(folders.map(\.name), ["First", "Second", "Third"])
    }

    // MARK: - Storage Directory Tests

    func testStorageDirectoryActiveState() throws {
        let sd1 = StorageDirRecord(
            id: "sd-1",
            name: "Primary",
            path: "/path/to/sd1",
            uuid: "uuid-1",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: true,
            keepDownloaded: false
        )

        let sd2 = StorageDirRecord(
            id: "sd-2",
            name: "Secondary",
            path: "/path/to/sd2",
            uuid: "uuid-2",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: false,
            keepDownloaded: false
        )

        try DatabaseManager.shared.upsertStorageDir(sd1)
        try DatabaseManager.shared.upsertStorageDir(sd2)

        var active = try DatabaseManager.shared.fetchActiveStorageDir()
        XCTAssertEqual(active?.id, "sd-1")

        // Switch active
        try DatabaseManager.shared.setActiveStorageDir(id: "sd-2")
        active = try DatabaseManager.shared.fetchActiveStorageDir()
        XCTAssertEqual(active?.id, "sd-2")
    }

    func testMultipleStorageDirectoriesWithSameName() throws {
        // Regression test: Multiple SDs can have the same name (e.g., both named "NoteCove")
        // This was previously broken due to a UNIQUE constraint on the name column
        let sd1 = StorageDirRecord(
            id: "sd-same-name-1",
            name: "NoteCove",
            path: "/path/to/sd-same-1",
            uuid: "uuid-same-1",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: true,
            keepDownloaded: false
        )

        let sd2 = StorageDirRecord(
            id: "sd-same-name-2",
            name: "NoteCove",  // Same name as sd1
            path: "/path/to/sd-same-2",
            uuid: "uuid-same-2",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: false,
            keepDownloaded: false
        )

        // Both should save without error
        try DatabaseManager.shared.upsertStorageDir(sd1)
        try DatabaseManager.shared.upsertStorageDir(sd2)

        // Verify both exist
        let allSDs = try DatabaseManager.shared.fetchStorageDirs()
        let sameNameSDs = allSDs.filter { $0.name == "NoteCove" }
        XCTAssertEqual(sameNameSDs.count, 2)
    }

    // MARK: - Storage Directory keepDownloaded Tests

    func testStorageDirKeepDownloadedDefaultsFalse() throws {
        let sd = StorageDirRecord(
            id: "sd-kd-1",
            name: "Cloud SD",
            path: "/path/to/cloud-sd",
            uuid: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: false,
            keepDownloaded: false
        )

        try DatabaseManager.shared.upsertStorageDir(sd)

        let fetched = try DatabaseManager.shared.fetchStorageDir(id: "sd-kd-1")
        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.keepDownloaded, false)
    }

    func testStorageDirKeepDownloadedPersistsTrue() throws {
        let sd = StorageDirRecord(
            id: "sd-kd-2",
            name: "Cloud SD Kept",
            path: "/path/to/cloud-sd-kept",
            uuid: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: false,
            keepDownloaded: true
        )

        try DatabaseManager.shared.upsertStorageDir(sd)

        let fetched = try DatabaseManager.shared.fetchStorageDir(id: "sd-kd-2")
        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.keepDownloaded, true)
    }

    func testStorageDirKeepDownloadedUpdatable() throws {
        // Start with keepDownloaded = false
        var sd = StorageDirRecord(
            id: "sd-kd-3",
            name: "Updatable SD",
            path: "/path/to/updatable-sd",
            uuid: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: false,
            keepDownloaded: false
        )

        try DatabaseManager.shared.upsertStorageDir(sd)

        // Update to keepDownloaded = true
        sd.keepDownloaded = true
        try DatabaseManager.shared.upsertStorageDir(sd)

        let fetched = try DatabaseManager.shared.fetchStorageDir(id: "sd-kd-3")
        XCTAssertEqual(fetched?.keepDownloaded, true)
    }

    // MARK: - App State Tests

    func testAppStateStorage() throws {
        try DatabaseManager.shared.setAppState(key: .instanceId, value: "test-instance")

        let value = try DatabaseManager.shared.getAppState(key: .instanceId)
        XCTAssertEqual(value, "test-instance")
    }

    func testAppStateUpdate() throws {
        try DatabaseManager.shared.setAppState(key: .themeMode, value: "light")
        try DatabaseManager.shared.setAppState(key: .themeMode, value: "dark")

        let value = try DatabaseManager.shared.getAppState(key: .themeMode)
        XCTAssertEqual(value, "dark")
    }

    // MARK: - FTS5 Search Tests

    func testFullTextSearch() throws {
        let note1 = NoteRecord(
            id: "note-1",
            title: "Swift Programming",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Learn Swift",
            contentText: "Swift is a powerful programming language for iOS and macOS development"
        )

        let note2 = NoteRecord(
            id: "note-2",
            title: "Python Basics",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Learn Python",
            contentText: "Python is a versatile programming language for data science"
        )

        try DatabaseManager.shared.upsertNote(note1)
        try DatabaseManager.shared.upsertNote(note2)

        // Search for Swift
        let swiftResults = try DatabaseManager.shared.searchNotes(query: "Swift")
        XCTAssertEqual(swiftResults.count, 1)
        XCTAssertEqual(swiftResults.first?.noteId, "note-1")

        // Search for programming (should find both)
        let programmingResults = try DatabaseManager.shared.searchNotes(query: "programming")
        XCTAssertEqual(programmingResults.count, 2)
    }

    func testSearchExcludesDeletedNotes() throws {
        let note = NoteRecord(
            id: "note-1",
            title: "Deleted Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: "searchable content"
        )

        try DatabaseManager.shared.upsertNote(note)
        try DatabaseManager.shared.softDeleteNote(id: "note-1")

        let results = try DatabaseManager.shared.searchNotes(query: "searchable")
        XCTAssertEqual(results.count, 0)
    }

    func testSearchNotesFullRecordsReturnsSnippet() throws {
        let note = NoteRecord(
            id: "note-snippet",
            title: "Important Meeting Notes",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: true,
            contentPreview: "Meeting with team",
            contentText: "We discussed the important project roadmap and decided on key milestones"
        )

        try DatabaseManager.shared.upsertNote(note)

        let results = try DatabaseManager.shared.searchNotesFullRecords(query: "important")

        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "note-snippet")
        XCTAssertEqual(results.first?.title, "Important Meeting Notes")
        XCTAssertEqual(results.first?.pinned, true)
        XCTAssertEqual(results.first?.contentPreview, "Meeting with team")

        // Verify snippet contains <mark> tags for highlighting
        XCTAssertNotNil(results.first?.searchSnippet)
        XCTAssertTrue(results.first?.searchSnippet.contains("<mark>") ?? false, "Snippet should contain highlight marks")
        XCTAssertTrue(results.first?.searchSnippet.contains("</mark>") ?? false, "Snippet should contain closing marks")

        // Verify rank is present (BM25 returns negative values, more negative = better)
        XCTAssertNotNil(results.first?.searchRank)
    }

    func testSearchNotesFullRecordsWithFolderFilter() throws {
        let note1 = NoteRecord(
            id: "note-in-folder",
            title: "Note in Work Folder",
            sdId: "sd-1",
            folderId: "work-folder",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: "Project documentation and specs"
        )

        let note2 = NoteRecord(
            id: "note-no-folder",
            title: "Unfiled Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: "Project ideas and brainstorming"
        )

        try DatabaseManager.shared.upsertNote(note1)
        try DatabaseManager.shared.upsertNote(note2)

        // Search without folder filter - should find both
        let allResults = try DatabaseManager.shared.searchNotesFullRecords(query: "Project")
        XCTAssertEqual(allResults.count, 2)

        // Search with folder filter - should find only the one in the folder
        let folderResults = try DatabaseManager.shared.searchNotesFullRecords(query: "Project", folderId: "work-folder")
        XCTAssertEqual(folderResults.count, 1)
        XCTAssertEqual(folderResults.first?.id, "note-in-folder")
    }

    // MARK: - Note Model Conversion Tests (Phase 1)

    func testNoteFromNoteRecordConversion() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let record = NoteRecord(
            id: "test-note-id",
            title: "Test Title",
            sdId: "sd-1",
            folderId: "folder-123",
            created: now - 10000,
            modified: now,
            deleted: false,
            pinned: true,
            contentPreview: "This is a preview",
            contentText: "Full content"
        )

        let note = Note(from: record)

        XCTAssertEqual(note.id, "test-note-id")
        XCTAssertEqual(note.title, "Test Title")
        XCTAssertEqual(note.preview, "This is a preview")
        XCTAssertEqual(note.folderId, "folder-123")
        XCTAssertTrue(note.isPinned)
        // Verify date conversion (ms to Date)
        XCTAssertEqual(note.modifiedAt.timeIntervalSince1970, Double(now) / 1000, accuracy: 0.001)
        XCTAssertEqual(note.createdAt.timeIntervalSince1970, Double(now - 10000) / 1000, accuracy: 0.001)
    }

    func testNoteFromNoteRecordWithNilFolder() throws {
        let record = NoteRecord(
            id: "note-no-folder",
            title: "Unfiled Note",
            sdId: "sd-1",
            folderId: nil,
            created: 1000000,
            modified: 2000000,
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )

        let note = Note(from: record)

        XCTAssertNil(note.folderId)
        XCTAssertFalse(note.isPinned)
    }

    // MARK: - Database Observation Tests (Phase 5)

    func testObserveNotesReturnsValueObservation() throws {
        // Insert a note
        let note = NoteRecord(
            id: "observe-test",
            title: "Observable Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Test",
            contentText: "Test content"
        )
        try DatabaseManager.shared.upsertNote(note)

        // Create observation
        let observation = DatabaseManager.shared.observeNotes()

        // Start observation and verify initial value
        let expectation = XCTestExpectation(description: "Observation callback")
        var receivedNotes: [NoteRecord] = []

        let cancellable = observation.start(
            in: DatabaseManager.shared.pool,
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

        XCTAssertGreaterThanOrEqual(receivedNotes.count, 1, "Should observe at least the inserted note")
        XCTAssertTrue(receivedNotes.contains(where: { $0.title == "Observable Note" }), "Should contain the observable note")
    }

    func testObserveNotesWithFolderFilter() throws {
        // Insert notes in different folders
        let note1 = NoteRecord(
            id: "obs-folder-1",
            title: "In Folder A",
            sdId: "sd-1",
            folderId: "folder-a",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )
        let note2 = NoteRecord(
            id: "obs-folder-2",
            title: "In Folder B",
            sdId: "sd-1",
            folderId: "folder-b",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )
        try DatabaseManager.shared.upsertNote(note1)
        try DatabaseManager.shared.upsertNote(note2)

        // Observe only folder-a
        let observation = DatabaseManager.shared.observeNotes(folderId: "folder-a")

        let expectation = XCTestExpectation(description: "Filtered observation")
        var receivedNotes: [NoteRecord] = []

        let cancellable = observation.start(
            in: DatabaseManager.shared.pool,
            onError: { _ in },
            onChange: { notes in
                receivedNotes = notes
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        cancellable.cancel()

        XCTAssertEqual(receivedNotes.count, 1)
        XCTAssertEqual(receivedNotes.first?.folderId, "folder-a")
    }

    func testObserveNotesExcludesDeleted() throws {
        let activeNote = NoteRecord(
            id: "obs-active",
            title: "Active",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )
        let deletedNote = NoteRecord(
            id: "obs-deleted",
            title: "Deleted",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )
        try DatabaseManager.shared.upsertNote(activeNote)
        try DatabaseManager.shared.upsertNote(deletedNote)

        let observation = DatabaseManager.shared.observeNotes()

        let expectation = XCTestExpectation(description: "Excludes deleted")
        var receivedNotes: [NoteRecord] = []

        let cancellable = observation.start(
            in: DatabaseManager.shared.pool,
            onError: { _ in },
            onChange: { notes in
                receivedNotes = notes
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        cancellable.cancel()

        XCTAssertEqual(receivedNotes.count, 1)
        XCTAssertEqual(receivedNotes.first?.title, "Active")
    }

    // MARK: - Stats Tests

    func testDatabaseStats() throws {
        let note = NoteRecord(
            id: "note-1",
            title: "Note",
            sdId: "sd-1",
            folderId: nil,
            created: 0,
            modified: 0,
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )

        let folder = FolderRecord(
            id: "folder-1",
            name: "Folder",
            parentId: nil,
            sdId: "sd-1",
            order: 0,
            deleted: false
        )

        let sd = StorageDirRecord(
            id: "sd-1",
            name: "SD",
            path: "/path",
            uuid: nil,
            created: 0,
            isActive: true,
            keepDownloaded: false
        )

        try DatabaseManager.shared.upsertStorageDir(sd)
        try DatabaseManager.shared.upsertNote(note)
        try DatabaseManager.shared.upsertFolder(folder)

        let stats = try DatabaseManager.shared.getStats()
        XCTAssertEqual(stats.noteCount, 1)
        XCTAssertEqual(stats.folderCount, 1)
        XCTAssertEqual(stats.sdCount, 1)
    }

    // MARK: - Recently Deleted Tests

    func testObserveDeletedNotesReturnsOnlyDeletedNotes() throws {
        // Create one active and one deleted note
        let activeNote = NoteRecord(
            id: "note-active",
            title: "Active Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Active",
            contentText: "This note is active"
        )

        let deletedNote = NoteRecord(
            id: "note-deleted",
            title: "Deleted Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,
            pinned: false,
            contentPreview: "Deleted",
            contentText: "This note is deleted"
        )

        try DatabaseManager.shared.upsertNote(activeNote)
        try DatabaseManager.shared.upsertNote(deletedNote)

        // Observe deleted notes
        let observation = DatabaseManager.shared.observeDeletedNotes()

        let expectation = XCTestExpectation(description: "Deleted notes observation")
        var receivedNotes: [NoteRecord] = []

        let cancellable = observation.start(
            in: DatabaseManager.shared.pool,
            onError: { _ in },
            onChange: { notes in
                receivedNotes = notes
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        cancellable.cancel()

        // Should only return the deleted note
        XCTAssertEqual(receivedNotes.count, 1, "Should return exactly 1 deleted note")
        XCTAssertEqual(receivedNotes.first?.id, "note-deleted", "Should return the deleted note")
        XCTAssertEqual(receivedNotes.first?.deleted, true, "Note should have deleted flag set")
    }

    func testSearchNotesFullRecordsWithDeletedFlag() throws {
        // Create one active and one deleted note, both with searchable content
        let activeNote = NoteRecord(
            id: "note-active-search",
            title: "Active SearchableNote",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Active",
            contentText: "This is a searchable active note"
        )

        let deletedNote = NoteRecord(
            id: "note-deleted-search",
            title: "Deleted SearchableNote",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,
            pinned: false,
            contentPreview: "Deleted",
            contentText: "This is a searchable deleted note"
        )

        try DatabaseManager.shared.upsertNote(activeNote)
        try DatabaseManager.shared.upsertNote(deletedNote)

        // Search with searchDeleted = false (default)
        let activeResults = try DatabaseManager.shared.searchNotesFullRecords(
            query: "searchable",
            searchDeleted: false
        )
        XCTAssertEqual(activeResults.count, 1, "Should find only the active note")
        XCTAssertEqual(activeResults.first?.id, "note-active-search", "Should return the active note")

        // Search with searchDeleted = true
        let deletedResults = try DatabaseManager.shared.searchNotesFullRecords(
            query: "searchable",
            searchDeleted: true
        )
        XCTAssertEqual(deletedResults.count, 1, "Should find only the deleted note")
        XCTAssertEqual(deletedResults.first?.id, "note-deleted-search", "Should return the deleted note")
    }

    // MARK: - Projects Sync State Migration Tests (v9)

    func testProjectsSyncStateHasVectorClockSchema() throws {
        // After migration, projects_sync_state should have vector_clock, document_state, updated_at columns
        // Verify by inserting and fetching a record with the new schema
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let vectorClock = "{\"instance-1\":{\"sequence\":5,\"offset\":100,\"file\":\"test.crdtlog\"}}"
        let documentState = Data([0x01, 0x02, 0x03])

        let record = ProjectsSyncStateRecord(
            sdId: "sd-migration-test",
            vectorClock: vectorClock,
            documentState: documentState,
            updatedAt: now
        )

        try DatabaseManager.shared.upsertProjectsSyncState(record)

        let fetched = try DatabaseManager.shared.fetchProjectsSyncState(sdId: "sd-migration-test")
        XCTAssertNotNil(fetched, "Should fetch the projects sync state record")
        XCTAssertEqual(fetched?.sdId, "sd-migration-test")
        XCTAssertEqual(fetched?.vectorClock, vectorClock)
        XCTAssertEqual(fetched?.documentState, documentState)
        XCTAssertEqual(fetched?.updatedAt, now)
    }

    func testProjectsSyncStateUpsertUpdatesExisting() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        let record1 = ProjectsSyncStateRecord(
            sdId: "sd-upsert-test",
            vectorClock: "{\"inst-1\":{\"sequence\":1}}",
            documentState: Data([0x01]),
            updatedAt: now
        )
        try DatabaseManager.shared.upsertProjectsSyncState(record1)

        // Upsert with updated vector clock
        let record2 = ProjectsSyncStateRecord(
            sdId: "sd-upsert-test",
            vectorClock: "{\"inst-1\":{\"sequence\":5},\"inst-2\":{\"sequence\":3}}",
            documentState: Data([0x01, 0x02]),
            updatedAt: now + 1000
        )
        try DatabaseManager.shared.upsertProjectsSyncState(record2)

        let fetched = try DatabaseManager.shared.fetchProjectsSyncState(sdId: "sd-upsert-test")
        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.vectorClock, "{\"inst-1\":{\"sequence\":5},\"inst-2\":{\"sequence\":3}}")
        XCTAssertEqual(fetched?.updatedAt, now + 1000)
    }

    // MARK: - Folder Sync State Tests

    func testFolderSyncStateUpsertAndFetch() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let vectorClock = "{\"instance-1\":{\"sequence\":3}}"
        let documentState = Data([0x10, 0x20])

        let record = FolderSyncStateRecord(
            sdId: "sd-folder-test",
            vectorClock: vectorClock,
            documentState: documentState,
            updatedAt: now
        )

        try DatabaseManager.shared.upsertFolderSyncState(record)

        let fetched = try DatabaseManager.shared.fetchFolderSyncState(sdId: "sd-folder-test")
        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.sdId, "sd-folder-test")
        XCTAssertEqual(fetched?.vectorClock, vectorClock)
        XCTAssertEqual(fetched?.documentState, documentState)
        XCTAssertEqual(fetched?.updatedAt, now)
    }

    // MARK: - Bulk Vector Clock Fetch Tests

    func testFetchAllNoteSyncStates() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // Insert several note sync state records for the same SD
        for i in 1...5 {
            let record = NoteSyncStateRecord(
                noteId: "note-\(i)",
                sdId: "sd-bulk-test",
                vectorClock: "{\"inst-1\":{\"sequence\":\(i)}}",
                documentState: Data([UInt8(i)]),
                updatedAt: now
            )
            try DatabaseManager.shared.saveNoteSyncState(record)
        }

        // Also insert one for a different SD (should not be returned)
        let otherRecord = NoteSyncStateRecord(
            noteId: "note-other",
            sdId: "sd-other",
            vectorClock: "{\"inst-1\":{\"sequence\":99}}",
            documentState: Data([0xFF]),
            updatedAt: now
        )
        try DatabaseManager.shared.saveNoteSyncState(otherRecord)

        let results = try DatabaseManager.shared.fetchAllNoteSyncStates(sdId: "sd-bulk-test")
        XCTAssertEqual(results.count, 5, "Should return all 5 records for sd-bulk-test")

        // Verify all belong to the correct SD
        for record in results {
            XCTAssertEqual(record.sdId, "sd-bulk-test")
        }

        // Verify the other SD's record is not included
        let otherResults = try DatabaseManager.shared.fetchAllNoteSyncStates(sdId: "sd-other")
        XCTAssertEqual(otherResults.count, 1)
    }

    // MARK: - Headings Cache (ADR/architecture/data-flow.md)

    func testGetHeadingsForNoteReturnsFromDB() throws {
        // ADR: UI reads headings from DB, never from CRDT
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let headings = [
            ["id": "h1", "text": "Introduction", "level": 1],
            ["id": "h2", "text": "Details", "level": 2]
        ]
        let headingsData = try JSONSerialization.data(withJSONObject: headings)
        let headingsJsonString = String(data: headingsData, encoding: .utf8)!

        let note = NoteRecord(
            id: "note-headings-1",
            title: "Test Headings",
            sdId: "sd-1",
            folderId: nil,
            created: now,
            modified: now,
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: "",
            headingsJson: headingsJsonString
        )
        try DatabaseManager.shared.upsertNote(note)

        let result = try DatabaseManager.shared.getHeadingsForNote(id: "note-headings-1")
        XCTAssertEqual(result.count, 2)
        XCTAssertEqual(result[0].id, "h1")
        XCTAssertEqual(result[0].text, "Introduction")
        XCTAssertEqual(result[0].level, 1)
        XCTAssertEqual(result[1].id, "h2")
        XCTAssertEqual(result[1].text, "Details")
        XCTAssertEqual(result[1].level, 2)
    }

    func testGetHeadingsForNoteReturnsEmptyWhenNull() throws {
        // ADR: When headings_json is NULL (not yet populated by sync), return empty
        // rather than falling back to CRDT extraction in the UI path
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let note = NoteRecord(
            id: "note-headings-null",
            title: "No Headings Yet",
            sdId: "sd-1",
            folderId: nil,
            created: now,
            modified: now,
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
            // headingsJson not set — defaults to nil
        )
        try DatabaseManager.shared.upsertNote(note)

        let result = try DatabaseManager.shared.getHeadingsForNote(id: "note-headings-null")
        XCTAssertEqual(result.count, 0, "Should return empty array when headings_json is NULL, not fall back to CRDT")
    }

    func testUpsertNoteHeadingsUpdatesExisting() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let note = NoteRecord(
            id: "note-headings-update",
            title: "Update Headings",
            sdId: "sd-1",
            folderId: nil,
            created: now,
            modified: now,
            deleted: false,
            pinned: false,
            contentPreview: "",
            contentText: ""
        )
        try DatabaseManager.shared.upsertNote(note)

        // Initially NULL
        XCTAssertFalse(try DatabaseManager.shared.hasHeadingsJson(noteId: "note-headings-update"))

        // Populate via sync path (upsertNoteHeadings)
        let headings = [["id": "h1", "text": "Chapter 1", "level": 1]]
        let data = try JSONSerialization.data(withJSONObject: headings)
        try DatabaseManager.shared.upsertNoteHeadings(
            noteId: "note-headings-update",
            headingsJson: String(data: data, encoding: .utf8)
        )

        // Now populated
        XCTAssertTrue(try DatabaseManager.shared.hasHeadingsJson(noteId: "note-headings-update"))
        let result = try DatabaseManager.shared.getHeadingsForNote(id: "note-headings-update")
        XCTAssertEqual(result.count, 1)
        XCTAssertEqual(result[0].text, "Chapter 1")
    }

    // MARK: - Schema Version Constant Tests

    func testSchemaVersionMatchesMigrationCount() throws {
        // schemaVersion must equal the number of registered migrations.
        // If this fails, update schemaVersion in Schema.swift to match the
        // actual migration chain (check DatabaseManager+Migrations.swift).
        XCTAssertEqual(schemaVersion, 35,
            "schemaVersion constant must equal the number of registered migrations (35). " +
            "Update 'let schemaVersion' in Schema.swift when adding new migrations.")
    }

    // MARK: - fetchNotesByTitle Tests

    func testFetchNotesByTitle_returnsMatchingNotes() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "n1", title: "Meeting Notes", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "n2", title: "Shopping List", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "n3", title: "Meeting Agenda", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let results = try DatabaseManager.shared.fetchNotesByTitle(title: "Meeting")
        XCTAssertEqual(results.count, 2)
        let ids = Set(results.map { $0.id })
        XCTAssertTrue(ids.contains("n1"))
        XCTAssertTrue(ids.contains("n3"))
        XCTAssertFalse(ids.contains("n2"))
    }

    func testFetchNotesByTitle_caseInsensitive() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "n1", title: "Project Plan", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let upperResult = try DatabaseManager.shared.fetchNotesByTitle(title: "PROJECT")
        XCTAssertEqual(upperResult.count, 1)

        let lowerResult = try DatabaseManager.shared.fetchNotesByTitle(title: "project")
        XCTAssertEqual(lowerResult.count, 1)

        let mixedResult = try DatabaseManager.shared.fetchNotesByTitle(title: "Project Plan")
        XCTAssertEqual(mixedResult.count, 1)
    }

    func testFetchNotesByTitle_excludesDeletedNotes() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "live", title: "Budget Report", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "dead", title: "Budget Report Old", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let results = try DatabaseManager.shared.fetchNotesByTitle(title: "Budget")
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "live")
    }

    func testFetchNotesByTitle_excludesTaskBackedNotes() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "pure-note", title: "Design Notes", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        // Insert a task-backed note (note + tasks entry)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "task-note", title: "Design Task", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                VALUES ('proj-1', 'sd-1', 'Test', 'T', 0, 0, 0, 0)
            """)
            try db.execute(sql: """
                INSERT OR REPLACE INTO tasks (note_id, project_id, state_id, priority, child_count,
                    blocker_count, discovered_from_count, created, modified, slug_short, slug_full)
                VALUES ('task-note', 'proj-1', 'todo', 3, 0, 0, 0, ?, ?, 'T-1', 'T-abc:123')
            """, arguments: [now, now])
        }

        let results = try DatabaseManager.shared.fetchNotesByTitle(title: "Design")
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "pure-note")
    }

    func testFetchNotesByTitle_folderScopedFilter() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "n-folder1", title: "Weekly Report", sdId: "sd-1", folderId: "folder-1",
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "n-folder2", title: "Weekly Report", sdId: "sd-1", folderId: "folder-2",
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let results = try DatabaseManager.shared.fetchNotesByTitle(title: "Weekly", folderId: "folder-1")
        XCTAssertEqual(results.count, 1)
        XCTAssertEqual(results.first?.id, "n-folder1")
    }
    // MARK: - Rich comments (contentJson, GH #53)

    private let richDoc = #"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"hi","marks":[{"type":"bold"}]}]}]}"#

    private func seedNote(_ id: String) throws {
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: id, title: "Note", sdId: "sd-1", folderId: nil,
            created: 1, modified: 1, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
    }

    func testCommentThreadContentJsonRoundTrips() throws {
        try seedNote("n1")
        let rich = CommentThreadRecord(
            id: "t-rich", noteId: "n1", anchorStart: Data(), anchorEnd: Data(),
            originalText: "x", authorId: "a", authorName: "A", authorHandle: "a",
            content: "", contentJson: richDoc, created: 1, modified: 1, resolved: false,
            resolvedBy: nil, resolvedAt: nil)
        let legacy = CommentThreadRecord(
            id: "t-legacy", noteId: "n1", anchorStart: Data(), anchorEnd: Data(),
            originalText: "x", authorId: "a", authorName: "A", authorHandle: "a",
            content: "old text", created: 2, modified: 2, resolved: false,
            resolvedBy: nil, resolvedAt: nil)
        try DatabaseManager.shared.upsertCommentThread(rich)
        try DatabaseManager.shared.upsertCommentThread(legacy)

        let fetched = try DatabaseManager.shared.getCommentThreads(noteId: "n1")
        XCTAssertEqual(fetched.first { $0.id == "t-rich" }?.contentJson, richDoc)
        XCTAssertEqual(fetched.first { $0.id == "t-rich" }?.content, "")
        XCTAssertNil(fetched.first { $0.id == "t-legacy" }?.contentJson)
        XCTAssertEqual(fetched.first { $0.id == "t-legacy" }?.content, "old text")
    }

    func testCommentReplyContentJsonRoundTrips() throws {
        try seedNote("n1")
        try DatabaseManager.shared.upsertCommentThread(CommentThreadRecord(
            id: "t1", noteId: "n1", anchorStart: Data(), anchorEnd: Data(),
            originalText: "x", authorId: "a", authorName: "A", authorHandle: "a",
            content: "root", created: 1, modified: 1, resolved: false,
            resolvedBy: nil, resolvedAt: nil))
        let reply = CommentReplyRecord(
            id: "r1", threadId: "t1", authorId: "a", authorName: "A", authorHandle: "a",
            content: "", contentJson: richDoc, created: 1, modified: 1)
        try DatabaseManager.shared.upsertCommentReply(reply)
        let fetched = try DatabaseManager.shared.getCommentReplies(threadId: "t1")
        XCTAssertEqual(fetched.first?.contentJson, richDoc)
    }

    func testCommentContentJsonColumnsExistAfterMigration() throws {
        try DatabaseManager.shared.pool.read { db in
            XCTAssertTrue(try db.columns(in: "comment_threads").map(\.name).contains("content_json"))
            XCTAssertTrue(try db.columns(in: "comment_replies").map(\.name).contains("content_json"))
        }
    }

    func testRecordToThreadAndBackKeepsContentJson() {
        let thread = CommentThread(
            id: "t", noteId: "n", anchorStartBase64: "", anchorEndBase64: "", originalText: "",
            authorId: "a", authorName: "A", authorHandle: "a", content: "", contentJson: richDoc,
            created: Date(timeIntervalSince1970: 1), modified: Date(timeIntervalSince1970: 1),
            resolved: false, resolvedBy: nil, resolvedAt: nil)
        let back = CRDTManager.recordToThread(CRDTManager.threadToRecord(thread))
        XCTAssertEqual(back.contentJson, richDoc)
        let reply = CommentReply(
            id: "r", threadId: "t", authorId: "a", authorName: "A", authorHandle: "a",
            content: "", contentJson: richDoc,
            created: Date(timeIntervalSince1970: 1), modified: Date(timeIntervalSince1970: 1))
        XCTAssertEqual(CRDTManager.recordToReply(CRDTManager.replyToRecord(reply)).contentJson, richDoc)
    }
}

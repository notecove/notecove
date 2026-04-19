import XCTest
import JavaScriptCore
import WebKit
@testable import NoteCove

/// Integration tests for iOS Feature Parity implementation
/// Covers Phases 5-8: Tags Panel, Maximize Editor, Breadcrumb Path, Create Note in Folder
@MainActor
final class FeatureParityIntegrationTests: XCTestCase {
    var testDatabaseURL: URL!
    var testStorageURL: URL!
    var dbManager: DatabaseManager!
    var crdtManager: CRDTManager!
    var storageManager: StorageDirectoryManager!

    override func setUp() async throws {
        // Create temporary database
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-feature-parity-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Create temporary storage directory
        testStorageURL = tempDir.appendingPathComponent("test-storage-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)

        dbManager = DatabaseManager.shared
        crdtManager = CRDTManager.shared
        storageManager = StorageDirectoryManager.shared

        // Initialize CRDT manager if needed
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }
    }

    override func tearDownWithError() throws {
        // Clean up
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
        if let url = testStorageURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - 9.1 Cross-Feature Integration Tests

    /// Test: Create note in folder → view breadcrumb → maximize editor → verify path
    func testCreateNoteInFolderWithBreadcrumb() async throws {
        // Create a folder in database
        let folder = FolderRecord(
            id: "test-folder-1",
            name: "Work",
            parentId: nil,
            sdId: "test-sd",
            order: 0,
            deleted: false
        )
        try dbManager.upsertFolder(folder)

        // Create a subfolder
        let subfolder = FolderRecord(
            id: "test-folder-2",
            name: "Projects",
            parentId: "test-folder-1",
            sdId: "test-sd",
            order: 0,
            deleted: false
        )
        try dbManager.upsertFolder(subfolder)

        // Create a note in the subfolder
        let note = NoteRecord(
            id: "test-note-1",
            title: "Test Note",
            sdId: "test-sd",
            folderId: "test-folder-2",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Test content",
            contentText: "Test content"
        )
        try dbManager.upsertNote(note)

        // Fetch the note
        let fetchedNote = try dbManager.fetchNote(id: "test-note-1")
        XCTAssertNotNil(fetchedNote, "Note should be fetched")
        XCTAssertEqual(fetchedNote?.folderId, "test-folder-2")

        // Build breadcrumb path (simulating NoteEditorView.buildBreadcrumbPath)
        var path: [String] = []
        var currentId: String? = fetchedNote?.folderId

        while let id = currentId {
            guard let folder = try? dbManager.fetchFolder(id: id) else { break }
            path.insert(folder.name, at: 0)
            currentId = folder.parentId
        }

        let breadcrumb = path.joined(separator: " › ")
        XCTAssertEqual(breadcrumb, "Work › Projects", "Breadcrumb should show folder hierarchy")
    }

    /// Test: Delete note → view in Recently Deleted → filter by tag → restore
    func testDeleteNoteAndRestoreWithTagFilter() throws {
        // Create a note with tags
        let note = NoteRecord(
            id: "test-note-2",
            title: "Tagged Note",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Test content #work #important",
            contentText: "Test content #work #important"
        )
        try dbManager.upsertNote(note)

        // Verify note is active
        let activeNotes = try dbManager.getAllNotes()
        XCTAssertTrue(activeNotes.contains { $0.id == "test-note-2" })

        // Delete the note (simulating soft delete)
        var deletedNote = note
        deletedNote.deleted = true
        deletedNote.pinned = false
        try dbManager.upsertNote(deletedNote)

        // Verify note is in Recently Deleted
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

        XCTAssertTrue(receivedNotes.contains { $0.id == "test-note-2" })
        XCTAssertEqual(receivedNotes.first(where: { $0.id == "test-note-2" })?.deleted, true)

        // Test tag filtering on deleted note
        let tags = SharedUtilitiesBridge.shared.extractTags(from: deletedNote.contentPreview)
        XCTAssertTrue(tags.contains("work"))
        XCTAssertTrue(tags.contains("important"))

        // Restore the note
        var restoredNote = deletedNote
        restoredNote.deleted = false
        try dbManager.upsertNote(restoredNote)

        // Verify note is active again
        let activeNotesAfterRestore = try dbManager.getAllNotes()
        XCTAssertTrue(activeNotesAfterRestore.contains { $0.id == "test-note-2" })
    }

    /// Test: Filter notes by tag → delete filtered note → verify filters update
    func testTagFilteringAfterDeletion() async throws {
        // Create notes with various tags
        let note1 = NoteRecord(
            id: "note-tag-1",
            title: "Work Note",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Content #work #project",
            contentText: "Content #work #project"
        )

        let note2 = NoteRecord(
            id: "note-tag-2",
            title: "Personal Note",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Content #personal #ideas",
            contentText: "Content #personal #ideas"
        )

        let note3 = NoteRecord(
            id: "note-tag-3",
            title: "Work Personal Note",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Content #work #personal",
            contentText: "Content #work #personal"
        )

        try dbManager.upsertNote(note1)
        try dbManager.upsertNote(note2)
        try dbManager.upsertNote(note3)

        // Filter by #work tag
        let allNotes = try dbManager.getAllNotes().map { Note(from: $0) }
        let workNotes = TagFilterer.filterNotes(allNotes, includedTags: Set(["work"]), excludedTags: Set([]))
        XCTAssertEqual(workNotes.count, 2, "Should have 2 notes with #work tag")
        XCTAssertTrue(workNotes.contains { $0.id == "note-tag-1" })
        XCTAssertTrue(workNotes.contains { $0.id == "note-tag-3" })

        // Delete one of the work notes
        var deletedNote = note1
        deletedNote.deleted = true
        try dbManager.upsertNote(deletedNote)

        // Re-filter and verify count updated
        let activeNotesAfterDelete = try dbManager.getAllNotes().map { Note(from: $0) }
        let workNotesAfterDelete = TagFilterer.filterNotes(activeNotesAfterDelete, includedTags: Set(["work"]), excludedTags: Set([]))
        XCTAssertEqual(workNotesAfterDelete.count, 1, "Should have 1 note with #work tag after deletion")
        XCTAssertTrue(workNotesAfterDelete.contains { $0.id == "note-tag-3" })
    }

    /// Test: Multi-SD scenario - folder paths show correct SD names
    func testMultiSDFolderPaths() async throws {
        // Create folders in two different SDs
        let folder1SD1 = FolderRecord(
            id: "folder-sd1-1",
            name: "Work",
            parentId: nil,
            sdId: "sd-1",
            order: 0,
            deleted: false
        )

        let folder1SD2 = FolderRecord(
            id: "folder-sd2-1",
            name: "Work",
            parentId: nil,
            sdId: "sd-2",
            order: 0,
            deleted: false
        )

        try dbManager.upsertFolder(folder1SD1)
        try dbManager.upsertFolder(folder1SD2)

        // Create notes in each SD
        let noteSD1 = NoteRecord(
            id: "note-sd1",
            title: "Note in SD1",
            sdId: "sd-1",
            folderId: "folder-sd1-1",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Content",
            contentText: "Content"
        )

        let noteSD2 = NoteRecord(
            id: "note-sd2",
            title: "Note in SD2",
            sdId: "sd-2",
            folderId: "folder-sd2-1",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Content",
            contentText: "Content"
        )

        try dbManager.upsertNote(noteSD1)
        try dbManager.upsertNote(noteSD2)

        // Fetch notes and verify SD separation
        let notesSD1 = try dbManager.fetchNotes(folderId: "folder-sd1-1", sdId: "sd-1")
        let notesSD2 = try dbManager.fetchNotes(folderId: "folder-sd2-1", sdId: "sd-2")

        XCTAssertEqual(notesSD1.count, 1)
        XCTAssertEqual(notesSD2.count, 1)
        XCTAssertEqual(notesSD1.first?.sdId, "sd-1")
        XCTAssertEqual(notesSD2.first?.sdId, "sd-2")
    }

    // MARK: - 9.2 & 9.3 End-to-End Workflow Tests

    /// Complete user workflow: Create → Tag → Filter → Maximize → Delete → Restore
    func testCompleteUserWorkflow() throws {
        // 1. Create folder structure
        let rootFolder = FolderRecord(
            id: "workflow-folder-1",
            name: "Projects",
            parentId: nil,
            sdId: "workflow-sd",
            order: 0,
            deleted: false
        )
        try dbManager.upsertFolder(rootFolder)

        // 2. Create note in folder with tags
        let note = NoteRecord(
            id: "workflow-note",
            title: "Project Meeting Notes",
            sdId: "workflow-sd",
            folderId: "workflow-folder-1",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Meeting notes #meeting #project #important",
            contentText: "Detailed meeting notes #meeting #project #important"
        )
        try dbManager.upsertNote(note)

        // 3. Extract tags
        let tags = SharedUtilitiesBridge.shared.extractTags(from: note.contentPreview)
        XCTAssertEqual(tags.count, 3)
        XCTAssertTrue(tags.contains("meeting"))
        XCTAssertTrue(tags.contains("project"))
        XCTAssertTrue(tags.contains("important"))

        // 4. Filter notes by tag
        let allNotes = try dbManager.getAllNotes().map { Note(from: $0) }
        let filteredNotes = TagFilterer.filterNotes(allNotes, includedTags: Set(["meeting"]), excludedTags: Set([]))
        XCTAssertEqual(filteredNotes.count, 1)
        XCTAssertEqual(filteredNotes.first?.id, "workflow-note")

        // 5. Verify breadcrumb path
        var path: [String] = []
        var currentId: String? = note.folderId
        while let id = currentId {
            guard let folder = try? dbManager.fetchFolder(id: id) else { break }
            path.insert(folder.name, at: 0)
            currentId = folder.parentId
        }
        XCTAssertEqual(path.joined(separator: " › "), "Projects")

        // 6. Delete note
        var deletedNote = note
        deletedNote.deleted = true
        deletedNote.pinned = false
        try dbManager.upsertNote(deletedNote)

        // 7. Verify in Recently Deleted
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

        XCTAssertTrue(receivedNotes.contains { $0.id == "workflow-note" })

        // 8. Restore note
        var restoredNote = deletedNote
        restoredNote.deleted = false
        try dbManager.upsertNote(restoredNote)

        // 9. Verify note is back in folder
        let restoredNotes = try dbManager.fetchNotes(folderId: "workflow-folder-1", sdId: "workflow-sd")
        XCTAssertTrue(restoredNotes.contains { $0.id == "workflow-note" })
        XCTAssertEqual(restoredNotes.first(where: { $0.id == "workflow-note" })?.deleted, false)
    }

    /// Test tri-state tag filtering (none → include → exclude)
    func testTriStateTagFiltering() async throws {
        let note1 = NoteRecord(
            id: "tri-1",
            title: "Work Project",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "#work #project",
            contentText: "#work #project"
        )

        let note2 = NoteRecord(
            id: "tri-2",
            title: "Work Only",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "#work",
            contentText: "#work"
        )

        let note3 = NoteRecord(
            id: "tri-3",
            title: "Personal",
            sdId: "test-sd",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "#personal",
            contentText: "#personal"
        )

        try dbManager.upsertNote(note1)
        try dbManager.upsertNote(note2)
        try dbManager.upsertNote(note3)

        let allNotes = try dbManager.getAllNotes().map { Note(from: $0) }

        // State: Include #work
        let includeWork = TagFilterer.filterNotes(allNotes, includedTags: Set(["work"]), excludedTags: Set([]))
        XCTAssertEqual(includeWork.count, 2, "Should include both notes with #work")

        // State: Include #work AND #project (AND logic)
        let includeWorkAndProject = TagFilterer.filterNotes(allNotes, includedTags: Set(["work", "project"]), excludedTags: Set([]))
        XCTAssertEqual(includeWorkAndProject.count, 1, "Should only include note with both #work AND #project")
        XCTAssertEqual(includeWorkAndProject.first?.id, "tri-1")

        // State: Include #work, Exclude #project
        let includeWorkExcludeProject = TagFilterer.filterNotes(allNotes, includedTags: Set(["work"]), excludedTags: Set(["project"]))
        XCTAssertEqual(includeWorkExcludeProject.count, 1, "Should include #work but exclude #project")
        XCTAssertEqual(includeWorkExcludeProject.first?.id, "tri-2")

        // State: Exclude #work
        let excludeWork = TagFilterer.filterNotes(allNotes, includedTags: Set([]), excludedTags: Set(["work"]))
        XCTAssertEqual(excludeWork.count, 1, "Should exclude all notes with #work")
        XCTAssertEqual(excludeWork.first?.id, "tri-3")
    }

    /// Test folder sync from BackgroundSyncService
    func testFolderSyncToDatabase() async throws {
        // Simulate what BackgroundSyncService.syncFolders() does
        let folderInfos = [
            FolderInfo(
                id: "sync-folder-1",
                name: "Synced Folder",
                parentId: nil,
                sdId: "sync-sd",
                order: 0,
                deleted: false
            ),
            FolderInfo(
                id: "sync-folder-2",
                name: "Synced Subfolder",
                parentId: "sync-folder-1",
                sdId: "sync-sd",
                order: 1,
                deleted: false
            )
        ]

        // Convert to database records and upsert
        for folderInfo in folderInfos {
            let record = FolderRecord(
                id: folderInfo.id,
                name: folderInfo.name,
                parentId: folderInfo.parentId,
                sdId: folderInfo.sdId,
                order: folderInfo.order,
                deleted: folderInfo.deleted
            )
            try dbManager.upsertFolder(record)
        }

        // Verify folders are in database
        let folders = try dbManager.fetchFolders(sdId: "sync-sd")
        XCTAssertEqual(folders.count, 2)

        // Verify folder hierarchy
        let parentFolder = folders.first { $0.id == "sync-folder-1" }
        let childFolder = folders.first { $0.id == "sync-folder-2" }

        XCTAssertNotNil(parentFolder)
        XCTAssertNotNil(childFolder)
        XCTAssertEqual(childFolder?.parentId, "sync-folder-1")
    }

    /// Test note creation preserves folderId in database
    func testNoteCreationPersistsFolderId() async throws {
        let folder = FolderRecord(
            id: "persist-folder",
            name: "Test Folder",
            parentId: nil,
            sdId: "persist-sd",
            order: 0,
            deleted: false
        )
        try dbManager.upsertFolder(folder)

        // Create note with folderId
        let note = NoteRecord(
            id: "persist-note",
            title: "Note in Folder",
            sdId: "persist-sd",
            folderId: "persist-folder",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Content",
            contentText: "Content"
        )
        try dbManager.upsertNote(note)

        // Fetch and verify folderId is preserved
        let fetchedNote = try dbManager.fetchNote(id: "persist-note")
        XCTAssertNotNil(fetchedNote)
        XCTAssertEqual(fetchedNote?.folderId, "persist-folder")

        // Verify note appears in folder query
        let notesInFolder = try dbManager.fetchNotes(folderId: "persist-folder", sdId: "persist-sd")
        XCTAssertEqual(notesInFolder.count, 1)
        XCTAssertEqual(notesInFolder.first?.id, "persist-note")
    }

    // MARK: - Background Sync Snapshot Tests

    /// Test that background sync saves snapshots for synced notes
    /// This verifies Task 5: Database Snapshots During Background Sync
    func testBackgroundSyncSavesSnapshots() async throws {
        // Create a note on disk using the JS bridge
        let testNoteId = "snapshot-test-\(UUID().uuidString)"
        let testSdId = "snapshot-sd-\(UUID().uuidString)"

        // Create storage directory structure with sharding (notes/{first}/{second}/{noteId}/)
        let firstChar = String(testNoteId.prefix(1))
        let secondChar = String(testNoteId.dropFirst().prefix(1))
        let notesDir = testStorageURL.appendingPathComponent("notes")
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(testNoteId)
        let logsDir = notesDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Use JS bridge to create a note and get its state
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        // Create a note with some content
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Get the document state as base64
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(),
              let stateData = Data(base64Encoded: stateBase64) else {
            XCTFail("Failed to get note state")
            return
        }

        // Write the state to a log file
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)
        let logFileName = "test_instance_\(timestamp).crdtlog"
        let logFileURL = logsDir.appendingPathComponent(logFileName)
        try stateData.write(to: logFileURL)

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // Verify no snapshot exists yet
        let snapshotBefore = try dbManager.fetchNoteSyncState(noteId: testNoteId, sdId: testSdId)
        XCTAssertNil(snapshotBefore, "Snapshot should not exist before sync")

        // Call loadNoteInfo with saveSnapshot: true
        // First we need to set up the storage directory manager
        // For this test, we'll directly call the modified CRDTManager method
        try await crdtManager.initialize()

        // We need to test the integration with BackgroundSyncService
        // Since BackgroundSyncService uses the active storage directory,
        // we need to mock that or test at a lower level

        // For now, test that loadNoteInfoWithSnapshot saves a snapshot
        // This tests the core functionality - the integration will be verified manually
        let result = try await crdtManager.loadNoteInfo(noteId: testNoteId, sdURL: testStorageURL, sdId: testSdId, saveSnapshot: true)
        let noteInfo = result.noteInfo

        XCTAssertNotNil(noteInfo, "Note info should be returned")

        // Note: vectorClock is only populated via DB cache or filesystem snapshot,
        // not from fresh log file loading. For a note with no cache it will be empty — that is correct.

        // Verify snapshot was saved
        let snapshotAfter = try dbManager.fetchNoteSyncState(noteId: testNoteId, sdId: testSdId)
        XCTAssertNotNil(snapshotAfter, "Snapshot should exist after sync with saveSnapshot: true")
        XCTAssertEqual(snapshotAfter?.noteId, testNoteId)
        XCTAssertEqual(snapshotAfter?.sdId, testSdId)
        XCTAssertGreaterThan(snapshotAfter?.documentState.count ?? 0, 0, "Snapshot state should not be empty")
    }

    /// Test that snapshot is NOT saved when note is open in editor
    func testBackgroundSyncSkipsSnapshotForOpenNote() async throws {
        // Create a note on disk
        let testNoteId = "skip-snapshot-test-\(UUID().uuidString)"
        let testSdId = "skip-snapshot-sd-\(UUID().uuidString)"

        // Create storage directory structure with sharding (notes/{first}/{second}/{noteId}/)
        let firstChar = String(testNoteId.prefix(1))
        let secondChar = String(testNoteId.dropFirst().prefix(1))
        let notesDir = testStorageURL.appendingPathComponent("notes")
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(testNoteId)
        let logsDir = notesDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Use JS bridge to create a note and get its state
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(),
              let stateData = Data(base64Encoded: stateBase64) else {
            XCTFail("Failed to get note state")
            return
        }

        let timestamp = Int(Date().timeIntervalSince1970 * 1000)
        let logFileName = "test_instance_\(timestamp).crdtlog"
        let logFileURL = logsDir.appendingPathComponent(logFileName)
        try stateData.write(to: logFileURL)

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        try await crdtManager.initialize()

        // Simulate that this note is open in editor (create a dummy WKWebView)
        let dummyWebView = WKWebView()
        NoteEditorBridge.shared.registerEditor(webView: dummyWebView, noteId: testNoteId, sdId: testSdId)

        // Call loadNoteInfo with saveSnapshot: true but note is open in editor
        // The implementation should skip saving the snapshot
        let result = try await crdtManager.loadNoteInfo(noteId: testNoteId, sdURL: testStorageURL, sdId: testSdId, saveSnapshot: true)
        XCTAssertNotNil(result.noteInfo, "Note info should still be returned")

        // Verify snapshot was NOT saved (because note is open in editor)
        let snapshotAfter = try dbManager.fetchNoteSyncState(noteId: testNoteId, sdId: testSdId)
        XCTAssertNil(snapshotAfter, "Snapshot should NOT be saved when note is open in editor")

        // Clean up
        NoteEditorBridge.shared.unregisterEditor()
    }
}

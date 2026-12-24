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
            isActive: true,
            keepDownloaded: false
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

    // MARK: - Deleted Tasks Tests

    /// Test that observeDeletedTasks returns only deleted tasks
    func testObserveDeletedTasksReturnsOnlyDeletedTasks() throws {
        // Create a project first (tasks require a project)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, deleted, created, modified)
                VALUES (?, ?, ?, ?, NULL, 0, ?, ?)
            """, arguments: ["test-project", "sd-1", "Test Project", "TST",
                           Int64(Date().timeIntervalSince1970 * 1000),
                           Int64(Date().timeIntervalSince1970 * 1000)])
        }

        // Create two tasks: one active, one deleted
        // First create their backing notes
        let activeTaskNote = NoteRecord(
            id: "active-task",
            title: "Active Task",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Active task content",
            contentText: "Active task content"
        )

        let deletedTaskNote = NoteRecord(
            id: "deleted-task",
            title: "Deleted Task",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,  // This makes the task "deleted"
            pinned: false,
            contentPreview: "Deleted task content",
            contentText: "Deleted task content"
        )

        try dbManager.upsertNote(activeTaskNote)
        try dbManager.upsertNote(deletedTaskNote)

        // Now create the task records (tasks table)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, priority, parent_task_id, slug_short, slug_full, child_count, blocker_count, discovered_from_count, created, modified)
                VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?, 0, 0, 0, datetime('now'), datetime('now'))
            """, arguments: ["active-task", "test-project", "todo", "TST-act", "TST-active-task"])

            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, priority, parent_task_id, slug_short, slug_full, child_count, blocker_count, discovered_from_count, created, modified)
                VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?, 0, 0, 0, datetime('now'), datetime('now'))
            """, arguments: ["deleted-task", "test-project", "todo", "TST-del", "TST-deleted-task"])
        }

        // Test observeDeletedTasks returns only the deleted task
        let observation = dbManager.observeDeletedTasks()
        let expectation = XCTestExpectation(description: "Observe deleted tasks")
        var receivedTasks: [TaskRecord] = []

        let cancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                XCTFail("Observation error: \(error)")
            },
            onChange: { tasks in
                receivedTasks = tasks
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        cancellable.cancel()

        XCTAssertEqual(receivedTasks.count, 1, "observeDeletedTasks should return 1 deleted task")
        XCTAssertEqual(receivedTasks.first?.id, "deleted-task")
        XCTAssertEqual(receivedTasks.first?.title, "Deleted Task")
    }

    /// Test that both deleted notes and tasks can be queried for Recently Deleted view
    func testRecentlyDeletedShowsBothNotesAndTasks() throws {
        // Create a project for tasks
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, deleted, created, modified)
                VALUES (?, ?, ?, ?, NULL, 0, ?, ?)
            """, arguments: ["test-project-2", "sd-1", "Test Project", "TST",
                           Int64(Date().timeIntervalSince1970 * 1000),
                           Int64(Date().timeIntervalSince1970 * 1000)])
        }

        // Create a deleted note (not a task)
        let deletedNote = NoteRecord(
            id: "deleted-note-only",
            title: "Deleted Note",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,
            pinned: false,
            contentPreview: "Deleted note content",
            contentText: "Deleted note content"
        )
        try dbManager.upsertNote(deletedNote)

        // Create a deleted task (note + task record)
        let deletedTaskNote = NoteRecord(
            id: "deleted-task-only",
            title: "Deleted Task",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: true,
            pinned: false,
            contentPreview: "Deleted task content",
            contentText: "Deleted task content"
        )
        try dbManager.upsertNote(deletedTaskNote)

        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, priority, parent_task_id, slug_short, slug_full, child_count, blocker_count, discovered_from_count, created, modified)
                VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?, 0, 0, 0, datetime('now'), datetime('now'))
            """, arguments: ["deleted-task-only", "test-project-2", "todo", "TST-dt", "TST-deleted-task-only"])
        }

        // Query deleted notes
        let notesExpectation = XCTestExpectation(description: "Observe deleted notes")
        var deletedNotes: [NoteRecord] = []
        let notesCancellable = dbManager.observeDeletedNotes().start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { notes in
                deletedNotes = notes
                notesExpectation.fulfill()
            }
        )

        // Query deleted tasks
        let tasksExpectation = XCTestExpectation(description: "Observe deleted tasks")
        var deletedTasks: [TaskRecord] = []
        let tasksCancellable = dbManager.observeDeletedTasks().start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                deletedTasks = tasks
                tasksExpectation.fulfill()
            }
        )

        wait(for: [notesExpectation, tasksExpectation], timeout: 2.0)
        notesCancellable.cancel()
        tasksCancellable.cancel()

        // observeDeletedNotes() should only return pure notes (excluding tasks)
        // observeDeletedTasks() should return tasks
        XCTAssertEqual(deletedNotes.count, 1, "Should have 1 deleted note (tasks are excluded)")
        XCTAssertEqual(deletedTasks.count, 1, "Should have 1 deleted task")

        // Verify the note returned is the pure note, not the task
        XCTAssertEqual(deletedNotes.first?.id, "deleted-note-only", "Should only return pure notes")
        XCTAssertEqual(deletedTasks.first?.id, "deleted-task-only", "Should return the deleted task")
    }

    /// Test task deletion and restoration flow
    func testTaskDeletionAndRestorationFlow() throws {
        // Create a project
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, default_folder_id, deleted, created, modified)
                VALUES (?, ?, ?, ?, NULL, 0, ?, ?)
            """, arguments: ["test-project-3", "sd-1", "Test Project", "TST",
                           Int64(Date().timeIntervalSince1970 * 1000),
                           Int64(Date().timeIntervalSince1970 * 1000)])
        }

        // Create an active task
        var taskNote = NoteRecord(
            id: "task-to-delete",
            title: "Task To Delete",
            sdId: "sd-1",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Task content",
            contentText: "Task content"
        )
        try dbManager.upsertNote(taskNote)

        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, priority, parent_task_id, slug_short, slug_full, child_count, blocker_count, discovered_from_count, created, modified)
                VALUES (?, ?, ?, NULL, NULL, NULL, ?, ?, 0, 0, 0, datetime('now'), datetime('now'))
            """, arguments: ["task-to-delete", "test-project-3", "todo", "TST-td", "TST-task-to-delete"])
        }

        // Verify task is active (observeDeletedTasks should be empty)
        var deletedTasksInitial: [TaskRecord] = []
        let initialExpectation = XCTestExpectation(description: "Initial deleted tasks")
        let initialCancellable = dbManager.observeDeletedTasks().start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                deletedTasksInitial = tasks
                initialExpectation.fulfill()
            }
        )
        wait(for: [initialExpectation], timeout: 2.0)
        initialCancellable.cancel()
        XCTAssertEqual(deletedTasksInitial.count, 0, "Should have no deleted tasks initially")

        // Delete the task (set note.deleted = true)
        taskNote.deleted = true
        taskNote.modified = Int64(Date().timeIntervalSince1970 * 1000)
        try dbManager.upsertNote(taskNote)

        // Verify task appears in deleted tasks
        var deletedTasksAfterDelete: [TaskRecord] = []
        let afterDeleteExpectation = XCTestExpectation(description: "After delete")
        let afterDeleteCancellable = dbManager.observeDeletedTasks().start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                deletedTasksAfterDelete = tasks
                afterDeleteExpectation.fulfill()
            }
        )
        wait(for: [afterDeleteExpectation], timeout: 2.0)
        afterDeleteCancellable.cancel()
        XCTAssertEqual(deletedTasksAfterDelete.count, 1, "Should have 1 deleted task after deletion")
        XCTAssertEqual(deletedTasksAfterDelete.first?.id, "task-to-delete")

        // Restore the task (set note.deleted = false)
        taskNote.deleted = false
        taskNote.modified = Int64(Date().timeIntervalSince1970 * 1000)
        try dbManager.upsertNote(taskNote)

        // Verify task no longer appears in deleted tasks
        var deletedTasksAfterRestore: [TaskRecord] = []
        let afterRestoreExpectation = XCTestExpectation(description: "After restore")
        let afterRestoreCancellable = dbManager.observeDeletedTasks().start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                deletedTasksAfterRestore = tasks
                afterRestoreExpectation.fulfill()
            }
        )
        wait(for: [afterRestoreExpectation], timeout: 2.0)
        afterRestoreCancellable.cancel()
        XCTAssertEqual(deletedTasksAfterRestore.count, 0, "Should have no deleted tasks after restoration")
    }

    /// Test DeletedItem model correctly wraps notes and tasks
    func testDeletedItemModelDistinguishesNotesAndTasks() throws {
        // Create test data
        let note = Note(
            id: "note-1",
            sdId: "sd-1",
            title: "Test Note",
            preview: "Preview",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false
        )

        let task = NCTask(
            id: "task-1",
            sdId: "sd-1",
            title: "Test Task",
            folderId: nil,
            projectId: "project-1",
            stateId: "todo",
            typeId: nil,
            priority: nil,
            parentTaskId: nil,
            slugShort: "TST-1",
            slugFull: "TST-task-1",
            childCount: 0,
            blockerCount: 0,
            discoveredFromCount: 0,
            createdAt: Date(),
            modifiedAt: Date()
        )

        let project = Project(
            id: "project-1",
            sdId: "sd-1",
            name: "Test Project",
            slugPrefix: "TST",
            createdAt: Date(),
            modifiedAt: Date()
        )

        // Create DeletedItem for note
        let noteItem = DeletedItem.note(note)
        XCTAssertFalse(noteItem.isTask, "Note item should not be a task")
        XCTAssertEqual(noteItem.id, "note-1")

        // Create DeletedItem for task
        let taskItem = DeletedItem.task(task, project: project)
        XCTAssertTrue(taskItem.isTask, "Task item should be a task")
        XCTAssertEqual(taskItem.id, "task-1")

        // Test sorting by modified date
        var items = [noteItem, taskItem]
        items.sort { $0.modifiedAt > $1.modifiedAt }
        XCTAssertEqual(items.count, 2)
    }
}

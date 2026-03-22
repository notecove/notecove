import XCTest
@testable import NoteCove

@MainActor
final class ReconciliationTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-reconciliation-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - getNoteIds Tests

    func testGetNoteIdsReturnsOnlyNonDeletedNotes() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-1", title: "Active 1", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-2", title: "Active 2", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-3", title: "Deleted", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertEqual(ids, Set(["note-1", "note-2"]))
    }

    func testGetNoteIdsReturnsEmptySetForNoNotes() throws {
        let ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertTrue(ids.isEmpty)
    }

    func testGetNoteIdsFiltersBySdId() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-1", title: "SD1 Note", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-2", title: "SD2 Note", sdId: "sd-2", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "note-3", title: "SD1 Note 2", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let sd1Ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertEqual(sd1Ids, Set(["note-1", "note-3"]))

        let sd2Ids = try DatabaseManager.shared.getNoteIds(sdId: "sd-2")
        XCTAssertEqual(sd2Ids, Set(["note-2"]))
    }

    // MARK: - Phantom Cleanup Tests

    /// Mock disk checker for testing phantom cleanup.
    /// Returns configurable status per item ID.
    class MockPhantomDiskChecker: PhantomDiskChecker {
        var noteStatuses: [String: PhantomDiskStatus] = [:]
        var taskStatuses: [String: PhantomDiskStatus] = [:]

        func noteDirectoryStatus(noteId: String, sdURL: URL) -> PhantomDiskStatus {
            return noteStatuses[noteId] ?? .absent
        }

        func taskDirectoryStatus(taskId: String, sdURL: URL) -> PhantomDiskStatus {
            return taskStatuses[taskId] ?? .absent
        }
    }

    func testPhantomNoteRemovedFromDB() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let sdURL = FileManager.default.temporaryDirectory.appendingPathComponent("test-sd-\(UUID().uuidString)")

        // Insert note in DB with no CRDT files on disk
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "phantom-note-1", title: "Phantom", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let checker = MockPhantomDiskChecker()
        // Default is .absent — no directory on disk

        let removed = await cleanupPhantomItems(
            phantomNoteIds: Set(["phantom-note-1"]),
            phantomTaskIds: Set(),
            dbManager: DatabaseManager.shared,
            diskChecker: checker,
            sdURL: sdURL
        )

        XCTAssertEqual(removed, 1)
        // Verify note is gone from DB
        let remainingIds = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertFalse(remainingIds.contains("phantom-note-1"))
    }

    func testPhantomTaskRemovedFromDB() async throws {
        let now = Date()
        let sdURL = FileManager.default.temporaryDirectory.appendingPathComponent("test-sd-\(UUID().uuidString)")

        // Create project (tasks require FK)
        let project = Project(
            id: "proj-phantom", sdId: "sd-1", name: "Test Project",
            slugPrefix: "TST", createdAt: now, modifiedAt: now
        )
        try DatabaseManager.shared.saveProject(project)

        // Insert task (creates note + task rows)
        let task = NCTask(
            id: "phantom-task-1", sdId: "sd-1", title: "Phantom Task",
            folderId: nil, projectId: "proj-phantom", stateId: "state-1",
            typeId: nil, priority: nil, parentTaskId: nil,
            slugShort: "TSK-P1", slugFull: "TSK-P1:full",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: now, modifiedAt: now
        )
        try DatabaseManager.shared.saveTask(task)

        let checker = MockPhantomDiskChecker()
        // Default is .absent

        let removed = await cleanupPhantomItems(
            phantomNoteIds: Set(["phantom-task-1"]),
            phantomTaskIds: Set(),
            dbManager: DatabaseManager.shared,
            diskChecker: checker,
            sdURL: sdURL
        )

        XCTAssertEqual(removed, 1)
        // Verify both note and task rows are gone
        let noteGone = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertFalse(noteGone.contains("phantom-task-1"))
        let taskGone = try DatabaseManager.shared.getTaskIds()
        XCTAssertFalse(taskGone.contains("phantom-task-1"))
    }

    func testPhantomWithPendingICloudDownloadNotRemoved() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let sdURL = FileManager.default.temporaryDirectory.appendingPathComponent("test-sd-\(UUID().uuidString)")

        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "pending-note-1", title: "Pending Download", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let checker = MockPhantomDiskChecker()
        checker.noteStatuses["pending-note-1"] = .pendingDownload

        let removed = await cleanupPhantomItems(
            phantomNoteIds: Set(["pending-note-1"]),
            phantomTaskIds: Set(),
            dbManager: DatabaseManager.shared,
            diskChecker: checker,
            sdURL: sdURL
        )

        XCTAssertEqual(removed, 0)
        // Verify note is still in DB
        let remainingIds = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertTrue(remainingIds.contains("pending-note-1"))
    }

    func testPhantomNoteWithDeletionLogEntryRemoved() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let sdURL = FileManager.default.temporaryDirectory.appendingPathComponent("test-sd-\(UUID().uuidString)")

        // Insert note in DB
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "deleted-note-1", title: "Deleted Note", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let checker = MockPhantomDiskChecker()
        // .absent — no directory on disk (deletion log already removed files)

        let removed = await cleanupPhantomItems(
            phantomNoteIds: Set(["deleted-note-1"]),
            phantomTaskIds: Set(),
            dbManager: DatabaseManager.shared,
            diskChecker: checker,
            sdURL: sdURL
        )

        XCTAssertEqual(removed, 1)
        let remainingIds = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertFalse(remainingIds.contains("deleted-note-1"))
    }

    func testRealNoteOnDiskNotRemoved() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let sdURL = FileManager.default.temporaryDirectory.appendingPathComponent("test-sd-\(UUID().uuidString)")

        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "real-note-1", title: "Real Note", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let checker = MockPhantomDiskChecker()
        checker.noteStatuses["real-note-1"] = .presentAvailable

        let removed = await cleanupPhantomItems(
            phantomNoteIds: Set(["real-note-1"]),
            phantomTaskIds: Set(),
            dbManager: DatabaseManager.shared,
            diskChecker: checker,
            sdURL: sdURL
        )

        XCTAssertEqual(removed, 0)
        let remainingIds = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertTrue(remainingIds.contains("real-note-1"))
    }

    func testMixedPhantomAndRealNotes() async throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let sdURL = FileManager.default.temporaryDirectory.appendingPathComponent("test-sd-\(UUID().uuidString)")

        // Phantom note (no disk files)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "phantom-1", title: "Phantom", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        // Real note (on disk)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "real-1", title: "Real", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))
        // Pending download note
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "pending-1", title: "Pending", sdId: "sd-1", folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let checker = MockPhantomDiskChecker()
        // phantom-1 defaults to .absent
        checker.noteStatuses["real-1"] = .presentAvailable
        checker.noteStatuses["pending-1"] = .pendingDownload

        let removed = await cleanupPhantomItems(
            phantomNoteIds: Set(["phantom-1", "real-1", "pending-1"]),
            phantomTaskIds: Set(),
            dbManager: DatabaseManager.shared,
            diskChecker: checker,
            sdURL: sdURL
        )

        XCTAssertEqual(removed, 1) // Only phantom-1 should be removed
        let remainingIds = try DatabaseManager.shared.getNoteIds(sdId: "sd-1")
        XCTAssertFalse(remainingIds.contains("phantom-1"))
        XCTAssertTrue(remainingIds.contains("real-1"))
        XCTAssertTrue(remainingIds.contains("pending-1"))
    }

    // MARK: - getTaskIds Tests

    func testGetTaskIdsReturnsOnlyNonDeletedTasks() throws {
        let now = Date()

        // Create project first (tasks have FK to projects)
        let project = Project(
            id: "proj-1", sdId: "sd-1", name: "Test Project",
            slugPrefix: "TST", createdAt: now, modifiedAt: now
        )
        try DatabaseManager.shared.saveProject(project)

        // Insert two tasks (saveTask auto-creates note records)
        let task1 = NCTask(
            id: "task-1", sdId: "sd-1", title: "Active Task",
            folderId: nil, projectId: "proj-1", stateId: "state-1",
            typeId: nil, priority: nil, parentTaskId: nil,
            slugShort: "TSK-1", slugFull: "TSK-1:full",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: now, modifiedAt: now
        )
        let task2 = NCTask(
            id: "task-2", sdId: "sd-1", title: "Another Task",
            folderId: nil, projectId: "proj-1", stateId: "state-1",
            typeId: nil, priority: nil, parentTaskId: nil,
            slugShort: "TSK-2", slugFull: "TSK-2:full",
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: now, modifiedAt: now
        )

        try DatabaseManager.shared.saveTask(task1)
        try DatabaseManager.shared.saveTask(task2)

        // Soft-delete the note for task-2
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: "task-2", title: "Another Task", sdId: "sd-1", folderId: nil,
            created: Int64(now.timeIntervalSince1970 * 1000),
            modified: Int64(now.timeIntervalSince1970 * 1000),
            deleted: true, pinned: false,
            contentPreview: "", contentText: ""
        ))

        let ids = try DatabaseManager.shared.getTaskIds()
        XCTAssertEqual(ids, Set(["task-1"]))
    }
}

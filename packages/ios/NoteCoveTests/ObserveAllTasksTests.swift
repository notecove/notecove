import XCTest
@testable import NoteCove
import GRDB

/// Tests for `DatabaseManager.observeAllTasks()`, the global (non-SD-scoped) task observation needed
/// by `SpotlightSyncCoordinator`'s app-startup wiring, mirroring `observeAllNotes()`/`observeFolders()`/
/// `observeAllProjects()` which already exist for the other three indexable entity types.
@MainActor
final class ObserveAllTasksTests: XCTestCase {
    var testDatabaseURL: URL!
    var dbManager: DatabaseManager!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-observe-all-tasks-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        dbManager = DatabaseManager.shared
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    private func insertProject(id: String = "proj-1", sdId: String = "sd-1") throws {
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                VALUES (?, ?, 'Test Project', 'TP', 0, 0, 0, 0)
            """, arguments: [id, sdId])
        }
    }

    private func insertNote(id: String, sdId: String, deleted: Bool = false) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                VALUES (?, ?, 'Test Note', NULL, ?, ?, ?, 0, '', '')
            """, arguments: [id, sdId, now, now, deleted ? 1 : 0])
        }
    }

    private func insertTask(noteId: String, projectId: String, sdId: String, deleted: Bool = false) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try insertNote(id: noteId, sdId: sdId, deleted: deleted)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO tasks (note_id, project_id, state_id, priority, child_count, blocker_count,
                    discovered_from_count, created, modified, slug_short, slug_full)
                VALUES (?, ?, 'todo', 3, 0, 0, 0, ?, ?, 'TP-1', 'TP-abc:123')
            """, arguments: [noteId, projectId, now, now])
        }
    }

    func testObserveAllTasks_returnsTasksAcrossAllSDs() throws {
        try insertProject(id: "proj-1", sdId: "sd-1")
        try insertProject(id: "proj-2", sdId: "sd-2")
        try insertTask(noteId: "task-sd1", projectId: "proj-1", sdId: "sd-1")
        try insertTask(noteId: "task-sd2", projectId: "proj-2", sdId: "sd-2")

        let expectation = XCTestExpectation(description: "observation fires")
        var receivedTasks: [TaskRecord] = []

        let cancellable = dbManager.observeAllTasks().start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                receivedTasks = tasks
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        XCTAssertEqual(receivedTasks.count, 2)
        let ids = Set(receivedTasks.map { $0.id })
        XCTAssertTrue(ids.contains("task-sd1"))
        XCTAssertTrue(ids.contains("task-sd2"))
        cancellable.cancel()
    }

    func testObserveAllTasks_excludesDeletedTasks() throws {
        try insertProject()
        try insertTask(noteId: "task-active", projectId: "proj-1", sdId: "sd-1")
        try insertTask(noteId: "task-deleted", projectId: "proj-1", sdId: "sd-1", deleted: true)

        let expectation = XCTestExpectation(description: "observation fires")
        var receivedTasks: [TaskRecord] = []

        let cancellable = dbManager.observeAllTasks().start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                receivedTasks = tasks
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        XCTAssertEqual(receivedTasks.count, 1)
        XCTAssertEqual(receivedTasks[0].id, "task-active")
        cancellable.cancel()
    }
}

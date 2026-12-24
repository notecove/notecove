import XCTest
@testable import NoteCove
import GRDB

/// Tests for DatabaseManager task-by-folder queries needed for showing
/// tasks in folder views (Phase B of ios-right-pane-stuck feature).
@MainActor
final class TasksByFolderTests: XCTestCase {
    var testDatabaseURL: URL!
    var dbManager: DatabaseManager!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-tasks-folder-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        dbManager = DatabaseManager.shared
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Helpers

    private func insertProject(id: String = "proj-1", sdId: String = "sd-1") throws {
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                VALUES (?, ?, 'Test Project', 'TP', 0, 0, 0, 0)
            """, arguments: [id, sdId])
        }
    }

    private func insertNote(id: String, sdId: String = "sd-1", folderId: String?, deleted: Bool = false) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                VALUES (?, ?, 'Test Note', ?, ?, ?, ?, 0, '', '')
            """, arguments: [id, sdId, folderId, now, now, deleted ? 1 : 0])
        }
    }

    private func insertTask(noteId: String, projectId: String = "proj-1", sdId: String = "sd-1", folderId: String?) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try insertNote(id: noteId, sdId: sdId, folderId: folderId)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO tasks (note_id, project_id, state_id, priority, child_count, blocker_count,
                    discovered_from_count, created, modified, slug_short, slug_full)
                VALUES (?, ?, 'todo', 3, 0, 0, 0, ?, ?, 'TP-1', 'TP-abc:123')
            """, arguments: [noteId, projectId, now, now])
        }
    }

    // MARK: - getTasksByFolder

    func testGetTasksByFolder_returnsTasksInFolder() throws {
        try insertProject()
        try insertTask(noteId: "task-1", folderId: "folder-1")
        try insertTask(noteId: "task-2", folderId: "folder-1")
        try insertTask(noteId: "task-3", folderId: "folder-2")  // different folder

        let tasks = try dbManager.getTasksByFolder(folderId: "folder-1")
        XCTAssertEqual(tasks.count, 2)
        let ids = Set(tasks.map { $0.id })
        XCTAssertTrue(ids.contains("task-1"))
        XCTAssertTrue(ids.contains("task-2"))
        XCTAssertFalse(ids.contains("task-3"))
    }

    func testGetTasksByFolder_excludesDeletedTasks() throws {
        try insertProject()
        try insertTask(noteId: "task-active", folderId: "folder-1")
        // Insert a deleted task
        try insertNote(id: "task-deleted", folderId: "folder-1", deleted: true)
        try dbManager.pool.write { db in
            let now = Int64(Date().timeIntervalSince1970 * 1000)
            try db.execute(sql: """
                INSERT OR REPLACE INTO tasks (note_id, project_id, state_id, priority, child_count, blocker_count,
                    discovered_from_count, created, modified, slug_short, slug_full)
                VALUES ('task-deleted', 'proj-1', 'todo', 3, 0, 0, 0, ?, ?, 'TP-2', 'TP-def:456')
            """, arguments: [now, now])
        }

        let tasks = try dbManager.getTasksByFolder(folderId: "folder-1")
        XCTAssertEqual(tasks.count, 1)
        XCTAssertEqual(tasks[0].id, "task-active")
    }

    func testGetTasksByFolder_emptyFolderReturnsEmpty() throws {
        try insertProject()
        try insertTask(noteId: "task-1", folderId: "folder-other")

        let tasks = try dbManager.getTasksByFolder(folderId: "folder-empty")
        XCTAssertEqual(tasks.count, 0)
    }

    // MARK: - getTasksBySd

    func testGetTasksBySd_returnsTasksInSd() throws {
        try insertProject(id: "proj-1", sdId: "sd-1")
        try insertProject(id: "proj-2", sdId: "sd-2")
        try insertTask(noteId: "task-sd1", projectId: "proj-1", sdId: "sd-1", folderId: nil)
        try insertTask(noteId: "task-sd2", projectId: "proj-2", sdId: "sd-2", folderId: nil)

        let tasks = try dbManager.getTasksBySd(sdId: "sd-1")
        XCTAssertEqual(tasks.count, 1)
        XCTAssertEqual(tasks[0].id, "task-sd1")
    }

    func testGetTasksBySd_excludesDeletedTasks() throws {
        try insertProject()
        try insertTask(noteId: "task-active", folderId: nil)
        try insertNote(id: "task-deleted", folderId: nil, deleted: true)
        try dbManager.pool.write { db in
            let now = Int64(Date().timeIntervalSince1970 * 1000)
            try db.execute(sql: """
                INSERT OR REPLACE INTO tasks (note_id, project_id, state_id, priority, child_count, blocker_count,
                    discovered_from_count, created, modified, slug_short, slug_full)
                VALUES ('task-deleted', 'proj-1', 'todo', 3, 0, 0, 0, ?, ?, 'TP-3', 'TP-ghi:789')
            """, arguments: [now, now])
        }

        let tasks = try dbManager.getTasksBySd(sdId: "sd-1")
        XCTAssertEqual(tasks.count, 1)
        XCTAssertEqual(tasks[0].id, "task-active")
    }

    // MARK: - observeTasksByFolder

    func testObserveTasksByFolder_firesWithInitialTasks() throws {
        try insertProject()
        try insertTask(noteId: "task-1", folderId: "folder-1")

        let expectation = XCTestExpectation(description: "observation fires")
        var receivedTasks: [TaskRecord] = []

        let observation = dbManager.observeTasksByFolder(folderId: "folder-1")
        let cancellable = observation.start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                receivedTasks = tasks
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        XCTAssertEqual(receivedTasks.count, 1)
        XCTAssertEqual(receivedTasks[0].id, "task-1")
        cancellable.cancel()
    }

    // MARK: - observeTasksBySd

    func testObserveTasksBySd_firesWithInitialTasks() throws {
        try insertProject()
        try insertTask(noteId: "task-1", folderId: nil)

        let expectation = XCTestExpectation(description: "observation fires")
        var receivedTasks: [TaskRecord] = []

        let observation = dbManager.observeTasksBySd(sdId: "sd-1")
        let cancellable = observation.start(
            in: dbManager.pool,
            onError: { _ in },
            onChange: { tasks in
                receivedTasks = tasks
                expectation.fulfill()
            }
        )

        wait(for: [expectation], timeout: 2.0)
        XCTAssertEqual(receivedTasks.count, 1)
        XCTAssertEqual(receivedTasks[0].id, "task-1")
        cancellable.cancel()
    }
}

import XCTest
@testable import NoteCove

/// Tests that `blocker_count` in the tasks table reflects only *uncompleted* blockers.
///
/// Regression tests for the bug where a task continued to display as "blocked"
/// even after all of its blocking tasks had been moved to a terminal state.
@MainActor
final class BlockerCountTests: XCTestCase {
    var testDatabaseURL: URL!
    var dbManager: DatabaseManager!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-blocker-count-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        dbManager = DatabaseManager.shared
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Helpers

    private func insertProject(id: String = "proj-1") throws {
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                VALUES (?, 'sd-1', 'Test Project', 'TP', 0, 0, 0, 0)
            """, arguments: [id])
        }
    }

    private func insertProjectState(id: String, projectId: String, isTerminal: Bool) throws {
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO project_states (id, project_id, name, color, is_terminal, sort_order)
                VALUES (?, ?, ?, '#6B7280', ?, 0)
            """, arguments: [id, projectId, isTerminal ? "Done" : "To Do", isTerminal ? 1 : 0])
        }
    }

    private func insertTask(noteId: String, projectId: String = "proj-1", stateId: String, blockerCount: Int = 0) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                VALUES (?, 'sd-1', 'Test Task', NULL, ?, ?, 0, 0, '', '')
            """, arguments: [noteId, now, now])
            try db.execute(sql: """
                INSERT OR REPLACE INTO tasks (note_id, project_id, state_id, priority, child_count, blocker_count,
                    discovered_from_count, created, modified, slug_short, slug_full)
                VALUES (?, ?, ?, 3, 0, ?, 0, ?, ?, 'TP-1', 'TP-abc:123')
            """, arguments: [noteId, projectId, stateId, blockerCount, now, now])
        }
    }

    private func insertBlockerRelationship(blockedTaskId: String, blockerTaskId: String) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT OR REPLACE INTO task_relationships (task_id, related_task_id, relationship_type, created)
                VALUES (?, ?, 'blocks', ?)
            """, arguments: [blockedTaskId, blockerTaskId, now])
        }
    }

    private func fetchBlockerCount(taskId: String) throws -> Int {
        try dbManager.pool.read { db in
            try Int.fetchOne(db, sql: "SELECT blocker_count FROM tasks WHERE note_id = ?", arguments: [taskId]) ?? -1
        }
    }

    // MARK: - Tests

    /// When a blocker task transitions to a terminal state, the blocked task's
    /// `blocker_count` must be decremented to reflect only uncompleted blockers.
    func testBlockerCountClearedWhenBlockerStateChangesToTerminal() throws {
        try insertProject()
        try insertProjectState(id: "state-todo", projectId: "proj-1", isTerminal: false)
        try insertProjectState(id: "state-done", projectId: "proj-1", isTerminal: true)

        // Task B is a blocker, currently in non-terminal state.
        try insertTask(noteId: "task-B", stateId: "state-todo")

        // Task A is blocked by B. Its cached blocker_count starts at 1.
        try insertTask(noteId: "task-A", stateId: "state-todo", blockerCount: 1)
        try insertBlockerRelationship(blockedTaskId: "task-A", blockerTaskId: "task-B")

        // Pre-condition: A shows as blocked.
        XCTAssertEqual(try fetchBlockerCount(taskId: "task-A"), 1)

        // B transitions to done (terminal).
        try dbManager.updateTaskState(id: "task-B", stateId: "state-done")

        // A's blocker_count must now be 0 — it has no uncompleted blockers.
        XCTAssertEqual(try fetchBlockerCount(taskId: "task-A"), 0,
            "blocker_count should be 0 after the only blocker moves to a terminal state")
    }

    /// When `syncTaskRelationships` is called and the blocker is already in a terminal
    /// state, `blocker_count` must be computed as 0, not the raw relationship count.
    func testBlockerCountCorrectOnSyncWhenBlockerAlreadyTerminal() throws {
        try insertProject()
        try insertProjectState(id: "state-todo", projectId: "proj-1", isTerminal: false)
        try insertProjectState(id: "state-done", projectId: "proj-1", isTerminal: true)

        // Task B is already done.
        try insertTask(noteId: "task-B", stateId: "state-done")

        // Task A has a stale blocker_count of 1 (as if loaded from CRDT before fix).
        try insertTask(noteId: "task-A", stateId: "state-todo", blockerCount: 1)

        // Sync relationships: A is blocked by B (which is already terminal).
        try dbManager.syncTaskRelationships(taskId: "task-A", blockerIds: ["task-B"], discoveredFromIds: [])

        // A's blocker_count must be 0 — blocker B is already done.
        XCTAssertEqual(try fetchBlockerCount(taskId: "task-A"), 0,
            "blocker_count should be 0 when the only blocker is already in a terminal state")
    }

    /// Sanity check: when a blocker is NOT yet terminal, blocker_count must stay > 0.
    func testBlockerCountRemainsWhenBlockerNotTerminal() throws {
        try insertProject()
        try insertProjectState(id: "state-todo", projectId: "proj-1", isTerminal: false)
        try insertProjectState(id: "state-in-progress", projectId: "proj-1", isTerminal: false)

        try insertTask(noteId: "task-B", stateId: "state-todo")
        try insertTask(noteId: "task-A", stateId: "state-todo", blockerCount: 1)
        try insertBlockerRelationship(blockedTaskId: "task-A", blockerTaskId: "task-B")

        // B moves to "in-progress" — still not terminal.
        try dbManager.updateTaskState(id: "task-B", stateId: "state-in-progress")

        XCTAssertEqual(try fetchBlockerCount(taskId: "task-A"), 1,
            "blocker_count should remain 1 when blocker moves to a non-terminal state")
    }
}

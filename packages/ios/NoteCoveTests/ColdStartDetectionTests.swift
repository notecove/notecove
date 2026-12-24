import XCTest
@testable import NoteCove

@MainActor
final class ColdStartDetectionTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    /// Insert a project record (required FK for tasks)
    private func insertTestProject(id: String = "proj-1") throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, created, modified)
                VALUES (?, ?, ?, ?, ?, ?)
            """, arguments: [id, "sd-1", "Test Project", "TST", now, now])
        }
    }

    /// Insert a task record with its backing note
    private func insertTestTask(noteId: String, projectId: String = "proj-1") throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        // Insert backing note
        let note = NoteRecord(
            id: noteId,
            title: "Task Note",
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
        // Insert task row
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified,
                                   slug_short, slug_full, child_count, blocker_count, discovered_from_count)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, arguments: [
                noteId, projectId, "todo", 3, now, now,
                "TSK-1", "TSK-1:full", 0, 0, 0
            ])
        }
    }

    // MARK: - isColdStart Tests

    func testIsColdStart_emptyDatabase_returnsTrue() throws {
        let result = try DatabaseManager.shared.isColdStart()
        XCTAssertTrue(result, "Empty database should be a cold start")
    }

    func testIsColdStart_onlyNotesExist_returnsFalse() throws {
        let note = NoteRecord(
            id: "note-1",
            title: "Test Note",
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

        let result = try DatabaseManager.shared.isColdStart()
        XCTAssertFalse(result, "Database with notes should not be a cold start")
    }

    func testIsColdStart_onlyTasksExist_returnsFalse() throws {
        // Task-backing notes are still in the notes table, so both tables have data.
        // The key point: isColdStart checks both tables, and having any data means warm start.
        try insertTestProject()
        try insertTestTask(noteId: "task-note-1")

        let result = try DatabaseManager.shared.isColdStart()
        XCTAssertFalse(result, "Database with tasks should not be a cold start")
    }

    func testIsColdStart_bothNotesAndTasksExist_returnsFalse() throws {
        // Insert a plain note
        let note = NoteRecord(
            id: "note-1",
            title: "Plain Note",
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

        // Insert a task
        try insertTestProject()
        try insertTestTask(noteId: "task-note-1")

        let result = try DatabaseManager.shared.isColdStart()
        XCTAssertFalse(result, "Database with both notes and tasks should not be a cold start")
    }
}

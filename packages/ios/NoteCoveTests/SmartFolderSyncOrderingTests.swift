import XCTest
@testable import NoteCove

/// Regression tests documenting the smart folder task flicker bug.
///
/// Root cause: during fullSync() and incrementalSync(), notes are written to the `notes`
/// table before their task metadata is written to the `tasks` table. Between those two
/// writes, observeSmartFolderItemsSeparated() fires and classifies task-notes as plain
/// notes (since they are not yet in the `tasks` table) → flicker visible in smart folders.
///
/// Fix: syncSingleTaskRecord is called inline immediately after syncNote for each task note,
/// ensuring notes and task records are always paired when observations fire.
@MainActor
final class SmartFolderSyncOrderingTests: XCTestCase {
    var testDatabaseURL: URL!
    var dbManager: DatabaseManager!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent(
            "test-sf-ordering-\(UUID().uuidString).sqlite"
        )
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        dbManager = DatabaseManager.shared
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Tests

    /// Documents the intermediate state bug and correct final behavior.
    ///
    /// Phase 1 (intermediate state — the bug):
    ///   A task note exists in the `notes` table but NOT in the `tasks` table.
    ///   `observeSmartFolderItemsSeparated` incorrectly returns it in `items.notes`.
    ///
    /// Phase 2 (correct final state):
    ///   After the task record is inserted (as syncSingleTaskRecord now does inline),
    ///   the note moves to `items.tasks` and is absent from `items.notes`.
    func testTaskNoteClassificationDuringIntermediateState() throws {
        let sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        let noteId = UUID().uuidString
        let projectId = UUID().uuidString
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // Insert project (required for tasks.project_id FK)
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, deleted, purged, created, modified)
                VALUES (?, ?, 'Test Project', 'TST', 0, 0, ?, ?)
            """, arguments: [projectId, sdId, now, now])
        }

        // Insert smart folder with itemTypes: ["note", "task"] — shows all items
        let filterJson = #"{"version":1,"itemTypes":["note","task"],"combineMode":"and"}"#
        let sortJson = #"{"field":"modified","direction":"desc"}"#
        let sfId = UUID().uuidString
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO smart_folders (id, sd_id, name, icon, filter_json, sort_json,
                                           created, modified, deleted, sort_order)
                VALUES (?, ?, 'All Items', 'folder', ?, ?, ?, ?, 0, 0)
            """, arguments: [sfId, sdId, filterJson, sortJson, now, now])
        }

        // ----------------------------------------------------------------
        // Phase 1: Intermediate state — note exists, task record does NOT
        // This simulates what happens after syncNote runs but before
        // syncSingleTaskRecord runs (the pre-fix behavior).
        // ----------------------------------------------------------------
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, folder_id, created, modified,
                                   deleted, pinned, content_preview, content_text)
                VALUES (?, ?, 'My Task', NULL, ?, ?, 0, 0, '', '')
            """, arguments: [noteId, sdId, now, now])
        }

        let phase1Items = try fetchSmartFolderItems(sfId: sfId)

        // BUG: task note appears as plain note because tasks table has no record yet.
        // After the fix, the sync path never produces this intermediate state.
        XCTAssertEqual(phase1Items.notes.count, 1,
            "Intermediate state: task note appears as plain note when task record is absent")
        XCTAssertEqual(phase1Items.tasks.count, 0,
            "Intermediate state: no task records in tasks table yet")

        // ----------------------------------------------------------------
        // Phase 2: Correct state — task record inserted (as syncSingleTaskRecord does)
        // ----------------------------------------------------------------
        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, priority, created, modified,
                                   slug_short, slug_full, child_count, blocker_count,
                                   discovered_from_count)
                VALUES (?, ?, 'todo', 3, ?, ?, '', '', 0, 0, 0)
            """, arguments: [noteId, projectId, now, now])
        }

        let phase2Items = try fetchSmartFolderItems(sfId: sfId)

        XCTAssertEqual(phase2Items.notes.count, 0,
            "After task record inserted: note should NOT appear as plain note")
        XCTAssertEqual(phase2Items.tasks.count, 1,
            "After task record inserted: note should appear as task")
        XCTAssertEqual(phase2Items.tasks.first?.id, noteId)
    }

    /// Verifies that plain notes (non-tasks) are unaffected by the fix:
    /// they always appear in items.notes and never in items.tasks.
    func testPlainNoteAlwaysAppearsInNotes() throws {
        let sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        let noteId = UUID().uuidString
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        let filterJson = #"{"version":1,"itemTypes":["note","task"],"combineMode":"and"}"#
        let sortJson = #"{"field":"modified","direction":"desc"}"#
        let sfId = UUID().uuidString

        try dbManager.pool.write { db in
            try db.execute(sql: """
                INSERT INTO smart_folders (id, sd_id, name, icon, filter_json, sort_json,
                                           created, modified, deleted, sort_order)
                VALUES (?, ?, 'All Items', 'folder', ?, ?, ?, ?, 0, 0)
            """, arguments: [sfId, sdId, filterJson, sortJson, now, now])

            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, folder_id, created, modified,
                                   deleted, pinned, content_preview, content_text)
                VALUES (?, ?, 'My Note', NULL, ?, ?, 0, 0, '', '')
            """, arguments: [noteId, sdId, now, now])
        }

        let items = try fetchSmartFolderItems(sfId: sfId)

        XCTAssertEqual(items.notes.count, 1, "Plain note should appear in notes")
        XCTAssertEqual(items.tasks.count, 0, "Plain note should not appear in tasks")
        XCTAssertEqual(items.notes.first?.id, noteId)
    }

    // MARK: - Helpers

    /// Synchronously fetches the current smart folder items by starting a ValueObservation
    /// with `.immediate` scheduling (fires first value synchronously before returning).
    private func fetchSmartFolderItems(sfId: String) throws -> DatabaseManager.SmartFolderItems {
        var captured: DatabaseManager.SmartFolderItems?
        let observation = dbManager.observeSmartFolderItemsSeparated(smartFolderId: sfId)
        let cancellable = observation.start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in XCTFail("Observation error: \(error)") },
            onChange: { captured = $0 }
        )
        _ = cancellable  // keep alive until after first callback
        return try XCTUnwrap(captured, "Observation did not fire synchronously")
    }
}

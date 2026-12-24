import XCTest
@testable import NoteCove

/// Tests that the `tasks` table CASE WHEN timestamp guard in saveTask
/// correctly prevents stale data from overwriting fresher metadata.
///
/// Contrast with SaveTaskContentUpdateTests which covers the `notes` table
/// (title, content) — those writes remain unconditional because content is
/// always the CRDT merge result. The `tasks` table metadata fields (state_id,
/// project_id, …) have an additional guard to protect values written by the
/// catalog exchange from being overwritten by a later, stale CRDT decode.
@MainActor
final class SaveTaskTimestampGuardTests: XCTestCase {
    var testDatabaseURL: URL!

    // Two projects and two states so we can swap them in assertions.
    static let projectA = "ts-guard-project-a"
    static let projectB = "ts-guard-project-b"
    static let stateOld = "ts-guard-state-old"  // represents "state 3" (wrong)
    static let stateNew = "ts-guard-state-new"  // represents "state 4" (right)

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent(
            "ts-guard-\(UUID().uuidString).sqlite"
        )
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        try seedProjectsAndStates()
    }

    override func tearDownWithError() throws {
        DatabaseManager.shared.reset()
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Seed helpers

    private func seedProjectsAndStates() throws {
        let stateOldConfig = StateConfig(id: Self.stateOld, name: "In Progress",
                                         color: "#888888", isTerminal: false, sortOrder: 0)
        let stateNewConfig = StateConfig(id: Self.stateNew, name: "Done",
                                         color: "#00AA00", isTerminal: true, sortOrder: 1)
        let projectA = Project(
            id: Self.projectA, sdId: "test-sd", name: "Project A",
            slugPrefix: "PA", defaultFolderId: nil,
            createdAt: Date(), modifiedAt: Date(),
            states: [stateOldConfig, stateNewConfig], types: [], boards: []
        )
        let projectB = Project(
            id: Self.projectB, sdId: "test-sd", name: "Project B",
            slugPrefix: "PB", defaultFolderId: nil,
            createdAt: Date(), modifiedAt: Date(),
            states: [stateOldConfig, stateNewConfig], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(projectA)
        try DatabaseManager.shared.saveProject(projectB)
    }

    private func makeTask(
        id: String,
        projectId: String = SaveTaskTimestampGuardTests.projectA,
        stateId: String = SaveTaskTimestampGuardTests.stateNew,
        modified: Date
    ) -> NCTask {
        NCTask(
            id: id,
            sdId: "test-sd",
            title: "Guard Test Task",
            projectId: projectId,
            stateId: stateId,
            slugShort: "PA-001",
            slugFull: "PA-001:abc",
            createdAt: Date(timeIntervalSince1970: 1_000_000),
            modifiedAt: modified
        )
    }

    private func fetchStateId(_ id: String) throws -> String? {
        try DatabaseManager.shared.pool.read { db in
            try String.fetchOne(db,
                sql: "SELECT state_id FROM tasks WHERE note_id = ?",
                arguments: [id])
        }
    }

    private func fetchProjectId(_ id: String) throws -> String? {
        try DatabaseManager.shared.pool.read { db in
            try String.fetchOne(db,
                sql: "SELECT project_id FROM tasks WHERE note_id = ?",
                arguments: [id])
        }
    }

    private func fetchTitle(_ id: String) throws -> String? {
        try DatabaseManager.shared.pool.read { db in
            try String.fetchOne(db,
                sql: "SELECT title FROM notes WHERE id = ?",
                arguments: [id])
        }
    }

    // MARK: - SQL-level guard sanity check

    /// Directly exercises the ON CONFLICT guard SQL to confirm the mechanism works
    /// independently of saveTask (no notes table, no triggers, minimal schema).
    func testDirectSQLGuardWorks() throws {
        let id = "ts-sql-direct-\(UUID().uuidString.prefix(8))"
        // Use real Date()-derived timestamps (large values, like in saveTask)
        let tLaterDate = Date()
        let tEarlierDate = tLaterDate.addingTimeInterval(-1)
        let tLater = Int64(tLaterDate.timeIntervalSince1970 * 1000)
        let tEarlier = Int64(tEarlierDate.timeIntervalSince1970 * 1000)

        // Insert fresh row with stateNew/tLater
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                VALUES (?, 'test-sd', 'T', NULL, ?, ?, 0, 0, '', '')
            """, arguments: [id, tLater, tLater])
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, type_ids_json, priority,
                                   parent_task_id, assignee_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count,
                                   total_blocker_count, discovered_from_count)
                VALUES (?, 'ts-guard-project-a', ?, NULL, NULL, NULL, NULL, NULL, ?, ?, 'S', 'S', 0, 0, 0, 0)
                ON CONFLICT(note_id) DO UPDATE SET
                    state_id = CASE WHEN excluded.modified >= tasks.modified THEN excluded.state_id ELSE tasks.state_id END,
                    modified = CASE WHEN excluded.modified >= tasks.modified THEN excluded.modified ELSE tasks.modified END
            """, arguments: [id, Self.stateNew, tLater, tLater])
        }

        // Upsert with staleOld/tEarlier — also UPDATE notes first (as saveTask does) to check trigger interaction
        try DatabaseManager.shared.pool.write { db in
            // This mirrors what saveTask does: UPDATE notes before upserting tasks
            try db.execute(sql: """
                UPDATE notes SET title = 'T', folder_id = NULL, modified = ?, deleted = 0, content_text = '', content_preview = ''
                WHERE id = ?
            """, arguments: [tEarlier, id])
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, type_ids_json, priority,
                                   parent_task_id, assignee_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count,
                                   total_blocker_count, discovered_from_count)
                VALUES (?, 'ts-guard-project-a', ?, NULL, NULL, NULL, NULL, NULL, ?, ?, 'S', 'S', 0, 0, 0, 0)
                ON CONFLICT(note_id) DO UPDATE SET
                    state_id = CASE WHEN excluded.modified >= tasks.modified THEN excluded.state_id ELSE tasks.state_id END,
                    modified = CASE WHEN excluded.modified >= tasks.modified THEN excluded.modified ELSE tasks.modified END
            """, arguments: [id, Self.stateOld, tEarlier, tEarlier])
        }

        XCTAssertEqual(try fetchStateId(id), Self.stateNew,
            "SQL guard must prevent stale (tEarlier=\(tEarlier)) from overwriting newer (tLater=\(tLater))")
    }

    /// Replicates the FULL 14-column ON CONFLICT SET from saveTask to check if
    /// the additional unconditional SET clauses (slug_short, child_count, etc.) break the guard.
    func testDirectFullOnConflictSetGuardWorks() throws {
        let id = "ts-sql-full-\(UUID().uuidString.prefix(8))"
        let tLaterDate = Date()
        let tEarlierDate = tLaterDate.addingTimeInterval(-1)
        let tLater = Int64(tLaterDate.timeIntervalSince1970 * 1000)
        let tEarlier = Int64(tEarlierDate.timeIntervalSince1970 * 1000)

        let fullOnConflict = """
            ON CONFLICT(note_id) DO UPDATE SET
                project_id         = CASE WHEN excluded.modified >= tasks.modified THEN excluded.project_id         ELSE tasks.project_id         END,
                state_id           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.state_id           ELSE tasks.state_id           END,
                type_id            = CASE WHEN excluded.modified >= tasks.modified THEN excluded.type_id            ELSE tasks.type_id            END,
                type_ids_json      = CASE WHEN excluded.modified >= tasks.modified THEN excluded.type_ids_json      ELSE tasks.type_ids_json      END,
                priority           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.priority           ELSE tasks.priority           END,
                parent_task_id     = CASE WHEN excluded.modified >= tasks.modified THEN excluded.parent_task_id     ELSE tasks.parent_task_id     END,
                assignee_id        = CASE WHEN excluded.modified >= tasks.modified THEN excluded.assignee_id        ELSE tasks.assignee_id        END,
                modified           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.modified           ELSE tasks.modified           END,
                slug_short = excluded.slug_short,
                slug_full = excluded.slug_full,
                child_count = excluded.child_count,
                blocker_count = excluded.blocker_count,
                total_blocker_count = excluded.total_blocker_count,
                discovered_from_count = excluded.discovered_from_count
        """

        // First write: INSERT notes + INSERT tasks with full ON CONFLICT
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                VALUES (?, 'test-sd', 'T', NULL, ?, ?, 0, 0, '', '')
            """, arguments: [id, tLater, tLater])
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, type_ids_json, priority,
                                   parent_task_id, assignee_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count,
                                   total_blocker_count, discovered_from_count)
                VALUES (?, 'ts-guard-project-a', ?, NULL, NULL, NULL, NULL, NULL, ?, ?, 'S', 'S', 0, 0, 0, 0)
                \(fullOnConflict)
            """, arguments: [id, Self.stateNew, tLater, tLater])
        }

        let modifiedAfterFirst = try fetchTaskModified(id)
        XCTAssertEqual(modifiedAfterFirst, tLater,
            "DIAGNOSTIC: first write should store tLater=\(tLater)")

        // Second write: UPDATE notes (stale) + INSERT tasks with full ON CONFLICT
        try DatabaseManager.shared.pool.write { db in
            try db.execute(sql: """
                UPDATE notes SET title = 'T', folder_id = NULL, modified = ?, deleted = 0, content_text = '', content_preview = ''
                WHERE id = ?
            """, arguments: [tEarlier, id])
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, type_ids_json, priority,
                                   parent_task_id, assignee_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count,
                                   total_blocker_count, discovered_from_count)
                VALUES (?, 'ts-guard-project-a', ?, NULL, NULL, NULL, NULL, NULL, ?, ?, 'S', 'S', 0, 0, 0, 0)
                \(fullOnConflict)
            """, arguments: [id, Self.stateOld, tEarlier, tEarlier])
        }

        let modifiedAfterSecond = try fetchTaskModified(id)
        XCTAssertEqual(try fetchStateId(id), Self.stateNew,
            "Full ON CONFLICT guard must hold (tEarlier=\(tEarlier), tLater=\(tLater), modifiedAfterFirst=\(modifiedAfterFirst as Any), modifiedAfterSecond=\(modifiedAfterSecond as Any))")
    }

    /// Replicates the EXACT saveTask code path (SELECT COUNT noteExists + UPDATE/INSERT) to
    /// isolate whether the Swift GRDB call sequence (vs raw SQL) causes the guard to fail.
    func testDirectSaveTaskCodePathGuardWorks() throws {
        let id = "ts-sql-path-\(UUID().uuidString.prefix(8))"
        let tLaterDate = Date()
        let tEarlierDate = tLaterDate.addingTimeInterval(-1)
        let tLater = Int64(tLaterDate.timeIntervalSince1970 * 1000)
        let tEarlier = Int64(tEarlierDate.timeIntervalSince1970 * 1000)
        let projectA = Self.projectA

        let fullOnConflict = """
            ON CONFLICT(note_id) DO UPDATE SET
                project_id         = CASE WHEN excluded.modified >= tasks.modified THEN excluded.project_id         ELSE tasks.project_id         END,
                state_id           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.state_id           ELSE tasks.state_id           END,
                type_id            = CASE WHEN excluded.modified >= tasks.modified THEN excluded.type_id            ELSE tasks.type_id            END,
                type_ids_json      = CASE WHEN excluded.modified >= tasks.modified THEN excluded.type_ids_json      ELSE tasks.type_ids_json      END,
                priority           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.priority           ELSE tasks.priority           END,
                parent_task_id     = CASE WHEN excluded.modified >= tasks.modified THEN excluded.parent_task_id     ELSE tasks.parent_task_id     END,
                assignee_id        = CASE WHEN excluded.modified >= tasks.modified THEN excluded.assignee_id        ELSE tasks.assignee_id        END,
                modified           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.modified           ELSE tasks.modified           END,
                slug_short = excluded.slug_short,
                slug_full = excluded.slug_full,
                child_count = excluded.child_count,
                blocker_count = excluded.blocker_count,
                total_blocker_count = excluded.total_blocker_count,
                discovered_from_count = excluded.discovered_from_count
        """

        // First write: mirrors saveTask noteExists=0 branch
        try DatabaseManager.shared.pool.write { db in
            let noteExists = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM notes WHERE id = ?", arguments: [id]) ?? 0
            XCTAssertEqual(noteExists, 0, "precondition: note should not exist yet")
            try db.execute(sql: """
                INSERT INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                VALUES (?, 'test-sd', 'Guard Test Task', NULL, ?, ?, 0, 0, '', '')
            """, arguments: [id, tLater, tLater])
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, type_ids_json, priority,
                                   parent_task_id, assignee_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count,
                                   total_blocker_count, discovered_from_count)
                VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL, 1000000000, ?, 'PA-001', 'PA-001:abc', 0, 0, 0, 0)
                \(fullOnConflict)
            """, arguments: [id, projectA, Self.stateNew, tLater])
        }

        let modifiedAfterFirst = try fetchTaskModified(id)
        XCTAssertEqual(modifiedAfterFirst, tLater,
            "DIAGNOSTIC: first write should store tLater=\(tLater)")

        // Second write: mirrors saveTask noteExists>0 branch
        try DatabaseManager.shared.pool.write { db in
            let noteExists = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM notes WHERE id = ?", arguments: [id]) ?? 0
            XCTAssertEqual(noteExists, 1, "precondition: note should exist now")
            try db.execute(sql: """
                UPDATE notes SET title = 'Guard Test Task', folder_id = NULL, modified = ?, deleted = 0,
                                 content_text = '', content_preview = ''
                WHERE id = ?
            """, arguments: [tEarlier, id])
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, type_ids_json, priority,
                                   parent_task_id, assignee_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count,
                                   total_blocker_count, discovered_from_count)
                VALUES (?, ?, ?, NULL, NULL, NULL, NULL, NULL, 1000000000, ?, 'PA-001', 'PA-001:abc', 0, 0, 0, 0)
                \(fullOnConflict)
            """, arguments: [id, projectA, Self.stateOld, tEarlier])
        }

        let modifiedAfterSecond = try fetchTaskModified(id)
        XCTAssertEqual(try fetchStateId(id), Self.stateNew,
            "saveTask code path guard must hold (tEarlier=\(tEarlier), tLater=\(tLater), modifiedAfterFirst=\(modifiedAfterFirst as Any), modifiedAfterSecond=\(modifiedAfterSecond as Any))")
    }

    // MARK: - state_id guard

    /// Catalog exchange writes state=new with modified=T+1.
    /// A later stale CRDT decode calls saveTask with state=old and modified=T.
    /// The guard must keep state=new.
    private func fetchTaskModified(_ id: String) throws -> Int64? {
        try DatabaseManager.shared.pool.read { db in
            try Int64.fetchOne(db, sql: "SELECT modified FROM tasks WHERE note_id = ?", arguments: [id])
        }
    }

    func testOlderIncomingDoesNotOverwriteStateId() throws {
        let id = "ts-guard-state-older-\(UUID().uuidString.prefix(8))"
        let tLater = Date()
        let tEarlier = tLater.addingTimeInterval(-1)
        let tLaterMs = Int64(tLater.timeIntervalSince1970 * 1000)
        let tEarlierMs = Int64(tEarlier.timeIntervalSince1970 * 1000)

        // First write: catalog exchange result (state=new, modified=later)
        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateNew, modified: tLater)
        )

        // Diagnostic: verify first write set correct state and modified
        let stateAfterFirst = try fetchStateId(id)
        let modifiedAfterFirst = try fetchTaskModified(id)
        XCTAssertEqual(stateAfterFirst, Self.stateNew,
            "DIAGNOSTIC: first write should have set stateNew (tLaterMs=\(tLaterMs), actual modified=\(modifiedAfterFirst as Any))")
        XCTAssertEqual(modifiedAfterFirst, tLaterMs,
            "DIAGNOSTIC: first write should store tLaterMs=\(tLaterMs)")

        // Second write: stale CRDT decode (state=old, modified=earlier)
        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateOld, modified: tEarlier)
        )

        let modifiedAfterSecond = try fetchTaskModified(id)
        XCTAssertEqual(try fetchStateId(id), Self.stateNew,
            "state_id must not be overwritten (tEarlierMs=\(tEarlierMs), tLaterMs=\(tLaterMs), modifiedAfterFirst=\(modifiedAfterFirst as Any), modifiedAfterSecond=\(modifiedAfterSecond as Any))")
    }

    /// A newer incoming save must update the state.
    func testNewerIncomingOverwritesStateId() throws {
        let id = "ts-guard-state-newer-\(UUID().uuidString.prefix(8))"
        let tEarlier = Date()
        let tLater = tEarlier.addingTimeInterval(1)

        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateOld, modified: tEarlier)
        )
        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateNew, modified: tLater)
        )

        XCTAssertEqual(try fetchStateId(id), Self.stateNew,
            "state_id must be updated when incoming modified > existing modified")
    }

    /// Equal timestamps must overwrite (>= semantics, not just >).
    func testEqualTimestampOverwritesStateId() throws {
        let id = "ts-guard-state-equal-\(UUID().uuidString.prefix(8))"
        let t = Date()

        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateOld, modified: t)
        )
        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateNew, modified: t)
        )

        XCTAssertEqual(try fetchStateId(id), Self.stateNew,
            "state_id must be updated when incoming modified == existing modified (>= guard)")
    }

    // MARK: - project_id guard

    /// project_id must also be protected by the same timestamp guard.
    func testOlderIncomingDoesNotOverwriteProjectId() throws {
        let id = "ts-guard-proj-\(UUID().uuidString.prefix(8))"
        let tLater = Date()
        let tEarlier = tLater.addingTimeInterval(-1)

        try DatabaseManager.shared.saveTask(
            makeTask(id: id, projectId: Self.projectB, modified: tLater)
        )
        try DatabaseManager.shared.saveTask(
            makeTask(id: id, projectId: Self.projectA, modified: tEarlier)
        )

        XCTAssertEqual(try fetchProjectId(id), Self.projectB,
            "project_id must not be overwritten by a stale (older) saveTask call")
    }

    // MARK: - notes table remains unconditional

    /// The `notes` table (title, content) must always be written unconditionally.
    /// CRDT-merge results must reach the cache regardless of modified ordering.
    func testNotesTableTitleIsAlwaysWritten() throws {
        let id = "ts-guard-title-\(UUID().uuidString.prefix(8))"
        let tLater = Date()
        let tEarlier = tLater.addingTimeInterval(-1)

        // First write: newer timestamp, one title
        var t1 = makeTask(id: id, modified: tLater)
        t1.title = "Original Title"
        try DatabaseManager.shared.saveTask(t1)

        // Second write: older timestamp, different title — notes table must still update
        var t2 = makeTask(id: id, modified: tEarlier)
        t2.title = "Sync Title"
        try DatabaseManager.shared.saveTask(t2)

        XCTAssertEqual(try fetchTitle(id), "Sync Title",
            "notes.title must be written unconditionally (CRDT merge result must always persist)")
    }
}

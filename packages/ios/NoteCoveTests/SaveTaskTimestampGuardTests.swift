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

    // MARK: - state_id guard

    /// Catalog exchange writes state=new with modified=T+1.
    /// A later stale CRDT decode calls saveTask with state=old and modified=T.
    /// The guard must keep state=new.
    func testOlderIncomingDoesNotOverwriteStateId() throws {
        let id = "ts-guard-state-older-\(UUID().uuidString.prefix(8))"
        let tLater = Date()
        let tEarlier = tLater.addingTimeInterval(-1)

        // First write: catalog exchange result (state=new, modified=later)
        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateNew, modified: tLater)
        )

        // Second write: stale CRDT decode (state=old, modified=earlier)
        try DatabaseManager.shared.saveTask(
            makeTask(id: id, stateId: Self.stateOld, modified: tEarlier)
        )

        XCTAssertEqual(try fetchStateId(id), Self.stateNew,
            "state_id must not be overwritten by a stale (older) saveTask call")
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

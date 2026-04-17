import XCTest
@testable import NoteCove

/// Regression tests for the saveTask content-update bug:
/// When notes.modified in the DB is newer than the incoming CRDT modified
/// (a race between JS Date.now() and Swift Date()), content_preview was not
/// being updated, so the * indicator never appeared on synced task cards.
@MainActor
final class SaveTaskContentUpdateTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("save-task-content-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Helpers

    private static let testProjectId = "save-task-test-project"
    private static let testStateId = "save-task-test-state"

    private func setUpProject() throws {
        let state = StateConfig(
            id: Self.testStateId, name: "Todo", color: "#6B7280",
            isTerminal: false, sortOrder: 0
        )
        let project = Project(
            id: Self.testProjectId, sdId: "test-sd", name: "Test Project",
            slugPrefix: "TST", defaultFolderId: nil,
            createdAt: Date(), modifiedAt: Date(),
            states: [state], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)
    }

    private func makeTask(id: String, modifiedAt: Date, title: String = "Test Task") -> NCTask {
        NCTask(
            id: id,
            sdId: "test-sd",
            title: title,
            projectId: Self.testProjectId,
            stateId: Self.testStateId,
            slugShort: "TST-001",
            slugFull: "TST-001:abc",
            createdAt: Date(timeIntervalSince1970: 1_000_000),
            modifiedAt: modifiedAt
        )
    }

    // MARK: - Tests

    /// Core bug: content arriving from sync is silently dropped when notes.modified > incoming modified.
    /// The T_Swift > T_JS race happens because iOS writes notes.modified via Swift Date() right after
    /// the JS bridge sets CRDT modified = Date.now().
    func testSaveTaskContentUpdateIgnoresModifiedGuard() throws {
        try setUpProject()
        let taskId = "task-content-bug-test-\(UUID().uuidString.prefix(8))"
        let tSwift = Date()  // the later DB timestamp (simulates Swift Date() cache write)
        let tJS = tSwift.addingTimeInterval(-0.01)  // slightly earlier (simulates JS Date.now())

        // Step 1: Insert task with tSwift as modified (simulates cacheUpdate() writing a slightly
        //         later timestamp than the JS bridge set in CRDT metadata.modified)
        let initialTask = makeTask(id: taskId, modifiedAt: tSwift)
        try DatabaseManager.shared.saveTask(initialTask)

        // Verify: initially no content
        let beforeSync = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertNotNil(beforeSync)
        XCTAssertEqual(beforeSync?.contentPreview, "", "content_preview should be empty before sync")

        // Step 2: Simulate sync arriving with content but with tJS (< tSwift) as modified.
        //         This is the real-world scenario: the second device's CRDT has modified=tJS,
        //         but the local DB notes.modified=tSwift from the earlier cacheUpdate race.
        let syncedTask = makeTask(id: taskId, modifiedAt: tJS)
        try DatabaseManager.shared.saveTask(syncedTask, contentText: "Body content from sync")

        // After fix: content_preview should be updated regardless of the modified guard
        let afterSync = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertEqual(afterSync?.contentPreview, "Body content from sync",
                       "content_preview must be updated even when incoming modified < notes.modified")
    }

    /// Regression guard: the metadata guard (WHERE modified <= ?) must still prevent a stale
    /// sync from overwriting a fresher title.
    func testSaveTaskMetadataGuardPreventsStaleTitle() throws {
        try setUpProject()
        let taskId = "task-meta-guard-test-\(UUID().uuidString.prefix(8))"
        let tSwift = Date()
        let tJS = tSwift.addingTimeInterval(-0.01)

        // Insert with the newer timestamp and authoritative title
        let current = makeTask(id: taskId, modifiedAt: tSwift, title: "Current Title")
        try DatabaseManager.shared.saveTask(current)

        // Stale sync arrives: older modified, different title, no content
        let stale = makeTask(id: taskId, modifiedAt: tJS, title: "Stale Title")
        try DatabaseManager.shared.saveTask(stale)

        // Title should NOT have been overwritten
        let note = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertEqual(note?.title, "Current Title",
                       "Metadata guard must prevent stale sync from overwriting a newer title")
    }

    /// NCTask.Equatable must include hasDescription so SwiftUI re-renders task cards
    /// when content is added or removed via sync.
    func testNCTaskEqualityIncludesHasDescription() {
        let taskWithout = makeTask(id: "eq-test", modifiedAt: Date())
        var taskWith = taskWithout
        taskWith.hasDescription = true

        XCTAssertNotEqual(taskWithout, taskWith,
                          "NCTask == must differ when hasDescription differs (SwiftUI won't re-render otherwise)")
    }
}

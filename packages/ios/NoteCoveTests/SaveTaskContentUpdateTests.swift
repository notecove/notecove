import XCTest
@testable import NoteCove

/// Tests for saveTask sync semantics.
///
/// saveTask is a sync-only function: all callers have already merged all CRDT log files
/// and pass the authoritative CRDT result. Wall-clock timestamps are not comparable
/// across devices; ordering is the CRDT layer's responsibility. saveTask must always
/// write the supplied data unconditionally.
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

    /// saveTask always writes the full CRDT result regardless of timestamps.
    /// Wall-clock modified timestamps are not comparable across devices; the CRDT merge
    /// layer has already resolved ordering. saveTask is a cache write — it must not
    /// apply its own timestamp filter.
    func testSaveTaskAlwaysWritesContent() throws {
        try setUpProject()
        let taskId = UUID().uuidString.lowercased()
        let tOld = Date()
        let tNew = tOld.addingTimeInterval(1)

        // Insert task with newer timestamp
        let first = makeTask(id: taskId, modifiedAt: tNew)
        try DatabaseManager.shared.saveTask(first)

        let beforeSync = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertEqual(beforeSync?.contentPreview, "")

        // Sync arrives with an older timestamp but carrying content — must write
        let withContent = makeTask(id: taskId, modifiedAt: tOld)
        try DatabaseManager.shared.saveTask(withContent, contentText: "Body content from sync")

        let afterSync = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertEqual(afterSync?.contentPreview, "Body content from sync",
                       "saveTask must write content regardless of timestamp ordering")
    }

    /// saveTask also overwrites metadata (title) when called with newer data.
    /// The last caller wins — conflict resolution is the CRDT layer's responsibility.
    func testSaveTaskOverwritesTitle() throws {
        try setUpProject()
        let taskId = UUID().uuidString.lowercased()

        let first = makeTask(id: taskId, modifiedAt: Date(), title: "First Title")
        try DatabaseManager.shared.saveTask(first)

        let second = makeTask(id: taskId, modifiedAt: Date().addingTimeInterval(-1), title: "Second Title")
        try DatabaseManager.shared.saveTask(second)

        let note = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertEqual(note?.title, "Second Title",
                       "saveTask always writes — conflict resolution belongs to the CRDT layer, not the DB cache")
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

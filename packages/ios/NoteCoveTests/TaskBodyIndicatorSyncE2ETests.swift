import XCTest
import JavaScriptCore
@testable import NoteCove

/// E2E test for the task body indicator (* on task cards) sync bug.
///
/// Scenario: A remote device creates a task with no body, then later adds body
/// content. Meanwhile, the local device has bumped notes.modified via a cacheUpdate
/// (e.g. updateTaskTitle) so notes.modified > CRDT metadata.modified. Without the
/// fix, the content update is silently dropped by the modified guard.
@MainActor
final class TaskBodyIndicatorSyncE2ETests: XCTestCase {
    var testSD: TestSD!

    override func setUp() async throws {
        testSD = try await TestSDFactory.create(label: "TaskBodyE2E")
        try setUpProject()
    }

    override func tearDown() async throws {
        await testSD.tearDown()
        testSD = nil
    }

    private static let testProjectId = "e2e-body-project"
    private static let testStateId = "e2e-body-state"

    private func setUpProject() throws {
        let state = StateConfig(
            id: Self.testStateId, name: "Todo", color: "#6B7280",
            isTerminal: false, sortOrder: 0
        )
        let project = Project(
            id: Self.testProjectId, sdId: testSD.sdId, name: "E2E Body Test Project",
            slugPrefix: "E2E", defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: [state], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)
    }

    // MARK: - Tests

    /// Verifies that content_preview is updated after sync even when notes.modified > T_JS.
    ///
    /// This is the exact race that was broken: remote adds content without bumping
    /// metadata.modified, local has a higher notes.modified from a cacheUpdate, and the
    /// original unified UPDATE was silently skipped by the WHERE modified <= ? guard.
    func testContentPreviewUpdatesAfterSyncWhenNotesModifiedIsNewer() async throws {
        let sim = try DualBridgeSimulator.create(sd: testSD)
        let taskId = UUID().uuidString.lowercased()

        // T_JS: timestamp the remote sets on task metadata (slightly in the past so T_Swift > T_JS)
        let tJS = Int64(Date().timeIntervalSince1970 * 1000) - 200

        // --- Phase 1: Remote creates task (no body content) ---

        sim.remoteBridge.invokeMethod("createNote", withArguments: [taskId])
        _ = sim.remoteBridge.invokeMethod("initializeTask", withArguments: [
            taskId,
            [
                "id": taskId,
                "sdId": testSD.sdId,
                "projectId": Self.testProjectId,
                "folderId": NSNull(),
                "created": tJS,
                "modified": tJS,
            ] as [String: Any]
        ])

        let ts1 = Int(tJS) + 10
        guard let state1 = sim.remoteBridge.invokeMethod("getDocumentState", withArguments: [taskId]),
              let stateB641 = state1.toString(), !stateB641.isEmpty,
              let log1 = sim.remoteBridge.invokeMethod(
                  "createLogFileFromUpdate", withArguments: [stateB641, ts1, 1]
              ),
              let logB641 = log1.toString(), !logB641.isEmpty,
              let logData1 = Data(base64Encoded: logB641) else {
            XCTFail("Failed to produce log file 1 from remote bridge"); return
        }

        try sim.remoteWriter.writeFakeTaskCRDTLog(taskId: taskId, data: logData1, logTimestamp: ts1)
        try sim.remoteWriter.writeActivityEntry(itemType: .task, itemId: taskId, sequence: 1)

        // --- Phase 2: First sync — establishes task with no content ---

        let sync1 = try await BackgroundSyncService.shared.syncTask(
            taskId: taskId, sdId: testSD.sdId, sdURL: testSD.tempDir
        )
        XCTAssertTrue(sync1.synced, "First sync should succeed")

        let afterSync1 = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertNotNil(afterSync1)
        XCTAssertEqual(afterSync1?.contentPreview ?? "", "",
                       "No body content yet after first sync")

        // --- Phase 3: Simulate T_JS < T_Swift race ---
        // A local cacheUpdate (e.g. updateTaskTitle) sets notes.modified = Swift Date(),
        // which is later than T_JS. This is the exact condition that triggered the bug.

        guard let dbPool = DatabaseManager.shared.dbPool else {
            XCTFail("dbPool is nil"); return
        }
        let tSwift = tJS + 500  // 500ms after T_JS, as if Swift Date() ran post-bridge-call
        try await dbPool.write { db in
            try db.execute(
                sql: "UPDATE notes SET modified = ? WHERE id = ?",
                arguments: [tSwift, taskId]
            )
        }

        // --- Phase 4: Remote adds body content (metadata.modified NOT updated) ---
        // This mirrors the real scenario: user types in the task body on a remote device,
        // but the task's metadata.modified timestamp stays at T_JS.

        sim.remoteBridge.invokeMethod("insertParagraph", withArguments: [taskId, "Body content added remotely"])

        let ts2 = ts1 + 1000  // Different timestamp → separate log file on disk
        guard let state2 = sim.remoteBridge.invokeMethod("getDocumentState", withArguments: [taskId]),
              let stateB642 = state2.toString(), !stateB642.isEmpty,
              let log2 = sim.remoteBridge.invokeMethod(
                  "createLogFileFromUpdate", withArguments: [stateB642, ts2, 2]
              ),
              let logB642 = log2.toString(), !logB642.isEmpty,
              let logData2 = Data(base64Encoded: logB642) else {
            XCTFail("Failed to produce log file 2 from remote bridge"); return
        }

        try sim.remoteWriter.writeFakeTaskCRDTLog(taskId: taskId, data: logData2, logTimestamp: ts2)
        try sim.remoteWriter.writeActivityEntry(itemType: .task, itemId: taskId, sequence: 2)

        // --- Phase 5: Second sync — must update content despite notes.modified > T_JS ---

        let sync2 = try await BackgroundSyncService.shared.syncTask(
            taskId: taskId, sdId: testSD.sdId, sdURL: testSD.tempDir
        )
        XCTAssertTrue(sync2.synced, "Second sync should succeed")

        let afterSync2 = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertEqual(
            afterSync2?.contentPreview, "Body content added remotely",
            "content_preview must be written even when notes.modified > CRDT metadata.modified"
        )

        let taskRecord = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertEqual(
            taskRecord?.hasDescription, true,
            "hasDescription must be true once body content is synced — drives the * indicator"
        )
    }
}

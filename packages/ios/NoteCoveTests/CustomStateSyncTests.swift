import XCTest
@testable import NoteCove

/// Integration tests for custom project state sync pipeline.
///
/// These tests document and guard against the bug where StateEditorView's saveChanges
/// method mutated the CRDT but did not call ProjectsSyncManager.syncProjects, leaving
/// the project_states database table stale. Views that read from the DB (TaskListView,
/// ProjectDetailView) would then display the old states.
@MainActor
final class CustomStateSyncTests: XCTestCase {
    var crdtManager: CRDTManager!
    var syncManager: ProjectsSyncManager!
    var tempDir: URL!
    var testDatabaseURL: URL!
    var sdId: String!

    override func setUp() async throws {
        // Set up the in-memory (temp) database
        let tmpBase = FileManager.default.temporaryDirectory
        testDatabaseURL = tmpBase.appendingPathComponent("custom-state-sync-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Set up a temp CRDT directory
        tempDir = tmpBase.appendingPathComponent("CustomStateSyncTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        let projectsLogsDir = tempDir
            .appendingPathComponent("projects")
            .appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: projectsLogsDir, withIntermediateDirectories: true)
        let activityDir = tempDir.appendingPathComponent("activity")
        try FileManager.default.createDirectory(at: activityDir, withIntermediateDirectories: true)

        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: sdId)

        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }

        syncManager = ProjectsSyncManager.shared
    }

    override func tearDown() async throws {
        await crdtManager?.clearCache()
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
        // NOTE: intentionally NOT deleting testDatabaseURL.
        // Deleting the file while DatabaseManager.shared.dbPool still references it
        // causes SQLite I/O errors in subsequently-run tests that call CRDTManager
        // methods with DB cache paths (e.g. TaskCreationCRDTTests). The OS will
        // reclaim the tiny temp file on its own.
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    // MARK: - Bug Regression: Custom States Reflected in DB After Sync

    /// Verifies that a custom state added via CRDTManager (the underlying call made
    /// by StateEditorView.saveChanges) is NOT reflected in the DB until syncProjects
    /// is called. This documents the root cause: the view was missing the sync call.
    func testAddCustomState_WithoutSync_DBIsStale() async throws {
        // 1. Bootstrap project in CRDT and sync to DB
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Custom States Project",
            slugPrefix: "CSP"
        )
        try await syncManager.syncProjects(sdId: sdId)

        let initialStates = try DatabaseManager.shared.getProjectStates(projectId: projectId)
        XCTAssertFalse(initialStates.isEmpty, "Project should have default states after sync")
        let initialCount = initialStates.count

        // 2. Add a custom state via CRDTManager — exactly what StateEditorView does,
        //    but WITHOUT calling syncProjects afterwards (the bug scenario).
        try await crdtManager.addProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "custom-state-review",
            name: "In Review",
            color: "#FF9800",
            isTerminal: false,
            order: initialCount
        )

        // 3. Without sync, DB should still have the old state count.
        let dbStates = try DatabaseManager.shared.getProjectStates(projectId: projectId)
        XCTAssertEqual(
            dbStates.count, initialCount,
            "DB should be stale before syncProjects is called (reproduces the bug)"
        )
    }

    /// Verifies that after calling syncProjects following a CRDT state mutation,
    /// the database reflects the new custom state. This is the correct behaviour
    /// that StateEditorView.saveChanges must produce after the fix.
    func testAddCustomState_AfterSyncProjects_ReflectedInDB() async throws {
        // 1. Bootstrap project in CRDT and sync to DB
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Custom States Project",
            slugPrefix: "CSP"
        )
        try await syncManager.syncProjects(sdId: sdId)

        let initialCount = try DatabaseManager.shared.getProjectStates(projectId: projectId).count

        // 2. Add a custom state (simulates StateEditorView CRDT mutation)
        try await crdtManager.addProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "custom-state-review",
            name: "In Review",
            color: "#FF9800",
            isTerminal: false,
            order: initialCount
        )

        // 3. syncProjects — this is what the fix adds to StateEditorView.saveChanges
        try await syncManager.syncProjects(sdId: sdId)

        // 4. DB should now reflect the new state
        let dbStates = try DatabaseManager.shared.getProjectStates(projectId: projectId)
        XCTAssertEqual(dbStates.count, initialCount + 1, "DB should have the new custom state after sync")

        let reviewState = dbStates.first { $0.id == "custom-state-review" }
        XCTAssertNotNil(reviewState, "Custom state 'In Review' should be present in DB")
        XCTAssertEqual(reviewState?.name, "In Review")
        XCTAssertEqual(reviewState?.color, "#FF9800")
        XCTAssertEqual(reviewState?.isTerminal, false)
    }

    /// Verifies that renaming a state via CRDTManager is reflected in the DB after sync.
    func testUpdateCustomState_AfterSyncProjects_ReflectedInDB() async throws {
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Update State Project",
            slugPrefix: "USP"
        )
        try await syncManager.syncProjects(sdId: sdId)

        let states = try DatabaseManager.shared.getProjectStates(projectId: projectId)
        guard let firstState = states.first else {
            XCTFail("Project should have default states")
            return
        }

        // Rename the state via CRDT
        try await crdtManager.updateProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: firstState.id,
            name: "Renamed State",
            color: "#FF0000"
        )

        // Sync — the fix ensures this is called from StateEditorView
        try await syncManager.syncProjects(sdId: sdId)

        let updatedStates = try DatabaseManager.shared.getProjectStates(projectId: projectId)
        let renamedState = updatedStates.first { $0.id == firstState.id }
        XCTAssertEqual(renamedState?.name, "Renamed State", "Renamed state should be in DB after sync")
        XCTAssertEqual(renamedState?.color, "#FF0000")
    }

    /// Verifies that removing a state via CRDTManager is reflected in the DB after sync.
    func testRemoveCustomState_AfterSyncProjects_ReflectedInDB() async throws {
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Remove State Project",
            slugPrefix: "RSP"
        )

        // Add a removable custom state and sync
        try await crdtManager.addProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "state-to-remove",
            name: "Temporary",
            color: "#999999",
            isTerminal: false,
            order: 99
        )
        try await syncManager.syncProjects(sdId: sdId)

        let countBefore = try DatabaseManager.shared.getProjectStates(projectId: projectId).count

        // Remove the state via CRDT
        try await crdtManager.removeProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "state-to-remove"
        )

        // Sync — the fix ensures this is called from StateEditorView
        try await syncManager.syncProjects(sdId: sdId)

        let dbStates = try DatabaseManager.shared.getProjectStates(projectId: projectId)
        XCTAssertEqual(dbStates.count, countBefore - 1, "DB should reflect removal after sync")
        XCTAssertNil(dbStates.first { $0.id == "state-to-remove" }, "Removed state should not be in DB")
    }

    /// Verifies that getFullProject (used by TaskListView and ProjectDetailView) returns
    /// updated states after syncProjects — ensuring the UI will show correct data.
    func testGetFullProject_AfterSync_HasCustomStates() async throws {
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)
        let projectId = try await crdtManager.createProject(
            sdId: sdId,
            name: "Full Project Test",
            slugPrefix: "FPT"
        )
        try await syncManager.syncProjects(sdId: sdId)

        let initialProject = try DatabaseManager.shared.getFullProject(id: projectId)
        let initialCount = initialProject?.states.count ?? 0

        // Add custom state
        try await crdtManager.addProjectState(
            sdId: sdId,
            projectId: projectId,
            stateId: "backlog",
            name: "Backlog",
            color: "#6B7280",
            isTerminal: false,
            order: 0
        )

        // Sync
        try await syncManager.syncProjects(sdId: sdId)

        // Verify getFullProject (what TaskListView reads) has the new state
        let updatedProject = try DatabaseManager.shared.getFullProject(id: projectId)
        XCTAssertNotNil(updatedProject)
        XCTAssertEqual(
            updatedProject?.states.count, initialCount + 1,
            "getFullProject should return updated states after sync"
        )
        XCTAssertNotNil(updatedProject?.states.first { $0.id == "backlog" })
    }
}

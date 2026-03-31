import XCTest
@testable import NoteCove

/// Regression tests for the "type picker shows wrong project's types" bug.
///
/// ## Bug Description
/// In CreateTaskView (new task dialog), the Type picker would display a type from
/// a *different* project after the user selected a type and dismissed the picker.
///
/// ## Root Cause
/// TaskListView stores two fields that can diverge:
///   - `@State project` — initialized once from init, NOT updated when parent re-renders
///   - `let projectId`  — a plain stored property, updated on EVERY parent re-render
///
/// On iPad, when the user switches projects in the sidebar, ContentView re-renders
/// TaskListView with the new project. Without an `.id(project.id)` modifier,
/// SwiftUI keeps the same TaskListView instance: `projectId` updates to the new
/// project's ID immediately, but `@State project` stays as the old project.
///
/// When `refreshProject()` subsequently fires (e.g. via `notesDidChange`), it calls
/// `getFullProject(id: projectId)` — now using the NEW project's ID — so
/// `@State project` gets replaced with the new project's data. SwiftUI propagates
/// this to CreateTaskView.project (a `let`), replacing it mid-session. If the user
/// was in the Type picker at that moment, the form re-renders with types from the
/// NEW project while selectedTypeId still points to a type from the OLD project,
/// causing the picker label to show nothing or a stale/mismatched type.
///
/// ## Fix
/// Add `.id(project.id)` to TaskListView in ContentView. This forces SwiftUI to
/// destroy and recreate TaskListView (re-initializing all @State) whenever the
/// selected project changes, keeping `projectId` and `project` in sync at all times.
///
/// Additionally, replace the deprecated `NavigationView` in CreateTaskView with
/// `NavigationStack` to avoid known picker-label rendering bugs on iOS 16+.
///
/// ## Test Coverage
/// The core lifecycle bug cannot be exercised without the SwiftUI runtime — it
/// requires ViewInspector or a UI test. The tests below verify the *data-layer
/// invariant* that the fix relies on: getFullProject must return project-specific
/// types, so that once TaskListView is always given the right projectId, the picker
/// always shows the correct project's types.
@MainActor
final class TypePickerProjectIsolationTests: XCTestCase {
    var crdtManager: CRDTManager!
    var syncManager: ProjectsSyncManager!
    var tempDir: URL!
    var testDatabaseURL: URL!
    var sdId: String!

    override func setUp() async throws {
        let tmpBase = FileManager.default.temporaryDirectory
        testDatabaseURL = tmpBase.appendingPathComponent(
            "type-picker-isolation-\(UUID().uuidString).sqlite"
        )
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        tempDir = tmpBase.appendingPathComponent(
            "TypePickerProjectIsolationTests-\(UUID().uuidString)"
        )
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
        try? FileManager.default.removeItem(at: tempDir)
        // NOTE: intentionally NOT deleting testDatabaseURL — see CustomStateSyncTests for rationale.
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    // MARK: - Data Layer Invariant Tests

    /// Verifies that getFullProject(id:) returns types specific to each project.
    /// This is the data-layer contract that the .id(project.id) fix relies on:
    /// once TaskListView always holds the correct projectId, refreshProject() will
    /// always fetch the right project's types — so CreateTaskView.project can never
    /// be contaminated by another project's types.
    func testGetFullProject_returnsTypesForCorrectProject() async throws {
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)

        // Create two projects with distinct types
        let projectAId = try await crdtManager.createProject(
            sdId: sdId, name: "Project Alpha", slugPrefix: "PA"
        )
        let projectBId = try await crdtManager.createProject(
            sdId: sdId, name: "Project Beta", slugPrefix: "PB"
        )

        // Add a type to project A only
        let typeAId = String(UUID().uuidString.lowercased().prefix(8))
        try await crdtManager.addProjectType(
            sdId: sdId,
            projectId: projectAId,
            typeId: typeAId,
            name: "Alpha Bug",
            icon: "🐛",
            order: 0
        )

        // Add a different type to project B only
        let typeBId = String(UUID().uuidString.lowercased().prefix(8))
        try await crdtManager.addProjectType(
            sdId: sdId,
            projectId: projectBId,
            typeId: typeBId,
            name: "Beta Feature",
            icon: "✨",
            order: 0
        )

        try await syncManager.syncProjects(sdId: sdId)

        // Project A should have only its own type
        let projectA = try DatabaseManager.shared.getFullProject(id: projectAId)
        XCTAssertNotNil(projectA, "Project A should exist in DB")
        let aTypeIds = projectA!.types.map(\.id)
        XCTAssertTrue(aTypeIds.contains(typeAId), "Project A should include Alpha Bug type")
        XCTAssertFalse(
            aTypeIds.contains(typeBId),
            "Project A must NOT include Project B's type — this isolation prevents the picker bug"
        )

        // Project B should have only its own type
        let projectB = try DatabaseManager.shared.getFullProject(id: projectBId)
        XCTAssertNotNil(projectB, "Project B should exist in DB")
        let bTypeIds = projectB!.types.map(\.id)
        XCTAssertTrue(bTypeIds.contains(typeBId), "Project B should include Beta Feature type")
        XCTAssertFalse(
            bTypeIds.contains(typeAId),
            "Project B must NOT include Project A's type — this isolation prevents the picker bug"
        )
    }

    /// Verifies that after switching the project being queried (simulating what
    /// refreshProject() does when TaskListView.projectId is updated), the returned
    /// types reflect the new project, not the old one.
    ///
    /// Without the .id(project.id) fix, TaskListView.projectId could point to project B
    /// while @State project still held project A's data. refreshProject() would then
    /// call getFullProject(id: projectBId), getting project B's types — and those would
    /// propagate into CreateTaskView, causing the wrong types to appear in the picker.
    func testRefreshProject_withDifferentProjectId_returnsNewProjectTypes() async throws {
        _ = try await crdtManager.loadProjectsInfo(sdId: sdId)

        let projectAId = try await crdtManager.createProject(
            sdId: sdId, name: "Project A", slugPrefix: "PRJ-A"
        )
        let projectBId = try await crdtManager.createProject(
            sdId: sdId, name: "Project B", slugPrefix: "PRJ-B"
        )

        let typeAId = String(UUID().uuidString.lowercased().prefix(8))
        try await crdtManager.addProjectType(
            sdId: sdId, projectId: projectAId,
            typeId: typeAId, name: "TypeA", icon: nil, order: 0
        )
        let typeBId = String(UUID().uuidString.lowercased().prefix(8))
        try await crdtManager.addProjectType(
            sdId: sdId, projectId: projectBId,
            typeId: typeBId, name: "TypeB", icon: nil, order: 0
        )

        try await syncManager.syncProjects(sdId: sdId)

        // Simulate the buggy scenario: TaskListView.projectId was updated to project B
        // (by ContentView re-rendering with new navState.selectedProject = B), but
        // @State project still held project A. refreshProject() calls:
        //   getFullProject(id: "project-b-id")   <- uses updated projectId
        // This returns project B — which would then contaminate CreateTaskView.
        let freshProject = try DatabaseManager.shared.getFullProject(id: projectBId)
        XCTAssertNotNil(freshProject)
        XCTAssertEqual(freshProject!.id, projectBId,
            "getFullProject with project B's ID must return project B")
        XCTAssertTrue(freshProject!.types.contains(where: { $0.id == typeBId }),
            "The returned project must have project B's types — confirming the contamination path")
        XCTAssertFalse(freshProject!.types.contains(where: { $0.id == typeAId }),
            "The returned project must NOT have project A's types")

        // With the .id(project.id) fix applied in ContentView, TaskListView is
        // *recreated* (not reused) when the project changes. This means:
        // - @State project is freshly initialized with project B
        // - projectId is also set to project B's ID
        // - They are always in sync, so refreshProject() always returns the right project
        // - CreateTaskView.project can never be contaminated by a different project's types
    }
}

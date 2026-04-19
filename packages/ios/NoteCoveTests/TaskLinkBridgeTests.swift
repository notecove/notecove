import XCTest
import WebKit
@testable import NoteCove

// MARK: - WKWebViewSpy

/// Captures evaluateJavaScript calls for test assertions.
@MainActor
final class WKWebViewSpy: WKWebView {
    var capturedJavaScript: [String] = []

    override func evaluateJavaScript(_ javaScriptString: String, completionHandler: ((Any?, Error?) -> Void)?) {
        capturedJavaScript.append(javaScriptString)
        completionHandler?(nil, nil)
    }
}

// MARK: - TaskLinkBridgeTests

/// Tests for task link bridge data resolution.
/// Verifies that getTask + getProjectStates produce the data needed for
/// the task link chip rendering in the iOS editor.
@MainActor
final class TaskLinkBridgeTests: XCTestCase {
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

    // MARK: - Helpers

    private func createProjectWithStates(
        id: String,
        sdId: String = "sd-1",
        slugPrefix: String = "TST",
        states: [StateConfig]
    ) throws {
        let project = Project(
            id: id, sdId: sdId, name: "Project \(id)", slugPrefix: slugPrefix,
            defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: states, types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)
    }

    private func createTask(
        id: String,
        sdId: String = "sd-1",
        title: String,
        projectId: String,
        stateId: String,
        slugShort: String,
        slugFull: String
    ) throws {
        let task = NCTask(
            id: id, sdId: sdId, title: title, folderId: nil,
            projectId: projectId, stateId: stateId, typeId: nil, priority: nil,
            parentTaskId: nil, slugShort: slugShort, slugFull: slugFull,
            childCount: 0, blockerCount: 0, discoveredFromCount: 0,
            createdAt: Date(), modifiedAt: Date()
        )
        try DatabaseManager.shared.saveTask(task)
    }

    // MARK: - Tests

    func testGetTaskLinkData_returnsTaskWithStateInfo() throws {
        // Set up project with states
        let states = [
            StateConfig(id: "state-todo", name: "To Do", color: "#3B82F6", isTerminal: false, sortOrder: 0),
            StateConfig(id: "state-doing", name: "Doing", color: "#F59E0B", isTerminal: false, sortOrder: 1),
            StateConfig(id: "state-done", name: "Done", color: "#10B981", isTerminal: true, sortOrder: 2)
        ]
        try createProjectWithStates(id: "proj-1", slugPrefix: "TST", states: states)

        // Create task in "Doing" state
        try createTask(
            id: "task-abc123",
            title: "Fix the login bug",
            projectId: "proj-1",
            stateId: "state-doing",
            slugShort: "TST-abc",
            slugFull: "TST-abc:123456"
        )

        // Fetch task — this is what handleGetTaskLinkData does
        let task = try DatabaseManager.shared.getTask(id: "task-abc123")
        XCTAssertNotNil(task)
        XCTAssertEqual(task?.title, "Fix the login bug")
        XCTAssertEqual(task?.projectId, "proj-1")
        XCTAssertEqual(task?.stateId, "state-doing")
        XCTAssertEqual(task?.slugShort, "TST-abc")

        // Fetch state info — this is the second step in handleGetTaskLinkData
        let projectStates = try DatabaseManager.shared.getProjectStates(projectId: "proj-1")
        let matchedState = projectStates.first(where: { $0.id == task?.stateId })
        XCTAssertNotNil(matchedState)
        XCTAssertEqual(matchedState?.name, "Doing")
        XCTAssertEqual(matchedState?.color, "#F59E0B")
        XCTAssertEqual(matchedState?.isTerminal, false)
    }

    func testGetTaskLinkData_terminalState() throws {
        let states = [
            StateConfig(id: "state-done", name: "Done", color: "#10B981", isTerminal: true, sortOrder: 0)
        ]
        try createProjectWithStates(id: "proj-1", states: states)

        try createTask(
            id: "task-xyz789",
            title: "Completed task",
            projectId: "proj-1",
            stateId: "state-done",
            slugShort: "TST-xyz",
            slugFull: "TST-xyz:789012"
        )

        let task = try DatabaseManager.shared.getTask(id: "task-xyz789")
        XCTAssertNotNil(task)

        let projectStates = try DatabaseManager.shared.getProjectStates(projectId: "proj-1")
        let matchedState = projectStates.first(where: { $0.id == task?.stateId })
        XCTAssertNotNil(matchedState)
        XCTAssertEqual(matchedState?.isTerminal, true)
        XCTAssertEqual(matchedState?.name, "Done")
        XCTAssertEqual(matchedState?.color, "#10B981")
    }

    func testGetTaskLinkData_taskNotFound() throws {
        let task = try DatabaseManager.shared.getTask(id: "nonexistent-task")
        XCTAssertNil(task, "Non-existent task should return nil")
    }

    func testGetTaskLinkData_stateNotFound() throws {
        // Create project with states, then task with a mismatched stateId
        let states = [
            StateConfig(id: "state-a", name: "Open", color: "#000000", isTerminal: false, sortOrder: 0)
        ]
        try createProjectWithStates(id: "proj-1", states: states)

        try createTask(
            id: "task-orphan",
            title: "Task with missing state",
            projectId: "proj-1",
            stateId: "state-deleted",
            slugShort: "TST-orp",
            slugFull: "TST-orp:han123"
        )

        let task = try DatabaseManager.shared.getTask(id: "task-orphan")
        XCTAssertNotNil(task)

        // State lookup returns no match — handler falls back to "Unknown"
        let projectStates = try DatabaseManager.shared.getProjectStates(projectId: "proj-1")
        let matchedState = projectStates.first(where: { $0.id == task?.stateId })
        XCTAssertNil(matchedState, "Mismatched state ID should return nil")
    }

    /// Regression test for NOTE-y89: Task detail card doesn't show the state.
    ///
    /// Bug: ContentView.navigateToTask() loaded the project via getProject()+Project(from:)
    /// which initializes states=[], types=[], boards=[]. TaskDetailView then had no states
    /// to display, so the state badge was hidden and the picker had no options.
    ///
    /// Fix: use getFullProject() so the project arrives fully populated.
    func testNavigateToTask_projectMustHaveStatesForDetailView() throws {
        let states = [
            StateConfig(id: "state-todo", name: "To Do", color: "#3B82F6", isTerminal: false, sortOrder: 0),
            StateConfig(id: "state-done", name: "Done", color: "#10B981", isTerminal: true, sortOrder: 1)
        ]
        try createProjectWithStates(id: "proj-nav", slugPrefix: "NAV", states: states)
        try createTask(
            id: "task-nav",
            title: "Navigation test task",
            projectId: "proj-nav",
            stateId: "state-todo",
            slugShort: "NAV-001",
            slugFull: "NAV-001:aaa"
        )

        // Demonstrate the bug: Project(from: ProjectRecord) has no states.
        // This is what navigateToTask used to do, causing the state badge to disappear.
        let record = try XCTUnwrap(DatabaseManager.shared.getProject(id: "proj-nav"))
        let incompleteProject = Project(from: record)
        XCTAssertEqual(incompleteProject.states.count, 0,
            "Project(from: ProjectRecord) intentionally omits states — callers must use getFullProject()")
        let task = try XCTUnwrap(DatabaseManager.shared.getTask(id: "task-nav"))
        XCTAssertNil(incompleteProject.resolveState(stateId: task.stateId),
            "Without states, resolveState returns nil — state badge would not appear in TaskDetailView (the bug)")

        // The fix: getFullProject() loads states so TaskDetailView can show the badge.
        let fullProject = try XCTUnwrap(DatabaseManager.shared.getFullProject(id: "proj-nav"))
        XCTAssertEqual(fullProject.states.count, 2,
            "getFullProject must return all project states")
        let resolvedState = fullProject.resolveState(stateId: task.stateId)
        XCTAssertNotNil(resolvedState,
            "With states loaded, resolveState must return a non-nil StateConfig so the badge is shown")
        XCTAssertEqual(resolvedState?.name, "To Do")
    }

    /// Regression test for NOTE-9sm: task chip state doesn't live-update in notes.
    ///
    /// When .taskDidUpdate is posted (e.g. after KanbanBoardView changes state),
    /// NoteEditorBridge must fetch fresh state from DB and push updateTaskLinkState JS.
    func testTaskDidUpdateNotification_pushesJSWithNewState() async throws {
        let states = [
            StateConfig(id: "state-todo", name: "To Do", color: "#3B82F6", isTerminal: false, sortOrder: 0),
            StateConfig(id: "state-done", name: "Done", color: "#10B981", isTerminal: true, sortOrder: 1)
        ]
        try createProjectWithStates(id: "proj-live", slugPrefix: "LIV", states: states)
        try createTask(
            id: "task-live",
            title: "Live update task",
            projectId: "proj-live",
            stateId: "state-todo",
            slugShort: "LIV-001",
            slugFull: "LIV-001:aaa"
        )

        let spy = WKWebViewSpy()
        NoteEditorBridge.shared.registerEditor(webView: spy, noteId: "note-test", sdId: "sd-1")
        defer { NoteEditorBridge.shared.unregisterEditor() }

        // Simulate state change written to DB (e.g. by KanbanBoardView or TaskDetailView)
        try DatabaseManager.shared.updateTaskState(id: "task-live", stateId: "state-done")

        // Post the notification that KanbanBoardView (after fix) will post
        NotificationCenter.default.post(
            name: .taskDidUpdate,
            object: nil,
            userInfo: ["taskId": "task-live"]
        )

        // Allow async bridge handling to run
        try await Task.sleep(nanoseconds: 50_000_000)

        let jsCall = spy.capturedJavaScript.first(where: { $0.contains("updateTaskLinkState") })
        XCTAssertNotNil(jsCall, "Bridge must call updateTaskLinkState after .taskDidUpdate notification")
        XCTAssertTrue(jsCall?.contains("#10B981") == true, "JS must contain the new state color")
        XCTAssertTrue(jsCall?.contains("Done") == true, "JS must contain the new state name")
        XCTAssertTrue(jsCall?.contains("task-live") == true, "JS must include the task ID")
    }

    func testGetTaskLinkData_multipleTasksInProject() throws {
        let states = [
            StateConfig(id: "s1", name: "To Do", color: "#3B82F6", isTerminal: false, sortOrder: 0),
            StateConfig(id: "s2", name: "Done", color: "#10B981", isTerminal: true, sortOrder: 1)
        ]
        try createProjectWithStates(id: "proj-1", states: states)

        try createTask(id: "task-1", title: "First", projectId: "proj-1", stateId: "s1",
                       slugShort: "TST-001", slugFull: "TST-001:aaa")
        try createTask(id: "task-2", title: "Second", projectId: "proj-1", stateId: "s2",
                       slugShort: "TST-002", slugFull: "TST-002:bbb")

        let task1 = try DatabaseManager.shared.getTask(id: "task-1")
        let task2 = try DatabaseManager.shared.getTask(id: "task-2")
        XCTAssertEqual(task1?.title, "First")
        XCTAssertEqual(task2?.title, "Second")

        let projectStates = try DatabaseManager.shared.getProjectStates(projectId: "proj-1")
        let state1 = projectStates.first(where: { $0.id == task1?.stateId })
        let state2 = projectStates.first(where: { $0.id == task2?.stateId })
        XCTAssertEqual(state1?.name, "To Do")
        XCTAssertEqual(state2?.name, "Done")
        XCTAssertEqual(state2?.isTerminal, true)
    }
}

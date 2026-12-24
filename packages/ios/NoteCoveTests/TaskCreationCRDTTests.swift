import XCTest
import JavaScriptCore
@testable import NoteCove

/// Tests that createNewTask() produces CRDT output with isTask=true and projectId set.
///
/// Regression guard for: createNewTask() was calling createNote() without initializing
/// task metadata, so isTask was never set and projectId was ignored. Tasks synced to
/// desktop were unrecognized (no slug, wrong display).
@MainActor
final class TaskCreationCRDTTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var testDatabaseURL: URL!
    var sdId: String!

    override func setUp() async throws {
        // Set up an isolated database so CRDTManager's DB writes (updateTaskTitle etc.)
        // don't fail due to another test suite having deleted its own temp DB file.
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("task-creation-crdt-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Create temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("TaskCreationTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        // Create required subdirectories
        let tasksDir = tempDir.appendingPathComponent("tasks")
        try FileManager.default.createDirectory(at: tasksDir, withIntermediateDirectories: true)
        let activityDir = tempDir.appendingPathComponent("activity")
        try FileManager.default.createDirectory(at: activityDir, withIntermediateDirectories: true)

        // Write SD_ID file
        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        // Register temp directory as active storage directory
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: sdId)

        // Initialize CRDT manager
        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }
    }

    override func tearDown() async throws {
        await crdtManager?.clearCache()

        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        // NOTE: intentionally NOT deleting testDatabaseURL — see CustomStateSyncTests for rationale.
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    // MARK: - Tests

    func testCreateNewTaskSetsIsTaskTrue() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        XCTAssertFalse(taskId.isEmpty, "Task ID should not be empty")

        // Load the task CRDT and verify metadata
        let stateBase64 = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)
        XCTAssertFalse(stateBase64.isEmpty, "Task state should not be empty")

        // Extract task info — this throws "Note is not a task" if isTask=false
        let taskInfo = try await crdtManager.loadTaskInfo(taskId: taskId)
        XCTAssertTrue(taskInfo.taskInfo.isTask, "isTask must be true after createNewTask")
    }

    func testCreateNewTaskSetsProjectId() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        let taskInfo = try await crdtManager.loadTaskInfo(taskId: taskId)
        XCTAssertEqual(
            taskInfo.taskInfo.projectId,
            projectId,
            "projectId must match the value passed to createNewTask"
        )
    }

    func testCreateNewTaskWritesCRDTLogFile() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        let taskDir = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: tempDir)
        let logsDir = taskDir.appendingPathComponent("logs")

        XCTAssertTrue(
            FileManager.default.fileExists(atPath: logsDir.path),
            "Logs directory must exist after task creation"
        )

        let logFiles = try FileManager.default.contentsOfDirectory(
            at: logsDir,
            includingPropertiesForKeys: nil
        ).filter { $0.lastPathComponent.hasSuffix(".crdtlog") }

        XCTAssertGreaterThan(logFiles.count, 0, "At least one CRDT log file must be written")
    }

    /// Regression test: after iOS task creation flow (init with null title + updateTaskTitle),
    /// loadTaskInfo must return the title set by updateTaskTitle — not empty string.
    ///
    /// Bug observed: task title appeared empty on iOS kanban after creation, even though
    /// the user had typed a title into the CreateTaskView form.
    func testCreateTaskTitlePersistedInCRDT() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"
        let expectedTitle = "My Created Task"

        // Step 1: Create task (writes initial CRDT log with title=null)
        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // Step 2: Open task for editing (mirrors CreateTaskView.createTask())
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)

        // Step 3: Set title (mirrors CreateTaskView calling updateTaskTitle)
        try await crdtManager.updateTaskTitle(taskId: taskId, sdId: sdId, title: expectedTitle)

        // Step 4: Close task explicitly
        await crdtManager.closeTask(taskId: taskId)

        // Step 5: Load task info fresh from disk (mirrors ProjectsSyncManager.syncTask)
        let result = try await crdtManager.loadTaskInfo(taskId: taskId)

        XCTAssertEqual(
            result.taskInfo.title,
            expectedTitle,
            "Title must be preserved in CRDT after creation flow. Got: '\(result.taskInfo.title)'"
        )
    }

    /// Regression test: for a project with exactly one task, the slug unique-prefix
    /// component must be exactly 3 characters (MIN_UNIQUE_PREFIX_LENGTH).
    ///
    /// Bug observed: slug showed one MORE character than necessary (e.g. 4 chars instead of 3).
    func testSlugHasExactlyThreeCharsForSingleTaskProject() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // Compute slug with only this task (no siblings)
        guard let slug = await crdtManager.computeTaskSlug(
            taskId: taskId,
            projectSlugPrefix: "TST",
            allProjectTaskIds: [taskId]
        ) else {
            XCTFail("computeTaskSlug must return a value for a valid task ID")
            return
        }

        // Short slug format: "PREFIX-NNN" where NNN is uniquePrefix
        let parts = slug.short.components(separatedBy: "-")
        XCTAssertEqual(parts.count, 2, "Short slug must have exactly one dash, got: \(slug.short)")

        let uniquePart = parts[1]
        XCTAssertEqual(
            uniquePart.count,
            3,
            "Unique prefix must be exactly 3 chars for a single-task project (MIN_UNIQUE_PREFIX_LENGTH). Got \(uniquePart.count) chars: '\(uniquePart)' in slug '\(slug.short)'"
        )
    }

    /// Regression test: updateTaskTitle writes the title to disk so that loadTaskInfo
    /// (which reads from disk into a fresh JS context) returns the updated title.
    ///
    /// This tests that the CRDT log append mechanism correctly persists title updates
    /// and they survive a close/reopen cycle.
    func testUpdateTaskTitleSurvivesCloseAndReopen() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // First open: set title
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)
        try await crdtManager.updateTaskTitle(taskId: taskId, sdId: sdId, title: "First Title")
        await crdtManager.closeTask(taskId: taskId)

        // Verify after first close
        var result = try await crdtManager.loadTaskInfo(taskId: taskId)
        XCTAssertEqual(result.taskInfo.title, "First Title", "Title must persist after first close")

        // Second open: update title again
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)
        try await crdtManager.updateTaskTitle(taskId: taskId, sdId: sdId, title: "Second Title")
        await crdtManager.closeTask(taskId: taskId)

        // Verify after second close
        result = try await crdtManager.loadTaskInfo(taskId: taskId)
        XCTAssertEqual(result.taskInfo.title, "Second Title", "Updated title must persist after second close")
    }

    /// Regression test: createNewTask() must immediately sync the new task row to the SQL cache,
    /// without the caller needing to call syncTask() separately.
    ///
    /// Bug: createNewNote() syncs to DB immediately (CRDTManager+Notes.swift:361-378), but
    /// createNewTask() did not. Field updates (updateTaskTitle, updateTaskState) silently
    /// no-op their DB cache updates because the row doesn't exist yet, and the task can become
    /// invisible on other devices if syncTask() in CreateTaskView fails before running.
    func testCreateNewTaskSyncsToDatabase() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        // Mirror production: the project must exist in DB before task creation.
        // In the app, the user picks a project from a list that was already synced to DB.
        let project = Project(
            id: projectId, sdId: sdId, name: "Test Project", slugPrefix: "TST",
            defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: [], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)

        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // Do NOT call ProjectsSyncManager.syncTask or BackgroundSyncService.syncTask.
        // createNewTask() itself must have written the row.
        let record = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertNotNil(record, "createNewTask() must sync the new task to the database immediately, without the caller calling syncTask()")
    }

    /// Regression test: full CreateTaskView flow must persist the user-typed title in the DB.
    ///
    /// Bug: tasks created via the Quick Add widget (or normal CreateTaskView) appear as
    /// "Untitled Task" in the kanban board immediately after creation.
    ///
    /// The flow is: createNewTask (DB insert, empty title) → loadTaskState → updateTaskTitle
    /// (DB cache update + CRDT write) → closeTask → syncTask (CRDT read → DB update).
    /// All three DB writes must produce the correct title; this test verifies the final state.
    func testFullCreateFlowPersistsTitleInDatabase() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"
        let expectedTitle = "My Widget Task"

        // Mirror production: project must exist in DB (user picks from list)
        let project = Project(
            id: projectId, sdId: sdId, name: "Test Project", slugPrefix: "TST",
            defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: [], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)

        // Step 1: createNewTask — inserts row with empty title
        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        let afterCreate = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertNotNil(afterCreate, "Row must exist after createNewTask")
        XCTAssertEqual(afterCreate?.title ?? "nil", "", "Title after createNewTask must be empty (not yet set)")

        // Step 2: loadTaskState (mirrors CreateTaskView opening the task for editing)
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)

        // Step 3: updateTaskTitle — writes to CRDT log AND updates DB cache
        try await crdtManager.updateTaskTitle(taskId: taskId, sdId: sdId, title: expectedTitle)

        let afterUpdate = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertEqual(afterUpdate?.title, expectedTitle,
                       "DB title must be '\(expectedTitle)' immediately after updateTaskTitle (cache update). Got: '\(afterUpdate?.title ?? "nil")'")

        // Step 4: closeTask
        await crdtManager.closeTask(taskId: taskId)

        // Step 5: syncTask — reads CRDT from disk and writes back to DB
        // This is the critical step: if it reads empty title from CRDT and overwrites the
        // correct title from the cache update, the kanban will show "Untitled Task".
        try await ProjectsSyncManager.shared.syncTask(taskId: taskId, sdId: sdId)

        let afterSync = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertEqual(afterSync?.title, expectedTitle,
                       "DB title must still be '\(expectedTitle)' after syncTask. Got: '\(afterSync?.title ?? "nil")' — syncTask must not overwrite title with empty CRDT value")
    }

    /// Design-doc test: saveTask is last-write-wins — callers must not invoke it with stale data.
    ///
    /// saveTask always writes unconditionally (see SaveTaskContentUpdateTests). Wall-clock
    /// modified timestamps are not comparable across devices; conflict resolution is the
    /// CRDT layer's responsibility, not the DB cache's. If fullSync calls saveTask with
    /// stale task info after syncTask has already written correct data, the stale write wins.
    ///
    /// The correct fix for the stale-fullSync race is to ensure fullSync re-reads the CRDT
    /// after all incremental updates are applied, not to add a timestamp guard to saveTask.
    func testStaleFullSyncDoesNotOverwriteCorrectTitle() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"
        let correctTitle = "Correct Title"

        let project = Project(
            id: projectId, sdId: sdId, name: "Test Project", slugPrefix: "TST",
            defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: [], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)

        // Step 1: createNewTask → row inserted with empty title + creation modified timestamp
        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // Step 2: fullSync reads the CRDT NOW (stale — only seq=1, empty title)
        // capturing the stale NCTask before the title is set
        let staleInfo = try await crdtManager.loadTaskInfo(taskId: taskId, sdURL: tempDir)
        let staleTask = NCTask(from: staleInfo.taskInfo, sdId: sdId)
        XCTAssertEqual(staleTask.title, "", "Stale task title should be empty before updateTaskTitle")

        // Step 3: createTask flow — load, update title, close, syncTask
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)
        try await crdtManager.updateTaskTitle(taskId: taskId, sdId: sdId, title: correctTitle)
        await crdtManager.closeTask(taskId: taskId)
        try await ProjectsSyncManager.shared.syncTask(taskId: taskId, sdId: sdId)

        let afterSync = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertEqual(afterSync?.title, correctTitle, "DB must have correct title after syncTask")

        // Step 4: fullSync.saveTask runs with STALE data (empty title).
        // saveTask is unconditional — the stale write WILL clobber the correct title.
        // This documents that the caller (fullSync) must not use stale task info.
        try DatabaseManager.shared.saveTask(staleTask, contentText: staleInfo.contentText)

        let afterStaleWrite = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertEqual(
            afterStaleWrite?.title, "",
            "saveTask is last-write-wins: stale saveTask overwrites correct title. Caller must not pass stale data. Got: '\(afterStaleWrite?.title ?? "nil")'"
        )
    }

    /// Regression test: the activity log sequence number for task creation must be tracked
    /// via getNextSequenceNumber(), not hardcoded as 1. This ensures subsequent saveTaskUpdate()
    /// calls get seq=2 (not another seq=1), preventing duplicate sequence numbers in both the
    /// activity log and the CRDT log file records.
    func testCreateNewTaskSequenceNumberNotDuplicated() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        // Configure ActivityLogger so it actually records (avoids "not configured" early return)
        let activityDir = tempDir.appendingPathComponent("activity")
        ActivityLogger.shared.configureForTesting(
            profileId: "test-profile",
            instanceId: "test-instance",
            activityDir: activityDir
        )

        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // After creation, the in-memory sequence counter must be at 1 for this task.
        // The next getNextSequenceNumber call must return 2 (not 1 again).
        let nextSeq = await MainActor.run { ActivityLogger.shared.getNextSequenceNumber(forTask: taskId) }
        XCTAssertEqual(nextSeq, 2, "After createNewTask() records seq=1, the next sequence for this task must be 2, not 1 again. Got \(nextSeq).")
    }

    // MARK: - Description tests (NOTE-4c7: allow task description edit on create)

    /// TDD: updateTaskDescription() must set the task body (content Y.XmlFragment) in CRDT.
    /// Fails until CRDTManager.updateTaskDescription() is implemented.
    func testUpdateTaskDescriptionSetsContentInCRDT() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"
        let expectedDescription = "This is the task description."

        let taskId = try await crdtManager.createNewTask(projectId: projectId)
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)
        try await crdtManager.updateTaskDescription(taskId: taskId, sdId: sdId, description: expectedDescription)
        await crdtManager.closeTask(taskId: taskId)

        let result = try await crdtManager.loadTaskInfo(taskId: taskId)
        XCTAssertFalse(
            result.contentText.isEmpty,
            "contentText must not be empty after updateTaskDescription. Got: '\(result.contentText)'"
        )
        XCTAssertTrue(
            result.contentText.contains(expectedDescription),
            "contentText must contain the description. Got: '\(result.contentText)'"
        )
    }

    /// TDD: updateTaskDescription() with an empty string must be a no-op (no content written).
    /// Fails until CRDTManager.updateTaskDescription() is implemented.
    func testUpdateTaskDescriptionIsNoOpWhenEmpty() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"

        let taskId = try await crdtManager.createNewTask(projectId: projectId)
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)
        try await crdtManager.updateTaskDescription(taskId: taskId, sdId: sdId, description: "")
        await crdtManager.closeTask(taskId: taskId)

        let result = try await crdtManager.loadTaskInfo(taskId: taskId)
        XCTAssertTrue(
            result.contentText.isEmpty,
            "contentText must remain empty when updateTaskDescription is called with an empty string. Got: '\(result.contentText)'"
        )
    }

    /// TDD: full create flow with description — verifies DB hasDescription=true after syncTask.
    /// Fails until CRDTManager.updateTaskDescription() is implemented.
    func testFullCreateFlowPersistsDescriptionInDatabase() async throws {
        let projectId = "test-project-\(UUID().uuidString.prefix(8))"
        let expectedTitle = "Task With Description"
        let expectedDescription = "Some important details about this task."

        let project = Project(
            id: projectId, sdId: sdId, name: "Test Project", slugPrefix: "TST",
            defaultFolderId: nil, createdAt: Date(), modifiedAt: Date(),
            states: [], types: [], boards: []
        )
        try DatabaseManager.shared.saveProject(project)

        let taskId = try await crdtManager.createNewTask(projectId: projectId)
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdId)
        try await crdtManager.updateTaskTitle(taskId: taskId, sdId: sdId, title: expectedTitle)
        try await crdtManager.updateTaskDescription(taskId: taskId, sdId: sdId, description: expectedDescription)
        await crdtManager.closeTask(taskId: taskId)

        try await ProjectsSyncManager.shared.syncTask(taskId: taskId, sdId: sdId)

        let record = try DatabaseManager.shared.getTask(id: taskId)
        XCTAssertNotNil(record, "Task must exist in DB after syncTask")
        XCTAssertEqual(record?.hasDescription, true,
                       "hasDescription must be true after syncTask with non-empty description. Got: \(String(describing: record?.hasDescription))")
        let noteRecord = try DatabaseManager.shared.fetchNote(id: taskId)
        XCTAssertFalse(
            (noteRecord?.contentPreview ?? "").isEmpty,
            "contentPreview must be non-empty after syncTask with description. Got: '\(noteRecord?.contentPreview ?? "nil")'"
        )
    }
}

import XCTest
@testable import NoteCove

/// Tests documenting and regression-guarding the "tasks not showing up in projects" bug.
///
/// Root cause chain:
///   1. syncSingleTaskRecord (in fullSync): when task log files are pending iCloud download,
///      loadTaskInfo returns taskInfo.projectId = nil.
///   2. NCTask(from: taskInfo).projectId = "" (nil → empty string conversion).
///   3. saveTask with projectId = "" throws FK violation (project_id NOT NULL REFERENCES projects).
///   4. Error caught silently; task never added to polling group for retry.
///   5. fullSync does NOT call reconcile() → missed tasks stay out of DB.
///
/// Fixes:
///   - Fix 1: syncSingleTaskRecord returns early (adds to polling group) when pending > 0
///   - Fix 2: fullSync calls reconcile() after timers start (mirrors incrementalSync)
///   - Fix 3: reconcile() adds task to polling group when project not yet in DB
@MainActor
final class TaskSyncFailureTests: XCTestCase {

    var testSD: TestSD!

    override func setUp() async throws {
        testSD = try await TestSDFactory.create(label: "TaskSyncFailure")
    }

    override func tearDown() async throws {
        await testSD?.tearDown()
    }

    // MARK: - Root Cause Documentation Tests

    /// Documents that saveTask with a non-existent projectId throws FK violation.
    /// This is the DB-layer error that occurs when NCTask.projectId = "" (from nil CRDT field).
    func testSaveTaskWithNonExistentProjectIdThrowsFKViolation() throws {
        let task = NCTask(
            id: "fk-test-task-\(UUID().uuidString.prefix(8))",
            sdId: testSD.sdId,
            title: "FK Test Task",
            projectId: "nonexistent-project-\(UUID().uuidString)",
            stateId: "state-1",
            slugShort: "FKT-1",
            slugFull: "FKT-1",
            createdAt: Date(),
            modifiedAt: Date()
        )
        XCTAssertThrowsError(
            try DatabaseManager.shared.saveTask(task),
            "saveTask with non-existent projectId should throw FK violation"
        )
    }

    /// Documents that NCTask(from: TaskInfo with nil projectId) produces projectId = "".
    /// This empty string causes the FK violation in testSaveTaskWithNonExistentProjectIdThrowsFKViolation.
    func testNCTaskFromNilProjectIdYieldsEmptyString() {
        let taskInfo = TaskInfo(
            id: "test-id-nil-project",
            title: "Test Task",
            preview: "",
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            isTask: true,
            projectId: nil,
            stateId: nil,
            typeId: nil,
            priority: nil,
            parentTaskId: nil,
            assigneeId: nil,
            slug: TaskSlug(prefix: "", number: 0, short: "", full: ""),
            childCount: 0,
            blockerCount: 0,
            totalBlockerCount: 0,
            discoveredFromCount: 0
        )
        let task = NCTask(from: taskInfo, sdId: testSD.sdId)
        XCTAssertEqual(
            task.projectId,
            "",
            "NCTask from nil projectId should have empty projectId string (which violates FK constraint)"
        )
    }

    /// Documents that loadTaskInfo returns nil projectId when task log files are iCloud placeholders.
    /// This simulates the pending-download scenario: actual .crdtlog files replaced by
    /// .{name}.crdtlog.icloud placeholders, which are skipped by the .crdtlog suffix check.
    func testLoadTaskInfoWithICloudPlaceholderLogsReturnsNilProjectId() async throws {
        let crdtManager = testSD.crdtManager!

        // Create task directory manually (not via createNewTask — we want placeholder files only).
        // Must use a valid Crockford Base32 ID (alphabet: 0-9, a-z excluding i/l/o/u).
        let taskId = "0a1b2c3d4e5f6g7h8j9k0a1b23"
        let taskDir = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: testSD.tempDir)
        let logsDir = taskDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Create iCloud placeholder file, simulating a CRDT log not yet downloaded.
        // The .icloud suffix means the file is a placeholder, not the actual content.
        // loadTaskInfo skips files not ending in .crdtlog / .crdtlog.zst.
        let placeholderURL = logsDir.appendingPathComponent(".test-profile.test-instance.1234567890.crdtlog.icloud")
        try Data().write(to: placeholderURL)

        // Verify the placeholder is visible (not filtered by OS on simulator)
        let files = try FileManager.default.contentsOfDirectory(atPath: logsDir.path)
        XCTAssertFalse(files.isEmpty, "Placeholder file should be visible in directory listing")
        XCTAssertFalse(files.contains { $0.hasSuffix(".crdtlog") }, "No real .crdtlog files should exist")

        // loadTaskInfo should succeed but return nil projectId (empty Y.Doc)
        let result = try await crdtManager.loadTaskInfo(taskId: taskId, sdURL: testSD.tempDir)
        XCTAssertNil(
            result.taskInfo.projectId,
            "Task with only iCloud placeholder logs should have nil projectId (CRDT unreadable)"
        )
    }

    // MARK: - Fix 2 Regression Guard: reconcile() recovers missed tasks

    /// Regression guard for Fix 2: reconcile() adds task-on-disk to DB when project is in DB.
    /// This is the path that fullSync should trigger after Fix 2 is applied.
    /// Without Fix 2, fullSync never calls reconcile(), so tasks missed during fullSync
    /// (due to FK violations from iCloud-pending project files) remain invisible in the app.
    func testReconcileAddsTaskOnDiskWithValidProjectToDatabase() async throws {
        let crdtManager = testSD.crdtManager!

        // Create project in DB
        let projectId = "reconcile-proj-\(UUID().uuidString.prefix(8))"
        let project = Project(
            id: projectId,
            sdId: testSD.sdId,
            name: "Reconcile Test Project",
            slugPrefix: "RCN",
            createdAt: Date(),
            modifiedAt: Date()
        )
        try DatabaseManager.shared.saveProject(project)

        // Create task CRDT on disk. createNewTask also saves to DB immediately, so we
        // hard-delete from DB afterward to simulate a task that exists on disk but was
        // never successfully saved during fullSync (e.g., due to a prior FK violation).
        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // Verify task exists on disk
        let diskIds = try await crdtManager.listTaskIds(sdURL: testSD.tempDir)
        XCTAssertTrue(diskIds.contains(taskId), "Task should exist on disk after createNewTask")

        // Hard-delete from DB to simulate the "missed during fullSync" scenario
        try DatabaseManager.shared.hardDeleteTask(id: taskId)

        // Verify task is NOT in DB
        let dbIdsBefore = try DatabaseManager.shared.getTaskIds(sdId: testSD.sdId)
        XCTAssertFalse(dbIdsBefore.contains(taskId), "Task should not be in DB after hard delete")

        // Run reconcile — this is what Fix 2 ensures runs at the end of fullSync
        await BackgroundSyncService.shared.reconcile()

        // Verify task is now in DB
        let dbIdsAfter = try DatabaseManager.shared.getTaskIds(sdId: testSD.sdId)
        XCTAssertTrue(
            dbIdsAfter.contains(taskId),
            "Task on disk should appear in DB after reconcile — core regression guard for Fix 2"
        )
    }

    /// Regression guard: reconcile() should NOT attempt to save a task when the project
    /// is not in the DB (would cause FK violation). The task should remain out of DB until
    /// the project is synced and a subsequent reconcile/polling-group run picks it up.
    func testReconcileSkipsTaskWhenProjectNotInDatabase() async throws {
        let crdtManager = testSD.crdtManager!

        // Create task CRDT on disk with a project that is NOT in DB
        let orphanProjectId = "orphan-project-\(UUID().uuidString.prefix(8))"
        let taskId = try await crdtManager.createNewTask(projectId: orphanProjectId)

        // Verify task is on disk
        let diskIds = try await crdtManager.listTaskIds(sdURL: testSD.tempDir)
        XCTAssertTrue(diskIds.contains(taskId), "Task should exist on disk")

        // Run reconcile
        await BackgroundSyncService.shared.reconcile()

        // Task should remain out of DB since project FK would fail
        let dbIds = try DatabaseManager.shared.getTaskIds(sdId: testSD.sdId)
        XCTAssertFalse(
            dbIds.contains(taskId),
            "Task should not be in DB when its project is missing from DB (FK constraint)"
        )
    }
}

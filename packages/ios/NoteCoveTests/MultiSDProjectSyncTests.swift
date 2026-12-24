import XCTest
@testable import NoteCove

/// Tests that projects from ALL registered SDs are synced to the DB,
/// not just the active SD.
///
/// Reproduces the bug: iOS only syncs projects for the active SD in
/// incrementalSync/fullSync. If a user has multiple SDs registered,
/// projects from non-active SDs never appear in ProjectListView
/// (which queries all SDs via observeAllProjects).
@MainActor
final class MultiSDProjectSyncTests: XCTestCase {

    var activeSD: TestSD!
    var secondSD: TestSD!

    override func setUp() async throws {
        // Create SD-A (will be the active directory)
        activeSD = try await TestSDFactory.create(label: "MultiSD-Active")

        // Create SD-B (registered but NOT active)
        // We create it via TestSDFactory, then re-register the active SD
        // so SD-B is registered but not active.
        secondSD = try await TestSDFactory.create(
            label: "MultiSD-Second",
            profileId: "test-profile-2",
            instanceId: "test-instance-2",
            setupLoggers: false  // Don't reconfigure shared loggers
        )

        // At this point, secondSD's setTestDirectory made it the active one.
        // Switch active back to activeSD, keeping secondSD registered.
        StorageDirectoryManager.shared.setTestDirectory(
            url: activeSD.tempDir,
            id: activeSD.sdId
        )

        // Verify: activeSD is active, secondSD is still registered
        XCTAssertEqual(
            StorageDirectoryManager.shared.activeDirectory?.id,
            activeSD.sdId,
            "Active SD should be SD-A"
        )
        let registeredIds = StorageDirectoryManager.shared.registeredDirectories.map { $0.id }
        XCTAssertTrue(
            registeredIds.contains(secondSD.sdId),
            "SD-B should still be registered"
        )
    }

    override func tearDown() async throws {
        await activeSD?.tearDown()
        // activeSD.tearDown calls clearTestDirectory which removes test-sd-* entries.
        // Just clean up secondSD's temp dir manually.
        if let dir = secondSD?.tempDir {
            try? FileManager.default.removeItem(at: dir)
        }
    }

    /// Test that syncAllRegisteredProjects syncs projects for ALL registered SDs.
    func testSyncAllRegisteredProjectsSyncsNonActiveSD() async throws {
        let crdtManager = CRDTManager.shared

        // Create a project in SD-B (non-active)
        // Temporarily point CRDT manager at SD-B's directory
        StorageDirectoryManager.shared.setTestDirectory(
            url: secondSD.tempDir,
            id: secondSD.sdId
        )
        _ = try await crdtManager.loadProjectsInfo(sdId: secondSD.sdId)
        _ = try await crdtManager.createProject(
            sdId: secondSD.sdId,
            name: "Test Blocking",
            slugPrefix: "TB"
        )

        // Switch back to SD-A as active, keeping SD-B registered
        StorageDirectoryManager.shared.setTestDirectory(
            url: activeSD.tempDir,
            id: activeSD.sdId
        )

        // Verify SD-B not yet in DB
        let beforeProjects = try DatabaseManager.shared.getProjects(sdId: secondSD.sdId)
        XCTAssertTrue(beforeProjects.isEmpty, "SD-B projects should not be in DB before sync")

        // Sync projects for ALL registered SDs
        let syncService = BackgroundSyncService.shared
        await syncService.syncProjectsForAllRegisteredSDs()

        // Verify: the project from SD-B should now be in the DB
        let afterProjects = try DatabaseManager.shared.getProjects(sdId: secondSD.sdId)
        XCTAssertFalse(
            afterProjects.isEmpty,
            "Projects from non-active SD should be in the DB after syncProjectsForAllRegisteredSDs"
        )
        XCTAssertTrue(
            afterProjects.contains { $0.name == "Test Blocking" },
            "Should find 'Test Blocking' project from SD-B in the DB"
        )
    }

    /// Test that syncItemsForNonActiveSDs syncs tasks from non-active SDs to the DB.
    /// This reproduces the bug where tasks in a non-active SD (e.g., notecove-mobile)
    /// never appear in TaskListView because only the active SD's tasks are synced.
    func testSyncItemsForNonActiveSDsSyncsTasks() async throws {
        let crdtManager = CRDTManager.shared

        // Create a project + task in SD-B (non-active)
        // Temporarily point at SD-B
        StorageDirectoryManager.shared.setTestDirectory(
            url: secondSD.tempDir,
            id: secondSD.sdId
        )
        _ = try await crdtManager.loadProjectsInfo(sdId: secondSD.sdId)
        let projectId = try await crdtManager.createProject(
            sdId: secondSD.sdId,
            name: "Test Blocking",
            slugPrefix: "TB"
        )

        // Create a task in SD-B
        let taskId = try await crdtManager.createNewTask(projectId: projectId)

        // Switch back to SD-A as active, keeping SD-B registered
        StorageDirectoryManager.shared.setTestDirectory(
            url: activeSD.tempDir,
            id: activeSD.sdId
        )

        // Verify: no tasks from SD-B in DB before sync
        let beforeTasks = try DatabaseManager.shared.getTaskIds(sdId: secondSD.sdId)
        XCTAssertTrue(beforeTasks.isEmpty, "SD-B tasks should not be in DB before sync")

        // Sync items for non-active SDs (includes projects, folders, notes, tasks)
        let syncService = BackgroundSyncService.shared
        await syncService.syncItemsForNonActiveSDs()

        // Verify: the task from SD-B should now be in the DB
        let afterTasks = try DatabaseManager.shared.getTaskIds(sdId: secondSD.sdId)
        XCTAssertTrue(
            afterTasks.contains(taskId),
            "Task from non-active SD should be in the DB after syncItemsForNonActiveSDs"
        )
    }
}

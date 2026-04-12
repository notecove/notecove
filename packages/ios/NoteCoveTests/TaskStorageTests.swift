import XCTest
@testable import NoteCove

@MainActor
final class TaskStorageTests: XCTestCase {
    var tempDir: URL!
    var crdtManager: CRDTManager!

    override func setUp() async throws {
        try await super.setUp()

        // Create temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        crdtManager = CRDTManager.shared
        try await crdtManager.initialize()
    }

    override func tearDown() async throws {
        // Clean up temporary directory
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        try await super.tearDown()
    }

    // MARK: - Sharded Path Tests

    func testGetShardedTaskDirectory() async throws {
        let sdURL = tempDir!
        let taskId = "abcdef123456789012345678" // 26-char Base32 ID

        let shardedPath = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)

        // Expected: {SD}/tasks/a/b/abcdef123456789012345678/
        let expectedPath = sdURL
            .appendingPathComponent("tasks")
            .appendingPathComponent("a")
            .appendingPathComponent("b")
            .appendingPathComponent(taskId)

        XCTAssertEqual(shardedPath, expectedPath)
    }

    func testGetShardedTaskDirectoryDifferentShards() async throws {
        let sdURL = tempDir!

        // Test with different first two characters
        let taskId1 = "aaaaaa123456789012345678"
        let taskId2 = "zzzzzz123456789012345678"
        let taskId3 = "123456789012345678901234"

        let path1 = await crdtManager.getShardedTaskDirectory(taskId: taskId1, sdURL: sdURL)
        let path2 = await crdtManager.getShardedTaskDirectory(taskId: taskId2, sdURL: sdURL)
        let path3 = await crdtManager.getShardedTaskDirectory(taskId: taskId3, sdURL: sdURL)

        // Verify different shards
        XCTAssertTrue(path1.path.contains("/a/a/"))
        XCTAssertTrue(path2.path.contains("/z/z/"))
        XCTAssertTrue(path3.path.contains("/1/2/"))
    }

    func testGetTaskLogsDirectory() async throws {
        let sdURL = tempDir!
        let taskId = "abcdef123456789012345678"

        let logsPath = await crdtManager.getTaskLogsDirectory(taskId: taskId, sdURL: sdURL)

        // Expected: {SD}/tasks/a/b/abcdef123456789012345678/logs/
        XCTAssertTrue(logsPath.path.hasSuffix("logs"))
        XCTAssertTrue(logsPath.path.contains("/tasks/a/b/\(taskId)"))
    }

    func testShardedPathWithShortTaskId() async throws {
        // Test fallback for IDs shorter than 2 chars (shouldn't happen with Base32)
        let sdURL = tempDir!
        let shortId = "a"

        let shardedPath = await crdtManager.getShardedTaskDirectory(taskId: shortId, sdURL: sdURL)

        // Should fallback to non-sharded path
        let expectedPath = sdURL
            .appendingPathComponent("tasks")
            .appendingPathComponent(shortId)

        XCTAssertEqual(shardedPath, expectedPath)
    }

    // MARK: - Task Operations Tests

    func testTaskOpenAndClose() async throws {
        let taskId = "test-task-open-close"

        // Initially task should not be open
        let isOpen = await crdtManager.isTaskOpen(taskId: taskId)
        XCTAssertFalse(isOpen)

        // These operations would require actual CRDT files, so we just verify the methods exist
        // and don't crash
        let isOpenAgain = await crdtManager.isTaskOpen(taskId: taskId)
        XCTAssertFalse(isOpenAgain)
        await crdtManager.closeTask(taskId: taskId)
    }

    // MARK: - TaskInfo Structure Tests

    func testTaskInfoStructure() {
        let taskInfo = TaskInfo(
            id: "test-task-id",
            title: "Test Task",
            preview: "Task preview text",
            folderId: "folder-1",
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            isTask: true,
            projectId: "project-1",
            stateId: "state-1",
            typeId: "type-1",
            priority: 2,
            parentTaskId: nil,
            assigneeId: nil,
            slug: TaskSlug(prefix: "TST", number: 123, short: "TST-123", full: "task/TST/123"),
            childCount: 0,
            blockerCount: 0,
            totalBlockerCount: 0,
            discoveredFromCount: 0
        )

        XCTAssertEqual(taskInfo.id, "test-task-id")
        XCTAssertEqual(taskInfo.title, "Test Task")
        XCTAssertEqual(taskInfo.projectId, "project-1")
        XCTAssertEqual(taskInfo.stateId, "state-1")
        XCTAssertEqual(taskInfo.priority, 2)
        XCTAssertEqual(taskInfo.typeId, "type-1")
        XCTAssertNil(taskInfo.parentTaskId)
        XCTAssertEqual(taskInfo.slug.short, "TST-123")
        XCTAssertEqual(taskInfo.childCount, 0)
    }

    func testTaskInfoIdentifiable() {
        let taskInfo = TaskInfo(
            id: "identifiable-task",
            title: "Test",
            preview: "Preview",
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

        // Verify TaskInfo conforms to Identifiable
        XCTAssertEqual(taskInfo.id, "identifiable-task")
    }

    // MARK: - Task Storage Integration Tests

    func testTaskPathsUseSeparateDirectory() async throws {
        // Tasks should use the tasks directory with sharding
        let sdURL = tempDir!
        let taskId = "test-task-id-abc123"

        let taskPath = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)

        // Verify it uses the tasks directory (not notes)
        XCTAssertTrue(taskPath.path.contains("/tasks/"))
    }

    func testTaskUsesSharding() async throws {
        let sdURL = tempDir!
        let id = "same-id-abc123"

        let taskPath = await crdtManager.getShardedTaskDirectory(taskId: id, sdURL: sdURL)

        // Should use sharding pattern: tasks/s/a/id
        XCTAssertTrue(taskPath.path.contains("/tasks/s/a/"))
    }
}

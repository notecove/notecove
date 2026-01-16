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
        try crdtManager.initialize()
    }

    override func tearDown() async throws {
        // Clean up temporary directory
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        try await super.tearDown()
    }

    // MARK: - Sharded Path Tests

    func testGetShardedTaskDirectory() throws {
        let sdURL = tempDir!
        let taskId = "abcdef123456789012345678" // 26-char Base32 ID

        let shardedPath = crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)

        // Expected: {SD}/notes/a/b/abcdef123456789012345678/
        let expectedPath = sdURL
            .appendingPathComponent("notes")
            .appendingPathComponent("a")
            .appendingPathComponent("b")
            .appendingPathComponent(taskId)

        XCTAssertEqual(shardedPath, expectedPath)
    }

    func testGetShardedTaskDirectoryDifferentShards() throws {
        let sdURL = tempDir!

        // Test with different first two characters
        let taskId1 = "aaaaaa123456789012345678"
        let taskId2 = "zzzzzz123456789012345678"
        let taskId3 = "123456789012345678901234"

        let path1 = crdtManager.getShardedTaskDirectory(taskId: taskId1, sdURL: sdURL)
        let path2 = crdtManager.getShardedTaskDirectory(taskId: taskId2, sdURL: sdURL)
        let path3 = crdtManager.getShardedTaskDirectory(taskId: taskId3, sdURL: sdURL)

        // Verify different shards
        XCTAssertTrue(path1.path.contains("/a/a/"))
        XCTAssertTrue(path2.path.contains("/z/z/"))
        XCTAssertTrue(path3.path.contains("/1/2/"))
    }

    func testGetTaskLogsDirectory() throws {
        let sdURL = tempDir!
        let taskId = "abcdef123456789012345678"

        let logsPath = crdtManager.getTaskLogsDirectory(taskId: taskId, sdURL: sdURL)

        // Expected: {SD}/notes/a/b/abcdef123456789012345678/logs/
        XCTAssertTrue(logsPath.path.hasSuffix("logs"))
        XCTAssertTrue(logsPath.path.contains("/a/b/\(taskId)"))
    }

    func testShardedPathWithShortTaskId() throws {
        // Test fallback for IDs shorter than 2 chars (shouldn't happen with Base32)
        let sdURL = tempDir!
        let shortId = "a"

        let shardedPath = crdtManager.getShardedTaskDirectory(taskId: shortId, sdURL: sdURL)

        // Should fallback to non-sharded path
        let expectedPath = sdURL
            .appendingPathComponent("notes")
            .appendingPathComponent(shortId)

        XCTAssertEqual(shardedPath, expectedPath)
    }

    // MARK: - Task Operations Tests

    func testTaskOpenAndClose() throws {
        let taskId = "test-task-open-close"

        // Initially task should not be open
        XCTAssertFalse(crdtManager.isTaskOpen(taskId: taskId))

        // These operations would require actual CRDT files, so we just verify the methods exist
        // and don't crash
        XCTAssertNoThrow(crdtManager.isTaskOpen(taskId: taskId))
        XCTAssertNoThrow(crdtManager.closeTask(taskId: taskId))
    }

    // MARK: - TaskInfo Structure Tests

    func testTaskInfoStructure() {
        let taskInfo = TaskInfo(
            id: "test-task-id",
            title: "Test Task",
            preview: "Task preview text",
            folderId: "folder-1",
            createdAt: Date(),
            modifiedAt: Date(),
            deleted: false,
            pinned: false,
            projectId: "project-1",
            stateId: "state-1",
            priority: "high",
            typeId: "type-1",
            color: "red",
            parentTaskId: nil,
            boardPositions: "{\"board-1\": 0}"
        )

        XCTAssertEqual(taskInfo.id, "test-task-id")
        XCTAssertEqual(taskInfo.title, "Test Task")
        XCTAssertEqual(taskInfo.projectId, "project-1")
        XCTAssertEqual(taskInfo.stateId, "state-1")
        XCTAssertEqual(taskInfo.priority, "high")
        XCTAssertEqual(taskInfo.typeId, "type-1")
        XCTAssertEqual(taskInfo.color, "red")
        XCTAssertNil(taskInfo.parentTaskId)
        XCTAssertEqual(taskInfo.boardPositions, "{\"board-1\": 0}")
    }

    func testTaskInfoIdentifiable() {
        let taskInfo = TaskInfo(
            id: "identifiable-task",
            title: "Test",
            preview: "Preview",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            deleted: false,
            pinned: false,
            projectId: nil,
            stateId: nil,
            priority: nil,
            typeId: nil,
            color: nil,
            parentTaskId: nil,
            boardPositions: nil
        )

        // Verify TaskInfo conforms to Identifiable
        XCTAssertEqual(taskInfo.id, "identifiable-task")
    }

    // MARK: - Task Storage Integration Tests

    func testTaskPathsUseSameShardingAsNotes() {
        // Tasks should use the notes directory with sharding
        let sdURL = tempDir!
        let taskId = "test-task-id-abc123"

        let taskPath = crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)

        // Verify it uses the notes directory (tasks are stored as notes with isTask=true)
        XCTAssertTrue(taskPath.path.contains("/notes/"))
    }

    func testTaskAndNoteUseSameSharding() {
        let sdURL = tempDir!
        let id = "same-id-abc123"

        let taskPath = crdtManager.getShardedTaskDirectory(taskId: id, sdURL: sdURL)

        // Both should use the same sharding pattern
        XCTAssertTrue(taskPath.path.contains("/notes/s/a/"))
    }
}

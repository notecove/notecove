import XCTest
@testable import NoteCove

@MainActor
final class DeletionLoggerTests: XCTestCase {
    var tempDir: URL!
    var deletionLogger: DeletionLogger!

    override func setUp() async throws {
        try await super.setUp()

        // Create temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        // Reset DeletionLogger state and configure with test directory
        // This ensures tests don't see leftover state from other tests
        deletionLogger = DeletionLogger.shared
        deletionLogger.resetForTesting()
        deletionLogger.configureForTesting(
            profileId: "test-profile",
            instanceId: "test-instance",
            storageDir: tempDir
        )
    }

    override func tearDown() async throws {
        // Clean up temporary directory
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        try await super.tearDown()
    }

    // MARK: - Deletion Recording Tests

    func testRecordNoteDeletion() throws {
        let noteId = "test-note-id"
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        let vectorClock = ["instance-1": 5, "instance-2": 3]

        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: noteId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )

        // Read deletions back
        let deletions = deletionLogger.readDeletions()

        XCTAssertEqual(deletions.count, 1, "Should have recorded one deletion")
        let deletion = deletions.first!
        XCTAssertEqual(deletion.itemType, "note")
        XCTAssertEqual(deletion.itemId, noteId)
        XCTAssertEqual(deletion.timestamp, timestamp)
        XCTAssertEqual(deletion.vectorClock, vectorClock)
    }

    func testRecordTaskDeletion() throws {
        let taskId = "test-task-id"
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        let vectorClock = ["instance-1": 10]

        deletionLogger.recordDeletion(
            itemType: "task",
            itemId: taskId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )

        let deletions = deletionLogger.readDeletions()

        XCTAssertEqual(deletions.count, 1)
        let deletion = deletions.first!
        XCTAssertEqual(deletion.itemType, "task")
        XCTAssertEqual(deletion.itemId, taskId)
    }

    func testRecordFolderDeletion() throws {
        let folderId = "test-folder-id"
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        let vectorClock = ["instance-1": 7, "instance-2": 2, "instance-3": 5]

        deletionLogger.recordDeletion(
            itemType: "folder",
            itemId: folderId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )

        let deletions = deletionLogger.readDeletions()

        XCTAssertEqual(deletions.count, 1)
        let deletion = deletions.first!
        XCTAssertEqual(deletion.itemType, "folder")
        XCTAssertEqual(deletion.itemId, folderId)
        XCTAssertEqual(deletion.vectorClock.count, 3)
    }

    func testRecordProjectDeletion() throws {
        let projectId = "test-project-id"
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        let vectorClock = ["instance-1": 15]

        deletionLogger.recordDeletion(
            itemType: "project",
            itemId: projectId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )

        let deletions = deletionLogger.readDeletions()

        XCTAssertEqual(deletions.count, 1)
        let deletion = deletions.first!
        XCTAssertEqual(deletion.itemType, "project")
        XCTAssertEqual(deletion.itemId, projectId)
    }

    // MARK: - Multiple Deletions Tests

    func testRecordMultipleDeletions() throws {
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)

        // Record multiple deletions
        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: "note-1",
            timestamp: timestamp,
            vectorClock: ["instance-1": 1]
        )

        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: "note-2",
            timestamp: timestamp + 1000,
            vectorClock: ["instance-1": 2]
        )

        deletionLogger.recordDeletion(
            itemType: "task",
            itemId: "task-1",
            timestamp: timestamp + 2000,
            vectorClock: ["instance-1": 3]
        )

        let deletions = deletionLogger.readDeletions()

        XCTAssertEqual(deletions.count, 3, "Should have recorded three deletions")

        // Verify each deletion
        XCTAssertEqual(deletions.filter { $0.itemType == "note" }.count, 2)
        XCTAssertEqual(deletions.filter { $0.itemType == "task" }.count, 1)
    }

    // MARK: - Vector Clock Tests

    func testVectorClockWithSingleInstance() throws {
        let vectorClock = ["instance-1": 42]

        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: "test-note",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: vectorClock
        )

        let deletions = deletionLogger.readDeletions()
        let deletion = deletions.first!

        XCTAssertEqual(deletion.vectorClock.count, 1)
        XCTAssertEqual(deletion.vectorClock["instance-1"], 42)
    }

    func testVectorClockWithMultipleInstances() throws {
        let vectorClock = [
            "instance-1": 10,
            "instance-2": 5,
            "instance-3": 8
        ]

        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: "test-note",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: vectorClock
        )

        let deletions = deletionLogger.readDeletions()
        let deletion = deletions.first!

        XCTAssertEqual(deletion.vectorClock.count, 3)
        XCTAssertEqual(deletion.vectorClock["instance-1"], 10)
        XCTAssertEqual(deletion.vectorClock["instance-2"], 5)
        XCTAssertEqual(deletion.vectorClock["instance-3"], 8)
    }

    func testVectorClockWithEmptyMap() throws {
        let vectorClock: [String: Int] = [:]

        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: "test-note",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: vectorClock
        )

        let deletions = deletionLogger.readDeletions()
        let deletion = deletions.first!

        XCTAssertEqual(deletion.vectorClock.count, 0)
    }

    // MARK: - JSON Format Tests

    func testDeletionLogEntryEncoding() throws {
        let entry = DeletionLogEntry(
            itemType: "note",
            itemId: "test-note",
            timestamp: 1234567890,
            vectorClock: ["instance-1": 5, "instance-2": 3]
        )

        let encoder = JSONEncoder()
        let jsonData = try encoder.encode(entry)
        let jsonString = String(data: jsonData, encoding: .utf8)

        XCTAssertNotNil(jsonString)
        XCTAssertTrue(jsonString!.contains("\"itemType\""))
        XCTAssertTrue(jsonString!.contains("\"itemId\""))
        XCTAssertTrue(jsonString!.contains("\"timestamp\""))
        XCTAssertTrue(jsonString!.contains("\"vectorClock\""))
    }

    func testDeletionLogEntryDecoding() throws {
        let jsonString = """
        {
            "itemType": "task",
            "itemId": "test-task-id",
            "timestamp": 1234567890,
            "vectorClock": {"instance-1": 10, "instance-2": 7}
        }
        """

        let decoder = JSONDecoder()
        let jsonData = jsonString.data(using: .utf8)!
        let entry = try decoder.decode(DeletionLogEntry.self, from: jsonData)

        XCTAssertEqual(entry.itemType, "task")
        XCTAssertEqual(entry.itemId, "test-task-id")
        XCTAssertEqual(entry.timestamp, 1234567890)
        XCTAssertEqual(entry.vectorClock["instance-1"], 10)
        XCTAssertEqual(entry.vectorClock["instance-2"], 7)
    }

    // MARK: - Read All Deletions Tests

    func testReadAllDeletions() throws {
        // This test would require multiple instance files
        // For now, verify readAllDeletions doesn't crash
        let allDeletions = deletionLogger.readAllDeletions()
        XCTAssertNotNil(allDeletions)
    }
}

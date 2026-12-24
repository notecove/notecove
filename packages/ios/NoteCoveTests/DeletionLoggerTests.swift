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
        let vectorClock: [String: VectorClockEntry] = [
            "instance-1": VectorClockEntry(sequence: 5, offset: 1024, file: "instance-1.log"),
            "instance-2": VectorClockEntry(sequence: 3, offset: 512, file: "instance-2.log"),
        ]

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
        let vectorClock: [String: VectorClockEntry] = [
            "instance-1": VectorClockEntry(sequence: 10, offset: 2048, file: "instance-1.log"),
        ]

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
        let vectorClock: [String: VectorClockEntry] = [
            "instance-1": VectorClockEntry(sequence: 7, offset: 512, file: "instance-1.log"),
            "instance-2": VectorClockEntry(sequence: 2, offset: 256, file: "instance-2.log"),
            "instance-3": VectorClockEntry(sequence: 5, offset: 384, file: "instance-3.log"),
        ]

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
        let vectorClock: [String: VectorClockEntry] = [
            "instance-1": VectorClockEntry(sequence: 15, offset: 4096, file: "instance-1.log"),
        ]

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
            vectorClock: ["instance-1": VectorClockEntry(sequence: 1, offset: 100, file: "instance-1.log")]
        )

        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: "note-2",
            timestamp: timestamp + 1000,
            vectorClock: ["instance-1": VectorClockEntry(sequence: 2, offset: 200, file: "instance-1.log")]
        )

        deletionLogger.recordDeletion(
            itemType: "task",
            itemId: "task-1",
            timestamp: timestamp + 2000,
            vectorClock: ["instance-1": VectorClockEntry(sequence: 3, offset: 300, file: "instance-1.log")]
        )

        let deletions = deletionLogger.readDeletions()

        XCTAssertEqual(deletions.count, 3, "Should have recorded three deletions")

        // Verify each deletion
        XCTAssertEqual(deletions.filter { $0.itemType == "note" }.count, 2)
        XCTAssertEqual(deletions.filter { $0.itemType == "task" }.count, 1)
    }

    // MARK: - Vector Clock Tests

    func testVectorClockWithSingleInstance() throws {
        let entry = VectorClockEntry(sequence: 42, offset: 8192, file: "instance-1.1234567890.crdtlog")
        let vectorClock: [String: VectorClockEntry] = ["instance-1": entry]

        deletionLogger.recordDeletion(
            itemType: "note",
            itemId: "test-note",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: vectorClock
        )

        let deletions = deletionLogger.readDeletions()
        let deletion = deletions.first!

        XCTAssertEqual(deletion.vectorClock.count, 1)
        XCTAssertEqual(deletion.vectorClock["instance-1"]?.sequence, 42)
        XCTAssertEqual(deletion.vectorClock["instance-1"]?.offset, 8192)
        XCTAssertEqual(deletion.vectorClock["instance-1"]?.file, "instance-1.1234567890.crdtlog")
    }

    func testVectorClockWithMultipleInstances() throws {
        let vectorClock: [String: VectorClockEntry] = [
            "instance-1": VectorClockEntry(sequence: 10, offset: 1000, file: "instance-1.log"),
            "instance-2": VectorClockEntry(sequence: 5, offset: 500, file: "instance-2.log"),
            "instance-3": VectorClockEntry(sequence: 8, offset: 800, file: "instance-3.log"),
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
        XCTAssertEqual(deletion.vectorClock["instance-1"]?.sequence, 10)
        XCTAssertEqual(deletion.vectorClock["instance-2"]?.sequence, 5)
        XCTAssertEqual(deletion.vectorClock["instance-3"]?.sequence, 8)
    }

    func testVectorClockWithEmptyMap() throws {
        let vectorClock: [String: VectorClockEntry] = [:]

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
            vectorClock: [
                "instance-1": VectorClockEntry(sequence: 5, offset: 1024, file: "instance-1.log"),
                "instance-2": VectorClockEntry(sequence: 3, offset: 512, file: "instance-2.log"),
            ]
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
        // Test JSONL format with the correct nested VC structure
        let jsonString = """
        {
            "itemType": "task",
            "itemId": "test-task-id",
            "timestamp": 1234567890,
            "vectorClock": {
                "instance-1": {"sequence": 10, "offset": 2048, "file": "instance-1.log"},
                "instance-2": {"sequence": 7, "offset": 1024, "file": "instance-2.log"}
            }
        }
        """

        let decoder = JSONDecoder()
        let jsonData = jsonString.data(using: .utf8)!
        let entry = try decoder.decode(DeletionLogEntry.self, from: jsonData)

        XCTAssertEqual(entry.itemType, "task")
        XCTAssertEqual(entry.itemId, "test-task-id")
        XCTAssertEqual(entry.timestamp, 1234567890)
        XCTAssertEqual(entry.vectorClock["instance-1"]?.sequence, 10)
        XCTAssertEqual(entry.vectorClock["instance-2"]?.sequence, 7)
    }

    // MARK: - Read All Deletions Tests

    func testReadAllDeletions() throws {
        // This test would require multiple instance files
        // For now, verify readAllDeletions doesn't crash
        let allDeletions = deletionLogger.readAllDeletions()
        XCTAssertNotNil(allDeletions)
    }

    // MARK: - Nested Vector Clock Format (Regression Tests)
    // These tests verify correct parsing of the desktop-format nested VC JSON:
    // {"instanceId": {"sequence": N, "offset": M, "file": "..."}}
    // Bug: DeletionLogEntry.vectorClock was [String: Int], causing silent parse failure.

    func testParsesNestedVectorClockFromLogLine() throws {
        // A deletion log line written by desktop (or correct iOS) with nested VC JSON
        let vcJson = "{\"macbook-abc123\":{\"sequence\":42,\"offset\":8192,\"file\":\"macbook-abc123.1702234567890.crdtlog\"}}"
        let line = "note|test-note-id|1702234567890|\(vcJson)"

        let entry = DeletionLogEntry.fromPipeDelimited(line)

        XCTAssertNotNil(entry, "Should parse log line with nested VC JSON")
        XCTAssertEqual(entry?.itemType, "note")
        XCTAssertEqual(entry?.itemId, "test-note-id")
        XCTAssertFalse(entry?.vectorClock.isEmpty ?? true, "Vector clock should not be empty after parsing nested VC JSON")
    }

    func testParsesMultiInstanceNestedVectorClock() throws {
        // Two instances in the vector clock
        let vcJson = "{\"macbook-abc\":{\"sequence\":17,\"offset\":2048,\"file\":\"macbook-abc.123.crdtlog\"},\"iphone-xyz\":{\"sequence\":5,\"offset\":1024,\"file\":\"iphone-xyz.456.crdtlog\"}}"
        let line = "task|test-task-id|1702234600000|\(vcJson)"

        let entry = DeletionLogEntry.fromPipeDelimited(line)

        XCTAssertNotNil(entry, "Should parse log line with multi-instance nested VC JSON")
        XCTAssertEqual(entry?.vectorClock.count, 2, "Should have two VC entries")
    }
}

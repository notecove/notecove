import XCTest
@testable import NoteCove

@MainActor
final class ActivityLoggerTests: XCTestCase {
    var tempDir: URL!
    var activityLogger: ActivityLogger!

    override func setUp() async throws {
        try await super.setUp()

        // Create temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        // Reset ActivityLogger state before each test
        // This ensures tests don't see leftover state from other tests
        activityLogger = ActivityLogger.shared
        activityLogger.resetForTesting()
        let activityDir = tempDir.appendingPathComponent("activity")
        activityLogger.configureForTesting(profileId: "test-profile", instanceId: "test-instance", activityDir: activityDir)
    }

    override func tearDown() async throws {
        // Clean up temporary directory
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        try await super.tearDown()
    }

    // MARK: - New Format Tests

    func testRecordNoteActivity() throws {
        let noteId = "test-note-id"
        let sequenceNumber = activityLogger.getNextSequenceNumber(itemType: .note, itemId: noteId)

        activityLogger.recordActivity(itemType: .note, itemId: noteId, sequenceNumber: sequenceNumber)

        // Verify activity was recorded
        XCTAssertEqual(sequenceNumber, 1, "First sequence should be 1")

        let nextSequence = activityLogger.getNextSequenceNumber(itemType: .note, itemId: noteId)
        XCTAssertEqual(nextSequence, 2, "Next sequence should be 2")
    }

    func testRecordTaskActivity() throws {
        let taskId = "test-task-id"
        let sequenceNumber = activityLogger.getNextSequenceNumber(itemType: .task, itemId: taskId)

        activityLogger.recordActivity(itemType: .task, itemId: taskId, sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "First sequence should be 1")

        let nextSequence = activityLogger.getNextSequenceNumber(itemType: .task, itemId: taskId)
        XCTAssertEqual(nextSequence, 2, "Next sequence should be 2")
    }

    func testRecordFolderActivity() throws {
        let folderId = "0" // Singleton items use "0"
        let sequenceNumber = activityLogger.getNextSequenceNumber(itemType: .folder, itemId: folderId)

        activityLogger.recordActivity(itemType: .folder, itemId: folderId, sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "First sequence should be 1")
    }

    func testRecordProjectActivity() throws {
        let projectId = "0" // Singleton items use "0"
        let sequenceNumber = activityLogger.getNextSequenceNumber(itemType: .project, itemId: projectId)

        activityLogger.recordActivity(itemType: .project, itemId: projectId, sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "First sequence should be 1")
    }

    func testRecordMediaNoteActivity() throws {
        let noteId = "test-note-id"
        let ordinal = 0
        let sequenceNumber = activityLogger.getNextSequenceNumber(itemType: .mediaNote, itemId: noteId)

        activityLogger.recordActivity(itemType: .mediaNote, itemId: noteId, sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "First sequence should be 1")
    }

    func testRecordMediaTaskActivity() throws {
        let taskId = "test-task-id"
        let ordinal = 0
        let sequenceNumber = activityLogger.getNextSequenceNumber(itemType: .mediaTask, itemId: taskId)

        activityLogger.recordActivity(itemType: .mediaTask, itemId: taskId, sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "First sequence should be 1")
    }

    func testSequenceNumbersPerItemType() throws {
        let noteId = "test-note"
        let taskId = "test-task"

        // Get sequences for different item types
        let noteSeq1 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: noteId)
        let taskSeq1 = activityLogger.getNextSequenceNumber(itemType: .task, itemId: taskId)
        let noteSeq2 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: noteId)
        let taskSeq2 = activityLogger.getNextSequenceNumber(itemType: .task, itemId: taskId)

        // Verify sequences are tracked independently per item type and ID
        XCTAssertEqual(noteSeq1, 1)
        XCTAssertEqual(taskSeq1, 1)
        XCTAssertEqual(noteSeq2, 2)
        XCTAssertEqual(taskSeq2, 2)
    }

    func testBackwardCompatibleNoteActivity() throws {
        let noteId = "test-note-id"

        // Use legacy convenience method
        let sequenceNumber = activityLogger.getNextSequenceNumber(for: noteId)
        activityLogger.recordNoteActivity(noteId: noteId, sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "Legacy method should still work")

        // Verify it's tracked the same as new format
        let nextSequence = activityLogger.getNextSequenceNumber(itemType: .note, itemId: noteId)
        XCTAssertEqual(nextSequence, 2, "Should continue sequence from legacy method")
    }

    func testTaskActivityConvenienceMethods() throws {
        let taskId = "test-task-convenience"

        // Use task convenience method
        let sequenceNumber = activityLogger.getNextSequenceNumber(forTask: taskId)
        activityLogger.recordTaskActivity(taskId: taskId, sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "Task convenience method should work")

        // Verify it's tracked the same as generic method
        let nextSequence = activityLogger.getNextSequenceNumber(itemType: .task, itemId: taskId)
        XCTAssertEqual(nextSequence, 2, "Should continue sequence from convenience method")
    }

    func testMixedNoteAndTaskActivities() throws {
        let noteId = "test-note-mixed"
        let taskId = "test-task-mixed"

        // Record activities for both notes and tasks in mixed order
        let noteSeq1 = activityLogger.getNextSequenceNumber(for: noteId)
        activityLogger.recordNoteActivity(noteId: noteId, sequenceNumber: noteSeq1)

        let taskSeq1 = activityLogger.getNextSequenceNumber(forTask: taskId)
        activityLogger.recordTaskActivity(taskId: taskId, sequenceNumber: taskSeq1)

        let noteSeq2 = activityLogger.getNextSequenceNumber(for: noteId)
        activityLogger.recordNoteActivity(noteId: noteId, sequenceNumber: noteSeq2)

        let taskSeq2 = activityLogger.getNextSequenceNumber(forTask: taskId)
        activityLogger.recordTaskActivity(taskId: taskId, sequenceNumber: taskSeq2)

        // Verify sequences are independent
        XCTAssertEqual(noteSeq1, 1)
        XCTAssertEqual(taskSeq1, 1)
        XCTAssertEqual(noteSeq2, 2)
        XCTAssertEqual(taskSeq2, 2)

        // Verify line count includes both
        XCTAssertEqual(activityLogger.lineCount, 4, "Should have 4 total activity lines")
    }

    // MARK: - Compaction State Tests

    func testLineCountStartsAtZeroAfterReset() {
        activityLogger.resetForTesting()
        XCTAssertEqual(activityLogger.lineCount, 0, "lineCount should be 0 after reset")
    }

    func testCompactionThreshold() {
        XCTAssertEqual(ActivityLogger.compactionThreshold, 100_000,
                       "Compaction threshold should be 100,000 to match desktop")
    }

    // MARK: - Format Validation Tests

    func testActivityItemTypeRawValues() {
        XCTAssertEqual(ActivityItemType.note.rawValue, "note")
        XCTAssertEqual(ActivityItemType.task.rawValue, "task")
        XCTAssertEqual(ActivityItemType.folder.rawValue, "folder")
        XCTAssertEqual(ActivityItemType.project.rawValue, "project")
        XCTAssertEqual(ActivityItemType.mediaNote.rawValue, "media-note")
        XCTAssertEqual(ActivityItemType.mediaTask.rawValue, "media-task")
    }

    func testSequenceNumberPersistence() throws {
        let noteId = "test-note-persistence"

        // Record multiple activities
        for i in 1...5 {
            let seq = activityLogger.getNextSequenceNumber(itemType: .note, itemId: noteId)
            XCTAssertEqual(seq, i, "Sequence should increment correctly")
            activityLogger.recordActivity(itemType: .note, itemId: noteId, sequenceNumber: seq)
        }

        // Next sequence should be 6
        let nextSeq = activityLogger.getNextSequenceNumber(itemType: .note, itemId: noteId)
        XCTAssertEqual(nextSeq, 6, "Sequence should continue after multiple recordings")
    }
}

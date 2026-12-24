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

    func testRecordMediaNoteActivityWithAttachmentId() throws {
        let noteId = "test-note-id"
        let attachmentId = "abc123def456ghi789"

        activityLogger.recordMediaActivity(itemType: .mediaNote, itemId: noteId, attachmentId: attachmentId)

        // Verify the log line contains attachmentId, not a sequence number
        guard let logPath = activityLogger.getLogPath() else {
            XCTFail("Log file URL should be set")
            return
        }
        let content = try String(contentsOf: logPath, encoding: .utf8)
        XCTAssertEqual(content, "media-note|test-note-id|abc123def456ghi789\n")
    }

    func testRecordMediaTaskActivityWithAttachmentId() throws {
        let taskId = "test-task-id"
        let attachmentId = "01j3k5m7n9p1q3r5s7t9v1w3x5"

        activityLogger.recordMediaActivity(itemType: .mediaTask, itemId: taskId, attachmentId: attachmentId)

        // Verify the log line contains attachmentId, not a sequence number
        guard let logPath = activityLogger.getLogPath() else {
            XCTFail("Log file URL should be set")
            return
        }
        let content = try String(contentsOf: logPath, encoding: .utf8)
        XCTAssertEqual(content, "media-task|test-task-id|01j3k5m7n9p1q3r5s7t9v1w3x5\n")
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

    // MARK: - Folder Convenience Method Tests

    func testFolderActivityConvenienceMethods() throws {
        // Use folder convenience methods
        let sequenceNumber = activityLogger.getNextFolderSequenceNumber()
        activityLogger.recordFolderActivity(sequenceNumber: sequenceNumber)

        XCTAssertEqual(sequenceNumber, 1, "First folder sequence should be 1")

        // Verify it's tracked the same as generic method with itemId "0"
        let nextSequence = activityLogger.getNextSequenceNumber(itemType: .folder, itemId: "0")
        XCTAssertEqual(nextSequence, 2, "Should continue sequence from convenience method")
    }

    func testFolderActivityMultipleOperations() throws {
        // Simulate multiple folder operations (create, rename, move, delete, reorder)
        for i in 1...5 {
            let seq = activityLogger.getNextFolderSequenceNumber()
            XCTAssertEqual(seq, i, "Folder sequence should increment to \(i)")
            activityLogger.recordFolderActivity(sequenceNumber: seq)
        }

        // Verify line count
        XCTAssertEqual(activityLogger.lineCount, 5, "Should have 5 folder activity lines")

        // Verify the activity log file contents
        guard let logPath = activityLogger.getLogPath() else {
            XCTFail("Activity log path should exist")
            return
        }

        let content = try String(contentsOf: logPath, encoding: .utf8)
        let lines = content.split(separator: "\n")
        XCTAssertEqual(lines.count, 5)

        for (i, line) in lines.enumerated() {
            let expected = "folder|0|\(i + 1)"
            XCTAssertEqual(String(line), expected, "Line \(i) should be '\(expected)'")
        }
    }

    func testFolderActivityIndependentFromNoteAndTask() throws {
        // Record activities for notes, tasks, and folders
        let noteSeq = activityLogger.getNextSequenceNumber(for: "test-note")
        activityLogger.recordNoteActivity(noteId: "test-note", sequenceNumber: noteSeq)

        let folderSeq = activityLogger.getNextFolderSequenceNumber()
        activityLogger.recordFolderActivity(sequenceNumber: folderSeq)

        let taskSeq = activityLogger.getNextSequenceNumber(forTask: "test-task")
        activityLogger.recordTaskActivity(taskId: "test-task", sequenceNumber: taskSeq)

        // All should be independent at sequence 1
        XCTAssertEqual(noteSeq, 1)
        XCTAssertEqual(folderSeq, 1)
        XCTAssertEqual(taskSeq, 1)

        // Total line count
        XCTAssertEqual(activityLogger.lineCount, 3)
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

    // MARK: - Compaction Behavior Tests

    func testCompactionTriggeredAtThreshold() throws {
        var compactionCalled = false
        activityLogger.compactFunctionOverride = { _ in
            compactionCalled = true
            return (compacted: "note|test-note|1\n", lineCount: 1)
        }

        // Record one entry to create the file
        let seq1 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "setup")
        activityLogger.recordActivity(itemType: .note, itemId: "setup", sequenceNumber: seq1)
        XCTAssertFalse(compactionCalled, "Should not compact with 1 entry")

        // Set to threshold - 1 so next record hits exactly the threshold
        activityLogger.setLineCountForTesting(ActivityLogger.compactionThreshold - 1)

        let seq2 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "trigger")
        activityLogger.recordActivity(itemType: .note, itemId: "trigger", sequenceNumber: seq2)

        XCTAssertTrue(compactionCalled, "Compaction should trigger when lineCount reaches threshold")
    }

    func testCompactionCreatesNewFileAndDeletesOld() throws {
        // Record one entry to create the file
        let seq1 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "setup")
        activityLogger.recordActivity(itemType: .note, itemId: "setup", sequenceNumber: seq1)
        let oldPath = activityLogger.getLogPath()!
        XCTAssertTrue(FileManager.default.fileExists(atPath: oldPath.path), "Old file should exist before compaction")

        activityLogger.compactFunctionOverride = { _ in
            return (compacted: "note|a|1\n", lineCount: 1)
        }
        activityLogger.setLineCountForTesting(ActivityLogger.compactionThreshold - 1)

        let seq2 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "trigger")
        activityLogger.recordActivity(itemType: .note, itemId: "trigger", sequenceNumber: seq2)

        let newPath = activityLogger.getLogPath()!
        XCTAssertNotEqual(oldPath.path, newPath.path, "Log path should change to a new file after compaction")
        XCTAssertTrue(FileManager.default.fileExists(atPath: newPath.path), "New compacted file should exist")
        XCTAssertFalse(FileManager.default.fileExists(atPath: oldPath.path), "Old file should be deleted after compaction")
    }

    func testCompactionUpdatesLineCount() throws {
        let seq1 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "setup")
        activityLogger.recordActivity(itemType: .note, itemId: "setup", sequenceNumber: seq1)

        activityLogger.compactFunctionOverride = { _ in
            return (compacted: "note|a|1\nnote|b|2\nnote|c|3\n", lineCount: 3)
        }
        activityLogger.setLineCountForTesting(ActivityLogger.compactionThreshold - 1)

        let seq2 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "trigger")
        activityLogger.recordActivity(itemType: .note, itemId: "trigger", sequenceNumber: seq2)

        XCTAssertEqual(activityLogger.lineCount, 3,
                       "lineCount should reflect the count returned by the compact function")
    }

    func testCompactionReentrancySafe() throws {
        var compactionCallCount = 0
        activityLogger.compactFunctionOverride = { [weak activityLogger] _ in
            compactionCallCount += 1
            // Attempt re-entry — should be blocked by isCompacting
            activityLogger?.compact()
            return (compacted: "note|a|1\n", lineCount: 1)
        }

        let seq1 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "setup")
        activityLogger.recordActivity(itemType: .note, itemId: "setup", sequenceNumber: seq1)
        activityLogger.setLineCountForTesting(ActivityLogger.compactionThreshold - 1)

        let seq2 = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "trigger")
        activityLogger.recordActivity(itemType: .note, itemId: "trigger", sequenceNumber: seq2)

        XCTAssertEqual(compactionCallCount, 1, "compact() should not re-enter while already compacting")
    }

    func testCompactionNotTriggeredBelowThreshold() throws {
        var compactionCalled = false
        activityLogger.compactFunctionOverride = { _ in
            compactionCalled = true
            return nil
        }

        for i in 1...1000 {
            let seq = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "note-\(i)")
            activityLogger.recordActivity(itemType: .note, itemId: "note-\(i)", sequenceNumber: seq)
        }

        XCTAssertFalse(compactionCalled, "Compaction should not trigger below threshold of 100,000")
        XCTAssertEqual(activityLogger.lineCount, 1000)
    }

    func testMediaActivityCompactionTrigger() throws {
        var compactionCalled = false
        activityLogger.compactFunctionOverride = { _ in
            compactionCalled = true
            return (compacted: "media-note|n1|att1\n", lineCount: 1)
        }

        activityLogger.recordMediaActivity(itemType: .mediaNote, itemId: "setup", attachmentId: "setup-att")
        activityLogger.setLineCountForTesting(ActivityLogger.compactionThreshold - 1)
        activityLogger.recordMediaActivity(itemType: .mediaNote, itemId: "note-1", attachmentId: "attachment-abc")

        XCTAssertTrue(compactionCalled, "Compaction should trigger from recordMediaActivity when at threshold")
    }

    func testResetForTestingClearsCompactOverride() throws {
        activityLogger.compactFunctionOverride = { _ in
            return (compacted: "note|a|1\n", lineCount: 1)
        }
        XCTAssertNotNil(activityLogger.compactFunctionOverride, "Override should be set before reset")

        activityLogger.resetForTesting()

        XCTAssertNil(activityLogger.compactFunctionOverride, "resetForTesting() should clear compactFunctionOverride")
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

    // MARK: - Torn Trailing Line Tests

    /// Seed a fresh activity dir with one timestamped log for test-profile/test-instance, then
    /// simulate an app restart (reset + configure) against it.
    private func restart(withExistingLog content: String) throws -> (dir: URL, seeded: URL) {
        let dir = tempDir.appendingPathComponent("torn-activity-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let seeded = dir.appendingPathComponent("test-profile.test-instance.1706123456789.log")
        try content.write(to: seeded, atomically: true, encoding: .utf8)

        activityLogger.resetForTesting()
        activityLogger.configureForTesting(profileId: "test-profile", instanceId: "test-instance", activityDir: dir)
        return (dir, seeded)
    }

    private func logFiles(in dir: URL) throws -> [String] {
        try FileManager.default.contentsOfDirectory(atPath: dir.path)
            .filter { $0.hasSuffix(".log") }
            .sorted()
    }

    /// A crash mid-append leaves a last line with no "\n". Appending to it would join the next
    /// entry onto the partial line and readers would lose both. The logger must start a new file,
    /// leave the torn one untouched, and keep the sequence numbers it already knew about.
    func testTornTrailingLineStartsNewFile() throws {
        let torn = "note|n1|1\nnote|n1|2\nnote|n1|"
        let (dir, seeded) = try restart(withExistingLog: torn)

        let seq = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "n1")
        XCTAssertEqual(seq, 3, "Sequence numbers from the torn file's complete lines must be kept")
        activityLogger.recordActivity(itemType: .note, itemId: "n1", sequenceNumber: seq)

        let files = try logFiles(in: dir)
        XCTAssertEqual(files.count, 2, "A new activity file should have been started")
        XCTAssertEqual(try String(contentsOf: seeded, encoding: .utf8), torn, "Torn file must not be appended to")

        let newName = try XCTUnwrap(files.first { $0 != seeded.lastPathComponent })
        XCTAssertGreaterThan(newName, seeded.lastPathComponent, "New file must sort after the torn file")
        XCTAssertEqual(
            try String(contentsOf: dir.appendingPathComponent(newName), encoding: .utf8),
            "note|n1|3\n"
        )
        XCTAssertEqual(activityLogger.lineCount, 1, "lineCount tracks the new file")
    }

    func testNewlineTerminatedLogIsReused() throws {
        let (dir, seeded) = try restart(withExistingLog: "note|n1|1\nnote|n1|2\n")

        let seq = activityLogger.getNextSequenceNumber(itemType: .note, itemId: "n1")
        activityLogger.recordActivity(itemType: .note, itemId: "n1", sequenceNumber: seq)

        XCTAssertEqual(try logFiles(in: dir), [seeded.lastPathComponent])
        XCTAssertEqual(try String(contentsOf: seeded, encoding: .utf8), "note|n1|1\nnote|n1|2\nnote|n1|3\n")
    }
}

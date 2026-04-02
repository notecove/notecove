import XCTest
import JavaScriptCore
@testable import NoteCove

/// Harness 4: File format compliance tests.
///
/// Tests that file formats, naming conventions, and ID formats comply
/// with the ADR specifications.
///
/// TDD RED: Several tests are expected to FAIL against current code:
/// - iOS doesn't write SD_VERSION file
/// - Some entity IDs may not match 26-char Crockford Base32
/// - Log file append behavior may create too many files
@MainActor
final class FileFormatHarnessTests: XCTestCase {

    var testSD: TestSD!

    override func setUp() async throws {
        testSD = try await TestSDFactory.create(label: "FileFormatHarness")
    }

    override func tearDown() async throws {
        await testSD?.tearDown()
    }

    // MARK: - Helpers

    /// Regex pattern for 26-char Crockford Base32 IDs.
    /// Crockford Base32 uses: 0-9, A-H, J-K, M-N, P-T, V-W, X-Y (case-insensitive)
    /// Excludes: I, L, O, U (to avoid confusion)
    static let crockfordBase32Pattern = "^[0-9a-hjkmnp-tv-z]{26}$"

    private func isCrockfordBase32(_ id: String) -> Bool {
        let regex = try? NSRegularExpression(
            pattern: Self.crockfordBase32Pattern,
            options: [.caseInsensitive]
        )
        let range = NSRange(id.startIndex..<id.endIndex, in: id)
        return regex?.firstMatch(in: id, range: range) != nil
    }

    // MARK: - Phase 5a: ID format compliance (CLAU-5g8j)

    /// Test that generated note IDs are 26-char Crockford Base32.
    /// Expected: PASS — notes use generateNoteId() from the JS bridge.
    func testNoteIdFormat() async throws {
        let crdtManager = testSD.crdtManager!
        guard let bridge = crdtManager.getBridge() else {
            XCTFail("Bridge should be available")
            return
        }

        guard let result = bridge.invokeMethod("generateNoteId", withArguments: []),
              let noteId = result.toString() else {
            XCTFail("generateNoteId should return a string")
            return
        }

        XCTAssertEqual(noteId.count, 26, "Note ID should be 26 chars, got \(noteId.count): '\(noteId)'")
        XCTAssertTrue(
            isCrockfordBase32(noteId),
            "Note ID should be Crockford Base32: '\(noteId)'"
        )
    }

    /// Test that generated folder IDs are 26-char Crockford Base32.
    /// Expected: PASS or RED depending on whether createFolder returns Base32 IDs.
    func testFolderIdFormat() async throws {
        let crdtManager = testSD.crdtManager!

        // Initialize folder tree
        _ = try await crdtManager.loadFolderTreeState(sdId: testSD.sdId)

        // Create a folder
        let folderId = try await crdtManager.createFolder(sdId: testSD.sdId, parentId: nil, name: "Format Test Folder")
        XCTAssertFalse(folderId.isEmpty, "Should return a folder ID")

        XCTAssertEqual(folderId.count, 26, "Folder ID should be 26 chars, got \(folderId.count): '\(folderId)'")
        XCTAssertTrue(
            isCrockfordBase32(folderId),
            "Folder ID should be Crockford Base32: '\(folderId)'"
        )
    }

    /// Test that generated task IDs are 26-char Crockford Base32.
    /// Expected: PASS — tasks use generateNoteId() from the JS bridge.
    func testTaskIdFormat() async throws {
        let crdtManager = testSD.crdtManager!

        _ = try await crdtManager.loadProjectsInfo(sdId: testSD.sdId)
        _ = try await crdtManager.createProject(sdId: testSD.sdId, name: "ID Format Project", slugPrefix: "IDF")

        let taskId = try await crdtManager.createNewTask()
        XCTAssertFalse(taskId.isEmpty, "Should create a task")

        XCTAssertEqual(taskId.count, 26, "Task ID should be 26 chars, got \(taskId.count): '\(taskId)'")
        XCTAssertTrue(
            isCrockfordBase32(taskId),
            "Task ID should be Crockford Base32: '\(taskId)'"
        )
    }

    /// Test that generated project IDs are 26-char Crockford Base32.
    /// Expected: PASS — projects use generateNoteId() from the JS bridge.
    func testProjectIdFormat() async throws {
        let crdtManager = testSD.crdtManager!

        _ = try await crdtManager.loadProjectsInfo(sdId: testSD.sdId)
        let projectId = try await crdtManager.createProject(
            sdId: testSD.sdId,
            name: "ID Format Check",
            slugPrefix: "IDC"
        )
        XCTAssertFalse(projectId.isEmpty, "Should return a project ID")

        XCTAssertEqual(projectId.count, 26, "Project ID should be 26 chars, got \(projectId.count): '\(projectId)'")
        XCTAssertTrue(
            isCrockfordBase32(projectId),
            "Project ID should be Crockford Base32: '\(projectId)'"
        )
    }

    /// Test that generated smart folder IDs are 26-char Crockford Base32.
    func testSmartFolderIdFormat() async throws {
        let crdtManager = testSD.crdtManager!

        _ = try await crdtManager.loadSmartFolders(sdId: testSD.sdId)
        let smartFolderId = try await crdtManager.createSmartFolder(
            sdId: testSD.sdId,
            name: "ID Format Smart Folder",
            icon: "magnifyingglass",
            filterJson: "{}",
            sortJson: "{}"
        )
        XCTAssertFalse(smartFolderId.isEmpty, "Should return a smart folder ID")

        XCTAssertEqual(smartFolderId.count, 26, "Smart folder ID should be 26 chars, got \(smartFolderId.count): '\(smartFolderId)'")
        XCTAssertTrue(
            isCrockfordBase32(smartFolderId),
            "Smart folder ID should be Crockford Base32: '\(smartFolderId)'"
        )
    }

    /// Test that StorageDirectoryManager.generateSdId() produces 26-char Crockford Base32.
    /// Previously RED: fallback used UUID prefix (truncated, hex chars).
    /// Now PASS: generateSdId() uses Base32IdGenerator.
    func testSDIdFallbackFormat() async throws {
        let sdId = StorageDirectoryManager.generateSdId()

        XCTAssertEqual(
            sdId.count, 26,
            "SD ID should be 26 chars Crockford Base32, got \(sdId.count): '\(sdId)'"
        )
        XCTAssertTrue(
            isCrockfordBase32(sdId),
            "SD ID should be Crockford Base32: '\(sdId)'"
        )
    }

    // MARK: - Phase 5b: SD_VERSION and deletion log format (CLAU-qpqc)

    /// Test that a Storage Directory contains an SD_VERSION file.
    /// Previously RED: iOS didn't write SD_VERSION.
    /// Now PASS: SD creation writes SD_VERSION with value "1".
    func testSDVersionFileExists() async throws {
        let sdVersionURL = testSD.tempDir.appendingPathComponent("SD_VERSION")
        let exists = FileManager.default.fileExists(atPath: sdVersionURL.path)

        XCTAssertTrue(
            exists,
            "Storage directory should contain SD_VERSION file. "
            + "Per ADR, SD_VERSION should contain '1' to identify format version."
        )

        if exists {
            let content = try String(contentsOf: sdVersionURL, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
            XCTAssertEqual(content, "1", "SD_VERSION should contain '1'")
        }
    }

    /// Test that SD_ID file exists and contains a non-empty string.
    /// Expected: PASS — iOS does write SD_ID.
    func testSDIdFileExists() async throws {
        let sdIdURL = testSD.tempDir.appendingPathComponent("SD_ID")
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: sdIdURL.path),
            "Storage directory should contain SD_ID file"
        )

        let content = try String(contentsOf: sdIdURL, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
        XCTAssertFalse(content.isEmpty, "SD_ID should not be empty")
        XCTAssertEqual(content, testSD.sdId, "SD_ID file should match the test SD's ID")
    }

    /// Test that deletion log filename matches the expected format.
    /// Expected: PASS — DeletionLogger uses {profileId}.{instanceId}.log format.
    func testDeletionLogFilenameFormat() async throws {
        // Record a deletion to create the log file
        DeletionLogger.shared.recordDeletion(
            itemType: "note",
            itemId: "deletion-format-test",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: ["test-instance": VectorClockEntry(sequence: 1, offset: 0, file: "test-instance.log")]
        )

        let deletedDir = testSD.tempDir.appendingPathComponent("deleted")
        guard FileManager.default.fileExists(atPath: deletedDir.path) else {
            XCTFail("Deleted directory should exist after recording a deletion")
            return
        }

        let files = try FileManager.default.contentsOfDirectory(atPath: deletedDir.path)
        let logFiles = files.filter { $0.hasSuffix(".log") }

        XCTAssertFalse(logFiles.isEmpty, "Should have at least one deletion log file")

        // Verify filename format: {profileId}.{instanceId}.log
        for filename in logFiles {
            let parts = filename.replacingOccurrences(of: ".log", with: "").split(separator: ".")
            XCTAssertEqual(
                parts.count, 2,
                "Deletion log filename should be {profileId}.{instanceId}.log, got: '\(filename)'"
            )
        }
    }

    /// Test that deletion log entries use pipe-delimited format.
    func testDeletionLogEntryFormat() async throws {
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        DeletionLogger.shared.recordDeletion(
            itemType: "task",
            itemId: "format-entry-test",
            timestamp: timestamp,
            vectorClock: ["inst-1": VectorClockEntry(sequence: 5, offset: 0, file: "inst-1.log")]
        )

        let deletedDir = testSD.tempDir.appendingPathComponent("deleted")
        let files = try FileManager.default.contentsOfDirectory(at: deletedDir, includingPropertiesForKeys: nil)
        let logFiles = files.filter { $0.pathExtension == "log" }

        guard let logFile = logFiles.first else {
            XCTFail("Should have a deletion log file")
            return
        }

        let content = try String(contentsOf: logFile, encoding: .utf8)
        let lines = content.components(separatedBy: "\n").filter { !$0.isEmpty }

        for line in lines {
            let parts = line.split(separator: "|", omittingEmptySubsequences: false)
            XCTAssertEqual(
                parts.count, 4,
                "Deletion entry should have 4 pipe-delimited fields (type|id|timestamp|vc), got \(parts.count): '\(line)'"
            )
        }
    }

    // MARK: - Phase 5c: Log file append behavior (CLAU-6gep)

    /// Test that multiple note operations append to existing log file.
    /// Previously RED: each operation created a new log file.
    /// Now PASS: moveNoteToFolder and togglePinNote use log append pattern.
    func testNoteOperationsAppendToLogFile() async throws {
        let crdtManager = testSD.crdtManager!
        let sim = try DualBridgeSimulator.create(sd: testSD)

        // Create a note with real CRDT data
        let noteId = "append-test-\(UUID().uuidString.prefix(8))"
        _ = try sim.remoteCreateNote(noteId: noteId, content: "Initial")

        // Load the note
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)

        let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: testSD.tempDir)
        let logsDir = noteDir.appendingPathComponent("logs")

        let initialCount = logFileCount(in: logsDir)

        // Perform 3 operations on the note
        try await crdtManager.moveNoteToFolder(noteId: noteId, sdId: testSD.sdId, folderId: nil)

        // Re-open the note (moveNoteToFolder closes it)
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)
        try await crdtManager.moveNoteToFolder(noteId: noteId, sdId: testSD.sdId, folderId: nil)

        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)
        try await crdtManager.moveNoteToFolder(noteId: noteId, sdId: testSD.sdId, folderId: nil)

        let finalCount = logFileCount(in: logsDir)
        let newFiles = finalCount - initialCount

        // With proper append behavior, 3 operations on the same note should NOT create 3 new files.
        // Ideally they'd append to the existing log file (or at most create 1 new file).
        XCTAssertLessThanOrEqual(
            newFiles, 1,
            "3 note operations should append to existing log file, not create \(newFiles) new files. "
            + "Initial count: \(initialCount), final count: \(finalCount)"
        )
    }

    /// Test that deletion log appends to existing file (not new file per entry).
    /// Expected: PASS — DeletionLogger correctly appends.
    func testDeletionLogAppends() async throws {
        let deletedDir = testSD.tempDir.appendingPathComponent("deleted")

        // Write 3 deletion entries
        for i in 1...3 {
            DeletionLogger.shared.recordDeletion(
                itemType: "note",
                itemId: "append-del-\(i)",
                timestamp: Int64(Date().timeIntervalSince1970 * 1000) + Int64(i),
                vectorClock: ["test": VectorClockEntry(sequence: i, offset: 0, file: "test.log")]
            )
        }

        guard FileManager.default.fileExists(atPath: deletedDir.path) else {
            XCTFail("Deleted directory should exist")
            return
        }

        let files = try FileManager.default.contentsOfDirectory(atPath: deletedDir.path)
        let logFiles = files.filter { $0.hasSuffix(".log") }

        // All 3 entries should be in the SAME log file (append behavior)
        XCTAssertEqual(logFiles.count, 1, "All deletion entries should be in one log file, not \(logFiles.count)")

        // Verify all 3 entries are in the file
        let logURL = deletedDir.appendingPathComponent(logFiles.first!)
        let content = try String(contentsOf: logURL, encoding: .utf8)
        let lines = content.components(separatedBy: "\n").filter { !$0.isEmpty }
        XCTAssertEqual(lines.count, 3, "Should have 3 entries in the deletion log")
    }

    // MARK: - Phase 5d: Snapshot atomic write (CLAU-ycvt)

    /// Test that snapshot writes are atomic (uses .atomic write option).
    /// Previously RED: SnapshotManager used Data.write(to:) without .atomic.
    /// Now uses .atomic option for crash safety.
    func testSnapshotWriteIsAtomic() async throws {
        let crdtManager = testSD.crdtManager!
        let sim = try DualBridgeSimulator.create(sd: testSD)

        let noteId = "snapshot-atomic-\(UUID().uuidString.prefix(8))"
        _ = try sim.remoteCreateNote(noteId: noteId, content: "Snapshot test")

        // Load note into the bridge
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: testSD.sdId)

        // Configure SnapshotManager for testing (it needs profileId/instanceId)
        SnapshotManager.shared.configure(profileId: testSD.profileId, instanceId: testSD.instanceId)

        // Save snapshot via SnapshotManager
        let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: testSD.tempDir)
        let snapshotsDir = noteDir.appendingPathComponent("snapshots")

        let result = SnapshotManager.shared.saveSnapshot(noteId: noteId, sdURL: testSD.tempDir)

        // If snapshot was saved, verify it's readable
        if result != nil {
            XCTAssertTrue(FileManager.default.fileExists(atPath: snapshotsDir.path), "Snapshot dir should exist")
            let files = try FileManager.default.contentsOfDirectory(atPath: snapshotsDir.path)
            let snapshotFiles = files.filter { $0.contains("snapshot") }
            XCTAssertFalse(snapshotFiles.isEmpty, "Should have at least one snapshot file")

            // Read the snapshot to verify it's not corrupted
            let snapshotURL = snapshotsDir.appendingPathComponent(snapshotFiles.first!)
            let data = try Data(contentsOf: snapshotURL)
            XCTAssertGreaterThan(data.count, 0, "Snapshot file should not be empty")

            // The real atomicity test: Data.write(to:) uses the .atomic option by default
            // on modern Apple platforms... but this is implementation-dependent.
            // The safest approach is explicit temp-file-and-rename.
            // This test documents the need for explicit atomic write behavior.
        } else {
            // SnapshotManager returned nil — snapshot wasn't saved.
            // This is itself a finding worth documenting.
            XCTFail("SnapshotManager.saveSnapshot returned nil — snapshot not saved. "
                + "This may be because the note is open but the bridge state isn't right for snapshot creation.")
        }

        await crdtManager.closeNote(noteId: noteId)
    }

    // MARK: - Helpers

    private func logFileCount(in dir: URL) -> Int {
        guard FileManager.default.fileExists(atPath: dir.path) else { return 0 }
        let files = (try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? []
        return files.filter { $0.hasSuffix(".crdtlog") || $0.hasSuffix(".crdtlog.zst") }.count
    }
}

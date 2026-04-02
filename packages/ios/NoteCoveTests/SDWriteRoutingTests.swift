import XCTest
@testable import NoteCove

/// Tests that CRDT write operations route to the correct Storage Directory (SD),
/// not to whichever SD happens to be the "active" directory.
///
/// Bug: Many write operations use `concurrentActiveDirectory` to determine where
/// to write files, instead of using the item's actual SD. This causes data
/// corruption when the user switches the active SD while editing.
@MainActor
final class SDWriteRoutingTests: XCTestCase {
    var sdA: TestSD!
    var sdBDir: URL!
    var sdBId: String!
    var crdtManager: CRDTManager!

    override func setUp() async throws {
        // Create SD-A with full infrastructure (DB, CRDT, loggers)
        sdA = try await TestSDFactory.create(label: "SDRouting-A")
        crdtManager = sdA.crdtManager!

        // Create SD-B as a second registered SD (minimal — just temp dir + registration)
        sdBId = "test-sd-B-\(UUID().uuidString.prefix(8))"
        sdBDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("SDRouting-B-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: sdBDir, withIntermediateDirectories: true)

        // Create required subdirectories in SD-B
        for subdir in ["notes", "tasks", "folders/logs", "projects/logs", "activity", "deleted"] {
            try FileManager.default.createDirectory(
                at: sdBDir.appendingPathComponent(subdir),
                withIntermediateDirectories: true
            )
        }

        // Register SD-B (this also sets it as active, which is what we want to test)
        StorageDirectoryManager.shared.setTestDirectory(url: sdBDir, id: sdBId)
        // SD-B is now activeDirectory, but SD-A is still registered
    }

    override func tearDown() async throws {
        await sdA?.tearDown()
        try? FileManager.default.removeItem(at: sdBDir)
    }

    // MARK: - Helpers

    /// Create a note in SD-A and return its ID.
    /// SD-B is set as active after creation to test routing.
    private func createNoteInSDA() async throws -> String {
        StorageDirectoryManager.shared.setTestDirectory(url: sdA.tempDir, id: sdA.sdId)
        let noteId = try await crdtManager.createNewNote()
        StorageDirectoryManager.shared.setTestDirectory(url: sdBDir, id: sdBId)
        return noteId
    }

    /// Count .crdtlog files in a directory (non-recursive)
    private func countLogFiles(in dir: URL) -> Int {
        guard let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else {
            return 0
        }
        return files.filter { $0.lastPathComponent.hasSuffix(".crdtlog") }.count
    }

    /// Total size (in bytes) of all .crdtlog files in a directory.
    private func totalLogSize(in dir: URL) -> UInt64 {
        guard let files = try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.fileSizeKey]) else {
            return 0
        }
        return files
            .filter { $0.lastPathComponent.hasSuffix(".crdtlog") }
            .compactMap { try? $0.resourceValues(forKeys: [.fileSizeKey]).fileSize }
            .reduce(0) { $0 + UInt64($1) }
    }

    // MARK: - saveNoteUpdate

    /// BUG: saveNoteUpdate writes to the active SD instead of the note's actual SD.
    /// After creating a note in SD-A and switching active to SD-B, the update should
    /// still be written to SD-A.
    func testSaveNoteUpdateWritesToCorrectSD() async throws {
        // Create note in SD-A, then switch active to SD-B
        StorageDirectoryManager.shared.setTestDirectory(url: sdA.tempDir, id: sdA.sdId)
        let noteId = try await crdtManager.createNewNote()
        StorageDirectoryManager.shared.setTestDirectory(url: sdBDir, id: sdBId)

        // Verify: SD-B is active, note was created in SD-A
        XCTAssertEqual(StorageDirectoryManager.shared.activeDirectory?.id, sdBId)

        // Load the note for editing (mirrors NoteEditorView opening a note)
        _ = try await crdtManager.loadNoteStateForEditor(noteId: noteId, sdId: sdA.sdId)

        // Generate a valid CRDT update by toggling the pin state
        guard let result = crdtManager.bridge!.invokeMethod("setPinned", withArguments: [noteId, true]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate update via setPinned")
        }

        // Measure log size in SD-A before the save
        let noteLogsInA = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdA.tempDir)
            .appendingPathComponent("logs")
        let sizeBefore = totalLogSize(in: noteLogsInA)
        XCTAssertGreaterThan(sizeBefore, 0, "createNewNote should have written an initial log file")

        // Call saveNoteUpdate with SD-A's sdId — should write to SD-A regardless of activeDirectory
        try await crdtManager.saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdA.sdId)

        // The update should have increased the log size in SD-A (appends to existing file)
        let sizeAfter = totalLogSize(in: noteLogsInA)
        XCTAssertGreaterThan(sizeAfter, sizeBefore,
            "saveNoteUpdate should append data to SD-A logs. Size before: \(sizeBefore), after: \(sizeAfter)")

        // The update should NOT be in SD-B
        let noteLogsInB = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdBDir)
            .appendingPathComponent("logs")
        let logCountB = countLogFiles(in: noteLogsInB)
        XCTAssertEqual(logCountB, 0,
            "saveNoteUpdate should NOT write to SD-B (wrong SD), but found \(logCountB) log files")

        await crdtManager.closeNote(noteId: noteId)
    }

    // MARK: - saveTaskUpdate

    /// BUG: saveTaskUpdate writes to the active SD instead of the task's actual SD.
    func testSaveTaskUpdateWritesToCorrectSD() async throws {
        // Create task in SD-A, then switch active to SD-B
        StorageDirectoryManager.shared.setTestDirectory(url: sdA.tempDir, id: sdA.sdId)
        let taskId = try await crdtManager.createNewTask()
        StorageDirectoryManager.shared.setTestDirectory(url: sdBDir, id: sdBId)

        XCTAssertEqual(StorageDirectoryManager.shared.activeDirectory?.id, sdBId)

        // Load the task for editing (mirrors TaskDetailView opening a task)
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: sdA.sdId)

        // Generate a valid CRDT update by toggling the pin state
        guard let result = crdtManager.bridge!.invokeMethod("setPinned", withArguments: [taskId, true]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate update via setPinned")
        }

        // Measure log size in SD-A before the save
        let taskLogsInA = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdA.tempDir)
            .appendingPathComponent("logs")
        let sizeBefore = totalLogSize(in: taskLogsInA)
        XCTAssertGreaterThan(sizeBefore, 0, "createNewTask should have written an initial log file")

        try await crdtManager.saveTaskUpdate(taskId: taskId, updateBase64: updateBase64, sdId: sdA.sdId)

        // The update should have increased the log size in SD-A
        let sizeAfter = totalLogSize(in: taskLogsInA)
        XCTAssertGreaterThan(sizeAfter, sizeBefore,
            "saveTaskUpdate should append data to SD-A logs. Size before: \(sizeBefore), after: \(sizeAfter)")

        // NOT in SD-B
        let taskLogsInB = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdBDir)
            .appendingPathComponent("logs")
        let logCountB = countLogFiles(in: taskLogsInB)
        XCTAssertEqual(logCountB, 0,
            "saveTaskUpdate should NOT write to SD-B (wrong SD), but found \(logCountB) log files")

        await crdtManager.closeTask(taskId: taskId)
    }

    // MARK: - moveNoteToFolder

    /// BUG: moveNoteToFolder uses activeDirectory to resolve the SD path.
    func testMoveNoteToFolderWritesToCorrectSD() async throws {
        let noteId = try await createNoteInSDA()

        XCTAssertEqual(StorageDirectoryManager.shared.activeDirectory?.id, sdBId)

        // Measure log size in SD-A before the move
        let noteLogsInA = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdA.tempDir)
            .appendingPathComponent("logs")
        let sizeBefore = totalLogSize(in: noteLogsInA)
        XCTAssertGreaterThan(sizeBefore, 0, "createNewNote should have written an initial log file")

        try await crdtManager.moveNoteToFolder(noteId: noteId, sdId: sdA.sdId, folderId: "some-folder")

        // The move update should have increased the log size in SD-A
        let sizeAfter = totalLogSize(in: noteLogsInA)
        XCTAssertGreaterThan(sizeAfter, sizeBefore,
            "moveNoteToFolder should append data to SD-A logs. Size before: \(sizeBefore), after: \(sizeAfter)")

        // NOT in SD-B
        let noteLogsInB = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdBDir)
            .appendingPathComponent("logs")
        let logCountB = countLogFiles(in: noteLogsInB)
        XCTAssertEqual(logCountB, 0,
            "moveNoteToFolder should NOT write to SD-B, but found \(logCountB) log files")
    }
}

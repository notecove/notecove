import XCTest
@testable import NoteCove

/// Integration tests verifying that note and task creation produces
/// the correct directory structure on disk (logs/, snapshots/, attachments/).
///
/// This prevents iCloud sync conflicts where two machines independently
/// create the same directory, causing duplicates like "attachments 2/".
@MainActor
final class NoteDirectoryStructureTests: XCTestCase {
    var testStorageURL: URL!
    var testDatabaseURL: URL!
    var crdtManager: CRDTManager!
    var storageManager: StorageDirectoryManager!

    override func setUp() async throws {
        let tempDir = FileManager.default.temporaryDirectory

        // Create temporary database
        testDatabaseURL = tempDir.appendingPathComponent("test-dir-structure-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Create temporary storage directory with required SD structure
        testStorageURL = tempDir.appendingPathComponent("test-storage-\(UUID().uuidString)")
        let notesDir = testStorageURL.appendingPathComponent("notes")
        let tasksDir = testStorageURL.appendingPathComponent("tasks")
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: tasksDir, withIntermediateDirectories: true)

        crdtManager = CRDTManager.shared
        storageManager = StorageDirectoryManager.shared

        // Set the test storage directory as active
        let testSdId = "test-sd-\(UUID().uuidString)"
        storageManager.setTestDirectory(url: testStorageURL, id: testSdId)

        // Initialize CRDT manager if needed
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }
    }

    override func tearDownWithError() throws {
        storageManager?.clearTestDirectory()
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
        if let url = testStorageURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Note Directory Structure

    func testCreateNewNoteCreatesAllSubdirectories() async throws {
        // Create a new note
        let noteId = try await crdtManager.createNewNote()

        // Compute the sharded directory path
        let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: testStorageURL)

        // Verify all required subdirectories exist
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: noteDir.path),
            "Note root directory should exist: \(noteDir.path)"
        )
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("logs").path),
            "logs/ directory should exist"
        )
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("snapshots").path),
            "snapshots/ directory should exist"
        )
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("attachments").path),
            "attachments/ directory should exist"
        )
    }

    func testCreateNewNoteDoesNotCreatePacksOrMeta() async throws {
        // Create a new note
        let noteId = try await crdtManager.createNewNote()

        // Compute the sharded directory path
        let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: testStorageURL)

        // Verify packs/ and meta/ do NOT exist (they are not part of the storage format)
        XCTAssertFalse(
            FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("packs").path),
            "packs/ directory should NOT exist"
        )
        XCTAssertFalse(
            FileManager.default.fileExists(atPath: noteDir.appendingPathComponent("meta").path),
            "meta/ directory should NOT exist"
        )
    }

    // MARK: - Task Directory Structure

    func testCreateNewTaskCreatesAllSubdirectories() async throws {
        // Create a new task
        let taskId = try await crdtManager.createNewTask()

        // Compute the sharded directory path
        let taskDir = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: testStorageURL)

        // Verify all required subdirectories exist
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: taskDir.path),
            "Task root directory should exist: \(taskDir.path)"
        )
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: taskDir.appendingPathComponent("logs").path),
            "logs/ directory should exist"
        )
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: taskDir.appendingPathComponent("snapshots").path),
            "snapshots/ directory should exist"
        )
        XCTAssertTrue(
            FileManager.default.fileExists(atPath: taskDir.appendingPathComponent("attachments").path),
            "attachments/ directory should exist"
        )
    }

    func testCreateNewTaskDoesNotCreatePacksOrMeta() async throws {
        // Create a new task
        let taskId = try await crdtManager.createNewTask()

        // Compute the sharded directory path
        let taskDir = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: testStorageURL)

        // Verify packs/ and meta/ do NOT exist
        XCTAssertFalse(
            FileManager.default.fileExists(atPath: taskDir.appendingPathComponent("packs").path),
            "packs/ directory should NOT exist"
        )
        XCTAssertFalse(
            FileManager.default.fileExists(atPath: taskDir.appendingPathComponent("meta").path),
            "meta/ directory should NOT exist"
        )
    }
}

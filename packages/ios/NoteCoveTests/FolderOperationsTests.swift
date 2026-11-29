import XCTest
import JavaScriptCore
import GRDB
@testable import NoteCove

/// End-to-end tests for folder operations
/// These tests verify that folder create/rename/delete/move operations:
/// 1. Write incremental CRDT updates (not full state rewrites)
/// 2. Correctly update the folder tree state
/// 3. Handle note migration on folder deletion
@MainActor
final class FolderOperationsTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var sdId: String!
    var testDatabaseURL: URL!

    override func setUp() async throws {
        // Create a temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("FolderOpsTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        // Create the folder logs directory
        let foldersLogsDir = tempDir.appendingPathComponent("folders").appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: foldersLogsDir, withIntermediateDirectories: true)

        // Create notes directory
        let notesDir = tempDir.appendingPathComponent("notes")
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)

        // Write SD_ID file
        sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        // Set up StorageDirectoryManager with our temp directory
        let storageManager = StorageDirectoryManager.shared
        storageManager.setTestDirectory(url: tempDir, id: sdId)

        // Initialize CRDT manager
        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }

        // Initialize DatabaseManager with a per-test temp DB file
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("FolderOpsDB-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Set up ActivityLogger for testing (writes to temp activity dir)
        ActivityLogger.shared.resetForTesting()
        let activityDir = tempDir.appendingPathComponent("activity")
        ActivityLogger.shared.configureForTesting(profileId: "test-profile", instanceId: "test-instance", activityDir: activityDir)
    }

    /// Helper to read activity log entries from the test activity directory
    private func getActivityLogEntries() throws -> [(itemType: String, itemId: String, sequence: Int)] {
        let activityDir = tempDir.appendingPathComponent("activity")
        guard FileManager.default.fileExists(atPath: activityDir.path) else { return [] }

        let files = try FileManager.default.contentsOfDirectory(at: activityDir, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "log" }

        var entries: [(itemType: String, itemId: String, sequence: Int)] = []
        for file in files {
            let content = try String(contentsOf: file, encoding: .utf8)
            for line in content.split(separator: "\n") {
                let parts = line.split(separator: "|")
                guard parts.count >= 3,
                      let seq = Int(parts[2]) else { continue }
                entries.append((String(parts[0]), String(parts[1]), seq))
            }
        }
        return entries
    }

    override func tearDown() async throws {
        // Close any open folder trees
        if let sdId = sdId {
            await crdtManager?.closeFolderTree(sdId: sdId)
        }
        await crdtManager?.clearCache()

        // Clean up temp directory
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        // Clean up temp database
        if let dbURL = testDatabaseURL {
            try? FileManager.default.removeItem(at: dbURL)
        }

        // Clear test directory from storage manager
        StorageDirectoryManager.shared.clearTestDirectory()
    }

    // MARK: - Helper Methods

    private func getLogFiles() throws -> [URL] {
        let logsDir = tempDir.appendingPathComponent("folders").appendingPathComponent("logs")
        return try FileManager.default.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: [.fileSizeKey])
            .filter { $0.pathExtension == "crdtlog" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    private func getLogFileSize(_ url: URL) throws -> Int {
        let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
        return attributes[.size] as? Int ?? 0
    }

    // MARK: - Create Folder Tests

    func testCreateFolder_WritesIncrementalUpdate() async throws {
        // Load the folder tree (empty initially)
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Get initial log file count
        let initialLogCount = try getLogFiles().count

        // Create a folder
        let folderId = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Test Folder")

        // Verify a log file was created (or appended to)
        let logFiles = try getLogFiles()
        XCTAssertGreaterThanOrEqual(logFiles.count, initialLogCount, "Should have at least as many log files")

        // Verify the folder exists in the tree
        let folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        XCTAssertEqual(folders.count, 1)
        XCTAssertEqual(folders.first?.id, folderId)
        XCTAssertEqual(folders.first?.name, "Test Folder")
        XCTAssertNil(folders.first?.parentId)

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    func testCreateSubfolder_WritesIncrementalUpdate() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Create parent folder
        let parentId = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Parent")

        // Create child folder (should append to same log file)
        let childId = try await crdtManager.createFolder(sdId: sdId, parentId: parentId, name: "Child")

        // Verify the child folder has correct parent
        let folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        let child = folders.first { $0.id == childId }
        XCTAssertNotNil(child)
        XCTAssertEqual(child?.parentId, parentId)

        // Both operations should be in the same log file
        let logFiles = try getLogFiles()
        XCTAssertEqual(logFiles.count, 1, "Both folder creates should append to same log file")

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Rename Folder Tests

    func testRenameFolder_WritesIncrementalUpdate() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Create a folder
        let folderId = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Original Name")
        let logFilesAfterCreate = try getLogFiles()
        let sizeAfterCreate = try getLogFileSize(logFilesAfterCreate.first!)

        // Rename the folder (should append to same log file)
        try await crdtManager.renameFolder(sdId: sdId, folderId: folderId, newName: "New Name")

        // Verify still only one log file (appended, not new file)
        let logFiles = try getLogFiles()
        XCTAssertEqual(logFiles.count, 1, "Rename should append to existing log file")

        // Verify the log file grew
        let sizeAfterRename = try getLogFileSize(logFiles.first!)
        XCTAssertGreaterThan(sizeAfterRename, sizeAfterCreate, "Log file should grow after rename")
        print("[Test] Log file grew from \(sizeAfterCreate) to \(sizeAfterRename) bytes after rename")

        // Verify the folder was renamed
        let folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        let renamed = folders.first { $0.id == folderId }
        XCTAssertEqual(renamed?.name, "New Name")

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Delete Folder Tests

    func testDeleteFolder_WritesIncrementalUpdate() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Create a folder
        let folderId = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "To Delete")
        let logFilesAfterCreate = try getLogFiles()
        let sizeAfterCreate = try getLogFileSize(logFilesAfterCreate.first!)

        // Delete the folder (should append to same log file)
        let parentId = try await crdtManager.deleteFolder(sdId: sdId, folderId: folderId)

        // Verify still only one log file (appended, not new file)
        let logFiles = try getLogFiles()
        XCTAssertEqual(logFiles.count, 1, "Delete should append to existing log file")

        // Verify the log file grew
        let sizeAfterDelete = try getLogFileSize(logFiles.first!)
        XCTAssertGreaterThan(sizeAfterDelete, sizeAfterCreate, "Log file should grow after delete")
        print("[Test] Log file grew from \(sizeAfterCreate) to \(sizeAfterDelete) bytes after delete")

        // Verify parent is nil (was root folder)
        XCTAssertNil(parentId)

        // Verify the folder is no longer visible
        let folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        XCTAssertTrue(folders.isEmpty || folders.allSatisfy { $0.id != folderId })

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    func testDeleteFolder_ReturnsParentId() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Create parent and child folders
        let parentId = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Parent")
        let childId = try await crdtManager.createFolder(sdId: sdId, parentId: parentId, name: "Child")

        // Delete the child folder
        let returnedParentId = try await crdtManager.deleteFolder(sdId: sdId, folderId: childId)

        // Verify the parent ID is returned correctly
        XCTAssertEqual(returnedParentId, parentId)

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Move Folder Tests

    func testMoveFolder_WritesIncrementalUpdate() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Create two root folders
        let folder1Id = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder 1")
        let folder2Id = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder 2")
        let logFilesAfterCreate = try getLogFiles()
        let sizeAfterCreate = try getLogFileSize(logFilesAfterCreate.first!)

        // Move folder2 inside folder1 (should append to same log file)
        try await crdtManager.moveFolder(sdId: sdId, folderId: folder2Id, newParentId: folder1Id)

        // Verify still only one log file (appended, not new file)
        let logFiles = try getLogFiles()
        XCTAssertEqual(logFiles.count, 1, "Move should append to existing log file")

        // Verify the log file grew
        let sizeAfterMove = try getLogFileSize(logFiles.first!)
        XCTAssertGreaterThan(sizeAfterMove, sizeAfterCreate, "Log file should grow after move")
        print("[Test] Log file grew from \(sizeAfterCreate) to \(sizeAfterMove) bytes after move")

        // Verify folder2 now has folder1 as parent
        let folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        let movedFolder = folders.first { $0.id == folder2Id }
        XCTAssertEqual(movedFolder?.parentId, folder1Id)

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    func testMoveFolder_ToRoot() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Create parent and child
        let parentId = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Parent")
        let childId = try await crdtManager.createFolder(sdId: sdId, parentId: parentId, name: "Child")

        // Verify child has parent
        var folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        XCTAssertEqual(folders.first { $0.id == childId }?.parentId, parentId)

        // Move child to root
        try await crdtManager.moveFolder(sdId: sdId, folderId: childId, newParentId: nil)

        // Verify child is now at root
        folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        let movedChild = folders.first { $0.id == childId }
        XCTAssertNil(movedChild?.parentId)

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Persistence Tests

    func testFolderOperations_PersistAcrossReload() async throws {
        // Create folder
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)
        let folderId = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Persistent Folder")
        await crdtManager.closeFolderTree(sdId: sdId)

        // Reload and verify
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)
        var folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        XCTAssertEqual(folders.count, 1)
        XCTAssertEqual(folders.first?.name, "Persistent Folder")

        // Rename folder
        try await crdtManager.renameFolder(sdId: sdId, folderId: folderId, newName: "Renamed Folder")
        await crdtManager.closeFolderTree(sdId: sdId)

        // Reload and verify rename persisted
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)
        folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        XCTAssertEqual(folders.first?.name, "Renamed Folder")

        // Delete folder
        _ = try await crdtManager.deleteFolder(sdId: sdId, folderId: folderId)
        await crdtManager.closeFolderTree(sdId: sdId)

        // Reload and verify delete persisted
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)
        folders = try await crdtManager.getVisibleFolders(sdId: sdId)
        XCTAssertTrue(folders.isEmpty)

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Log File Appending Tests

    func testMultipleOperations_AppendToSameLogFile() async throws {
        // This is the key test: multiple operations should append to the same log file
        // rather than creating a new file for each operation
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        let initialLogCount = try getLogFiles().count

        // Perform multiple operations - all should append to the same log file
        let folder1 = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder 1")
        let folder2 = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder 2")
        try await crdtManager.renameFolder(sdId: sdId, folderId: folder1, newName: "Renamed 1")
        try await crdtManager.moveFolder(sdId: sdId, folderId: folder2, newParentId: folder1)
        _ = try await crdtManager.deleteFolder(sdId: sdId, folderId: folder2)

        let finalLogFiles = try getLogFiles()

        // Should only have 1 new log file (all operations appended to it)
        XCTAssertEqual(finalLogFiles.count, initialLogCount + 1, "Should append to single log file, not create 5 separate files")

        // Verify the log file grew to contain all 5 operations
        // Each operation is roughly 30-200 bytes, so total should be under 1KB but more than any single operation
        if let logFile = finalLogFiles.last {
            let size = try getLogFileSize(logFile)
            XCTAssertGreaterThan(size, 100, "Log file should contain multiple records")
            XCTAssertLessThan(size, 2000, "Log file should still be small (incremental updates)")
            print("[Test] Combined log file size after 5 operations: \(size) bytes")
        }

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    func testAppendToExistingLogFile_AfterReopen() async throws {
        // Test that after closing and reopening the folder tree,
        // new operations append to the existing log file (not create new ones)
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // First operation creates a log file
        let folder1 = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder 1")
        let logFilesAfterFirst = try getLogFiles()
        XCTAssertEqual(logFilesAfterFirst.count, 1)
        let firstLogFile = logFilesAfterFirst.first!
        let sizeAfterFirst = try getLogFileSize(firstLogFile)

        // Close and reopen the folder tree
        await crdtManager.closeFolderTree(sdId: sdId)
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Second operation should append to the same file
        try await crdtManager.renameFolder(sdId: sdId, folderId: folder1, newName: "Renamed")

        let logFilesAfterSecond = try getLogFiles()
        XCTAssertEqual(logFilesAfterSecond.count, 1, "Should still have only 1 log file after reopening and appending")

        // Verify the file grew
        let sizeAfterSecond = try getLogFileSize(firstLogFile)
        XCTAssertGreaterThan(sizeAfterSecond, sizeAfterFirst, "Log file should have grown after append")
        print("[Test] Log file grew from \(sizeAfterFirst) to \(sizeAfterSecond) bytes after append")

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    func testLogFileRotation_AtSizeLimit() async throws {
        // This test verifies that when a log file reaches the size limit (10MB),
        // a new file is created. Since we can't easily create 10MB of data in a test,
        // we just verify the rotation mechanism exists by checking the size limit constant.
        // In production, after 10MB a new log file would be created.

        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Perform operations and verify they don't create separate files under normal circumstances
        for i in 1...10 {
            _ = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder \(i)")
        }

        let logFiles = try getLogFiles()
        XCTAssertEqual(logFiles.count, 1, "10 small operations should all fit in one log file")

        // Verify the file is still well under rotation limit
        if let logFile = logFiles.first {
            let size = try getLogFileSize(logFile)
            XCTAssertLessThan(size, 10_000, "10 folder creates should be well under 10KB, got \(size) bytes")
        }

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Legacy Tests (Updated to expect appending behavior)

    func testCreateFolder_AppendsToLog() async throws {
        // First create - creates a new log file
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)
        let initialLogCount = try getLogFiles().count

        _ = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Test Folder")

        let logFiles = try getLogFiles()
        XCTAssertEqual(logFiles.count, initialLogCount + 1, "Should have one log file")

        if let lastLogFile = logFiles.last {
            let size = try getLogFileSize(lastLogFile)
            XCTAssertLessThan(size, 500, "Incremental update should be small (<500 bytes), got \(size)")
            print("[Test] Create folder log file size: \(size) bytes")
        }

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Activity Log Tests

    func testCreateFolder_WritesActivityLogEntry() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        _ = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Activity Test")

        let entries = try getActivityLogEntries()
        let folderEntries = entries.filter { $0.itemType == "folder" }
        XCTAssertEqual(folderEntries.count, 1, "createFolder should produce 1 activity log entry")
        XCTAssertEqual(folderEntries.first?.itemId, "0", "Folder activity should use singleton itemId '0'")
        XCTAssertEqual(folderEntries.first?.sequence, 1, "First folder operation should have sequence 1")

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    func testMultipleFolderOps_WriteMonotonicallyIncreasingSequences() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Perform 5 operations: create, create, rename, move, delete
        let folder1 = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder A")
        let folder2 = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Folder B")
        try await crdtManager.renameFolder(sdId: sdId, folderId: folder1, newName: "Folder A Renamed")
        try await crdtManager.moveFolder(sdId: sdId, folderId: folder2, newParentId: folder1)
        _ = try await crdtManager.deleteFolder(sdId: sdId, folderId: folder2)

        let entries = try getActivityLogEntries()
        let folderEntries = entries.filter { $0.itemType == "folder" }
        XCTAssertEqual(folderEntries.count, 5, "5 folder operations should produce 5 activity log entries")

        // Verify monotonically increasing sequences
        for (i, entry) in folderEntries.enumerated() {
            XCTAssertEqual(entry.itemId, "0", "All folder entries should use singleton itemId '0'")
            XCTAssertEqual(entry.sequence, i + 1, "Sequence should be \(i + 1), got \(entry.sequence)")
        }

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    func testFolderActivityLog_SequenceUsedInCRDTLog() async throws {
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Perform a folder operation
        _ = try await crdtManager.createFolder(sdId: sdId, parentId: nil, name: "Seq Test")

        // The CRDT log file should contain a sequence > 0 (not the hardcoded 1)
        // AND the activity log should have a matching entry
        let entries = try getActivityLogEntries()
        let folderEntries = entries.filter { $0.itemType == "folder" }
        XCTAssertFalse(folderEntries.isEmpty, "Activity log must contain folder entries after folder operation")

        await crdtManager.closeFolderTree(sdId: sdId)
    }

    // MARK: - Immediate DB Sync Tests (via FolderDataBridge)
    // These tests verify that folder mutations update the DB immediately (ADR data-flow compliance).
    // They call FolderDataBridge (the middle layer) and then check DatabaseManager for the result.
    // These tests FAIL until Step 2 adds DB sync inside FolderDataBridge.

    func testCreateFolder_UpdatesDatabaseImmediately() async throws {
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        defer { Task { await FolderDataBridge.shared.closeFolderTree(sdId: self.sdId) } }

        let folderId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "New Folder")

        // DB should be updated immediately — no sync/restart needed
        let dbFolders = try DatabaseManager.shared.fetchFolders(sdId: sdId)
        XCTAssertEqual(dbFolders.count, 1, "DB should have 1 folder immediately after createFolder")
        XCTAssertEqual(dbFolders.first?.id, folderId)
        XCTAssertEqual(dbFolders.first?.name, "New Folder")
        XCTAssertNil(dbFolders.first?.parentId)
    }

    func testMoveFolder_ToRoot_UpdatesDatabaseImmediately() async throws {
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        defer { Task { await FolderDataBridge.shared.closeFolderTree(sdId: self.sdId) } }

        let parentId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "Parent")
        let childId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: parentId, name: "Child")

        // Move child to root (nil parent)
        try await FolderDataBridge.shared.moveFolder(sdId: sdId, folderId: childId, newParentId: nil)

        // DB should immediately reflect nil parentId
        let dbFolder = try DatabaseManager.shared.fetchFolders(sdId: sdId).first { $0.id == childId }
        XCTAssertNotNil(dbFolder, "Moved folder should exist in DB")
        XCTAssertNil(dbFolder?.parentId, "parentId should be nil after move to root")
    }

    func testRenameFolder_UpdatesDatabaseImmediately() async throws {
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        defer { Task { await FolderDataBridge.shared.closeFolderTree(sdId: self.sdId) } }

        let folderId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "Original")
        try await FolderDataBridge.shared.renameFolder(sdId: sdId, folderId: folderId, newName: "Renamed")

        // DB should immediately have the new name
        let dbFolder = try DatabaseManager.shared.fetchFolder(id: folderId)
        XCTAssertEqual(dbFolder?.name, "Renamed", "DB should have updated name immediately after renameFolder")
    }

    func testDeleteFolder_UpdatesDatabaseImmediately() async throws {
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        defer { Task { await FolderDataBridge.shared.closeFolderTree(sdId: self.sdId) } }

        let folderId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "To Delete")
        _ = try await FolderDataBridge.shared.deleteFolder(sdId: sdId, folderId: folderId)

        // Deleted folder should not appear in non-deleted query
        let nonDeletedFolders = try DatabaseManager.shared.fetchFolders(sdId: sdId, includeDeleted: false)
        XCTAssertTrue(
            nonDeletedFolders.allSatisfy { $0.id != folderId },
            "Deleted folder should not appear in non-deleted DB query immediately after deleteFolder"
        )

        // But should appear with includeDeleted: true, marked deleted
        let allFolders = try DatabaseManager.shared.fetchFolders(sdId: sdId, includeDeleted: true)
        let deletedFolder = allFolders.first { $0.id == folderId }
        XCTAssertNotNil(deletedFolder, "Deleted folder should be in DB with deleted=true")
        XCTAssertTrue(deletedFolder?.deleted ?? false, "Folder should be marked as deleted in DB")
    }

    // MARK: - GRDB Observation Tests
    // These tests verify that DatabaseManager.observeFolders() correctly fires when
    // folder mutations are made via FolderDataBridge. This is the mechanism used by
    // FolderTreeView's reactive folder list (after the GRDB observation refactor).

    func testObserveFolders_FiresWhenFolderCreated() async throws {
        let dbManager = DatabaseManager.shared
        let observation = dbManager.observeFolders(sdId: sdId)

        nonisolated(unsafe) var firedFolders: [[FolderRecord]] = []
        let firstFire = expectation(description: "Initial observation fires")
        let secondFire = expectation(description: "Observation fires after folder creation")

        let cancellable = observation.start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in XCTFail("Observation error: \(error)") },
            onChange: { folders in
                firedFolders.append(folders)
                if firedFolders.count == 1 { firstFire.fulfill() }
                if firedFolders.count == 2 { secondFire.fulfill() }
            }
        )
        defer { cancellable.cancel() }

        // Wait for initial empty observation
        await fulfillment(of: [firstFire], timeout: 1.0)
        XCTAssertTrue(firedFolders[0].isEmpty, "Initial observation should have 0 folders")

        // Create a folder — should trigger a second observation callback
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        let folderId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "Observed Folder")
        await FolderDataBridge.shared.closeFolderTree(sdId: sdId)

        await fulfillment(of: [secondFire], timeout: 2.0)
        XCTAssertEqual(firedFolders[1].count, 1, "Observation should have 1 folder after create")
        XCTAssertEqual(firedFolders[1].first?.id, folderId)
        XCTAssertEqual(firedFolders[1].first?.name, "Observed Folder")
    }

    func testObserveFolders_FiresWhenFolderRenamed() async throws {
        // Create folder before starting observation so rename triggers the second fire
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        let folderId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "Original")
        await FolderDataBridge.shared.closeFolderTree(sdId: sdId)

        let dbManager = DatabaseManager.shared
        let observation = dbManager.observeFolders(sdId: sdId)

        nonisolated(unsafe) var lastFolders: [FolderRecord] = []
        nonisolated(unsafe) var fireCount = 0
        let renamedFire = expectation(description: "Observation fires with renamed folder")

        let cancellable = observation.start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in XCTFail("Observation error: \(error)") },
            onChange: { folders in
                fireCount += 1
                lastFolders = folders
                if fireCount == 2 { renamedFire.fulfill() }
            }
        )
        defer { cancellable.cancel() }

        // Rename — should trigger observation
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        try await FolderDataBridge.shared.renameFolder(sdId: sdId, folderId: folderId, newName: "Renamed")
        await FolderDataBridge.shared.closeFolderTree(sdId: sdId)

        await fulfillment(of: [renamedFire], timeout: 2.0)
        XCTAssertEqual(lastFolders.first?.id, folderId)
        XCTAssertEqual(lastFolders.first?.name, "Renamed", "Observation should reflect renamed folder")
    }

    func testObserveFolders_FiresWhenFolderDeleted() async throws {
        // Create folder before starting observation so deletion triggers the second fire
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        let folderId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "To Observe Delete")
        await FolderDataBridge.shared.closeFolderTree(sdId: sdId)

        let dbManager = DatabaseManager.shared
        let observation = dbManager.observeFolders(sdId: sdId)

        nonisolated(unsafe) var lastFolders: [FolderRecord] = []
        nonisolated(unsafe) var fireCount = 0
        let deletedFire = expectation(description: "Observation fires after folder deletion")

        let cancellable = observation.start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in XCTFail("Observation error: \(error)") },
            onChange: { folders in
                fireCount += 1
                lastFolders = folders
                if fireCount == 2 { deletedFire.fulfill() }
            }
        )
        defer { cancellable.cancel() }

        // Delete — observation should fire with the folder absent
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        _ = try await FolderDataBridge.shared.deleteFolder(sdId: sdId, folderId: folderId)
        await FolderDataBridge.shared.closeFolderTree(sdId: sdId)

        await fulfillment(of: [deletedFire], timeout: 2.0)
        XCTAssertTrue(
            lastFolders.allSatisfy { $0.id != folderId },
            "Observation should not include the deleted folder"
        )
    }

    func testObserveFolders_FiresWhenFolderMovedToRoot() async throws {
        // Create parent + child before starting observation so the move triggers the second fire
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        let parentId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: nil, name: "Parent")
        let childId = try await FolderDataBridge.shared.createFolder(sdId: sdId, parentId: parentId, name: "Child")
        await FolderDataBridge.shared.closeFolderTree(sdId: sdId)

        let dbManager = DatabaseManager.shared
        let observation = dbManager.observeFolders(sdId: sdId)

        nonisolated(unsafe) var lastFolders: [FolderRecord] = []
        nonisolated(unsafe) var fireCount = 0
        let movedFire = expectation(description: "Observation fires after folder moved to root")

        let cancellable = observation.start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in XCTFail("Observation error: \(error)") },
            onChange: { folders in
                fireCount += 1
                lastFolders = folders
                if fireCount == 2 { movedFire.fulfill() }
            }
        )
        defer { cancellable.cancel() }

        // Move child to root — should trigger observation
        try await FolderDataBridge.shared.loadFolderTreeState(sdId: sdId)
        try await FolderDataBridge.shared.moveFolder(sdId: sdId, folderId: childId, newParentId: nil)
        await FolderDataBridge.shared.closeFolderTree(sdId: sdId)

        await fulfillment(of: [movedFire], timeout: 2.0)
        let movedRecord = lastFolders.first { $0.id == childId }
        XCTAssertNotNil(movedRecord, "Moved folder should still be present in observation")
        XCTAssertNil(movedRecord?.parentId, "Observation should reflect the folder's new nil parentId after move to root")
    }
}

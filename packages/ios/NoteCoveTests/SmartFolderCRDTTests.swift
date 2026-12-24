import XCTest
import JavaScriptCore
@testable import NoteCove

/// End-to-end tests for smart folder CRDT operations.
/// Verifies that create/update/delete operations:
/// 1. Write incremental CRDT updates (log files)
/// 2. Persist correctly and reload from disk
/// 3. Sync from CRDT to database via SmartFoldersSyncManager
@MainActor
final class SmartFolderCRDTTests: XCTestCase {
    var crdtManager: CRDTManager!
    var tempDir: URL!
    var sdId: String!
    var testDatabaseURL: URL!

    override func setUp() async throws {
        // Create a temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("SmartFolderCRDTTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        // Create the virtual-folders logs directory
        let logsDir = tempDir
            .appendingPathComponent("virtual-folders")
            .appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Write SD_ID file
        sdId = "test-sf-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)

        // Register temp directory with storage manager
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: sdId)

        // Initialize CRDT manager
        crdtManager = CRDTManager.shared
        if !crdtManager.isInitialized {
            try await crdtManager.initialize()
        }

        // Initialize DatabaseManager with a per-test temp DB
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("SmartFolderCRDTDB-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        // Set up ActivityLogger for testing
        ActivityLogger.shared.resetForTesting()
        let activityDir = tempDir.appendingPathComponent("activity")
        ActivityLogger.shared.configureForTesting(
            profileId: "test-profile",
            instanceId: "test-instance",
            activityDir: activityDir
        )
    }

    override func tearDown() async throws {
        await crdtManager?.closeSmartFoldersDoc(sdId: sdId)

        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }
        if let dbURL = testDatabaseURL {
            try? FileManager.default.removeItem(at: dbURL)
        }

        StorageDirectoryManager.shared.clearTestDirectory()
    }

    // MARK: - Helpers

    private func getSmartFolderLogFiles() throws -> [URL] {
        let logsDir = tempDir
            .appendingPathComponent("virtual-folders")
            .appendingPathComponent("logs")
        return try FileManager.default.contentsOfDirectory(
            at: logsDir,
            includingPropertiesForKeys: [.fileSizeKey]
        )
        .filter { $0.pathExtension == "crdtlog" }
        .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    private func defaultFilterJson() -> String {
        """
        {"combineMode":"and","includeSubfolders":true,"itemTypes":["note","task"],"version":1}
        """
    }

    private func defaultSortJson() -> String {
        """
        {"direction":"desc","field":"modified"}
        """
    }

    // MARK: - Create Tests

    func testCreateSmartFolder_WritesLogFile() async throws {
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "My Smart Folder",
            icon: "star",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )

        XCTAssertFalse(folderId.isEmpty, "Should return a folder ID")

        let logFiles = try getSmartFolderLogFiles()
        XCTAssertEqual(logFiles.count, 1, "Should have written one log file")
        let logSize = try FileManager.default.attributesOfItem(atPath: logFiles[0].path)[.size] as? Int ?? 0
        XCTAssertGreaterThan(logSize, 0, "Log file should not be empty")
    }

    func testCreateSmartFolder_PersistsAndReloadsFromDisk() async throws {
        // Create a smart folder (this writes a log file and closes the doc)
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "Reload Test",
            icon: "bookmark",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )

        // Reload from disk (simulates what happens on app restart)
        let reloaded = try await crdtManager.loadSmartFolders(sdId: sdId)

        XCTAssertEqual(reloaded.count, 1, "Should reload 1 smart folder from disk")
        let folder = try XCTUnwrap(reloaded.first)
        XCTAssertEqual(folder.id, folderId)
        XCTAssertEqual(folder.name, "Reload Test")
        XCTAssertEqual(folder.icon, "bookmark")
        XCTAssertFalse(folder.deleted)

        await crdtManager.closeSmartFoldersDoc(sdId: sdId)
    }

    // MARK: - Update Tests

    func testUpdateSmartFolder_PersistsChanges() async throws {
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "Original Name",
            icon: "folder",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )

        try await crdtManager.updateSmartFolder(
            sdId: sdId,
            folderId: folderId,
            name: "Updated Name",
            icon: "star",
            filterJson: nil,
            sortJson: nil
        )

        let reloaded = try await crdtManager.loadSmartFolders(sdId: sdId)
        let folder = reloaded.first { $0.id == folderId }
        XCTAssertEqual(folder?.name, "Updated Name")
        XCTAssertEqual(folder?.icon, "star")

        await crdtManager.closeSmartFoldersDoc(sdId: sdId)
    }

    func testUpdateSmartFolder_AppendsToExistingLogFile() async throws {
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "Original",
            icon: "folder",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )

        let logFilesAfterCreate = try getSmartFolderLogFiles()
        XCTAssertEqual(logFilesAfterCreate.count, 1)
        let sizeAfterCreate = try FileManager.default.attributesOfItem(
            atPath: logFilesAfterCreate[0].path)[.size] as? Int ?? 0

        try await crdtManager.updateSmartFolder(
            sdId: sdId,
            folderId: folderId,
            name: "Updated",
            icon: nil,
            filterJson: nil,
            sortJson: nil
        )

        let logFilesAfterUpdate = try getSmartFolderLogFiles()
        XCTAssertEqual(logFilesAfterUpdate.count, 1, "Update should append to existing log file")
        let sizeAfterUpdate = try FileManager.default.attributesOfItem(
            atPath: logFilesAfterUpdate[0].path)[.size] as? Int ?? 0
        XCTAssertGreaterThan(sizeAfterUpdate, sizeAfterCreate, "Log file should grow after update")
    }

    // MARK: - Delete Tests

    func testDeleteSmartFolder_SoftDeletePersists() async throws {
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "To Delete",
            icon: "folder",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )

        try await crdtManager.deleteSmartFolder(sdId: sdId, folderId: folderId)

        let reloaded = try await crdtManager.loadSmartFolders(sdId: sdId)
        // deleted folders are still returned but with deleted=true
        let folder = reloaded.first { $0.id == folderId }
        XCTAssertNotNil(folder, "Deleted folder should still appear in CRDT (soft delete)")
        XCTAssertTrue(folder?.deleted ?? false, "Folder should be marked as deleted")

        await crdtManager.closeSmartFoldersDoc(sdId: sdId)
    }

    // MARK: - Multi-Instance Regression Test

    /// Regression test for the "smart folders not showing up" bug.
    /// Simulates log files written by a different instance (e.g., desktop app)
    /// and verifies they are correctly loaded by iOS.
    func testLoadSmartFolders_FromPreExistingLogFiles() async throws {
        // Step 1: Create a smart folder (this writes a log file)
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "Created by Desktop",
            icon: "lightning",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )

        // Step 2: Close the doc to simulate a fresh session
        await crdtManager.closeSmartFoldersDoc(sdId: sdId)

        // Step 3: Verify the log file(s) exist on disk
        let logFiles = try getSmartFolderLogFiles()
        XCTAssertGreaterThan(logFiles.count, 0, "Log files should exist on disk")

        // Step 4: Load from disk in a fresh context (simulates iOS reading desktop-written files)
        let loaded = try await crdtManager.loadSmartFolders(sdId: sdId)

        XCTAssertEqual(loaded.count, 1, "Should load 1 smart folder from pre-existing log files")
        XCTAssertEqual(loaded.first?.id, folderId)
        XCTAssertEqual(loaded.first?.name, "Created by Desktop")
        XCTAssertFalse(loaded.first?.deleted ?? true)

        await crdtManager.closeSmartFoldersDoc(sdId: sdId)
    }

    // MARK: - SmartFoldersSyncManager Tests

    func testSyncSmartFolders_PopulatesDatabase() async throws {
        // Create a smart folder via CRDT
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "Sync Test",
            icon: "inbox",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )

        // Sync via SmartFoldersSyncManager
        let result = try await SmartFoldersSyncManager.shared.syncSmartFolders(sdId: sdId)
        XCTAssertTrue(result.synced, "Sync should report success")

        // Verify the folder is in the database
        let records = try DatabaseManager.shared.fetchSmartFolders(sdId: sdId)
        XCTAssertEqual(records.count, 1, "Database should contain 1 smart folder after sync")
        XCTAssertEqual(records.first?.id, folderId)
        XCTAssertEqual(records.first?.name, "Sync Test")
        XCTAssertEqual(records.first?.icon, "inbox")
    }

    func testSyncSmartFolders_RemovesDeletedFolderFromDatabase() async throws {
        // Create and sync
        let folderId = try await crdtManager.createSmartFolder(
            sdId: sdId,
            name: "Will Be Deleted",
            icon: "folder",
            filterJson: defaultFilterJson(),
            sortJson: defaultSortJson()
        )
        _ = try await SmartFoldersSyncManager.shared.syncSmartFolders(sdId: sdId)

        // Verify in DB
        let beforeDelete = try DatabaseManager.shared.fetchSmartFolders(sdId: sdId)
        XCTAssertEqual(beforeDelete.count, 1)

        // Delete and sync again
        try await crdtManager.deleteSmartFolder(sdId: sdId, folderId: folderId)
        _ = try await SmartFoldersSyncManager.shared.syncSmartFolders(sdId: sdId)

        // Verify removed from DB
        let afterDelete = try DatabaseManager.shared.fetchSmartFolders(sdId: sdId)
        XCTAssertEqual(afterDelete.count, 0, "Deleted smart folder should be removed from database")
    }

    func testSyncSmartFolders_EmptyDirectory_ReturnsNoFolders() async throws {
        // Empty logs dir — should succeed with 0 folders
        let result = try await SmartFoldersSyncManager.shared.syncSmartFolders(sdId: sdId)
        XCTAssertTrue(result.synced)
        let records = try DatabaseManager.shared.fetchSmartFolders(sdId: sdId)
        XCTAssertEqual(records.count, 0)
    }

    func testCreateMultipleSmartFolders_AllReloadCorrectly() async throws {
        let id1 = try await crdtManager.createSmartFolder(
            sdId: sdId, name: "Folder A", icon: "star",
            filterJson: defaultFilterJson(), sortJson: defaultSortJson()
        )
        let id2 = try await crdtManager.createSmartFolder(
            sdId: sdId, name: "Folder B", icon: "flag",
            filterJson: defaultFilterJson(), sortJson: defaultSortJson()
        )
        let id3 = try await crdtManager.createSmartFolder(
            sdId: sdId, name: "Folder C", icon: "clock",
            filterJson: defaultFilterJson(), sortJson: defaultSortJson()
        )

        await crdtManager.closeSmartFoldersDoc(sdId: sdId)

        let reloaded = try await crdtManager.loadSmartFolders(sdId: sdId)
        let nonDeleted = reloaded.filter { !$0.deleted }
        XCTAssertEqual(nonDeleted.count, 3)
        let ids = Set(nonDeleted.map { $0.id })
        XCTAssertTrue(ids.contains(id1))
        XCTAssertTrue(ids.contains(id2))
        XCTAssertTrue(ids.contains(id3))

        await crdtManager.closeSmartFoldersDoc(sdId: sdId)
    }
}

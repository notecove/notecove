import XCTest
@testable import NoteCove

/// Tests for database location migrations:
/// - Documents/notecove.db → Library/Application Support/profiles/{profileId}/notecove.db (legacy)
/// - Application Support → app group container (so widget extension can read the DB)
@MainActor
final class DatabaseLocationMigrationTests: XCTestCase {

    var tempDir: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("DBLocationTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - Path computation

    func testDatabaseURLContainsProfileId() {
        let profileId = "abc123xyz456"
        let url = NoteCoveApp.databaseURL(profileId: profileId)
        XCTAssertTrue(
            url.path.contains("profiles/\(profileId)"),
            "DB path must contain profiles/{profileId}, got: \(url.path)"
        )
        XCTAssertEqual(url.lastPathComponent, "notecove.db")
    }

    /// The canonical DB path must be under the app group container so the widget extension
    /// can read it. When running in the simulator (which honours app group entitlements from
    /// the test host), containerURL returns a real path. As a safety net the implementation
    /// falls back to Application Support when the app group container is unavailable.
    func testDatabaseURLUsesAppGroupContainer() throws {
        let url = NoteCoveApp.databaseURL(profileId: "testprofile123")
        guard let appGroupURL = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: NoteCoveApp.appGroupIdentifier
        ) else {
            // App group not available in this test environment — skip rather than false-fail
            throw XCTSkip("App group container not available in this environment")
        }
        XCTAssertTrue(
            url.path.hasPrefix(appGroupURL.path),
            "DB path must be under app group container \(appGroupURL.path), got: \(url.path)"
        )
    }

    // MARK: - App Support → App Group migration (new)

    func testAppSupportToAppGroupMigration() throws {
        let appSupportPath = tempDir.appendingPathComponent("AppSupport/profiles/pid/notecove.db")
        let appGroupPath   = tempDir.appendingPathComponent("AppGroup/profiles/pid/notecove.db")

        try FileManager.default.createDirectory(
            at: appSupportPath.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: appSupportPath.path, contents: Data("db-data".utf8))

        let result = NoteCoveApp.migrateDatabase(from: appSupportPath, to: appGroupPath)

        XCTAssertTrue(result, "Migration from AppSupport to app group should return true")
        XCTAssertTrue(FileManager.default.fileExists(atPath: appGroupPath.path),
                      "DB must exist at app group path after migration")
        XCTAssertFalse(FileManager.default.fileExists(atPath: appSupportPath.path),
                       "DB must not remain at Application Support path after migration")
        let content = try Data(contentsOf: appGroupPath)
        XCTAssertEqual(content, Data("db-data".utf8), "DB content must be preserved after migration")
    }

    func testAppSupportToAppGroupMigrationMovesWAL() throws {
        let appSupportPath = tempDir.appendingPathComponent("AppSupport/profiles/pid/notecove.db")
        let appSupportWAL  = tempDir.appendingPathComponent("AppSupport/profiles/pid/notecove.db-wal")
        let appGroupPath   = tempDir.appendingPathComponent("AppGroup/profiles/pid/notecove.db")
        let appGroupWAL    = tempDir.appendingPathComponent("AppGroup/profiles/pid/notecove.db-wal")

        try FileManager.default.createDirectory(
            at: appSupportPath.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: appSupportPath.path, contents: Data("db".utf8))
        FileManager.default.createFile(atPath: appSupportWAL.path, contents: Data("wal".utf8))

        NoteCoveApp.migrateDatabase(from: appSupportPath, to: appGroupPath)

        XCTAssertTrue(FileManager.default.fileExists(atPath: appGroupWAL.path),
                      "-wal sidecar must be moved to app group location")
        XCTAssertFalse(FileManager.default.fileExists(atPath: appSupportWAL.path),
                       "-wal sidecar must not remain at Application Support location")
    }

    // MARK: - Migration: old → new

    func testMigrationMovesOldDB() throws {
        let oldURL = tempDir.appendingPathComponent("old/notecove.db")
        let newURL = tempDir.appendingPathComponent("new/profiles/abc/notecove.db")

        try FileManager.default.createDirectory(
            at: oldURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: oldURL.path, contents: Data("db".utf8))

        let result = NoteCoveApp.migrateDatabase(from: oldURL, to: newURL)

        XCTAssertTrue(result, "Migration should return true on success")
        XCTAssertTrue(FileManager.default.fileExists(atPath: newURL.path),
                      "DB must exist at new path after migration")
        XCTAssertFalse(FileManager.default.fileExists(atPath: oldURL.path),
                       "DB must not remain at old path after migration")
    }

    func testMigrationMovesWALSidecar() throws {
        let oldURL = tempDir.appendingPathComponent("old/notecove.db")
        let oldWAL = tempDir.appendingPathComponent("old/notecove.db-wal")
        let newURL = tempDir.appendingPathComponent("new/profiles/abc/notecove.db")
        let newWAL = tempDir.appendingPathComponent("new/profiles/abc/notecove.db-wal")

        try FileManager.default.createDirectory(
            at: oldURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: oldURL.path, contents: Data("db".utf8))
        FileManager.default.createFile(atPath: oldWAL.path, contents: Data("wal".utf8))

        NoteCoveApp.migrateDatabase(from: oldURL, to: newURL)

        XCTAssertTrue(FileManager.default.fileExists(atPath: newWAL.path),
                      "-wal sidecar must be moved to new location")
        XCTAssertFalse(FileManager.default.fileExists(atPath: oldWAL.path),
                       "-wal sidecar must not remain at old location")
    }

    func testMigrationMovesSHMSidecar() throws {
        let oldURL = tempDir.appendingPathComponent("old/notecove.db")
        let oldSHM = tempDir.appendingPathComponent("old/notecove.db-shm")
        let newURL = tempDir.appendingPathComponent("new/profiles/abc/notecove.db")
        let newSHM = tempDir.appendingPathComponent("new/profiles/abc/notecove.db-shm")

        try FileManager.default.createDirectory(
            at: oldURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: oldURL.path, contents: Data("db".utf8))
        FileManager.default.createFile(atPath: oldSHM.path, contents: Data("shm".utf8))

        NoteCoveApp.migrateDatabase(from: oldURL, to: newURL)

        XCTAssertTrue(FileManager.default.fileExists(atPath: newSHM.path),
                      "-shm sidecar must be moved to new location")
        XCTAssertFalse(FileManager.default.fileExists(atPath: oldSHM.path),
                       "-shm sidecar must not remain at old location")
    }

    func testMigrationIsIdempotent() throws {
        let oldURL = tempDir.appendingPathComponent("old/notecove.db")
        let newURL = tempDir.appendingPathComponent("new/profiles/abc/notecove.db")

        // Set up: new path already exists (migration already ran)
        try FileManager.default.createDirectory(
            at: newURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        FileManager.default.createFile(atPath: newURL.path, contents: Data("new".utf8))
        // Old path does NOT exist (already migrated)

        // Second call must be a no-op and not crash
        let result = NoteCoveApp.migrateDatabase(from: oldURL, to: newURL)

        XCTAssertFalse(result, "Migration should return false when new path already exists (no-op)")
        XCTAssertTrue(FileManager.default.fileExists(atPath: newURL.path),
                      "New DB must still exist after idempotent call")
        let content = try Data(contentsOf: newURL)
        XCTAssertEqual(content, Data("new".utf8), "Existing DB content must not be overwritten")
    }

    func testMigrationFallsBackWhenOldDBMissing() throws {
        let oldURL = tempDir.appendingPathComponent("old/notecove.db")
        let newURL = tempDir.appendingPathComponent("new/profiles/abc/notecove.db")

        // Old path does not exist, new path does not exist
        let result = NoteCoveApp.migrateDatabase(from: oldURL, to: newURL)

        XCTAssertFalse(result, "Migration should return false when old path does not exist")
        XCTAssertFalse(FileManager.default.fileExists(atPath: newURL.path),
                       "New path must not be created when old path is missing")
    }
}

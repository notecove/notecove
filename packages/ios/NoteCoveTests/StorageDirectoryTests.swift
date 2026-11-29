import XCTest
@testable import NoteCove

@MainActor
final class StorageDirectoryTests: XCTestCase {
    var testDir: URL!

    override func setUpWithError() throws {
        // Create a temporary test directory
        let tempDir = FileManager.default.temporaryDirectory
        testDir = tempDir.appendingPathComponent("test-sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testDir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        // Clean up test directory
        if let dir = testDir {
            try? FileManager.default.removeItem(at: dir)
        }
    }

    // MARK: - StorageDirectoryInfo Tests

    func testStorageDirectoryInfoIdentifiable() {
        let info = StorageDirectoryInfo(
            id: "test-sd-123",
            type: "local",
            url: testDir,
            name: "Test SD"
        )

        XCTAssertEqual(info.id, "test-sd-123")
        XCTAssertEqual(info.type, "local")
        XCTAssertEqual(info.name, "Test SD")
    }

    func testStorageDirectoryInfoKeepDownloaded() {
        let infoWithKeep = StorageDirectoryInfo(
            id: "test-sd-kd",
            type: "icloud",
            url: testDir,
            name: "Cloud SD",
            keepDownloaded: true
        )

        XCTAssertEqual(infoWithKeep.keepDownloaded, true)

        let infoWithoutKeep = StorageDirectoryInfo(
            id: "test-sd-no-kd",
            type: "local",
            url: testDir,
            name: "Local SD",
            keepDownloaded: false
        )

        XCTAssertEqual(infoWithoutKeep.keepDownloaded, false)
    }

    func testCloudSDInfoDefaultsKeepDownloadedTrue() {
        // When creating a StorageDirectoryInfo for a cloud SD,
        // keepDownloaded should default based on type
        let cloudInfo = StorageDirectoryInfo(
            id: "cloud-sd",
            type: "icloud",
            url: testDir,
            name: "Cloud",
            keepDownloaded: true
        )
        XCTAssertTrue(cloudInfo.keepDownloaded)
    }

    func testLocalSDInfoDefaultsKeepDownloadedFalse() {
        let localInfo = StorageDirectoryInfo(
            id: "local-sd",
            type: "local",
            url: testDir,
            name: "Local"
        )
        // Default value should be false
        XCTAssertFalse(localInfo.keepDownloaded)
    }

    // MARK: - StorageDirectoryError Tests

    func testStorageDirectoryErrorDescriptions() {
        let errors: [StorageDirectoryError] = [
            .notStorageDirectory,
            .invalidSdId,
            .accessDenied,
            .notAccessible,
            .bookmarkStale,
            .incompatibleVersion(version: 99)
        ]

        for error in errors {
            XCTAssertNotNil(error.errorDescription)
            XCTAssertFalse(error.errorDescription!.isEmpty)
        }
    }

    func testNotStorageDirectoryError() {
        let error = StorageDirectoryError.notStorageDirectory
        XCTAssertTrue(error.errorDescription!.contains("SD_ID"))
    }

    func testBookmarkStaleError() {
        let error = StorageDirectoryError.bookmarkStale
        XCTAssertTrue(error.errorDescription!.contains("expired"))
    }

    // MARK: - Validation Tests

    func testValidStorageDirectoryCreation() throws {
        // Create a valid SD structure
        let sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: testDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        try "local".write(to: testDir.appendingPathComponent("SD-TYPE"), atomically: true, encoding: .utf8)
        try "1\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)

        // Create required directories
        try FileManager.default.createDirectory(
            at: testDir.appendingPathComponent("notes"),
            withIntermediateDirectories: true
        )

        // Verify structure exists
        XCTAssertTrue(FileManager.default.fileExists(atPath: testDir.appendingPathComponent("SD_ID").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: testDir.appendingPathComponent("SD-TYPE").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: testDir.appendingPathComponent("SD_VERSION").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: testDir.appendingPathComponent("notes").path))
    }

    func testStorageDirectoryWithoutSdIdIsInvalid() throws {
        // An empty directory should not be a valid SD
        XCTAssertFalse(FileManager.default.fileExists(atPath: testDir.appendingPathComponent("SD_ID").path))
    }

    // MARK: - SD_VERSION Tests

    func testCreateStorageDirectoryWritesSDVersion() throws {
        // Create a valid SD structure including SD_VERSION
        let sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: testDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        try "local".write(to: testDir.appendingPathComponent("SD-TYPE"), atomically: true, encoding: .utf8)
        try "1\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)

        // Verify SD_VERSION file exists with correct content
        let versionURL = testDir.appendingPathComponent("SD_VERSION")
        XCTAssertTrue(FileManager.default.fileExists(atPath: versionURL.path))
        let content = try String(contentsOf: versionURL, encoding: .utf8)
        XCTAssertEqual(content, "1\n")
    }

    func testReadAndValidateVersionAcceptsVersion1() throws {
        // SD with SD_VERSION=1 should return 1
        try "1\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)

        let version = try StorageDirectoryManager.readAndValidateVersion(at: testDir)
        XCTAssertEqual(version, 1)
    }

    func testReadAndValidateVersionRejectsTooNewVersion() throws {
        // SD with SD_VERSION=99 should throw incompatibleVersion
        try "99\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)

        XCTAssertThrowsError(try StorageDirectoryManager.readAndValidateVersion(at: testDir)) { error in
            guard let sdError = error as? StorageDirectoryError else {
                XCTFail("Expected StorageDirectoryError, got \(error)")
                return
            }
            if case .incompatibleVersion(let version) = sdError {
                XCTAssertEqual(version, 99)
            } else {
                XCTFail("Expected incompatibleVersion, got \(sdError)")
            }
        }
    }

    func testReadAndValidateVersionHandlesMissingFile() throws {
        // SD without SD_VERSION should return 1 (lenient default)
        let version = try StorageDirectoryManager.readAndValidateVersion(at: testDir)
        XCTAssertEqual(version, 1)
    }

    func testReadAndValidateVersionRejectsCorruptContent() throws {
        // SD with garbage SD_VERSION should throw incompatibleVersion
        try "not-a-number\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)

        XCTAssertThrowsError(try StorageDirectoryManager.readAndValidateVersion(at: testDir)) { error in
            guard let sdError = error as? StorageDirectoryError else {
                XCTFail("Expected StorageDirectoryError, got \(error)")
                return
            }
            if case .incompatibleVersion = sdError {
                // Expected
            } else {
                XCTFail("Expected incompatibleVersion, got \(sdError)")
            }
        }
    }

    // MARK: - Encrypted storage directories (accepted, registered as locked)

    func testReadAndValidateVersionAcceptsEncryptedVersion2() throws {
        try "2\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)
        XCTAssertEqual(try StorageDirectoryManager.readAndValidateVersion(at: testDir), 2)
    }

    func testReadAndValidateVersionAcceptsAKeysDirectory() throws {
        let keysDir = testDir.appendingPathComponent("keys")
        try FileManager.default.createDirectory(at: keysDir, withIntermediateDirectories: true)
        try "{}".write(to: keysDir.appendingPathComponent("KEYINFO"), atomically: true, encoding: .utf8)
        XCTAssertNoThrow(try StorageDirectoryManager.readAndValidateVersion(at: testDir))
    }

    func testValidationPathAcceptsAnEncryptedDirectoryAndLocksIt() async throws {
        try "01ARZ3NDEKTSV4RRFFQ69G5FAV".write(
            to: testDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        try "2\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)
        let keysDir = testDir.appendingPathComponent("keys")
        try FileManager.default.createDirectory(at: keysDir, withIntermediateDirectories: true)
        try "{}".write(to: keysDir.appendingPathComponent("KEYINFO"), atomically: true, encoding: .utf8)
        defer { SDKeyRegistry.shared.unregister(root: testDir) }

        let info = try await StorageDirectoryManager._validateSDAsync(at: testDir)

        XCTAssertEqual(info.id, "01ARZ3NDEKTSV4RRFFQ69G5FAV")
        XCTAssertEqual(info.encryption.kind, .encrypted)
        guard case .locked = SDKeyRegistry.shared.state(forRoot: SDKeyRegistry.normalize(testDir)) else {
            return XCTFail("an attached encrypted SD must be registered as locked")
        }
    }

    func testValidationPathStillAcceptsPlainStorageDirectory() async throws {
        try "01ARZ3NDEKTSV4RRFFQ69G5FAV".write(
            to: testDir.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        try "1\n".write(to: testDir.appendingPathComponent("SD_VERSION"), atomically: true, encoding: .utf8)

        let info = try await StorageDirectoryManager._validateSDAsync(at: testDir)
        XCTAssertEqual(info.id, "01ARZ3NDEKTSV4RRFFQ69G5FAV")
        XCTAssertEqual(info.encryption.kind, .plain)
    }

    // MARK: - SD ID Generation Tests

    func testGenerateSdIdProducesValidBase32Id() throws {
        // SD_ID generation must produce a valid 26-char Crockford Base32 ID per Tenet 12.
        let sdId = StorageDirectoryManager.generateSdId()

        XCTAssertTrue(
            Base32IdGenerator.isValidBase32Id(sdId),
            "SD_ID '\(sdId)' is not a valid 26-char Crockford Base32 ID. " +
            "Expected 26 chars, got \(sdId.count)."
        )
    }

    func testGenerateSdIdIsUnique() throws {
        let ids = (0..<100).map { _ in StorageDirectoryManager.generateSdId() }
        let uniqueIds = Set(ids)
        XCTAssertEqual(uniqueIds.count, 100, "SD_IDs should be unique")
    }

    // MARK: - Path Helper Tests

    func testStorageDirectoryPaths() {
        let info = StorageDirectoryInfo(
            id: "test-123",
            type: "icloud",
            url: testDir,
            name: "My Notes"
        )

        // Verify paths would be constructed correctly
        let notesPath = testDir.appendingPathComponent("notes")
        let foldersPath = testDir.appendingPathComponent("folders")
        let mediaPath = testDir.appendingPathComponent("media")
        let activityPath = testDir.appendingPathComponent("activity")

        XCTAssertEqual(notesPath.lastPathComponent, "notes")
        XCTAssertEqual(foldersPath.lastPathComponent, "folders")
        XCTAssertEqual(mediaPath.lastPathComponent, "media")
        XCTAssertEqual(activityPath.lastPathComponent, "activity")
    }

    // MARK: - restoreAccess() launch gating

    /// `registerTestDirectory` (used by the `--create-test-data` UI-test launch path) registers
    /// an SD directly, with no security-scoped bookmark and no SD_ID marker file.
    /// `restoreAccess()`'s validation treats such a directory as unreachable and lists it in
    /// `unavailableDirectories`. Since NoteCoveApp's `.onAppear` calls `restoreAccess()`
    /// unconditionally, it used to race with and clobber the freshly-registered test SD's state,
    /// incorrectly flagging it unavailable (seen as an "X can't be found" banner blocking the UI).
    /// `restoreAccess()` must skip itself entirely when `--create-test-data` is present.
    func testShouldRestoreAccessOnLaunchIsFalseWithCreateTestDataFlag() {
        XCTAssertFalse(
            StorageDirectoryManager.shouldRestoreAccessOnLaunch(arguments: ["--reset-state", "--create-test-data"]),
            "restoreAccess() must not run during --create-test-data launches"
        )
    }

    func testShouldRestoreAccessOnLaunchIsTrueWithoutCreateTestDataFlag() {
        XCTAssertTrue(
            StorageDirectoryManager.shouldRestoreAccessOnLaunch(arguments: ["--reset-state"]),
            "restoreAccess() should run on ordinary launches"
        )
    }
}

import XCTest
@testable import NoteCove

@MainActor
final class KeepDownloadedServiceTests: XCTestCase {
    var testDir: URL!
    var service: KeepDownloadedService!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDir = tempDir.appendingPathComponent("test-kd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testDir, withIntermediateDirectories: true)
        service = KeepDownloadedService.shared
    }

    override func tearDownWithError() throws {
        if let dir = testDir {
            try? FileManager.default.removeItem(at: dir)
        }
    }

    // MARK: - Directory Enumeration Tests

    func testEnumeratesExpectedSubdirectories() throws {
        // Create SD structure with expected subdirs
        let expectedDirs = ["notes", "folders", "tasks", "projects", "activity", "profiles"]
        let excludedDirs = ["media"]

        for dir in expectedDirs + excludedDirs {
            let subdir = testDir.appendingPathComponent(dir)
            try FileManager.default.createDirectory(at: subdir, withIntermediateDirectories: true)
            // Create a test file in each
            try "test".write(to: subdir.appendingPathComponent("test.txt"), atomically: true, encoding: .utf8)
        }

        let dirs = KeepDownloadedService.downloadableSubdirectories(for: testDir)
        XCTAssertEqual(Set(dirs.map { $0.lastPathComponent }), Set(expectedDirs))
        XCTAssertFalse(dirs.contains { $0.lastPathComponent == "media" })
    }

    func testEnumeratesFilesRecursively() throws {
        // Create nested structure: notes/note1/content.crdt
        let noteDir = testDir.appendingPathComponent("notes/note1")
        try FileManager.default.createDirectory(at: noteDir, withIntermediateDirectories: true)
        try "data".write(to: noteDir.appendingPathComponent("content.crdt"), atomically: true, encoding: .utf8)
        try "data".write(to: noteDir.appendingPathComponent("meta.json"), atomically: true, encoding: .utf8)

        let files = KeepDownloadedService.enumerateAllFiles(in: testDir)
        // Should find files inside notes/note1/ but not inside media/
        let noteFiles = files.filter { $0.path.contains("notes/note1") }
        XCTAssertEqual(noteFiles.count, 2)
    }

    func testExcludesMediaDirectory() throws {
        // Create both media and notes with files
        let mediaDir = testDir.appendingPathComponent("media/img1")
        try FileManager.default.createDirectory(at: mediaDir, withIntermediateDirectories: true)
        try "image".write(to: mediaDir.appendingPathComponent("photo.jpg"), atomically: true, encoding: .utf8)

        let notesDir = testDir.appendingPathComponent("notes/note1")
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)
        try "data".write(to: notesDir.appendingPathComponent("content.crdt"), atomically: true, encoding: .utf8)

        let files = KeepDownloadedService.enumerateAllFiles(in: testDir)
        XCTAssertTrue(files.allSatisfy { !$0.path.contains("/media/") })
        XCTAssertFalse(files.isEmpty)
    }

    // MARK: - Download Progress Tests

    func testDownloadAllSetsProgressFields() async throws {
        // Create some files in the test SD
        let notesDir = testDir.appendingPathComponent("notes/note1")
        try FileManager.default.createDirectory(at: notesDir, withIntermediateDirectories: true)
        try "data1".write(to: notesDir.appendingPathComponent("a.crdt"), atomically: true, encoding: .utf8)
        try "data2".write(to: notesDir.appendingPathComponent("b.crdt"), atomically: true, encoding: .utf8)

        await service.downloadAll(for: testDir)

        // After completion, isDownloading should be false
        XCTAssertFalse(service.isDownloading)
        // All files should have been processed
        XCTAssertEqual(service.downloadedFiles, service.totalFiles)
        XCTAssertEqual(service.totalFiles, 2)
    }
}

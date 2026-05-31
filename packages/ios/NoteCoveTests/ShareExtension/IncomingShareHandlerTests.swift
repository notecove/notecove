import XCTest
import NoteCoveIntents
@testable import NoteCove

// MARK: - Mock IntentService

final class MockShareIntentService: IntentServiceProtocol, @unchecked Sendable {
    var createNoteCallCount = 0
    var lastTitle: String?
    var lastContent: String?
    var lastFolderId: String?
    var lastSdId: String?
    var shouldThrow = false

    func createNote(title: String, content: String?, contentFormat: ContentFormat, folderId: String?, storageDirectoryId: String?) async throws -> NoteResult {
        createNoteCallCount += 1
        lastTitle = title
        lastContent = content
        lastFolderId = folderId
        lastSdId = storageDirectoryId
        if shouldThrow { throw IntentError.serviceUnavailable }
        return NoteResult(id: "created-note-id", title: title, folderId: folderId, storageDirectoryId: storageDirectoryId ?? "", pinned: false, created: Date(), modified: Date())
    }

    // MARK: - Unused protocol stubs
    func findNotes(query: String?, folderId: String?, storageDirectoryId: String?) async throws -> [NoteResult] { [] }
    func findNotesByTitle(title: String, folderId: String?, storageDirectoryId: String?) async throws -> [NoteResult] { [] }
    func getNote(id: String) async throws -> NoteResult { throw IntentError.serviceUnavailable }
    func getNoteContent(id: String, format: ContentFormat) async throws -> String { "" }
    func appendToNote(id: String, text: String, format: ContentFormat) async throws -> NoteResult { throw IntentError.serviceUnavailable }
    func editNote(id: String, content: String, format: ContentFormat) async throws -> NoteResult { throw IntentError.serviceUnavailable }
    func deleteNote(id: String, storageDirectoryId: String) async throws {}
    func moveNote(id: String, toFolderId: String, storageDirectoryId: String) async throws -> NoteResult { throw IntentError.serviceUnavailable }
    func setNotePinned(id: String, storageDirectoryId: String, pinned: Bool) async throws -> NoteResult { throw IntentError.serviceUnavailable }
    func createFolder(name: String, parentFolderId: String?, storageDirectoryId: String?) async throws -> FolderResult { throw IntentError.serviceUnavailable }
    func findFolders(query: String?, storageDirectoryId: String?) async throws -> [FolderResult] { [] }
    func getFolder(id: String, storageDirectoryId: String) async throws -> FolderResult { throw IntentError.serviceUnavailable }
    func renameFolder(id: String, storageDirectoryId: String, newName: String) async throws -> FolderResult { throw IntentError.serviceUnavailable }
    func deleteFolder(id: String, storageDirectoryId: String) async throws {}
    func getStorageDirectories() async throws -> [StorageDirectoryResult] { [] }
    func createTask(title: String, projectId: String, stateId: String?, priority: Int?, folderId: String?, content: String?, contentFormat: ContentFormat) async throws -> TaskResult { throw IntentError.serviceUnavailable }
    func findTasks(query: String?, projectId: String?, stateId: String?, folderId: String?, limit: Int) async throws -> [TaskResult] { [] }
    func getTask(id: String) async throws -> TaskResult { throw IntentError.serviceUnavailable }
    func getTaskContent(id: String, format: ContentFormat) async throws -> String { "" }
    func updateTask(id: String, title: String?, stateId: String?, priority: Int?, content: String?, contentFormat: ContentFormat) async throws -> TaskResult { throw IntentError.serviceUnavailable }
    func deleteTask(id: String) async throws {}
    func getReadyTasks(projectId: String?, minPriority: Int?, limit: Int) async throws -> [TaskResult] { [] }
    func addComment(taskId: String, content: String) async throws -> CommentResult { throw IntentError.serviceUnavailable }
    func addBlocker(taskId: String, blockerTaskId: String) async throws {}
    func removeBlocker(taskId: String, blockerTaskId: String) async throws {}
    func findProjects() async throws -> [ProjectResult] { [] }
    func getProject(id: String) async throws -> ProjectResult { throw IntentError.serviceUnavailable }
    func unifiedSearch(query: String, typeFilter: SearchTypeFilter, folderId: String?, limit: Int) async throws -> [SearchResultItem] { [] }
    func navigateToNote(id: String) async throws {}
    func navigateToTask(id: String) async throws {}
    func navigateToFolder(id: String, sdId: String) async throws {}
}

// MARK: - Tests

final class IncomingShareHandlerTests: XCTestCase {

    var tempDir: URL!
    var mockService: MockShareIntentService!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("IncomingShareHandlerTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        mockService = MockShareIntentService()
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - Basic creation

    func testCreatesNoteWithCorrectTitle() async throws {
        let share = PendingShare(id: "s1", title: "My Title", text: nil, urlString: nil, folderId: nil, sdId: "sd1", stagedImageIds: [])
        try writeShare(share)

        let handler = IncomingShareHandler(containerURL: tempDir, intentService: mockService)
        let noteId = try await handler.processNext()

        XCTAssertEqual(noteId, "created-note-id")
        XCTAssertEqual(mockService.lastTitle, "My Title")
    }

    func testCreatesNoteWithFolderAndSD() async throws {
        let share = PendingShare(id: "s2", title: "T", text: "Body", urlString: nil, folderId: "f1", sdId: "sd2", stagedImageIds: [])
        try writeShare(share)

        let handler = IncomingShareHandler(containerURL: tempDir, intentService: mockService)
        _ = try await handler.processNext()

        XCTAssertEqual(mockService.lastFolderId, "f1")
        XCTAssertEqual(mockService.lastSdId, "sd2")
    }

    func testNoteContentIncludesTextAndURL() async throws {
        let share = PendingShare(id: "s3", title: "T", text: "Some text", urlString: "https://example.com", folderId: nil, sdId: "sd1", stagedImageIds: [])
        try writeShare(share)

        let handler = IncomingShareHandler(containerURL: tempDir, intentService: mockService)
        _ = try await handler.processNext()

        let content = mockService.lastContent ?? ""
        XCTAssertTrue(content.contains("Some text"), "Content should include the text")
        XCTAssertTrue(content.contains("https://example.com"), "Content should include the URL")
    }

    // MARK: - Cleanup

    func testRemovesPendingFileAfterProcessing() async throws {
        let share = PendingShare(id: "clean-s1", title: "T", text: nil, urlString: nil, folderId: nil, sdId: "sd1", stagedImageIds: [])
        try writeShare(share)

        let jsonURL = tempDir.appendingPathComponent("pending-shares/clean-s1.json")
        XCTAssertTrue(FileManager.default.fileExists(atPath: jsonURL.path))

        let handler = IncomingShareHandler(containerURL: tempDir, intentService: mockService)
        _ = try? await handler.processNext()

        XCTAssertFalse(FileManager.default.fileExists(atPath: jsonURL.path), "JSON file should be cleaned up")
    }

    // MARK: - No pending share

    func testReturnsNilWhenNoPendingShare() async throws {
        let handler = IncomingShareHandler(containerURL: tempDir, intentService: mockService)
        let noteId = try await handler.processNext()
        XCTAssertNil(noteId)
        XCTAssertEqual(mockService.createNoteCallCount, 0)
    }

    // MARK: - Helper

    private func writeShare(_ share: PendingShare) throws {
        let sharesDir = tempDir.appendingPathComponent("pending-shares")
        try FileManager.default.createDirectory(at: sharesDir, withIntermediateDirectories: true)
        let data = try JSONEncoder().encode(share)
        try data.write(to: sharesDir.appendingPathComponent("\(share.id).json"))
    }
}

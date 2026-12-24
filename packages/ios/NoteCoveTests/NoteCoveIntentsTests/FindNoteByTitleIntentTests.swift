import XCTest
import NoteCoveIntents

@MainActor
final class FindNoteByTitleIntentTests: XCTestCase {

    private var mock: MockIntentService!

    override func setUp() {
        super.setUp()
        mock = MockIntentService()
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        mock = nil
        super.tearDown()
    }

    func testServiceUnavailableThrows() async {
        IntentDependencies.service = nil
        let intent = FindNoteByTitleIntent()
        do {
            _ = try await intent.perform()
            XCTFail("Expected serviceUnavailable error")
        } catch IntentError.serviceUnavailable {
            // expected
        } catch {
            XCTFail("Unexpected error: \(error)")
        }
    }

    func testTitleMatchReturnsNoteEntities() async throws {
        let now = Date()
        mock.notes = [
            NoteResult(id: "id-1", title: "Meeting Notes", folderId: nil, storageDirectoryId: "sd-1", pinned: false, created: now, modified: now),
            NoteResult(id: "id-2", title: "Meeting Agenda", folderId: nil, storageDirectoryId: "sd-1", pinned: false, created: now, modified: now),
            NoteResult(id: "id-3", title: "Shopping List", folderId: nil, storageDirectoryId: "sd-1", pinned: false, created: now, modified: now)
        ]

        let intent = FindNoteByTitleIntent()
        intent.title = "Meeting"

        let result = try await intent.perform()
        let entities = try XCTUnwrap(result.value)
        XCTAssertEqual(entities.count, 2)
        let ids = Set(entities.map { $0.id })
        XCTAssertTrue(ids.contains("id-1"))
        XCTAssertTrue(ids.contains("id-2"))
        XCTAssertFalse(ids.contains("id-3"))
    }

    func testNoMatchReturnsEmptyList() async throws {
        mock.notes = []

        let intent = FindNoteByTitleIntent()
        intent.title = "Nonexistent"

        let result = try await intent.perform()
        let entities = try XCTUnwrap(result.value)
        XCTAssertTrue(entities.isEmpty)
    }

    func testFolderFilterPassedThrough() async throws {
        let now = Date()
        mock.notes = [
            NoteResult(id: "n1", title: "Report", folderId: "folder-42", storageDirectoryId: "sd-1", pinned: false, created: now, modified: now),
            NoteResult(id: "n2", title: "Report", folderId: "folder-99", storageDirectoryId: "sd-1", pinned: false, created: now, modified: now)
        ]

        let intent = FindNoteByTitleIntent()
        intent.title = "Report"
        intent.folder = FolderEntity(id: "folder-42", name: "Work", storageDirectoryId: "sd-1")

        let result = try await intent.perform()
        let entities = try XCTUnwrap(result.value)
        XCTAssertEqual(entities.count, 1)
        XCTAssertEqual(entities.first?.id, "n1")
    }
}

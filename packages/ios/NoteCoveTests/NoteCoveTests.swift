import XCTest
@testable import NoteCove

@MainActor
final class NoteCoveTests: XCTestCase {

    override func setUpWithError() throws {
        // Put setup code here
    }

    override func tearDownWithError() throws {
        // Put teardown code here
    }

    func testNoteModel() throws {
        let note = Note(
            id: "test-123",
            sdId: "test-sd",
            title: "Test Note",
            preview: "This is a test",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false
        )

        XCTAssertEqual(note.id, "test-123")
        XCTAssertEqual(note.sdId, "test-sd")
        XCTAssertEqual(note.title, "Test Note")
        XCTAssertFalse(note.isPinned)
    }

    func testFolderModel() throws {
        let folder = Folder(
            id: "folder-1",
            sdId: "test-sd",
            name: "Work",
            parentId: nil,
            order: 0
        )

        XCTAssertEqual(folder.id, "folder-1")
        XCTAssertEqual(folder.sdId, "test-sd")
        XCTAssertEqual(folder.name, "Work")
        XCTAssertNil(folder.parentId)
    }

    func testInstanceIdGeneration() throws {
        let appState = AppState()
        XCTAssertFalse(appState.instanceId.isEmpty)
        // Format: ios-XXXXXXXX-timestamp (e.g., ios-1a2b3c4d-1735612345)
        XCTAssertTrue(appState.instanceId.hasPrefix("ios-"), "Instance ID should start with 'ios-'")
        XCTAssertTrue(appState.instanceId.count > 15, "Instance ID should be at least 16 characters")
    }
}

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
        // Format: 26-char Crockford base32 (Phase 3: removed ios- prefix)
        // Crockford base32 alphabet: 0123456789abcdefghjkmnpqrstvwxyz (excludes i, l, o, u)
        XCTAssertEqual(appState.instanceId.count, 26, "Instance ID should be 26 characters (Crockford base32)")

        // Verify all characters are valid Crockford base32
        let crockfordAlphabet = CharacterSet(charactersIn: "0123456789abcdefghjkmnpqrstvwxyz")
        let idChars = CharacterSet(charactersIn: appState.instanceId)
        XCTAssertTrue(idChars.isSubset(of: crockfordAlphabet), "Instance ID should contain only Crockford base32 characters")
    }
}

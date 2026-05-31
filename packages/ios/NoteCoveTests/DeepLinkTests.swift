import XCTest
@testable import NoteCove

final class DeepLinkTests: XCTestCase {

    // MARK: - Note links

    func testParsesNoteURL() {
        let url = URL(string: "notecove://note/abc123")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .note(id: "abc123"))
    }

    func testParsesNoteURLWithLongId() {
        let id = "7ybhtt4hq5pre4q4d81t7h7qqg"
        let url = URL(string: "notecove://note/\(id)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .note(id: id))
    }

    // MARK: - Task links

    func testParsesTaskURL() {
        let url = URL(string: "notecove://task/xyz789")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .task(id: "xyz789"))
    }

    func testParsesTaskURLWithLongId() {
        let id = "1shrqe596s2j8y4tjw4we0yge0"
        let url = URL(string: "notecove://task/\(id)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .task(id: id))
    }

    // MARK: - New task links

    func testParsesNewTaskURLWithoutProject() {
        let url = URL(string: "notecove://new-task")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .newTask(projectId: nil))
    }

    func testParsesNewTaskURLWithProject() {
        let projectId = "abc123projectid"
        let url = URL(string: "notecove://new-task/\(projectId)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .newTask(projectId: projectId))
    }

    func testParsesNewTaskURLWithLongProjectId() {
        let projectId = "7x0yasxkwgsxajjef9zabr55fh"
        let url = URL(string: "notecove://new-task/\(projectId)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .newTask(projectId: projectId))
    }

    // MARK: - Smart folder links

    func testParsesSmartFolderURL() {
        let url = URL(string: "notecove://smart-folder/sf123")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .smartFolder(id: "sf123"))
    }

    func testParsesSmartFolderURLWithLongId() {
        let id = "7ybhtt4hq5pre4q4d81t7h7qqg"
        let url = URL(string: "notecove://smart-folder/\(id)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .smartFolder(id: id))
    }

    func testReturnsNilForSmartFolderWithMissingId() {
        let url = URL(string: "notecove://smart-folder")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    // MARK: - Folder links

    func testParsesFolderURL() {
        let url = URL(string: "notecove://folder/SD123/F456")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .folder(id: "F456", sdId: "SD123"))
    }

    func testParsesFolderURLWithRealIds() {
        let sdId = "L7F4A7OsT_OAxmYzuHZZhg"
        let folderId = "7ybhtt4hq5pre4q4d81t7h7qqg"
        let url = URL(string: "notecove://folder/\(sdId)/\(folderId)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .folder(id: folderId, sdId: sdId))
    }

    func testReturnsNilForFolderMissingFolderId() {
        let url = URL(string: "notecove://folder/SD123")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    func testReturnsNilForFolderMissingSdId() {
        // Double-slash: sdId segment is empty
        let url = URL(string: "notecove://folder//F456")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    func testReturnsNilForBareFolder() {
        let url = URL(string: "notecove://folder")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    // MARK: - Invalid / unknown URLs

    func testReturnsNilForUnknownHost() {
        let url = URL(string: "notecove://unknown/abc")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    func testReturnsNilForMissingId() {
        let url = URL(string: "notecove://note")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    func testReturnsNilForEmptyId() {
        let url = URL(string: "notecove://note/")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    func testReturnsNilForWrongScheme() {
        let url = URL(string: "https://notecove.io/note/abc")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertNil(result)
    }

    // MARK: - New note links

    func testParsesNewNoteURLWithoutFolder() {
        let url = URL(string: "notecove://new-note")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .newNote(folderId: nil))
    }

    func testParsesNewNoteURLWithFolder() {
        let folderId = "abc123folderid"
        let url = URL(string: "notecove://new-note/\(folderId)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .newNote(folderId: folderId))
    }

    func testParsesNewNoteURLWithLongFolderId() {
        let folderId = "7ybhtt4hq5pre4q4d81t7h7qqg"
        let url = URL(string: "notecove://new-note/\(folderId)")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .newNote(folderId: folderId))
    }

    // MARK: - Incoming share links

    func testParsesIncomingShareURL() {
        let url = URL(string: "notecove://incoming-share")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .incomingShare)
    }

    func testIncomingShareIgnoresPathComponents() {
        // Extra path components are ignored — the presence of incoming-share host is enough
        let url = URL(string: "notecove://incoming-share/extra")!
        let result = DeepLinkHandler.parse(url)
        XCTAssertEqual(result, .incomingShare)
    }
}

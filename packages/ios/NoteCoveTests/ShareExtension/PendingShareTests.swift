import XCTest
@testable import NoteCove

final class PendingShareTests: XCTestCase {

    // MARK: - Codable round-trips

    func testRoundTripURLOnly() throws {
        let share = PendingShare(
            id: "abc123",
            title: "Apple",
            text: nil,
            urlString: "https://apple.com",
            folderId: nil,
            sdId: "sd1",
            stagedImageIds: []
        )
        let data = try JSONEncoder().encode(share)
        let decoded = try JSONDecoder().decode(PendingShare.self, from: data)
        XCTAssertEqual(decoded.id, share.id)
        XCTAssertEqual(decoded.title, share.title)
        XCTAssertNil(decoded.text)
        XCTAssertEqual(decoded.urlString, "https://apple.com")
        XCTAssertNil(decoded.folderId)
        XCTAssertEqual(decoded.sdId, "sd1")
        XCTAssertTrue(decoded.stagedImageIds.isEmpty)
    }

    func testRoundTripTextOnly() throws {
        let share = PendingShare(
            id: "xyz789",
            title: "First line of text",
            text: "First line of text\n\nMore content here.",
            urlString: nil,
            folderId: "folder1",
            sdId: "sd2",
            stagedImageIds: []
        )
        let data = try JSONEncoder().encode(share)
        let decoded = try JSONDecoder().decode(PendingShare.self, from: data)
        XCTAssertEqual(decoded.title, "First line of text")
        XCTAssertEqual(decoded.text, "First line of text\n\nMore content here.")
        XCTAssertNil(decoded.urlString)
        XCTAssertEqual(decoded.folderId, "folder1")
    }

    func testRoundTripURLAndText() throws {
        let share = PendingShare(
            id: "mixed1",
            title: "Page Title",
            text: "Some selected text",
            urlString: "https://example.com/article",
            folderId: nil,
            sdId: "sd3",
            stagedImageIds: []
        )
        let data = try JSONEncoder().encode(share)
        let decoded = try JSONDecoder().decode(PendingShare.self, from: data)
        XCTAssertEqual(decoded.title, "Page Title")
        XCTAssertEqual(decoded.text, "Some selected text")
        XCTAssertEqual(decoded.urlString, "https://example.com/article")
    }

    func testRoundTripWithImages() throws {
        let share = PendingShare(
            id: "img1",
            title: "Photo",
            text: nil,
            urlString: nil,
            folderId: "f1",
            sdId: "sd1",
            stagedImageIds: ["att001", "att002"]
        )
        let data = try JSONEncoder().encode(share)
        let decoded = try JSONDecoder().decode(PendingShare.self, from: data)
        XCTAssertEqual(decoded.stagedImageIds, ["att001", "att002"])
    }

    func testRoundTripAllFieldsNilOptionals() throws {
        let share = PendingShare(
            id: "min1",
            title: "Minimal",
            text: nil,
            urlString: nil,
            folderId: nil,
            sdId: "sd1",
            stagedImageIds: []
        )
        let data = try JSONEncoder().encode(share)
        let decoded = try JSONDecoder().decode(PendingShare.self, from: data)
        XCTAssertNil(decoded.text)
        XCTAssertNil(decoded.urlString)
        XCTAssertNil(decoded.folderId)
    }
}

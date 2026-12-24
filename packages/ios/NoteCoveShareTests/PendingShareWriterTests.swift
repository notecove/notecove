import XCTest
import UIKit
@testable import NoteCoveShare

final class PendingShareWriterTests: XCTestCase {

    var tempDir: URL!

    override func setUpWithError() throws {
        try super.setUpWithError()
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("PendingShareWriterTests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: tempDir)
        try super.tearDownWithError()
    }

    // MARK: - JSON file written

    func testWritesJSONFileAtExpectedPath() throws {
        let share = makePendingShare(id: "test-001")
        try PendingShareWriter.writeToDirectory(pendingShare: share, images: [], containerURL: tempDir)

        let jsonURL = tempDir.appendingPathComponent("pending-shares/test-001.json")
        XCTAssertTrue(FileManager.default.fileExists(atPath: jsonURL.path),
                      "JSON file should exist at \(jsonURL.path)")
    }

    func testWrittenJSONDecodesCorrectly() throws {
        let share = makePendingShare(id: "decode-test", title: "Hello World", sdId: "sd-abc")
        try PendingShareWriter.writeToDirectory(pendingShare: share, images: [], containerURL: tempDir)

        let jsonURL = tempDir.appendingPathComponent("pending-shares/decode-test.json")
        let data = try Data(contentsOf: jsonURL)
        let decoded = try JSONDecoder().decode(PendingShare.self, from: data)
        XCTAssertEqual(decoded.id, "decode-test")
        XCTAssertEqual(decoded.title, "Hello World")
        XCTAssertEqual(decoded.sdId, "sd-abc")
    }

    // MARK: - Image staging

    func testStagesImageFilesAtExpectedPaths() throws {
        let share = makePendingShare(id: "img-test")
        let image = makeTestImage()
        try PendingShareWriter.writeToDirectory(pendingShare: share, images: [image], containerURL: tempDir)

        let imagesDir = tempDir
            .appendingPathComponent("pending-share-images")
            .appendingPathComponent("img-test")
        XCTAssertTrue(FileManager.default.fileExists(atPath: imagesDir.path))
        let files = try FileManager.default.contentsOfDirectory(atPath: imagesDir.path)
        XCTAssertEqual(files.count, 1)
    }

    func testStagedImageIdsInJSON() throws {
        let share = makePendingShare(id: "ids-test")
        let images = [makeTestImage(), makeTestImage()]
        try PendingShareWriter.writeToDirectory(pendingShare: share, images: images, containerURL: tempDir)

        let jsonURL = tempDir.appendingPathComponent("pending-shares/ids-test.json")
        let data = try Data(contentsOf: jsonURL)
        let decoded = try JSONDecoder().decode(PendingShare.self, from: data)
        XCTAssertEqual(decoded.stagedImageIds.count, 2)
    }

    // MARK: - Helpers

    private func makePendingShare(id: String, title: String = "Test", sdId: String = "sd1") -> PendingShare {
        PendingShare(id: id, title: title, text: nil, urlString: nil, folderId: nil, sdId: sdId, stagedImageIds: [])
    }

    private func makeTestImage() -> UIImage {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 10, height: 10))
        return renderer.image { ctx in
            UIColor.red.setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: 10, height: 10))
        }
    }
}

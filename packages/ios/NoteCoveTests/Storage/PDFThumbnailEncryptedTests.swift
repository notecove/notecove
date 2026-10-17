import PDFKit
import UIKit
import XCTest
@testable import NoteCove

/// PDF thumbnails are rendered from decrypted bytes, not from the (ciphertext) file in an encrypted SD.
final class PDFThumbnailEncryptedTests: XCTestCase {
    private var registry: SDKeyRegistry!
    private var gateway: SDFileGateway!
    private var root: URL!

    override func setUpWithError() throws {
        registry = SDKeyRegistry()
        gateway = SDFileGateway(registry: registry)
        root = FileManager.default.temporaryDirectory.appendingPathComponent("sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func makePDF() -> Data {
        UIGraphicsPDFRenderer(bounds: CGRect(x: 0, y: 0, width: 300, height: 400)).pdfData { ctx in
            ctx.beginPage()
            "hello".draw(at: CGPoint(x: 20, y: 20), withAttributes: nil)
        }
    }

    private func thumbnail(of url: URL) async -> String? {
        let service = PDFThumbnailService(gateway: gateway)
        return await withCheckedContinuation { cont in
            service.generateThumbnail(for: url) { cont.resume(returning: $0) }
        }
    }

    func testThumbnailOfAnEncryptedPDF() async throws {
        registry.registerUnlocked(root: root, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
        let pdf = root.appendingPathComponent("media/ABC.pdf")
        try FileManager.default.createDirectory(at: pdf.deletingLastPathComponent(), withIntermediateDirectories: true)
        try gateway.writeFile(pdf, makePDF())
        XCTAssertNil(PDFDocument(url: pdf), "the file on disk must be ciphertext")
        let result = await thumbnail(of: pdf)
        XCTAssertTrue(result?.hasPrefix("data:image/jpeg;base64,") ?? false)
    }

    func testThumbnailOfAPlainPDFStillWorks() async throws {
        let pdf = root.appendingPathComponent("plain.pdf")
        try makePDF().write(to: pdf)
        let result = await thumbnail(of: pdf)
        XCTAssertTrue(result?.hasPrefix("data:image/jpeg;base64,") ?? false)
    }

    func testThumbnailOfALockedPDFIsNil() async throws {
        registry.registerUnlocked(root: root, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
        let pdf = root.appendingPathComponent("media/ABC.pdf")
        try FileManager.default.createDirectory(at: pdf.deletingLastPathComponent(), withIntermediateDirectories: true)
        try gateway.writeFile(pdf, makePDF())
        registry.lock(root: root)
        let result = await thumbnail(of: pdf)
        XCTAssertNil(result)
    }
}

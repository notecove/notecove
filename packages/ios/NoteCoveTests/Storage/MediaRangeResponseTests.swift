import XCTest
@testable import NoteCove

/// The notecove:// scheme handler answers `Range` requests (WKWebView needs them to play video)
/// from the gateway, so encrypted media are decrypted frame by frame.
final class MediaRangeResponseTests: XCTestCase {
    private var registry: SDKeyRegistry!
    private var gateway: SDFileGateway!
    private var root: URL!
    private var file: URL!
    private let payload = Data((0..<200_000).map { UInt8($0 % 251) })
    private let pageURL = URL(string: "notecove://media/note/sd/item/att")!

    override func setUpWithError() throws {
        registry = SDKeyRegistry()
        gateway = SDFileGateway(registry: registry)
        root = FileManager.default.temporaryDirectory.appendingPathComponent("sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        registry.registerUnlocked(root: root, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
        file = root.appendingPathComponent("media/ABC.mp4")
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try gateway.writeFile(file, payload)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func serve(range: String?) throws -> (response: HTTPURLResponse, body: Data) {
        var request = URLRequest(url: pageURL)
        if let range { request.setValue(range, forHTTPHeaderField: "Range") }
        return try MediaRangeResponse.make(for: request, file: file, mimeType: "video/mp4", gateway: gateway)
    }

    func testWithoutRangeServesTheWholePlaintextFile() throws {
        let r = try serve(range: nil)
        XCTAssertEqual(r.response.statusCode, 200)
        XCTAssertEqual(r.body, payload)
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Accept-Ranges"), "bytes")
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Content-Type"), "video/mp4")
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Content-Length"), "\(payload.count)")
    }

    func testClosedRangeAcrossAFrameBoundary() throws {
        let r = try serve(range: "bytes=65530-65545")
        XCTAssertEqual(r.response.statusCode, 206)
        XCTAssertEqual(r.body, payload.subdata(in: 65530..<65546))
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Content-Range"), "bytes 65530-65545/\(payload.count)")
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Content-Length"), "16")
    }

    func testOpenEndedRangeRunsToTheEnd() throws {
        let r = try serve(range: "bytes=199990-")
        XCTAssertEqual(r.response.statusCode, 206)
        XCTAssertEqual(r.body, payload.suffix(10))
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Content-Range"), "bytes 199990-199999/\(payload.count)")
    }

    func testSuffixRangeReturnsTheLastBytes() throws {
        let r = try serve(range: "bytes=-100")
        XCTAssertEqual(r.response.statusCode, 206)
        XCTAssertEqual(r.body, payload.suffix(100))
    }

    func testEndPastTheFileIsClamped() throws {
        let r = try serve(range: "bytes=199998-999999")
        XCTAssertEqual(r.response.statusCode, 206)
        XCTAssertEqual(r.body, payload.suffix(2))
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Content-Range"), "bytes 199998-199999/\(payload.count)")
    }

    func testStartPastTheFileIsNotSatisfiable() throws {
        let r = try serve(range: "bytes=300000-")
        XCTAssertEqual(r.response.statusCode, 416)
        XCTAssertEqual(r.response.value(forHTTPHeaderField: "Content-Range"), "bytes */\(payload.count)")
        XCTAssertTrue(r.body.isEmpty)
    }

    func testMalformedOrMultiRangeFallsBackToTheWholeFile() throws {
        for header in ["bytes=abc", "bytes=0-10,20-30", "items=0-5", "bytes=10-5"] {
            let r = try serve(range: header)
            XCTAssertEqual(r.response.statusCode, 200, header)
            XCTAssertEqual(r.body.count, payload.count, header)
        }
    }

    func testLockedStorageThrows() throws {
        registry.lock(root: root)
        XCTAssertThrowsError(try serve(range: "bytes=0-9"))
        XCTAssertThrowsError(try serve(range: nil))
    }
}

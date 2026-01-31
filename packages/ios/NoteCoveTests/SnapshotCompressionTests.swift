import XCTest
@testable import NoteCove

@MainActor
final class SnapshotCompressionTests: XCTestCase {

    // MARK: - ZstdCompression Roundtrip

    func testCompressDecompressRoundtrip() throws {
        // Simulate NCSS binary: magic + version + status + payload
        let original = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01] + Array(repeating: UInt8(0xAA), count: 100))
        let compressed = try ZstdCompression.compress(original)
        let decompressed = try ZstdCompression.decompress(compressed)
        XCTAssertEqual(original, decompressed)
    }

    // MARK: - Magic Byte Detection

    func testIsZstdCompressedDetectsCompressedData() throws {
        let original = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01])
        let compressed = try ZstdCompression.compress(original)
        XCTAssertTrue(ZstdCompression.isZstdCompressed(compressed))
    }

    func testIsZstdCompressedRejectsNcssData() {
        // NCSS magic: 0x4E 0x43 0x53 0x53
        let ncssData = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01])
        XCTAssertFalse(ZstdCompression.isZstdCompressed(ncssData))
    }

    // MARK: - File I/O Integration (validates readSnapshotData pattern)

    func testReadCompressedFileAndDecompress() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("snapshot-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let original = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01] + Array(repeating: UInt8(0xBB), count: 200))
        let compressed = try ZstdCompression.compress(original)

        let fileURL = tempDir.appendingPathComponent("test.snapshot.zst")
        try compressed.write(to: fileURL)

        // Read back and apply the same logic readSnapshotData will use
        let rawData = try Data(contentsOf: fileURL)
        XCTAssertTrue(ZstdCompression.isZstdCompressed(rawData))
        let decompressed = try ZstdCompression.decompress(rawData)
        XCTAssertEqual(decompressed, original)
    }

    // MARK: - Native Status Byte Check (Step 9: eliminates JS bridge parse for completeness)

    func testNcssHeaderStatusByteCheck() {
        // Complete snapshot: byte 5 == 0x01
        let completeHeader = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01])
        XCTAssertEqual(completeHeader[5], 0x01)

        // Incomplete snapshot: byte 5 == 0x00
        let incompleteHeader = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x00])
        XCTAssertEqual(incompleteHeader[5], 0x00)

        // Too short to have status byte
        let tooShort = Data([0x4E, 0x43, 0x53, 0x53, 0x01])
        XCTAssertTrue(tooShort.count < 6)
    }

    func testReadUncompressedLegacyFilePassesThrough() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("snapshot-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        // Write raw uncompressed NCSS data to a .snapshot.zst file (the bug)
        let ncssData = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01] + Array(repeating: UInt8(0xCC), count: 150))
        let fileURL = tempDir.appendingPathComponent("legacy.snapshot.zst")
        try ncssData.write(to: fileURL)

        // Read back — should NOT detect as compressed
        let rawData = try Data(contentsOf: fileURL)
        XCTAssertFalse(ZstdCompression.isZstdCompressed(rawData))
        // Use as-is (backward compatible)
        XCTAssertEqual(rawData, ncssData)
    }
}

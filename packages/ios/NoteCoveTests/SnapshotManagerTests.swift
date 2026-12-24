import XCTest
@testable import NoteCove

@MainActor
final class SnapshotManagerTests: XCTestCase {

    // MARK: - Compression Error Propagation

    func testWriteCompressedSnapshotReturnsFalseOnCompressionError() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("snapshot-manager-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let fileURL = tempDir.appendingPathComponent("test.snapshot.zst")
        let data = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01] + Array(repeating: UInt8(0xAA), count: 100))

        // Inject a compression stub that always throws
        struct CompressionError: Error {}
        SnapshotManager.shared.compress = { _ in throw CompressionError() }
        defer { SnapshotManager.shared.compress = ZstdCompression.compress }

        let result = SnapshotManager.shared.writeCompressedSnapshot(data: data, to: fileURL, noteId: "test-note")

        XCTAssertFalse(result, "writeCompressedSnapshot must return false when compression fails")
        XCTAssertFalse(
            FileManager.default.fileExists(atPath: fileURL.path),
            "No file must be written when compression fails — writing uncompressed data to a .snapshot.zst file violates format requirements"
        )
    }

    func testWriteCompressedSnapshotSucceedsWithValidData() throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("snapshot-manager-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let fileURL = tempDir.appendingPathComponent("test.snapshot.zst")
        let data = Data([0x4E, 0x43, 0x53, 0x53, 0x01, 0x01] + Array(repeating: UInt8(0xAA), count: 100))

        let result = SnapshotManager.shared.writeCompressedSnapshot(data: data, to: fileURL, noteId: "test-note")

        XCTAssertTrue(result, "writeCompressedSnapshot must return true on success")
        XCTAssertTrue(FileManager.default.fileExists(atPath: fileURL.path), "File must be written on success")

        // Verify the written data is actually zstd-compressed
        let written = try Data(contentsOf: fileURL)
        XCTAssertTrue(ZstdCompression.isZstdCompressed(written), "Written file must contain zstd-compressed data")
    }
}

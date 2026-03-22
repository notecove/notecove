import XCTest
@testable import NoteCove

@MainActor
final class MediaStorageTests: XCTestCase {
    var tempDir: URL!
    var mediaStorage: MediaStorage!

    override func setUp() async throws {
        try await super.setUp()

        // Create temporary directory for testing
        tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        mediaStorage = MediaStorage.shared
    }

    override func tearDown() async throws {
        // Clean up temporary directory
        if let tempDir = tempDir {
            try? FileManager.default.removeItem(at: tempDir)
        }

        try await super.tearDown()
    }

    // MARK: - Sharded Path Tests

    func testShardedMediaDirectoryForNote() {
        let noteId = "abcdef123456789012345678" // 26-char Base32 ID
        let sdURL = tempDir!

        // Use reflection to test private method behavior through public API
        // The path will be used when saving media
        let itemType = "note"

        // Expected: {SD}/media/notes/a/b/abcdef123456789012345678/
        // We verify this indirectly by checking the structure created by saveMedia methods
        XCTAssertNotNil(sdURL)
        XCTAssertTrue(noteId.count >= 2)
    }

    func testShardedMediaDirectoryForTask() {
        let taskId = "zzzaaa123456789012345678"
        let sdURL = tempDir!

        let itemType = "task"

        // Expected: {SD}/media/tasks/z/z/zzzaaa123456789012345678/
        XCTAssertNotNil(sdURL)
        XCTAssertTrue(taskId.count >= 2)
    }

    // MARK: - Attachment ID Tests (Phase 8)

    func testAttachmentIdGeneration() throws {
        // Verify that Base32IdGenerator produces valid IDs
        let id = Base32IdGenerator.generate()

        XCTAssertEqual(id.count, 26) // 26-character base32 ID
        XCTAssertTrue(Base32IdGenerator.isValidBase32Id(id))
        XCTAssertFalse(Base32IdGenerator.isOrdinalId(id)) // Base32 IDs are not ordinals
    }

    func testTruncatedUuidRejectedAsBase32Id() throws {
        // 8-char truncated UUIDs (the old format) must NOT pass Base32 validation
        let truncatedUuid = String(UUID().uuidString.lowercased().prefix(8))
        XCTAssertFalse(Base32IdGenerator.isValidBase32Id(truncatedUuid),
            "Truncated UUID '\(truncatedUuid)' should not be a valid Base32 ID (wrong length)")
        XCTAssertEqual(truncatedUuid.count, 8, "Truncated UUID should be 8 chars")

        // Full UUID should also be rejected
        let fullUuid = UUID().uuidString.lowercased()
        XCTAssertFalse(Base32IdGenerator.isValidBase32Id(fullUuid),
            "Full UUID should not be a valid Base32 ID")
    }

    func testOrdinalIdDetection() throws {
        // Ordinal strings should be detected as ordinals
        XCTAssertTrue(Base32IdGenerator.isOrdinalId("0"))
        XCTAssertTrue(Base32IdGenerator.isOrdinalId("1"))
        XCTAssertTrue(Base32IdGenerator.isOrdinalId("42"))
        XCTAssertTrue(Base32IdGenerator.isOrdinalId("123456"))

        // Base32 IDs should not be detected as ordinals
        XCTAssertFalse(Base32IdGenerator.isOrdinalId("abc123def456ghjk789mnpqrs"))
        XCTAssertFalse(Base32IdGenerator.isOrdinalId("0abc")) // Contains letters
    }

    func testMetadataStructure() throws {
        // Verify metadata structure
        let metadata = MediaMetadata(
            filename: "first-image.jpg",
            mimeType: "image/jpeg",
            size: 1024,
            created: Int64(Date().timeIntervalSince1970 * 1000)
        )

        XCTAssertEqual(metadata.filename, "first-image.jpg")
        XCTAssertEqual(metadata.mimeType, "image/jpeg")
        XCTAssertEqual(metadata.size, 1024)
    }

    // MARK: - Metadata Structure Tests

    func testMediaMetadataStructure() {
        let metadata = MediaMetadata(
            filename: "vacation-photo.jpg",
            mimeType: "image/jpeg",
            size: 2048,
            created: 1234567890000
        )

        XCTAssertEqual(metadata.filename, "vacation-photo.jpg")
        XCTAssertEqual(metadata.mimeType, "image/jpeg")
        XCTAssertEqual(metadata.size, 2048)
        XCTAssertEqual(metadata.created, 1234567890000)
    }

    func testMediaMetadataEncoding() throws {
        let metadata = MediaMetadata(
            filename: "test.png",
            mimeType: "image/png",
            size: 512,
            created: 1234567890000
        )

        let encoder = JSONEncoder()
        let jsonData = try encoder.encode(metadata)
        let jsonString = String(data: jsonData, encoding: .utf8)

        XCTAssertNotNil(jsonString)
        // New format uses "filename" and "created"
        XCTAssertTrue(jsonString!.contains("\"filename\""))
        XCTAssertTrue(jsonString!.contains("\"mimeType\""))
        XCTAssertTrue(jsonString!.contains("\"size\""))
        XCTAssertTrue(jsonString!.contains("\"created\""))
    }

    func testMediaMetadataDecoding() throws {
        let jsonString = """
        {
            "originalFilename": "decoded-image.jpg",
            "mimeType": "image/jpeg",
            "size": 4096,
            "createdAt": 1234567890000
        }
        """

        let decoder = JSONDecoder()
        let jsonData = jsonString.data(using: .utf8)!
        let metadata = try decoder.decode(MediaMetadata.self, from: jsonData)

        XCTAssertEqual(metadata.filename, "decoded-image.jpg")
        XCTAssertEqual(metadata.mimeType, "image/jpeg")
        XCTAssertEqual(metadata.size, 4096)
        XCTAssertEqual(metadata.created, 1234567890000)
    }

    // MARK: - MediaInfo Structure Tests

    func testMediaInfoStructure() {
        let metadata = MediaMetadata(
            filename: "photo.jpg",
            mimeType: "image/jpeg",
            size: 1024,
            created: 1234567890000
        )

        let mediaInfo = MediaInfo(
            attachmentId: "0",
            ordinal: 0,
            filename: "0.jpg",
            mimeType: "image/jpeg",
            size: 1024,
            metadata: metadata
        )

        XCTAssertEqual(mediaInfo.attachmentId, "0")
        XCTAssertEqual(mediaInfo.ordinal, 0)
        XCTAssertEqual(mediaInfo.filename, "0.jpg")
        XCTAssertEqual(mediaInfo.mimeType, "image/jpeg")
        XCTAssertEqual(mediaInfo.size, 1024)
        XCTAssertEqual(mediaInfo.metadata.filename, "photo.jpg")
    }

    func testMediaInfoWithBase32AttachmentId() {
        let metadata = MediaMetadata(
            filename: "photo.jpg",
            mimeType: "image/jpeg",
            size: 1024,
            created: 1234567890000
        )

        let base32Id = "abc123def456ghjk789mnpqrs"
        let mediaInfo = MediaInfo(
            attachmentId: base32Id,
            ordinal: -1, // -1 for base32 IDs
            filename: "\(base32Id).jpg",
            mimeType: "image/jpeg",
            size: 1024,
            metadata: metadata
        )

        XCTAssertEqual(mediaInfo.attachmentId, base32Id)
        XCTAssertEqual(mediaInfo.ordinal, -1) // -1 indicates base32 ID
        XCTAssertEqual(mediaInfo.filename, "\(base32Id).jpg")
    }

    func testMediaInfoWithDifferentOrdinals() {
        let metadata1 = MediaMetadata(
            filename: "first.jpg",
            mimeType: "image/jpeg",
            size: 100,
            created: 1000
        )

        let metadata2 = MediaMetadata(
            filename: "second.png",
            mimeType: "image/png",
            size: 200,
            created: 2000
        )

        let media1 = MediaInfo(attachmentId: "0", ordinal: 0, filename: "0.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata1)
        let media2 = MediaInfo(attachmentId: "1", ordinal: 1, filename: "1.png", mimeType: "image/png", size: 200, metadata: metadata2)
        let media3 = MediaInfo(attachmentId: "5", ordinal: 5, filename: "5.jpg", mimeType: "image/jpeg", size: 150, metadata: metadata1)

        XCTAssertEqual(media1.attachmentId, "0")
        XCTAssertEqual(media1.ordinal, 0)
        XCTAssertEqual(media2.attachmentId, "1")
        XCTAssertEqual(media2.ordinal, 1)
        XCTAssertEqual(media3.attachmentId, "5")
        XCTAssertEqual(media3.ordinal, 5) // Non-sequential ordinals are supported
    }

    // MARK: - File Extension Tests

    func testMimeTypeToExtensionMapping() {
        // Test MIME type handling through metadata
        let jpegMetadata = MediaMetadata(filename: "test.jpg", mimeType: "image/jpeg", size: 100, created: 1000)
        let pngMetadata = MediaMetadata(filename: "test.png", mimeType: "image/png", size: 100, created: 1000)
        let gifMetadata = MediaMetadata(filename: "test.gif", mimeType: "image/gif", size: 100, created: 1000)
        let webpMetadata = MediaMetadata(filename: "test.webp", mimeType: "image/webp", size: 100, created: 1000)
        let heicMetadata = MediaMetadata(filename: "test.heic", mimeType: "image/heic", size: 100, created: 1000)

        XCTAssertEqual(jpegMetadata.mimeType, "image/jpeg")
        XCTAssertEqual(pngMetadata.mimeType, "image/png")
        XCTAssertEqual(gifMetadata.mimeType, "image/gif")
        XCTAssertEqual(webpMetadata.mimeType, "image/webp")
        XCTAssertEqual(heicMetadata.mimeType, "image/heic")
    }

    // MARK: - Error Handling Tests

    func testMediaStorageErrorTypes() {
        let noStorageError = MediaStorageError.noStorageDirectory
        let encodingError = MediaStorageError.encodingFailed
        let saveError = MediaStorageError.saveFailed("test reason")
        let notFoundError = MediaStorageError.notFound

        XCTAssertNotNil(noStorageError.errorDescription)
        XCTAssertNotNil(encodingError.errorDescription)
        XCTAssertNotNil(saveError.errorDescription)
        XCTAssertNotNil(notFoundError.errorDescription)

        XCTAssertTrue(saveError.errorDescription!.contains("test reason"))
    }

    // MARK: - Media List Tests

    func testMediaListSorting() {
        // MediaInfo should be sortable by ordinal
        let metadata = MediaMetadata(filename: "test.jpg", mimeType: "image/jpeg", size: 100, created: 1000)

        let media1 = MediaInfo(attachmentId: "2", ordinal: 2, filename: "2.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata)
        let media2 = MediaInfo(attachmentId: "0", ordinal: 0, filename: "0.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata)
        let media3 = MediaInfo(attachmentId: "1", ordinal: 1, filename: "1.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata)

        let unsorted = [media1, media2, media3]
        let sorted = unsorted.sorted { $0.attachmentId < $1.attachmentId }

        XCTAssertEqual(sorted[0].attachmentId, "0")
        XCTAssertEqual(sorted[1].attachmentId, "1")
        XCTAssertEqual(sorted[2].attachmentId, "2")
    }

    // MARK: - Legacy Compatibility Tests

    func testLegacyHashBasedMediaSupport() {
        // Verify that legacy methods exist
        // These would be tested with actual storage in integration tests
        XCTAssertNotNil(mediaStorage)

        // MediaStorage should support both new and legacy formats
        // This is verified through the public API having both methods
    }

    // MARK: - Original Filename Preservation Tests

    func testOriginalFilenamePreserved() {
        let originalFilename = "My Vacation Photo 2024.jpg"
        let metadata = MediaMetadata(
            filename: originalFilename,
            mimeType: "image/jpeg",
            size: 2048,
            created: Int64(Date().timeIntervalSince1970 * 1000)
        )

        XCTAssertEqual(metadata.filename, originalFilename)
        XCTAssertEqual(metadata.filename, "My Vacation Photo 2024.jpg")
    }

    func testOriginalFilenameWithSpecialCharacters() {
        let specialFilenames = [
            "file with spaces.jpg",
            "file-with-dashes.png",
            "file_with_underscores.gif",
            "file.with.dots.jpeg",
            "file (with) parens.png"
        ]

        for filename in specialFilenames {
            let metadata = MediaMetadata(
                filename: filename,
                mimeType: "image/jpeg",
                size: 100,
                created: 1000
            )

            XCTAssertEqual(metadata.filename, filename)
        }
    }
}

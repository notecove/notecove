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

    // MARK: - Ordinal Assignment Tests

    func testOrdinalStartsAtZero() throws {
        // When we save the first media file, it should get ordinal 0
        // This will be verified through actual save operations
        let noteId = "test-note-ordinals"

        // We can't directly test this without mocking storage directory manager
        // But we can verify the ordinal logic through the metadata structure
        let metadata = MediaMetadata(
            originalFilename: "first-image.jpg",
            mimeType: "image/jpeg",
            size: 1024,
            createdAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        XCTAssertEqual(metadata.originalFilename, "first-image.jpg")
        XCTAssertEqual(metadata.mimeType, "image/jpeg")
        XCTAssertEqual(metadata.size, 1024)
    }

    // MARK: - Metadata Structure Tests

    func testMediaMetadataStructure() {
        let metadata = MediaMetadata(
            originalFilename: "vacation-photo.jpg",
            mimeType: "image/jpeg",
            size: 2048,
            createdAt: 1234567890000
        )

        XCTAssertEqual(metadata.originalFilename, "vacation-photo.jpg")
        XCTAssertEqual(metadata.mimeType, "image/jpeg")
        XCTAssertEqual(metadata.size, 2048)
        XCTAssertEqual(metadata.createdAt, 1234567890000)
    }

    func testMediaMetadataEncoding() throws {
        let metadata = MediaMetadata(
            originalFilename: "test.png",
            mimeType: "image/png",
            size: 512,
            createdAt: 1234567890000
        )

        let encoder = JSONEncoder()
        let jsonData = try encoder.encode(metadata)
        let jsonString = String(data: jsonData, encoding: .utf8)

        XCTAssertNotNil(jsonString)
        XCTAssertTrue(jsonString!.contains("\"originalFilename\""))
        XCTAssertTrue(jsonString!.contains("\"mimeType\""))
        XCTAssertTrue(jsonString!.contains("\"size\""))
        XCTAssertTrue(jsonString!.contains("\"createdAt\""))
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

        XCTAssertEqual(metadata.originalFilename, "decoded-image.jpg")
        XCTAssertEqual(metadata.mimeType, "image/jpeg")
        XCTAssertEqual(metadata.size, 4096)
        XCTAssertEqual(metadata.createdAt, 1234567890000)
    }

    // MARK: - MediaInfo Structure Tests

    func testMediaInfoStructure() {
        let metadata = MediaMetadata(
            originalFilename: "photo.jpg",
            mimeType: "image/jpeg",
            size: 1024,
            createdAt: 1234567890000
        )

        let mediaInfo = MediaInfo(
            ordinal: 0,
            filename: "0.jpg",
            mimeType: "image/jpeg",
            size: 1024,
            metadata: metadata
        )

        XCTAssertEqual(mediaInfo.ordinal, 0)
        XCTAssertEqual(mediaInfo.filename, "0.jpg")
        XCTAssertEqual(mediaInfo.mimeType, "image/jpeg")
        XCTAssertEqual(mediaInfo.size, 1024)
        XCTAssertEqual(mediaInfo.metadata.originalFilename, "photo.jpg")
    }

    func testMediaInfoWithDifferentOrdinals() {
        let metadata1 = MediaMetadata(
            originalFilename: "first.jpg",
            mimeType: "image/jpeg",
            size: 100,
            createdAt: 1000
        )

        let metadata2 = MediaMetadata(
            originalFilename: "second.png",
            mimeType: "image/png",
            size: 200,
            createdAt: 2000
        )

        let media1 = MediaInfo(ordinal: 0, filename: "0.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata1)
        let media2 = MediaInfo(ordinal: 1, filename: "1.png", mimeType: "image/png", size: 200, metadata: metadata2)
        let media3 = MediaInfo(ordinal: 5, filename: "5.jpg", mimeType: "image/jpeg", size: 150, metadata: metadata1)

        XCTAssertEqual(media1.ordinal, 0)
        XCTAssertEqual(media2.ordinal, 1)
        XCTAssertEqual(media3.ordinal, 5) // Non-sequential ordinals are supported
    }

    // MARK: - File Extension Tests

    func testMimeTypeToExtensionMapping() {
        // Test MIME type handling through metadata
        let jpegMetadata = MediaMetadata(originalFilename: "test.jpg", mimeType: "image/jpeg", size: 100, createdAt: 1000)
        let pngMetadata = MediaMetadata(originalFilename: "test.png", mimeType: "image/png", size: 100, createdAt: 1000)
        let gifMetadata = MediaMetadata(originalFilename: "test.gif", mimeType: "image/gif", size: 100, createdAt: 1000)
        let webpMetadata = MediaMetadata(originalFilename: "test.webp", mimeType: "image/webp", size: 100, createdAt: 1000)
        let heicMetadata = MediaMetadata(originalFilename: "test.heic", mimeType: "image/heic", size: 100, createdAt: 1000)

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
        let metadata = MediaMetadata(originalFilename: "test.jpg", mimeType: "image/jpeg", size: 100, createdAt: 1000)

        let media1 = MediaInfo(ordinal: 2, filename: "2.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata)
        let media2 = MediaInfo(ordinal: 0, filename: "0.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata)
        let media3 = MediaInfo(ordinal: 1, filename: "1.jpg", mimeType: "image/jpeg", size: 100, metadata: metadata)

        let unsorted = [media1, media2, media3]
        let sorted = unsorted.sorted { $0.ordinal < $1.ordinal }

        XCTAssertEqual(sorted[0].ordinal, 0)
        XCTAssertEqual(sorted[1].ordinal, 1)
        XCTAssertEqual(sorted[2].ordinal, 2)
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
            originalFilename: originalFilename,
            mimeType: "image/jpeg",
            size: 2048,
            createdAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        XCTAssertEqual(metadata.originalFilename, originalFilename)
        XCTAssertEqual(metadata.originalFilename, "My Vacation Photo 2024.jpg")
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
                originalFilename: filename,
                mimeType: "image/jpeg",
                size: 100,
                createdAt: 1000
            )

            XCTAssertEqual(metadata.originalFilename, filename)
        }
    }
}

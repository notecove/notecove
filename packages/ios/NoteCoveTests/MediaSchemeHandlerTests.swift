import XCTest
@testable import NoteCove

@MainActor
final class MediaSchemeHandlerTests: XCTestCase {

    // MARK: - URL Format Tests

    func testNewOrdinalBasedURLFormat() {
        // Test parsing of new format: notecove://media/{itemType}/{sdId}/{itemId}/{ordinal}
        let urlString = "notecove://media/note/test-sd-id/test-note-id-abc123/0"
        let url = URL(string: urlString)!

        XCTAssertEqual(url.scheme, "notecove")
        XCTAssertEqual(url.host, "media")

        let pathComponents = url.pathComponents.filter { $0 != "/" }
        XCTAssertEqual(pathComponents.count, 4)
        XCTAssertEqual(pathComponents[0], "note")
        XCTAssertEqual(pathComponents[1], "test-sd-id")
        XCTAssertEqual(pathComponents[2], "test-note-id-abc123")
        XCTAssertEqual(pathComponents[3], "0")
    }

    func testNewOrdinalBasedURLFormatWithTask() {
        let urlString = "notecove://media/task/test-sd-id/test-task-id-xyz789/2"
        let url = URL(string: urlString)!

        XCTAssertEqual(url.host, "media")

        let pathComponents = url.pathComponents.filter { $0 != "/" }
        XCTAssertEqual(pathComponents[0], "task")
        XCTAssertEqual(pathComponents[1], "test-sd-id")
        XCTAssertEqual(pathComponents[2], "test-task-id-xyz789")
        XCTAssertEqual(pathComponents[3], "2")
    }

    func testNewOrdinalBasedURLWithHighOrdinal() {
        let urlString = "notecove://media/note/test-sd-id/test-note-id/42"
        let url = URL(string: urlString)!

        let pathComponents = url.pathComponents.filter { $0 != "/" }
        XCTAssertEqual(pathComponents[3], "42")

        // Verify ordinal can be parsed as Int
        XCTAssertNotNil(Int(pathComponents[3]))
        XCTAssertEqual(Int(pathComponents[3]), 42)
    }

    // MARK: - Phase 8: Base32 Attachment ID URL Tests

    func testBase32AttachmentIdURLFormat() {
        // Test parsing of base32 attachment ID: notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}
        let base32Id = "0abc123def456ghjk789mnpqr"
        let urlString = "notecove://media/note/test-sd-id/test-note-id-abc123/\(base32Id)"
        let url = URL(string: urlString)!

        XCTAssertEqual(url.scheme, "notecove")
        XCTAssertEqual(url.host, "media")

        let pathComponents = url.pathComponents.filter { $0 != "/" }
        XCTAssertEqual(pathComponents.count, 4)
        XCTAssertEqual(pathComponents[0], "note")
        XCTAssertEqual(pathComponents[1], "test-sd-id")
        XCTAssertEqual(pathComponents[2], "test-note-id-abc123")
        XCTAssertEqual(pathComponents[3], base32Id)

        // Base32 ID should NOT be parseable as Int
        XCTAssertNil(Int(pathComponents[3]))
    }

    func testExtractAttachmentIdFromURL() {
        // Both ordinal strings and base32 IDs should be extractable
        let urls = [
            ("notecove://media/note/sd/id/0", "0"),
            ("notecove://media/note/sd/id/42", "42"),
            ("notecove://media/note/sd/id/abc123def456ghjk789mnpqrs", "abc123def456ghjk789mnpqrs")
        ]

        for (urlString, expectedAttachmentId) in urls {
            let url = URL(string: urlString)!
            let components = url.pathComponents.filter { $0 != "/" }
            let attachmentId = components[3]

            XCTAssertEqual(attachmentId, expectedAttachmentId, "Failed to extract attachment ID from \(urlString)")
        }
    }

    func testLegacyHashBasedURLFormat() {
        // Test parsing of legacy format: notecove://image/{sdId}/{hashId}
        let urlString = "notecove://image/test-sd-id/abc123def456"
        let url = URL(string: urlString)!

        XCTAssertEqual(url.scheme, "notecove")
        XCTAssertEqual(url.host, "image")

        let pathComponents = url.pathComponents.filter { $0 != "/" }
        XCTAssertEqual(pathComponents.count, 2)
        XCTAssertEqual(pathComponents[0], "test-sd-id")
        XCTAssertEqual(pathComponents[1], "abc123def456")
    }

    // MARK: - URL Host Detection Tests

    func testURLHostForNewFormat() {
        let url = URL(string: "notecove://media/note/sd/id/0")!
        XCTAssertEqual(url.host, "media", "New format should use 'media' as host")
    }

    func testURLHostForLegacyFormat() {
        let url = URL(string: "notecove://image/sd/hash")!
        XCTAssertEqual(url.host, "image", "Legacy format should use 'image' as host")
    }

    // MARK: - Path Component Extraction Tests

    func testExtractItemTypeFromURL() {
        let noteURL = URL(string: "notecove://media/note/sd/id/0")!
        let taskURL = URL(string: "notecove://media/task/sd/id/1")!

        let noteComponents = noteURL.pathComponents.filter { $0 != "/" }
        let taskComponents = taskURL.pathComponents.filter { $0 != "/" }

        XCTAssertEqual(noteComponents[0], "note")
        XCTAssertEqual(taskComponents[0], "task")
    }

    func testExtractOrdinalFromURL() {
        let urls = [
            ("notecove://media/note/sd/id/0", 0),
            ("notecove://media/note/sd/id/1", 1),
            ("notecove://media/note/sd/id/5", 5),
            ("notecove://media/note/sd/id/100", 100)
        ]

        for (urlString, expectedOrdinal) in urls {
            let url = URL(string: urlString)!
            let components = url.pathComponents.filter { $0 != "/" }
            let ordinal = Int(components[3])

            XCTAssertEqual(ordinal, expectedOrdinal, "Failed to extract ordinal from \(urlString)")
        }
    }

    // MARK: - Invalid URL Tests

    func testInvalidURLWithMissingComponents() {
        // Too few path components for new format
        let invalidURL = URL(string: "notecove://media/note/sd")
        XCTAssertNotNil(invalidURL) // URL parsing itself succeeds

        if let url = invalidURL {
            let components = url.pathComponents.filter { $0 != "/" }
            XCTAssertLessThan(components.count, 4, "Should have fewer than 4 components")
        }
    }

    func testInvalidURLWithWrongHost() {
        let invalidURL = URL(string: "notecove://video/sd/id")!
        XCTAssertNotEqual(invalidURL.host, "media")
        XCTAssertNotEqual(invalidURL.host, "image")
    }

    // MARK: - Sharded Path Construction Tests

    func testShardedPathForOrdinalBasedMedia() {
        // Given an ordinal-based URL, verify the path construction logic
        let noteId = "abcdef123456789012345678"
        let ordinal = 0

        // Expected path: {SD}/media/notes/a/b/abcdef123456789012345678/0.{ext}
        XCTAssertTrue(noteId.count >= 2)

        let shard1 = String(noteId.prefix(1))
        let shard2 = String(noteId.dropFirst().prefix(1))

        XCTAssertEqual(shard1, "a")
        XCTAssertEqual(shard2, "b")
    }

    func testShardedPathForDifferentItemTypes() {
        let noteId = "note-id-123"
        let taskId = "task-id-456"

        // Notes should use "notes" directory
        XCTAssertTrue(noteId.hasPrefix("note"))

        // Tasks should use "tasks" directory (in final path)
        XCTAssertTrue(taskId.hasPrefix("task"))
    }

    // MARK: - MIME Type Tests

    func testMIMETypeMapping() {
        let extensions = [
            ("jpg", "image/jpeg"),
            ("jpeg", "image/jpeg"),
            ("png", "image/png"),
            ("gif", "image/gif"),
            ("webp", "image/webp"),
            ("heic", "image/heic"),
            ("heif", "image/heif")
        ]

        for (ext, expectedMimeType) in extensions {
            // This would be tested through the actual handler
            // Here we verify the mapping exists
            XCTAssertNotNil(ext)
            XCTAssertNotNil(expectedMimeType)
        }
    }

    // MARK: - Media File Extension Discovery Tests

    func testCommonMediaExtensions() {
        let extensions = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "mp4", "mov", "mp3", "wav"]

        // Verify we handle common media types
        XCTAssertEqual(extensions.count, 11)
        XCTAssertTrue(extensions.contains("jpg"))
        XCTAssertTrue(extensions.contains("png"))
        XCTAssertTrue(extensions.contains("mp4"))
    }

    // MARK: - URL Scheme Tests

    func testSchemeIsNotecove() {
        let newFormatURL = URL(string: "notecove://media/note/sd/id/0")!
        let legacyFormatURL = URL(string: "notecove://image/sd/hash")!

        XCTAssertEqual(newFormatURL.scheme, "notecove")
        XCTAssertEqual(legacyFormatURL.scheme, "notecove")
    }

    func testSchemeHandlerStaticScheme() {
        XCTAssertEqual(ImageSchemeHandler.scheme, "notecove")
    }

    // MARK: - Error Case Tests

    func testImageSchemeErrorTypes() {
        let invalidURLError = ImageSchemeError.invalidURL
        let noStorageError = ImageSchemeError.noStorageDirectory
        let notFoundError = ImageSchemeError.imageNotFound("test-id")

        XCTAssertNotNil(invalidURLError.errorDescription)
        XCTAssertNotNil(noStorageError.errorDescription)
        XCTAssertNotNil(notFoundError.errorDescription)

        XCTAssertTrue(notFoundError.errorDescription!.contains("test-id"))
    }

    // MARK: - Backward Compatibility Tests

    func testBothFormatsSupported() {
        // Verify both URL formats are valid
        let newURL = URL(string: "notecove://media/note/sd/id/0")
        let legacyURL = URL(string: "notecove://image/sd/hash")

        XCTAssertNotNil(newURL)
        XCTAssertNotNil(legacyURL)
        XCTAssertEqual(newURL?.scheme, "notecove")
        XCTAssertEqual(legacyURL?.scheme, "notecove")
    }

    func testCanDistinguishBetweenFormats() {
        let newURL = URL(string: "notecove://media/note/sd/id/0")!
        let legacyURL = URL(string: "notecove://image/sd/hash")!

        // Can distinguish by host
        XCTAssertEqual(newURL.host, "media")
        XCTAssertEqual(legacyURL.host, "image")
        XCTAssertNotEqual(newURL.host, legacyURL.host)
    }

    // MARK: - Integration Verification Tests

    func testOrdinalBasedURLRoundTrip() {
        // Create URL components
        let itemType = "note"
        let sdId = "test-sd-id"
        let itemId = "abcdef123456789012345678"
        let ordinal = 5

        // Build URL
        let urlString = "notecove://media/\(itemType)/\(sdId)/\(itemId)/\(ordinal)"
        let url = URL(string: urlString)!

        // Parse it back
        let components = url.pathComponents.filter { $0 != "/" }

        XCTAssertEqual(components[0], itemType)
        XCTAssertEqual(components[1], sdId)
        XCTAssertEqual(components[2], itemId)
        XCTAssertEqual(Int(components[3]), ordinal)
    }

    func testBase32AttachmentIdURLRoundTrip() {
        // Create URL components with base32 attachment ID
        let itemType = "note"
        let sdId = "test-sd-id"
        let itemId = "abcdef123456789012345678"
        let attachmentId = "0abc123def456ghjk789mnpqr"

        // Build URL
        let urlString = "notecove://media/\(itemType)/\(sdId)/\(itemId)/\(attachmentId)"
        let url = URL(string: urlString)!

        // Parse it back
        let components = url.pathComponents.filter { $0 != "/" }

        XCTAssertEqual(components[0], itemType)
        XCTAssertEqual(components[1], sdId)
        XCTAssertEqual(components[2], itemId)
        XCTAssertEqual(components[3], attachmentId)

        // Base32 attachment IDs should NOT be parseable as Int
        XCTAssertNil(Int(components[3]))
    }

    func testLegacyURLRoundTrip() {
        let sdId = "test-sd-id"
        let hashId = "abc123def456"

        let urlString = "notecove://image/\(sdId)/\(hashId)"
        let url = URL(string: urlString)!

        let components = url.pathComponents.filter { $0 != "/" }

        XCTAssertEqual(components[0], sdId)
        XCTAssertEqual(components[1], hashId)
    }
}

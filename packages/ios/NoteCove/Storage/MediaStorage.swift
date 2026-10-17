import Foundation
import UIKit
import CryptoKit
import PDFKit
import AVFoundation

/**
 * Media Storage
 *
 * Handles media file storage in the sync directory with both:
 * - New co-located attachment system: {SD}/notes/{a}/{b}/{noteId}/attachments/{attachmentId}.{ext}
 * - Legacy media system: {SD}/media/notes/{a}/{b}/{noteId}/{ordinal}.{ext} (backward compatible)
 * - Legacy hash-based system: {SD}/media/{hash}.{ext} (backward compatible)
 *
 * The new system co-locates attachments with their parent items for simpler lifecycle management.
 * Phase 8: Attachment IDs are 26-character Crockford base32 strings with ~130 bits of entropy.
 * Legacy ordinal-based IDs (0, 1, 2) are still supported for backward compatibility.
 */

/// Media metadata stored alongside each file
struct MediaMetadata: Codable {
    let filename: String // Original filename
    let mimeType: String
    let size: Int
    let created: Int64 // Unix timestamp in milliseconds (renamed from createdAt for consistency)

    // Image-specific fields (optional)
    let width: Int?
    let height: Int?

    // PDF-specific fields (optional)
    let pageCount: Int?
    let pdfTitle: String?
    let pdfAuthor: String?

    // Video-specific fields (optional)
    let duration: Double? // Duration in seconds
    let codec: String? // Video codec (e.g., "h264", "hevc")

    enum CodingKeys: String, CodingKey {
        case filename
        case mimeType
        case size
        case created
        case width
        case height
        case pageCount
        case pdfTitle
        case pdfAuthor
        case duration
        case codec
    }

    // Support legacy format during transition
    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)

        // Try new format first
        if let filename = try? container.decode(String.self, forKey: .filename) {
            self.filename = filename
        } else {
            // Fall back to legacy format
            let legacyContainer = try decoder.container(keyedBy: LegacyCodingKeys.self)
            self.filename = try legacyContainer.decode(String.self, forKey: .originalFilename)
        }

        self.mimeType = try container.decode(String.self, forKey: .mimeType)
        self.size = try container.decode(Int.self, forKey: .size)

        // Try new format first
        if let created = try? container.decode(Int64.self, forKey: .created) {
            self.created = created
        } else {
            // Fall back to legacy format
            let legacyContainer = try decoder.container(keyedBy: LegacyCodingKeys.self)
            self.created = try legacyContainer.decode(Int64.self, forKey: .createdAt)
        }

        // Optional extended fields — absent in legacy .meta.json files
        self.width = try container.decodeIfPresent(Int.self, forKey: .width)
        self.height = try container.decodeIfPresent(Int.self, forKey: .height)
        self.pageCount = try container.decodeIfPresent(Int.self, forKey: .pageCount)
        self.pdfTitle = try container.decodeIfPresent(String.self, forKey: .pdfTitle)
        self.pdfAuthor = try container.decodeIfPresent(String.self, forKey: .pdfAuthor)
        self.duration = try container.decodeIfPresent(Double.self, forKey: .duration)
        self.codec = try container.decodeIfPresent(String.self, forKey: .codec)
    }

    init(
        filename: String,
        mimeType: String,
        size: Int,
        created: Int64,
        width: Int? = nil,
        height: Int? = nil,
        pageCount: Int? = nil,
        pdfTitle: String? = nil,
        pdfAuthor: String? = nil,
        duration: Double? = nil,
        codec: String? = nil
    ) {
        self.filename = filename
        self.mimeType = mimeType
        self.size = size
        self.created = created
        self.width = width
        self.height = height
        self.pageCount = pageCount
        self.pdfTitle = pdfTitle
        self.pdfAuthor = pdfAuthor
        self.duration = duration
        self.codec = codec
    }

    private enum LegacyCodingKeys: String, CodingKey {
        case originalFilename
        case createdAt
    }
}

/// PDF metadata extracted from a PDF document
struct PDFExtractedMetadata {
    let pageCount: Int
    let title: String?
    let author: String?
}

/// Video metadata extracted from a video file
struct VideoExtractedMetadata {
    let width: Int?
    let height: Int?
    let duration: Double?
    let codec: String?
}

/// Media information including metadata
/// Phase 8: attachmentId replaces ordinal as primary identifier
struct MediaInfo {
    let attachmentId: String // Phase 8: Can be base32 ID or ordinal string
    let ordinal: Int // Deprecated: Use attachmentId instead. -1 for base32 IDs.
    let filename: String // e.g. "abc123def456.png" or "0.png"
    let mimeType: String
    let size: Int
    let metadata: MediaMetadata
}

@MainActor
final class MediaStorage: Sendable {
    /// Shared instance
    static let shared = MediaStorage()

    private let fileManager = FileManager.default

    private init() {}

    // MARK: - New Ordinal-Based Media Storage

    /// Get the attachment directory for a note or task (co-located with item)
    /// New path: {SD}/notes/{a}/{b}/{itemId}/attachments/
    /// Legacy path: {SD}/media/notes/{a}/{b}/{itemId}/
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - sdURL: The storage directory URL
    ///   - legacy: If true, use legacy media path (default: false)
    /// - Returns: The attachment directory path
    private func getAttachmentsDirectory(itemType: String, itemId: String, sdURL: URL, legacy: Bool = false) -> URL {
        guard itemId.count >= 2 else {
            // Fallback for IDs shorter than 2 chars (shouldn't happen with Base32 IDs)
            if legacy {
                return sdURL
                    .appendingPathComponent("media")
                    .appendingPathComponent(itemType + "s") // "notes" or "tasks"
                    .appendingPathComponent(itemId)
            } else {
                return sdURL
                    .appendingPathComponent(itemType + "s") // "notes" or "tasks"
                    .appendingPathComponent(itemId)
                    .appendingPathComponent("attachments")
            }
        }

        let shard1 = String(itemId.prefix(1))
        let shard2 = String(itemId.dropFirst().prefix(1))

        if legacy {
            return sdURL
                .appendingPathComponent("media")
                .appendingPathComponent(itemType + "s") // "notes" or "tasks"
                .appendingPathComponent(shard1)
                .appendingPathComponent(shard2)
                .appendingPathComponent(itemId)
        } else {
            return sdURL
                .appendingPathComponent(itemType + "s") // "notes" or "tasks"
                .appendingPathComponent(shard1)
                .appendingPathComponent(shard2)
                .appendingPathComponent(itemId)
                .appendingPathComponent("attachments")
        }
    }

    /// Save media with base32 attachment ID (Phase 8)
    /// - Parameters:
    ///   - image: The UIImage to save
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - originalFilename: The original filename (e.g. "photo.jpg")
    ///   - mimeType: The MIME type (defaults to JPEG)
    ///   - attachmentId: Optional attachment ID (generates base32 if not provided)
    /// - Returns: Tuple of (attachmentId, sdId) on success
    /// - Throws: MediaStorageError if storage fails
    func saveMedia(_ image: UIImage, itemType: String, itemId: String, sdId: String, originalFilename: String, mimeType: String = "image/jpeg", attachmentId: String? = nil) throws -> (attachmentId: String, sdId: String) {
        guard let (sdURL, resolvedSdId) = resolveSDInfo(sdId: sdId) else {
            throw MediaStorageError.noStorageDirectory
        }
        let sdId = resolvedSdId

        // Normalize image orientation to .up before encoding
        let normalizedImage = normalizeImageOrientation(image)

        // Convert image to data
        let imageData: Data
        let fileExtension: String

        switch mimeType {
        case "image/png":
            guard let data = normalizedImage.pngData() else {
                throw MediaStorageError.encodingFailed
            }
            imageData = data
            fileExtension = "png"
        case "image/jpeg", "image/jpg":
            guard let data = normalizedImage.jpegData(compressionQuality: 0.85) else {
                throw MediaStorageError.encodingFailed
            }
            imageData = data
            fileExtension = "jpg"
        case "image/heic":
            // For HEIC, convert to JPEG for compatibility
            guard let data = normalizedImage.jpegData(compressionQuality: 0.85) else {
                throw MediaStorageError.encodingFailed
            }
            imageData = data
            fileExtension = "jpg"
        default:
            // Default to JPEG for unknown types
            guard let data = normalizedImage.jpegData(compressionQuality: 0.85) else {
                throw MediaStorageError.encodingFailed
            }
            imageData = data
            fileExtension = "jpg"
        }

        // Get co-located attachments directory
        let mediaDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        try fileManager.createDirectory(at: mediaDir, withIntermediateDirectories: true)

        // Use provided attachmentId or generate a new base32 ID
        let finalAttachmentId = attachmentId ?? Base32IdGenerator.generate()

        // Save media file
        let mediaFile = mediaDir.appendingPathComponent("\(finalAttachmentId).\(fileExtension)")
        try SDFileGateway.shared.writeFile(mediaFile, imageData)

        // Extract image dimensions (pixel dimensions, not points)
        let imgWidth = Int(normalizedImage.size.width * normalizedImage.scale)
        let imgHeight = Int(normalizedImage.size.height * normalizedImage.scale)

        // Save metadata file
        let metadata = MediaMetadata(
            filename: originalFilename,
            mimeType: mimeType,
            size: imageData.count,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            width: imgWidth > 0 ? imgWidth : nil,
            height: imgHeight > 0 ? imgHeight : nil
        )
        try saveMetadata(metadata, attachmentId: finalAttachmentId, in: mediaDir)

        print("[MediaStorage] Saved media: \(itemType) \(itemId) attachmentId \(finalAttachmentId), size: \(imageData.count) bytes, \(imgWidth)x\(imgHeight)px")

        // Record activity with attachment ID per ADR supplemental.md
        let activityItemType: ActivityItemType = itemType == "note" ? .mediaNote : .mediaTask
        ActivityLogger.shared.recordMediaActivity(itemType: activityItemType, itemId: itemId, attachmentId: finalAttachmentId)

        return (attachmentId: finalAttachmentId, sdId: sdId)
    }

    /// Save media data directly with base32 attachment ID (Phase 8)
    /// - Parameters:
    ///   - data: The raw media data
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - originalFilename: The original filename
    ///   - mimeType: The MIME type
    ///   - attachmentId: Optional attachment ID (generates base32 if not provided)
    /// - Returns: Tuple of (attachmentId, sdId) on success
    /// - Throws: MediaStorageError if storage fails
    func saveMediaData(_ data: Data, itemType: String, itemId: String, sdId: String, originalFilename: String, mimeType: String, attachmentId: String? = nil) async throws -> (attachmentId: String, sdId: String) {
        guard let (sdURL, resolvedSdId) = resolveSDInfo(sdId: sdId) else {
            throw MediaStorageError.noStorageDirectory
        }
        let sdId = resolvedSdId

        // Determine file extension from MIME type
        let fileExtension: String
        switch mimeType {
        case "image/png":
            fileExtension = "png"
        case "image/jpeg", "image/jpg":
            fileExtension = "jpg"
        case "image/gif":
            fileExtension = "gif"
        case "image/webp":
            fileExtension = "webp"
        case "image/heic", "image/heif":
            fileExtension = "heic"
        case "application/pdf":
            fileExtension = "pdf"
        case "video/mp4":
            fileExtension = "mp4"
        case "video/quicktime":
            fileExtension = "mov"
        case "video/webm":
            fileExtension = "webm"
        default:
            fileExtension = "jpg"
        }

        // Get co-located attachments directory
        let mediaDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        try fileManager.createDirectory(at: mediaDir, withIntermediateDirectories: true)

        // Use provided attachmentId or generate a new base32 ID
        let finalAttachmentId = attachmentId ?? Base32IdGenerator.generate()

        // Save media file
        let mediaFile = mediaDir.appendingPathComponent("\(finalAttachmentId).\(fileExtension)")
        try SDFileGateway.shared.writeFile(mediaFile, data)

        // Extract type-specific extended metadata
        var width: Int?
        var height: Int?
        var pageCount: Int?
        var pdfTitle: String?
        var pdfAuthor: String?
        var duration: Double?
        var codec: String?

        switch mimeType {
        case "image/jpeg", "image/jpg", "image/png", "image/gif", "image/webp", "image/heic", "image/heif":
            if let dims = extractImageDimensions(from: data) {
                width = dims.width
                height = dims.height
            }
        case "application/pdf":
            if let pdfMeta = extractPDFMetadata(from: data) {
                pageCount = pdfMeta.pageCount
                pdfTitle = pdfMeta.title
                pdfAuthor = pdfMeta.author
            }
        case "video/mp4", "video/quicktime", "video/webm":
            // AVFoundation needs a real plaintext file; the one in an encrypted SD is ciphertext
            let temp = try? DecryptedTempService.shared.writeTemporary(data, named: mediaFile.lastPathComponent)
            defer { if let temp { DecryptedTempService.shared.removeTemporary(temp) } }
            if let temp, let videoMeta = await extractVideoMetadata(from: temp) {
                width = videoMeta.width
                height = videoMeta.height
                duration = videoMeta.duration
                codec = videoMeta.codec
            }
        default:
            break
        }

        // Save metadata file with all available fields
        let metadata = MediaMetadata(
            filename: originalFilename,
            mimeType: mimeType,
            size: data.count,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            width: width,
            height: height,
            pageCount: pageCount,
            pdfTitle: pdfTitle,
            pdfAuthor: pdfAuthor,
            duration: duration,
            codec: codec
        )
        try saveMetadata(metadata, attachmentId: finalAttachmentId, in: mediaDir)

        print("[MediaStorage] Saved media data: \(itemType) \(itemId) attachmentId \(finalAttachmentId), size: \(data.count) bytes")

        // Record activity with attachment ID per ADR supplemental.md
        let activityItemType: ActivityItemType = itemType == "note" ? .mediaNote : .mediaTask
        ActivityLogger.shared.recordMediaActivity(itemType: activityItemType, itemId: itemId, attachmentId: finalAttachmentId)

        return (attachmentId: finalAttachmentId, sdId: sdId)
    }

    /// Get media file URL by attachment ID (Phase 8)
    /// Accepts both base32 IDs and ordinal strings for backward compatibility.
    /// Checks new co-located location first, then falls back to legacy media location.
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - attachmentId: The attachment ID (base32 or ordinal string)
    /// - Returns: URL to the media file, or nil if not found
    func getMediaURL(itemType: String, itemId: String, sdId: String, attachmentId: String) -> URL? {
        guard let (sdURL, _) = resolveSDInfo(sdId: sdId) else {
            return nil
        }

        let newDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        if let url = findAttachmentFile(in: newDir, attachmentId: attachmentId) {
            return url
        }

        let legacyDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL, legacy: true)
        return findAttachmentFile(in: legacyDir, attachmentId: attachmentId)
    }

    /// Find a media file with the given attachment ID in a directory, for any file extension.
    /// Checks common media extensions first (fast path), then falls back to a directory scan
    /// so that arbitrary file types (e.g. .md, .txt, .docx) are found even if not in the
    /// hardcoded list.
    ///
    /// Exposed as `internal` so unit tests can exercise the scanning logic directly
    /// without needing a registered storage directory.
    func findAttachmentFile(in dir: URL, attachmentId: String) -> URL? {
        // Fast path: common media extensions
        let commonExtensions = ["jpg", "jpeg", "png", "gif", "webp", "heic", "mp4", "mov", "mp3", "wav", "pdf"]
        for ext in commonExtensions {
            let url = dir.appendingPathComponent("\(attachmentId).\(ext)")
            if fileManager.fileExists(atPath: url.path) {
                return url
            }
        }

        // Fallback: scan directory for any file starting with attachmentId
        guard fileManager.fileExists(atPath: dir.path),
              let contents = try? fileManager.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else {
            return nil
        }
        for file in contents {
            let filename = file.lastPathComponent
            guard !filename.hasSuffix(".meta.json") else { continue }
            if filename.starts(with: "\(attachmentId).") {
                return file
            }
        }
        return nil
    }

    /// Read media metadata (Phase 8)
    /// Accepts both base32 IDs and ordinal strings for backward compatibility.
    /// Checks new co-located location first, then falls back to legacy media location.
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - attachmentId: The attachment ID (base32 or ordinal string)
    /// - Returns: MediaMetadata or nil if not found
    func readMediaMetadata(itemType: String, itemId: String, sdId: String, attachmentId: String) -> MediaMetadata? {
        guard let (sdURL, _) = resolveSDInfo(sdId: sdId) else {
            return nil
        }

        // Try new co-located location first
        let newDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        let newMetadataFile = newDir.appendingPathComponent("\(attachmentId).meta.json")

        if fileManager.fileExists(atPath: newMetadataFile.path),
           let data = try? SDFileGateway.shared.readFile(newMetadataFile),
           let metadata = try? JSONDecoder().decode(MediaMetadata.self, from: data) {
            return metadata
        }

        // Fall back to legacy media location
        let legacyDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL, legacy: true)
        let legacyMetadataFile = legacyDir.appendingPathComponent("\(attachmentId).meta.json")

        guard fileManager.fileExists(atPath: legacyMetadataFile.path),
              let data = try? SDFileGateway.shared.readFile(legacyMetadataFile),
              let metadata = try? JSONDecoder().decode(MediaMetadata.self, from: data) else {
            return nil
        }

        return metadata
    }

    /// List all media attachments for an item (Phase 8)
    /// Supports both base32 attachment IDs and legacy ordinals.
    /// Checks both new co-located and legacy media locations.
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    /// - Returns: Array of MediaInfo objects
    func listMedia(itemType: String, itemId: String, sdId: String) -> [MediaInfo] {
        guard let (sdURL, _) = resolveSDInfo(sdId: sdId) else {
            return []
        }

        var allMediaFiles: [URL] = []

        // Check new co-located location
        let newDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        if fileManager.fileExists(atPath: newDir.path),
           let files = try? fileManager.contentsOfDirectory(at: newDir, includingPropertiesForKeys: nil) {
            allMediaFiles.append(contentsOf: files)
        }

        // Check legacy media location
        let legacyDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL, legacy: true)
        if fileManager.fileExists(atPath: legacyDir.path),
           let files = try? fileManager.contentsOfDirectory(at: legacyDir, includingPropertiesForKeys: nil) {
            allMediaFiles.append(contentsOf: files)
        }

        var mediaList: [MediaInfo] = []
        var seenAttachmentIds = Set<String>()

        // Find all media files (not .meta.json)
        let mediaFiles = allMediaFiles.filter { !$0.lastPathComponent.hasSuffix(".meta.json") }

        for file in mediaFiles {
            let filename = file.lastPathComponent
            let components = filename.split(separator: ".")

            guard components.count >= 2 else {
                continue
            }

            // Extract attachment ID (everything before the extension)
            let attachmentId = String(components[0])

            // Skip if we already processed this attachment ID (prefer new location over legacy)
            if seenAttachmentIds.contains(attachmentId) {
                continue
            }
            seenAttachmentIds.insert(attachmentId)

            // Read metadata
            guard let metadata = readMediaMetadata(itemType: itemType, itemId: itemId, sdId: sdId, attachmentId: attachmentId) else {
                continue
            }

            // Determine ordinal (-1 for base32 IDs, actual number for ordinals)
            let ordinal = Base32IdGenerator.isOrdinalId(attachmentId) ? (Int(attachmentId) ?? -1) : -1

            mediaList.append(MediaInfo(
                attachmentId: attachmentId,
                ordinal: ordinal,
                filename: filename,
                mimeType: metadata.mimeType,
                size: metadata.size,
                metadata: metadata
            ))
        }

        // Sort by attachmentId (ordinals will sort numerically as strings come first)
        return mediaList.sorted { $0.attachmentId < $1.attachmentId }
    }

    // MARK: - Legacy Hash-Based Media Storage (Backward Compatibility)

    /// Save media using legacy hash-based system
    /// Path: {SD}/media/{hash}.{ext}
    /// - Parameters:
    ///   - image: The UIImage to save
    ///   - mimeType: The MIME type (defaults to JPEG)
    /// - Returns: Tuple of (imageId, sdId) on success
    /// - Throws: MediaStorageError if storage fails
    func saveLegacyMedia(_ image: UIImage, sdId: String, mimeType: String = "image/jpeg") throws -> (imageId: String, sdId: String) {
        guard let (sdURL, resolvedSdId) = resolveSDInfo(sdId: sdId) else {
            throw MediaStorageError.noStorageDirectory
        }
        let sdId = resolvedSdId

        // Normalize image orientation to .up before encoding
        let normalizedImage = normalizeImageOrientation(image)

        // Convert image to data
        let imageData: Data
        let fileExtension: String

        switch mimeType {
        case "image/png":
            guard let data = normalizedImage.pngData() else {
                throw MediaStorageError.encodingFailed
            }
            imageData = data
            fileExtension = "png"
        case "image/jpeg", "image/jpg":
            guard let data = normalizedImage.jpegData(compressionQuality: 0.85) else {
                throw MediaStorageError.encodingFailed
            }
            imageData = data
            fileExtension = "jpg"
        default:
            guard let data = normalizedImage.jpegData(compressionQuality: 0.85) else {
                throw MediaStorageError.encodingFailed
            }
            imageData = data
            fileExtension = "jpg"
        }

        // Generate content-addressed imageId using SHA-256
        let hash = SHA256.hash(data: imageData)
        let imageId = hash.prefix(16).compactMap { String(format: "%02x", $0) }.joined()

        // Ensure media directory exists
        let mediaDir = sdURL.appendingPathComponent("media")
        try fileManager.createDirectory(at: mediaDir, withIntermediateDirectories: true)

        // Save the image file
        let imageFile = mediaDir.appendingPathComponent("\(imageId).\(fileExtension)")

        // Check if file already exists (deduplication)
        if !fileManager.fileExists(atPath: imageFile.path) {
            try SDFileGateway.shared.writeFile(imageFile, imageData)
            print("[MediaStorage] Saved legacy media: \(imageId).\(fileExtension), size: \(imageData.count) bytes")
        } else {
            print("[MediaStorage] Legacy media already exists: \(imageId).\(fileExtension)")
        }

        return (imageId: imageId, sdId: sdId)
    }

    /// Get the URL for legacy hash-based media
    func getLegacyMediaURL(imageId: String, sdId: String) -> URL? {
        guard let (sdURL, _) = resolveSDInfo(sdId: sdId) else {
            return nil
        }

        let mediaDir = sdURL.appendingPathComponent("media")

        // Check for common extensions
        for ext in ["jpg", "jpeg", "png", "gif", "webp", "heic"] {
            let imageURL = mediaDir.appendingPathComponent("\(imageId).\(ext)")
            if fileManager.fileExists(atPath: imageURL.path) {
                return imageURL
            }
        }

        return nil
    }

    // MARK: - Helper Methods

    /// Resolve the storage directory URL and ID for a given sdId.
    /// Looks up by sdId first (correct for multi-SD); falls back to activeDirectory.
    private func resolveSDInfo(sdId: String) -> (url: URL, id: String)? {
        if let dir = StorageDirectoryManager.shared.getConcurrentDirectory(id: sdId),
           let url = dir.url {
            return (url, dir.id)
        }
        if let activeDir = StorageDirectoryManager.shared.activeDirectory,
           let url = activeDir.url {
            return (url, activeDir.id)
        }
        return nil
    }

    /// Save metadata file for a media attachment (Phase 8)
    private func saveMetadata(_ metadata: MediaMetadata, attachmentId: String, in directory: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]

        let metadataData = try encoder.encode(metadata)
        let metadataFile = directory.appendingPathComponent("\(attachmentId).meta.json")
        try SDFileGateway.shared.writeFile(metadataFile, metadataData)
    }

    // MARK: - Metadata Extraction Helpers

    /// Extract pixel dimensions from image data using CGImageSource.
    /// Returns nil if data is not a valid image or dimensions cannot be read.
    func extractImageDimensions(from data: Data) -> (width: Int, height: Int)? {
        guard !data.isEmpty,
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
              let width = properties[kCGImagePropertyPixelWidth] as? Int,
              let height = properties[kCGImagePropertyPixelHeight] as? Int,
              width > 0, height > 0 else {
            return nil
        }
        return (width: width, height: height)
    }

    /// Extract metadata from PDF data using PDFKit.
    /// Returns nil if data is not a valid PDF.
    func extractPDFMetadata(from data: Data) -> PDFExtractedMetadata? {
        guard !data.isEmpty,
              let document = PDFDocument(data: data),
              document.pageCount > 0 else {
            return nil
        }
        let attrs = document.documentAttributes
        let title = attrs?[PDFDocumentAttribute.titleAttribute] as? String
        let author = attrs?[PDFDocumentAttribute.authorAttribute] as? String
        return PDFExtractedMetadata(pageCount: document.pageCount, title: title, author: author)
    }

    /// Extract metadata from a video file using AVFoundation.
    /// Returns nil if the URL does not point to a readable video file.
    func extractVideoMetadata(from url: URL) async -> VideoExtractedMetadata? {
        guard FileManager.default.fileExists(atPath: url.path) else {
            return nil
        }
        let asset = AVURLAsset(url: url)
        do {
            let duration = try await asset.load(.duration)
            let durationSeconds = CMTimeGetSeconds(duration)
            guard durationSeconds.isFinite && durationSeconds > 0 else {
                return nil
            }

            var width: Int?
            var height: Int?
            var codec: String?

            let tracks = try await asset.loadTracks(withMediaType: .video)
            if let videoTrack = tracks.first {
                let size = try await videoTrack.load(.naturalSize)
                width = Int(size.width)
                height = Int(size.height)

                // Extract codec from format descriptions
                let formatDescriptions = try await videoTrack.load(.formatDescriptions)
                if let desc = formatDescriptions.first {
                    let fourCC = CMFormatDescriptionGetMediaSubType(desc)
                    codec = fourCCToCodecString(fourCC)
                }
            }

            return VideoExtractedMetadata(width: width, height: height, duration: durationSeconds, codec: codec)
        } catch {
            print("[MediaStorage] Failed to extract video metadata: \(error)")
            return nil
        }
    }

    /// Convert a FourCC code to a human-readable codec string.
    private func fourCCToCodecString(_ fourCC: FourCharCode) -> String? {
        switch fourCC {
        case kCMVideoCodecType_H264: return "h264"
        case kCMVideoCodecType_HEVC: return "hevc"
        case kCMVideoCodecType_VP9: return "vp9"
        case kCMVideoCodecType_AV1: return "av1"
        default:
            // Convert raw FourCC to string representation
            let bytes = [
                UInt8((fourCC >> 24) & 0xFF),
                UInt8((fourCC >> 16) & 0xFF),
                UInt8((fourCC >> 8) & 0xFF),
                UInt8(fourCC & 0xFF)
            ]
            if let str = String(bytes: bytes, encoding: .ascii)?.trimmingCharacters(in: .whitespaces),
               !str.isEmpty {
                return str.lowercased()
            }
            return nil
        }
    }

    /// Normalize image orientation to .up
    private func normalizeImageOrientation(_ image: UIImage) -> UIImage {
        // If already upright, return as-is
        if image.imageOrientation == .up {
            return image
        }

        // Redraw the image with normalized orientation
        UIGraphicsBeginImageContextWithOptions(image.size, false, image.scale)
        image.draw(in: CGRect(origin: .zero, size: image.size))
        let normalizedImage = UIGraphicsGetImageFromCurrentImageContext()
        UIGraphicsEndImageContext()

        return normalizedImage ?? image
    }
}

/// Errors that can occur during media storage
enum MediaStorageError: Error, LocalizedError {
    case noStorageDirectory
    case encodingFailed
    case saveFailed(String)
    case notFound

    var errorDescription: String? {
        switch self {
        case .noStorageDirectory:
            return "No storage directory available"
        case .encodingFailed:
            return "Failed to encode media"
        case .saveFailed(let message):
            return "Failed to save media: \(message)"
        case .notFound:
            return "Media file not found"
        }
    }
}

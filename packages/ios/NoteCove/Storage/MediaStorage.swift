import Foundation
import UIKit
import CryptoKit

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

    enum CodingKeys: String, CodingKey {
        case filename
        case mimeType
        case size
        case created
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
    }

    init(filename: String, mimeType: String, size: Int, created: Int64) {
        self.filename = filename
        self.mimeType = mimeType
        self.size = size
        self.created = created
    }

    private enum LegacyCodingKeys: String, CodingKey {
        case originalFilename
        case createdAt
    }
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
    func saveMedia(_ image: UIImage, itemType: String, itemId: String, originalFilename: String, mimeType: String = "image/jpeg", attachmentId: String? = nil) throws -> (attachmentId: String, sdId: String) {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            throw MediaStorageError.noStorageDirectory
        }
        let sdId = activeDir.id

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
        try imageData.write(to: mediaFile)

        // Save metadata file
        let metadata = MediaMetadata(
            filename: originalFilename,
            mimeType: mimeType,
            size: imageData.count,
            created: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try saveMetadata(metadata, attachmentId: finalAttachmentId, in: mediaDir)

        print("[MediaStorage] Saved media: \(itemType) \(itemId) attachmentId \(finalAttachmentId), size: \(imageData.count) bytes")

        // Record activity
        let activityItemType: ActivityItemType = itemType == "note" ? .mediaNote : .mediaTask
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(itemType: activityItemType, itemId: itemId)
        ActivityLogger.shared.recordActivity(itemType: activityItemType, itemId: itemId, sequenceNumber: sequenceNumber)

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
    func saveMediaData(_ data: Data, itemType: String, itemId: String, originalFilename: String, mimeType: String, attachmentId: String? = nil) throws -> (attachmentId: String, sdId: String) {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            throw MediaStorageError.noStorageDirectory
        }
        let sdId = activeDir.id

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
        try data.write(to: mediaFile)

        // Save metadata file
        let metadata = MediaMetadata(
            filename: originalFilename,
            mimeType: mimeType,
            size: data.count,
            created: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try saveMetadata(metadata, attachmentId: finalAttachmentId, in: mediaDir)

        print("[MediaStorage] Saved media data: \(itemType) \(itemId) attachmentId \(finalAttachmentId), size: \(data.count) bytes")

        // Record activity
        let activityItemType: ActivityItemType = itemType == "note" ? .mediaNote : .mediaTask
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(itemType: activityItemType, itemId: itemId)
        ActivityLogger.shared.recordActivity(itemType: activityItemType, itemId: itemId, sequenceNumber: sequenceNumber)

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
    func getMediaURL(itemType: String, itemId: String, attachmentId: String) -> URL? {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            return nil
        }

        // Try new co-located location first
        let newDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        for ext in ["jpg", "jpeg", "png", "gif", "webp", "heic", "mp4", "mov", "mp3", "wav"] {
            let mediaURL = newDir.appendingPathComponent("\(attachmentId).\(ext)")
            if fileManager.fileExists(atPath: mediaURL.path) {
                return mediaURL
            }
        }

        // Fall back to legacy media location
        let legacyDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL, legacy: true)
        for ext in ["jpg", "jpeg", "png", "gif", "webp", "heic", "mp4", "mov", "mp3", "wav"] {
            let mediaURL = legacyDir.appendingPathComponent("\(attachmentId).\(ext)")
            if fileManager.fileExists(atPath: mediaURL.path) {
                return mediaURL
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
    func readMediaMetadata(itemType: String, itemId: String, attachmentId: String) -> MediaMetadata? {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            return nil
        }

        // Try new co-located location first
        let newDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        let newMetadataFile = newDir.appendingPathComponent("\(attachmentId).meta.json")

        if fileManager.fileExists(atPath: newMetadataFile.path),
           let data = try? Data(contentsOf: newMetadataFile),
           let metadata = try? JSONDecoder().decode(MediaMetadata.self, from: data) {
            return metadata
        }

        // Fall back to legacy media location
        let legacyDir = getAttachmentsDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL, legacy: true)
        let legacyMetadataFile = legacyDir.appendingPathComponent("\(attachmentId).meta.json")

        guard fileManager.fileExists(atPath: legacyMetadataFile.path),
              let data = try? Data(contentsOf: legacyMetadataFile),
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
    func listMedia(itemType: String, itemId: String) -> [MediaInfo] {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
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
            guard let metadata = readMediaMetadata(itemType: itemType, itemId: itemId, attachmentId: attachmentId) else {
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
    func saveLegacyMedia(_ image: UIImage, mimeType: String = "image/jpeg") throws -> (imageId: String, sdId: String) {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            throw MediaStorageError.noStorageDirectory
        }
        let sdId = activeDir.id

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
            try imageData.write(to: imageFile)
            print("[MediaStorage] Saved legacy media: \(imageId).\(fileExtension), size: \(imageData.count) bytes")
        } else {
            print("[MediaStorage] Legacy media already exists: \(imageId).\(fileExtension)")
        }

        return (imageId: imageId, sdId: sdId)
    }

    /// Get the URL for legacy hash-based media
    func getLegacyMediaURL(imageId: String) -> URL? {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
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

    /// Save metadata file for a media attachment (Phase 8)
    private func saveMetadata(_ metadata: MediaMetadata, attachmentId: String, in directory: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]

        let metadataData = try encoder.encode(metadata)
        let metadataFile = directory.appendingPathComponent("\(attachmentId).meta.json")
        try metadataData.write(to: metadataFile)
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

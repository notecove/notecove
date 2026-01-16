import Foundation
import UIKit
import CryptoKit

/**
 * Media Storage
 *
 * Handles media file storage in the sync directory with both:
 * - New ordinal-based system: {SD}/media/notes/{a}/{b}/{noteId}/{ordinal}.{ext}
 * - Legacy hash-based system: {SD}/media/{hash}.{ext} (backward compatible)
 *
 * The new system uses ordinals (0, 1, 2, ...) with metadata files for each attachment.
 * This enables proper media management and cross-instance synchronization.
 */

/// Media metadata stored alongside each file
struct MediaMetadata: Codable {
    let originalFilename: String
    let mimeType: String
    let size: Int
    let createdAt: Int64 // Unix timestamp in milliseconds
}

/// Media information including metadata
struct MediaInfo {
    let ordinal: Int
    let filename: String // e.g. "0.png"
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

    /// Get the sharded media directory for a note or task
    /// Path: {SD}/media/notes/{a}/{b}/{itemId}/
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - sdURL: The storage directory URL
    /// - Returns: The sharded media directory path
    private func getShardedMediaDirectory(itemType: String, itemId: String, sdURL: URL) -> URL {
        guard itemId.count >= 2 else {
            // Fallback for IDs shorter than 2 chars (shouldn't happen with Base32 IDs)
            return sdURL
                .appendingPathComponent("media")
                .appendingPathComponent(itemType + "s") // "notes" or "tasks"
                .appendingPathComponent(itemId)
        }

        let shard1 = String(itemId.prefix(1))
        let shard2 = String(itemId.dropFirst().prefix(1))

        return sdURL
            .appendingPathComponent("media")
            .appendingPathComponent(itemType + "s") // "notes" or "tasks"
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(itemId)
    }

    /// Save media with ordinal-based reference
    /// - Parameters:
    ///   - image: The UIImage to save
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - originalFilename: The original filename (e.g. "photo.jpg")
    ///   - mimeType: The MIME type (defaults to JPEG)
    /// - Returns: Tuple of (ordinal, sdId) on success
    /// - Throws: MediaStorageError if storage fails
    func saveMedia(_ image: UIImage, itemType: String, itemId: String, originalFilename: String, mimeType: String = "image/jpeg") throws -> (ordinal: Int, sdId: String) {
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

        // Get sharded media directory
        let mediaDir = getShardedMediaDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        try fileManager.createDirectory(at: mediaDir, withIntermediateDirectories: true)

        // Find next available ordinal
        let nextOrdinal = try getNextOrdinal(in: mediaDir)

        // Save media file
        let mediaFile = mediaDir.appendingPathComponent("\(nextOrdinal).\(fileExtension)")
        try imageData.write(to: mediaFile)

        // Save metadata file
        let metadata = MediaMetadata(
            originalFilename: originalFilename,
            mimeType: mimeType,
            size: imageData.count,
            createdAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try saveMetadata(metadata, ordinal: nextOrdinal, in: mediaDir)

        print("[MediaStorage] Saved media: \(itemType) \(itemId) ordinal \(nextOrdinal), size: \(imageData.count) bytes")

        // Record activity
        let activityItemType: ActivityItemType = itemType == "note" ? .mediaNote : .mediaTask
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(itemType: activityItemType, itemId: itemId)
        ActivityLogger.shared.recordActivity(itemType: activityItemType, itemId: itemId, sequenceNumber: sequenceNumber)

        return (ordinal: nextOrdinal, sdId: sdId)
    }

    /// Save media data directly with ordinal-based reference
    /// - Parameters:
    ///   - data: The raw media data
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - originalFilename: The original filename
    ///   - mimeType: The MIME type
    /// - Returns: Tuple of (ordinal, sdId) on success
    /// - Throws: MediaStorageError if storage fails
    func saveMediaData(_ data: Data, itemType: String, itemId: String, originalFilename: String, mimeType: String) throws -> (ordinal: Int, sdId: String) {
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

        // Get sharded media directory
        let mediaDir = getShardedMediaDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        try fileManager.createDirectory(at: mediaDir, withIntermediateDirectories: true)

        // Find next available ordinal
        let nextOrdinal = try getNextOrdinal(in: mediaDir)

        // Save media file
        let mediaFile = mediaDir.appendingPathComponent("\(nextOrdinal).\(fileExtension)")
        try data.write(to: mediaFile)

        // Save metadata file
        let metadata = MediaMetadata(
            originalFilename: originalFilename,
            mimeType: mimeType,
            size: data.count,
            createdAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try saveMetadata(metadata, ordinal: nextOrdinal, in: mediaDir)

        print("[MediaStorage] Saved media data: \(itemType) \(itemId) ordinal \(nextOrdinal), size: \(data.count) bytes")

        // Record activity
        let activityItemType: ActivityItemType = itemType == "note" ? .mediaNote : .mediaTask
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(itemType: activityItemType, itemId: itemId)
        ActivityLogger.shared.recordActivity(itemType: activityItemType, itemId: itemId, sequenceNumber: sequenceNumber)

        return (ordinal: nextOrdinal, sdId: sdId)
    }

    /// Get media file URL by ordinal
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - ordinal: The media ordinal
    /// - Returns: URL to the media file, or nil if not found
    func getMediaURL(itemType: String, itemId: String, ordinal: Int) -> URL? {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            return nil
        }

        let mediaDir = getShardedMediaDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)

        // Check for common extensions
        for ext in ["jpg", "jpeg", "png", "gif", "webp", "heic", "mp4", "mov", "mp3", "wav"] {
            let mediaURL = mediaDir.appendingPathComponent("\(ordinal).\(ext)")
            if fileManager.fileExists(atPath: mediaURL.path) {
                return mediaURL
            }
        }

        return nil
    }

    /// Read media metadata
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    ///   - ordinal: The media ordinal
    /// - Returns: MediaMetadata or nil if not found
    func readMediaMetadata(itemType: String, itemId: String, ordinal: Int) -> MediaMetadata? {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            return nil
        }

        let mediaDir = getShardedMediaDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)
        let metadataFile = mediaDir.appendingPathComponent("\(ordinal).meta.json")

        guard fileManager.fileExists(atPath: metadataFile.path),
              let data = try? Data(contentsOf: metadataFile),
              let metadata = try? JSONDecoder().decode(MediaMetadata.self, from: data) else {
            return nil
        }

        return metadata
    }

    /// List all media attachments for an item
    /// - Parameters:
    ///   - itemType: "note" or "task"
    ///   - itemId: The note or task ID
    /// - Returns: Array of MediaInfo objects
    func listMedia(itemType: String, itemId: String) -> [MediaInfo] {
        guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
              let sdURL = activeDir.url else {
            return []
        }

        let mediaDir = getShardedMediaDirectory(itemType: itemType, itemId: itemId, sdURL: sdURL)

        guard fileManager.fileExists(atPath: mediaDir.path),
              let files = try? fileManager.contentsOfDirectory(at: mediaDir, includingPropertiesForKeys: nil) else {
            return []
        }

        var mediaList: [MediaInfo] = []

        // Find all media files (not .meta.json)
        let mediaFiles = files.filter { !$0.lastPathComponent.hasSuffix(".meta.json") }

        for file in mediaFiles {
            let filename = file.lastPathComponent
            let components = filename.split(separator: ".")

            guard components.count >= 2,
                  let ordinal = Int(components[0]) else {
                continue
            }

            // Read metadata
            guard let metadata = readMediaMetadata(itemType: itemType, itemId: itemId, ordinal: ordinal) else {
                continue
            }

            mediaList.append(MediaInfo(
                ordinal: ordinal,
                filename: filename,
                mimeType: metadata.mimeType,
                size: metadata.size,
                metadata: metadata
            ))
        }

        // Sort by ordinal
        return mediaList.sorted { $0.ordinal < $1.ordinal }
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

    /// Find the next available ordinal in a media directory
    private func getNextOrdinal(in directory: URL) throws -> Int {
        guard fileManager.fileExists(atPath: directory.path) else {
            return 0
        }

        let files = try fileManager.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)

        // Find highest ordinal from existing files (not .meta.json)
        var maxOrdinal = -1
        for file in files {
            let filename = file.lastPathComponent
            guard !filename.hasSuffix(".meta.json") else { continue }

            let components = filename.split(separator: ".")
            guard components.count >= 2,
                  let ordinal = Int(components[0]) else {
                continue
            }

            maxOrdinal = max(maxOrdinal, ordinal)
        }

        return maxOrdinal + 1
    }

    /// Save metadata file for a media attachment
    private func saveMetadata(_ metadata: MediaMetadata, ordinal: Int, in directory: URL) throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]

        let metadataData = try encoder.encode(metadata)
        let metadataFile = directory.appendingPathComponent("\(ordinal).meta.json")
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

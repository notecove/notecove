import Foundation
import WebKit

/// WKURLSchemeHandler that intercepts notecove:// URLs to load media from storage directory
///
/// Supports two URL formats:
/// 1. Legacy hash-based: notecove://image/{sdId}/{hashId}
///    Loads from {SD}/media/{hashId}.{ext}
///
/// 2. New ordinal-based: notecove://media/{itemType}/{sdId}/{itemId}/{ordinal}
///    Loads from {SD}/media/{itemType}s/{a}/{b}/{itemId}/{ordinal}.{ext}
///    itemType can be "note" or "task"
final class ImageSchemeHandler: NSObject, WKURLSchemeHandler, @unchecked Sendable {
    /// Shared instance - must be accessed from main actor
    @MainActor static let shared = ImageSchemeHandler()

    /// The URL scheme this handler responds to
    static let scheme = "notecove"

    private override init() {
        super.init()
    }

    // MARK: - WKURLSchemeHandler

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        NSLog("[MediaSchemeHandler] START - webView:start called")

        guard let url = urlSchemeTask.request.url else {
            NSLog("[MediaSchemeHandler] ERROR - No URL in request")
            urlSchemeTask.didFailWithError(ImageSchemeError.invalidURL)
            return
        }

        NSLog("[MediaSchemeHandler] Processing URL: \(url.absoluteString)")
        NSLog("[MediaSchemeHandler] URL host: \(url.host ?? "nil"), path: \(url.path)")

        // Check if this is new ordinal-based format or legacy hash-based format
        if url.host == "media" {
            // New ordinal-based format: notecove://media/{itemType}/{sdId}/{itemId}/{ordinal}
            handleOrdinalBasedMedia(url: url, urlSchemeTask: urlSchemeTask)
        } else if url.host == "image" {
            // Legacy hash-based format: notecove://image/{sdId}/{hashId}
            handleLegacyHashBasedMedia(url: url, urlSchemeTask: urlSchemeTask)
        } else {
            NSLog("[MediaSchemeHandler] Invalid URL host: \(url.host ?? "nil"), expected 'media' or 'image'")
            urlSchemeTask.didFailWithError(ImageSchemeError.invalidURL)
        }
    }

    // MARK: - Ordinal-Based Media Handler

    private func handleOrdinalBasedMedia(url: URL, urlSchemeTask: WKURLSchemeTask) {
        // Parse URL: notecove://media/{itemType}/{sdId}/{itemId}/{ordinal}
        let pathComponents = url.pathComponents.filter { $0 != "/" }
        NSLog("[MediaSchemeHandler] Ordinal-based path components: \(pathComponents)")

        guard pathComponents.count >= 4 else {
            NSLog("[MediaSchemeHandler] Invalid ordinal-based URL format (need itemType, sdId, itemId, ordinal): \(url)")
            urlSchemeTask.didFailWithError(ImageSchemeError.invalidURL)
            return
        }

        let itemType = pathComponents[0] // "note" or "task"
        let sdId = pathComponents[1]
        let itemId = pathComponents[2]
        let ordinalString = pathComponents[3]

        guard let ordinal = Int(ordinalString) else {
            NSLog("[MediaSchemeHandler] Invalid ordinal (not an integer): \(ordinalString)")
            urlSchemeTask.didFailWithError(ImageSchemeError.invalidURL)
            return
        }

        NSLog("[MediaSchemeHandler] Loading ordinal-based media: itemType=\(itemType), sdId=\(sdId), itemId=\(itemId), ordinal=\(ordinal)")

        // Get the storage directory URL
        guard let storageURL = getStorageDirectoryURL() else {
            NSLog("[MediaSchemeHandler] No active storage directory")
            urlSchemeTask.didFailWithError(ImageSchemeError.noStorageDirectory)
            return
        }

        // Build sharded path: {SD}/media/{itemType}s/{a}/{b}/{itemId}/{ordinal}.{ext}
        guard itemId.count >= 2 else {
            NSLog("[MediaSchemeHandler] Item ID too short for sharding: \(itemId)")
            urlSchemeTask.didFailWithError(ImageSchemeError.imageNotFound(itemId))
            return
        }

        let shard1 = String(itemId.prefix(1))
        let shard2 = String(itemId.dropFirst().prefix(1))

        let mediaDir = storageURL
            .appendingPathComponent("media")
            .appendingPathComponent(itemType + "s") // "notes" or "tasks"
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(itemId)

        do {
            // Find the media file with the given ordinal
            let mediaURL = try findMediaFile(in: mediaDir, ordinal: ordinal)

            // Read the media data
            let mediaData = try Data(contentsOf: mediaURL)

            // Determine MIME type from extension
            let mimeType = mimeTypeForExtension(mediaURL.pathExtension)

            // Create response
            let response = URLResponse(
                url: url,
                mimeType: mimeType,
                expectedContentLength: mediaData.count,
                textEncodingName: nil
            )

            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(mediaData)
            urlSchemeTask.didFinish()

            NSLog("[MediaSchemeHandler] Successfully loaded ordinal-based media: \(mediaURL.lastPathComponent), size: \(mediaData.count) bytes")

        } catch {
            NSLog("[MediaSchemeHandler] Failed to load ordinal-based media: \(error)")
            urlSchemeTask.didFailWithError(error)
        }
    }

    // MARK: - Legacy Hash-Based Media Handler

    private func handleLegacyHashBasedMedia(url: URL, urlSchemeTask: WKURLSchemeTask) {
        // Parse URL: notecove://image/{sdId}/{hashId}
        let pathComponents = url.pathComponents.filter { $0 != "/" }
        NSLog("[MediaSchemeHandler] Legacy path components: \(pathComponents)")

        guard pathComponents.count >= 2 else {
            NSLog("[MediaSchemeHandler] Invalid legacy URL format (need sdId and hashId): \(url)")
            urlSchemeTask.didFailWithError(ImageSchemeError.invalidURL)
            return
        }

        let sdId = pathComponents[0]
        let imageId = pathComponents[1]

        NSLog("[MediaSchemeHandler] Loading legacy image: sdId=\(sdId), imageId=\(imageId)")

        // Get the storage directory URL
        guard let storageURL = getStorageDirectoryURL() else {
            NSLog("[MediaSchemeHandler] No active storage directory")
            urlSchemeTask.didFailWithError(ImageSchemeError.noStorageDirectory)
            return
        }

        // Look for the legacy hash-based image in the media folder
        let mediaDir = storageURL.appendingPathComponent("media")

        do {
            // Find the image file (could have various extensions)
            let imageURL = try findImageFile(in: mediaDir, imageId: imageId)

            // Read the image data
            let imageData = try Data(contentsOf: imageURL)

            // Determine MIME type from extension
            let mimeType = mimeTypeForExtension(imageURL.pathExtension)

            // Create response
            let response = URLResponse(
                url: url,
                mimeType: mimeType,
                expectedContentLength: imageData.count,
                textEncodingName: nil
            )

            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(imageData)
            urlSchemeTask.didFinish()

            NSLog("[MediaSchemeHandler] Successfully loaded legacy image: \(imageURL.lastPathComponent), size: \(imageData.count) bytes")

        } catch {
            NSLog("[MediaSchemeHandler] Failed to load legacy image: \(error)")
            urlSchemeTask.didFailWithError(error)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        // Nothing to clean up for simple file reads
    }

    // MARK: - Helper Methods

    /// Get the storage directory URL (thread-safe)
    private func getStorageDirectoryURL() -> URL? {
        var sdURL: URL?
        if Thread.isMainThread {
            sdURL = StorageDirectoryManager.shared.activeDirectory?.url
        } else {
            DispatchQueue.main.sync {
                sdURL = StorageDirectoryManager.shared.activeDirectory?.url
            }
        }
        return sdURL
    }

    /// Find the legacy hash-based image file in the media directory
    /// Images are stored as {hashId}.{extension}
    private func findImageFile(in mediaDir: URL, imageId: String) throws -> URL {
        // Common image extensions to check
        let extensions = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif"]

        // Check for each extension
        for ext in extensions {
            let fileURL = mediaDir.appendingPathComponent("\(imageId).\(ext)")
            if FileManager.default.fileExists(atPath: fileURL.path) {
                return fileURL
            }
        }

        // Also check if file exists with any extension by scanning directory
        let contents = try FileManager.default.contentsOfDirectory(at: mediaDir, includingPropertiesForKeys: nil)
        for file in contents {
            let filename = file.deletingPathExtension().lastPathComponent
            if filename == imageId {
                return file
            }
        }

        throw ImageSchemeError.imageNotFound(imageId)
    }

    /// Find the ordinal-based media file in the sharded media directory
    /// Media files are stored as {ordinal}.{extension}
    private func findMediaFile(in mediaDir: URL, ordinal: Int) throws -> URL {
        // Common media extensions to check
        let extensions = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "mp4", "mov", "mp3", "wav"]

        // Check for each extension
        for ext in extensions {
            let fileURL = mediaDir.appendingPathComponent("\(ordinal).\(ext)")
            if FileManager.default.fileExists(atPath: fileURL.path) {
                return fileURL
            }
        }

        // Also check if file exists with any extension by scanning directory
        if FileManager.default.fileExists(atPath: mediaDir.path) {
            let contents = try FileManager.default.contentsOfDirectory(at: mediaDir, includingPropertiesForKeys: nil)
            for file in contents {
                let filename = file.lastPathComponent
                // Skip metadata files
                guard !filename.hasSuffix(".meta.json") else { continue }

                // Check if this is our ordinal
                if filename.starts(with: "\(ordinal).") {
                    return file
                }
            }
        }

        throw ImageSchemeError.imageNotFound("\(ordinal)")
    }

    /// Get MIME type for file extension
    private func mimeTypeForExtension(_ ext: String) -> String {
        switch ext.lowercased() {
        case "jpg", "jpeg":
            return "image/jpeg"
        case "png":
            return "image/png"
        case "gif":
            return "image/gif"
        case "webp":
            return "image/webp"
        case "heic":
            return "image/heic"
        case "heif":
            return "image/heif"
        case "svg":
            return "image/svg+xml"
        default:
            return "application/octet-stream"
        }
    }
}

/// Errors that can occur when loading images via scheme handler
enum ImageSchemeError: Error, LocalizedError {
    case invalidURL
    case noStorageDirectory
    case imageNotFound(String)

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "Invalid image URL format"
        case .noStorageDirectory:
            return "No storage directory available"
        case .imageNotFound(let imageId):
            return "Image not found: \(imageId)"
        }
    }
}

import Combine
import Foundation
import WebKit

/// WKURLSchemeHandler that intercepts notecove:// URLs to load media from storage directory
///
/// Supports URL formats:
/// 1. Legacy hash-based: notecove://image/{sdId}/{hashId}
///    Loads from {SD}/media/{hashId}.{ext}
///
/// 2. Attachment-based (Phase 8): notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}
///    Loads from (in order):
///    - {SD}/{itemType}s/{a}/{b}/{itemId}/attachments/{attachmentId}.{ext}  (new co-located)
///    - {SD}/media/{itemType}s/{a}/{b}/{itemId}/{attachmentId}.{ext}  (legacy media)
///    itemType can be "note" or "task"
///    attachmentId can be a base32 ID (26 chars) or ordinal string ("0", "1", etc.)
///
/// 3. Bundle assets: notecove://bundle/{path}
///    Loads files from the app Bundle (e.g., emojis/blob-emoji/accordion.svg)
final class ImageSchemeHandler: NSObject, WKURLSchemeHandler, @unchecked Sendable {
    /// Shared instance - must be accessed from main actor
    @MainActor static let shared = ImageSchemeHandler()

    /// The URL scheme this handler responds to
    static let scheme = "notecove"

    /// Thread-safe cache of the active SD URL (used as fallback when sdId not in snapshot).
    /// Updated on the main thread; read from WKURLSchemeHandler background threads.
    private let sdURLLock = NSLock()
    private var _cachedActiveSDURL: URL?
    private var sdURLCancellable: AnyCancellable?

    private override init() {
        super.init()
    }

    /// Subscribe to StorageDirectoryManager active directory changes so we can cache
    /// the active-SD URL without blocking background threads on DispatchQueue.main.sync.
    /// Must be called from the main actor (e.g., app startup).
    @MainActor
    func setupSDURLCache() {
        sdURLLock.lock()
        _cachedActiveSDURL = StorageDirectoryManager.shared.activeDirectory?.url
        sdURLLock.unlock()

        sdURLCancellable = StorageDirectoryManager.shared.$activeDirectory
            .sink { [weak self] activeDir in
                guard let self else { return }
                self.sdURLLock.lock()
                self._cachedActiveSDURL = activeDir?.url
                self.sdURLLock.unlock()
            }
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

        // Check URL format and route to appropriate handler
        if url.host == "media" {
            // New ordinal-based format: notecove://media/{itemType}/{sdId}/{itemId}/{ordinal}
            handleOrdinalBasedMedia(url: url, urlSchemeTask: urlSchemeTask)
        } else if url.host == "image" {
            // Legacy hash-based format: notecove://image/{sdId}/{hashId}
            handleLegacyHashBasedMedia(url: url, urlSchemeTask: urlSchemeTask)
        } else if url.host == "bundle" {
            // Bundle asset format: notecove://bundle/{path}
            handleBundleAsset(url: url, urlSchemeTask: urlSchemeTask)
        } else {
            NSLog("[MediaSchemeHandler] Invalid URL host: \(url.host ?? "nil"), expected 'media', 'image', or 'bundle'")
            urlSchemeTask.didFailWithError(ImageSchemeError.invalidURL)
        }
    }

    // MARK: - Attachment-Based Media Handler (Phase 8)

    private func handleOrdinalBasedMedia(url: URL, urlSchemeTask: WKURLSchemeTask) {
        // Parse URL: notecove://media/{itemType}/{sdId}/{itemId}/{attachmentId}
        let pathComponents = url.pathComponents.filter { $0 != "/" }
        NSLog("[MediaSchemeHandler] Attachment-based path components: \(pathComponents)")

        guard pathComponents.count >= 4 else {
            NSLog("[MediaSchemeHandler] Invalid URL format (need itemType, sdId, itemId, attachmentId): \(url)")
            urlSchemeTask.didFailWithError(ImageSchemeError.invalidURL)
            return
        }

        let itemType = pathComponents[0] // "note" or "task"
        let sdId = pathComponents[1]
        let itemId = pathComponents[2]
        let attachmentId = pathComponents[3] // Can be base32 ID or ordinal string

        NSLog("[MediaSchemeHandler] Loading attachment-based media: itemType=\(itemType), sdId=\(sdId), itemId=\(itemId), attachmentId=\(attachmentId)")

        // Resolve SD URL by sdId; fall back to active SD if not found
        guard let storageURL = getStorageDirectoryURL(sdId: sdId) else {
            NSLog("[MediaSchemeHandler] No storage directory for sdId=\(sdId)")
            urlSchemeTask.didFailWithError(ImageSchemeError.noStorageDirectory)
            return
        }

        // Build sharded paths
        guard itemId.count >= 2 else {
            NSLog("[MediaSchemeHandler] Item ID too short for sharding: \(itemId)")
            urlSchemeTask.didFailWithError(ImageSchemeError.imageNotFound(itemId))
            return
        }

        let shard1 = String(itemId.prefix(1))
        let shard2 = String(itemId.dropFirst().prefix(1))

        // Try new co-located path first: {SD}/{itemType}s/{a}/{b}/{itemId}/attachments/{attachmentId}.{ext}
        let newDir = storageURL
            .appendingPathComponent(itemType + "s") // "notes" or "tasks"
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(itemId)
            .appendingPathComponent("attachments")

        // Then try legacy path: {SD}/media/{itemType}s/{a}/{b}/{itemId}/{attachmentId}.{ext}
        let legacyDir = storageURL
            .appendingPathComponent("media")
            .appendingPathComponent(itemType + "s") // "notes" or "tasks"
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(itemId)

        do {
            // Find the media file with the given attachment ID (try new path, then legacy)
            var mediaURL: URL?
            if let url = try? findMediaFile(in: newDir, attachmentId: attachmentId) {
                mediaURL = url
            } else if let url = try? findMediaFile(in: legacyDir, attachmentId: attachmentId) {
                mediaURL = url
            }

            guard let foundURL = mediaURL else {
                throw ImageSchemeError.imageNotFound(attachmentId)
            }

            // Read the media data
            let mediaData = try SDFileGateway.shared.readFile(foundURL)

            // Determine MIME type from extension
            let mimeType = mimeTypeForExtension(foundURL.pathExtension)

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

            NSLog("[MediaSchemeHandler] Successfully loaded attachment-based media: \(foundURL.lastPathComponent), size: \(mediaData.count) bytes")

        } catch {
            NSLog("[MediaSchemeHandler] Failed to load attachment-based media: \(error)")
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

        // Resolve SD URL by sdId; fall back to active SD if not found
        guard let storageURL = getStorageDirectoryURL(sdId: sdId) else {
            NSLog("[MediaSchemeHandler] No storage directory for sdId=\(sdId)")
            urlSchemeTask.didFailWithError(ImageSchemeError.noStorageDirectory)
            return
        }

        // Look for the legacy hash-based image in the media folder
        let mediaDir = storageURL.appendingPathComponent("media")

        do {
            // Find the image file (could have various extensions)
            let imageURL = try findImageFile(in: mediaDir, imageId: imageId)

            // Read the image data
            let imageData = try SDFileGateway.shared.readFile(imageURL)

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

    // MARK: - Bundle Asset Handler

    private func handleBundleAsset(url: URL, urlSchemeTask: WKURLSchemeTask) {
        // Parse URL: notecove://bundle/{path}
        // The path comes after the host, e.g., /emojis/blob-emoji/accordion.svg
        let resourcePath = url.path

        NSLog("[MediaSchemeHandler] Loading bundle asset: \(resourcePath)")

        // Remove leading slash if present
        let cleanPath = resourcePath.hasPrefix("/") ? String(resourcePath.dropFirst()) : resourcePath

        // Get the file from the app bundle
        guard let resourceURL = Bundle.main.resourceURL else {
            NSLog("[MediaSchemeHandler] Could not get bundle resource URL")
            urlSchemeTask.didFailWithError(ImageSchemeError.bundleResourceNotFound(cleanPath))
            return
        }

        // Try full subpath first; fall back to filename-only for flattened bundle resources
        // (Xcode copies individual file references to the bundle root, collapsing the directory structure)
        let candidateURLs = [
            resourceURL.appendingPathComponent(cleanPath),
            resourceURL.appendingPathComponent((cleanPath as NSString).lastPathComponent)
        ]

        guard let fileURL = candidateURLs.first(where: { FileManager.default.fileExists(atPath: $0.path) }) else {
            NSLog("[MediaSchemeHandler] Bundle resource not found: \(cleanPath)")
            urlSchemeTask.didFailWithError(ImageSchemeError.bundleResourceNotFound(cleanPath))
            return
        }

        do {
            // Read the file data
            let fileData = try SDFileGateway.shared.readFile(fileURL)

            // Determine MIME type from extension
            let mimeType = mimeTypeForExtension(fileURL.pathExtension)

            // Create response
            let response = URLResponse(
                url: url,
                mimeType: mimeType,
                expectedContentLength: fileData.count,
                textEncodingName: nil
            )

            urlSchemeTask.didReceive(response)
            urlSchemeTask.didReceive(fileData)
            urlSchemeTask.didFinish()

            NSLog("[MediaSchemeHandler] Successfully loaded bundle asset: \(cleanPath), size: \(fileData.count) bytes")

        } catch {
            NSLog("[MediaSchemeHandler] Failed to load bundle asset: \(error)")
            urlSchemeTask.didFailWithError(error)
        }
    }

    // MARK: - Helper Methods

    /// Resolve the storage directory URL for the given sdId (thread-safe, non-blocking).
    /// Looks up the sdId in the concurrent snapshot first; falls back to the cached
    /// active-SD URL when the sdId is not in the snapshot (e.g. stale URL, single-SD setup).
    private func getStorageDirectoryURL(sdId: String) -> URL? {
        if let dir = StorageDirectoryManager.shared.getConcurrentDirectory(id: sdId) {
            return dir.url
        }
        // Fallback: active SD URL cached from setupSDURLCache()
        sdURLLock.lock()
        defer { sdURLLock.unlock() }
        return _cachedActiveSDURL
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

    /// Find the attachment-based media file in the media directory (Phase 8)
    /// Media files are stored as {attachmentId}.{extension}
    /// attachmentId can be a base32 ID (26 chars) or ordinal string ("0", "1", etc.)
    private func findMediaFile(in mediaDir: URL, attachmentId: String) throws -> URL {
        // Common media extensions to check
        let extensions = ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "mp4", "mov", "mp3", "wav"]

        // Check for each extension
        for ext in extensions {
            let fileURL = mediaDir.appendingPathComponent("\(attachmentId).\(ext)")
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

                // Check if this is our attachment ID
                if filename.starts(with: "\(attachmentId).") {
                    return file
                }
            }
        }

        throw ImageSchemeError.imageNotFound(attachmentId)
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
    case bundleResourceNotFound(String)

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "Invalid image URL format"
        case .noStorageDirectory:
            return "No storage directory available"
        case .imageNotFound(let imageId):
            return "Image not found: \(imageId)"
        case .bundleResourceNotFound(let path):
            return "Bundle resource not found: \(path)"
        }
    }
}

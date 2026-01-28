import Foundation

/// Service for fetching remote images and converting them to base64 data URLs
/// Used to proxy thumbnail images through Swift to bypass CSP restrictions
actor ImageProxyService {
    /// Maximum allowed image size in bytes (default: 2MB)
    let maxSizeBytes: Int

    /// Request timeout in seconds
    private let timeoutSeconds: Double

    /// URLSession configured for image fetching
    private let session: URLSession

    /// Initialize the image proxy service
    /// - Parameters:
    ///   - maxSizeBytes: Maximum allowed image size (default: 2MB)
    ///   - timeoutSeconds: Request timeout (default: 10 seconds)
    init(maxSizeBytes: Int = 2 * 1024 * 1024, timeoutSeconds: Double = 10) {
        self.maxSizeBytes = maxSizeBytes
        self.timeoutSeconds = timeoutSeconds

        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = timeoutSeconds
        config.timeoutIntervalForResource = timeoutSeconds * 2
        self.session = URLSession(configuration: config)
    }

    /// Fetch a remote image and convert it to a base64 data URL
    /// - Parameter url: The URL of the image to fetch
    /// - Returns: A data URL (e.g., "data:image/jpeg;base64,...") or nil if fetch fails
    func fetchAsDataURL(url: String) async -> String? {
        guard let imageUrl = URL(string: url) else {
            return nil
        }

        do {
            let (data, response) = try await session.data(from: imageUrl)

            // Check HTTP response
            guard let httpResponse = response as? HTTPURLResponse,
                  (200...299).contains(httpResponse.statusCode) else {
                return nil
            }

            // Check content type is an image
            let contentType = httpResponse.value(forHTTPHeaderField: "Content-Type") ?? ""
            guard contentType.hasPrefix("image/") else {
                return nil
            }

            // Check size limit
            guard data.count <= maxSizeBytes else {
                return nil
            }

            // Determine MIME type from content type header or data
            let mimeType = determineMimeType(contentType: contentType, data: data)

            // Convert to base64 data URL
            let base64 = data.base64EncodedString()
            return "data:\(mimeType);base64,\(base64)"

        } catch {
            // Network error, timeout, or other failure - return nil gracefully
            return nil
        }
    }

    /// Determine the MIME type from the content type header or by inspecting the data
    private func determineMimeType(contentType: String, data: Data) -> String {
        // First try to use the content type header
        if contentType.hasPrefix("image/jpeg") {
            return "image/jpeg"
        } else if contentType.hasPrefix("image/png") {
            return "image/png"
        } else if contentType.hasPrefix("image/gif") {
            return "image/gif"
        } else if contentType.hasPrefix("image/webp") {
            return "image/webp"
        } else if contentType.hasPrefix("image/svg") {
            return "image/svg+xml"
        }

        // Fall back to magic byte detection
        if data.count >= 8 {
            let bytes = [UInt8](data.prefix(8))

            // PNG magic bytes: 89 50 4E 47 0D 0A 1A 0A
            if bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47 {
                return "image/png"
            }

            // JPEG magic bytes: FF D8 FF
            if bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
                return "image/jpeg"
            }

            // GIF magic bytes: GIF87a or GIF89a
            if bytes[0] == 0x47 && bytes[1] == 0x49 && bytes[2] == 0x46 {
                return "image/gif"
            }

            // WebP magic bytes: RIFF....WEBP
            if bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 {
                if data.count >= 12 {
                    let webpBytes = [UInt8](data[8..<12])
                    if webpBytes[0] == 0x57 && webpBytes[1] == 0x45 && webpBytes[2] == 0x42 && webpBytes[3] == 0x50 {
                        return "image/webp"
                    }
                }
            }
        }

        // Default to octet-stream if unknown
        return "application/octet-stream"
    }
}

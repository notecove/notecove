import Foundation

/**
 * OEmbed Service
 *
 * Fetches link previews using oEmbed protocol with fallback to HTML metadata scraping.
 */
actor OEmbedService {
    static let shared = OEmbedService()

    // In-memory cache to avoid duplicate requests within session
    private var cache: [String: OEmbedResult] = [:]
    private let cacheExpiry: TimeInterval = 300 // 5 minutes

    // Persistent cache for cross-session caching (lazily initialized)
    private var _persistentCache: OEmbedCacheRepository?
    private var persistentCacheInitialized = false

    // Image proxy for converting thumbnail URLs to data URLs
    private let imageProxy = ImageProxyService()

    /// Get persistent cache, initializing lazily if needed
    private func getPersistentCache() async -> OEmbedCacheRepository? {
        if !persistentCacheInitialized {
            persistentCacheInitialized = true
            if await MainActor.run(body: { DatabaseManager.shared.isInitialized }) {
                _persistentCache = await MainActor.run {
                    OEmbedCacheRepository(databaseManager: DatabaseManager.shared)
                }
            }
        }
        return _persistentCache
    }

    // Known oEmbed providers (subset of most common ones)
    private let providers: [OEmbedProvider] = [
        OEmbedProvider(
            name: "YouTube",
            schemes: ["https://*.youtube.com/watch*", "https://youtu.be/*"],
            endpoint: "https://www.youtube.com/oembed"
        ),
        OEmbedProvider(
            name: "Vimeo",
            schemes: ["https://vimeo.com/*"],
            endpoint: "https://vimeo.com/api/oembed.json"
        ),
        OEmbedProvider(
            name: "Twitter",
            schemes: ["https://twitter.com/*/status/*", "https://x.com/*/status/*"],
            endpoint: "https://publish.twitter.com/oembed"
        ),
        OEmbedProvider(
            name: "Spotify",
            schemes: ["https://open.spotify.com/*"],
            endpoint: "https://open.spotify.com/oembed"
        ),
        OEmbedProvider(
            name: "SoundCloud",
            schemes: ["https://soundcloud.com/*"],
            endpoint: "https://soundcloud.com/oembed"
        ),
        OEmbedProvider(
            name: "Flickr",
            schemes: ["https://*.flickr.com/photos/*", "https://flic.kr/p/*"],
            endpoint: "https://www.flickr.com/services/oembed/"
        ),
        OEmbedProvider(
            name: "TikTok",
            schemes: ["https://www.tiktok.com/*/video/*"],
            endpoint: "https://www.tiktok.com/oembed"
        ),
        OEmbedProvider(
            name: "CodePen",
            schemes: ["https://codepen.io/*/pen/*"],
            endpoint: "https://codepen.io/api/oembed"
        ),
        OEmbedProvider(
            name: "Giphy",
            schemes: ["https://giphy.com/gifs/*", "https://media.giphy.com/media/*"],
            endpoint: "https://giphy.com/services/oembed"
        )
    ]

    private init() {}

    // MARK: - Public API

    /**
     * Fetch link preview data for a URL
     */
    func unfurl(url: String) async -> OEmbedResult {
        // Block all network requests in Paranoid Mode
        if ParanoidMode.isEnabled {
            return OEmbedResult.failure(
                error: "Network requests disabled in Paranoid Mode",
                errorType: "PARANOID_MODE"
            )
        }

        // Check in-memory cache first (fastest)
        if let cached = cache[url], !cached.isExpired {
            return cached
        }

        // Get persistent cache reference (lazy init)
        let persistentCache = await getPersistentCache()

        // Check persistent cache (session TTL: 5 minutes)
        if let cachedJson = try? await MainActor.run(body: {
            try persistentCache?.getOEmbedCache(url: url, maxAgeMs: 5 * 60 * 1000)
        }), let data = decodeOEmbedData(from: cachedJson) {
            let result = OEmbedResult.success(data: data)
            cache[url] = result
            return result
        }

        // Try oEmbed providers first
        var result: OEmbedResult
        if let provider = findProvider(for: url) {
            result = await fetchOEmbed(url: url, provider: provider)
            if !result.success {
                // Fall back to HTML metadata scraping
                result = await scrapeMetadata(url: url)
            }
        } else {
            // Fall back to HTML metadata scraping
            result = await scrapeMetadata(url: url)
        }

        // If successful, process thumbnails and cache
        if result.success, var data = result.data {
            // Convert thumbnail URL to data URL if present
            if let thumbnailUrl = data.thumbnailUrl {
                if let dataUrl = await imageProxy.fetchAsDataURL(url: thumbnailUrl) {
                    data.thumbnailUrl = dataUrl
                    // Cache the thumbnail
                    try? await MainActor.run {
                        try persistentCache?.upsertThumbnail(
                            url: thumbnailUrl,
                            dataUrl: dataUrl,
                            sizeBytes: dataUrl.count
                        )
                    }
                }
            }

            // Update result with processed data
            result = OEmbedResult.success(data: data)

            // Store in persistent cache
            if let jsonData = encodeOEmbedData(data) {
                try? await MainActor.run {
                    try persistentCache?.cacheOEmbed(url: url, rawJson: jsonData)
                }
            }
        }

        // Store in memory cache
        cache[url] = result
        return result
    }

    /// Decode OEmbedData from cached JSON
    private func decodeOEmbedData(from json: String) -> OEmbedData? {
        guard let data = json.data(using: .utf8) else { return nil }
        return try? JSONDecoder().decode(OEmbedData.self, from: data)
    }

    /// Encode OEmbedData to JSON for caching
    private func encodeOEmbedData(_ data: OEmbedData) -> String? {
        guard let jsonData = try? JSONEncoder().encode(data) else { return nil }
        return String(data: jsonData, encoding: .utf8)
    }

    /**
     * Force refresh (bypass cache)
     */
    func refresh(url: String) async -> OEmbedResult {
        cache.removeValue(forKey: url)
        return await unfurl(url: url)
    }

    /**
     * Fetch lightweight metadata for link chips (title + favicon only)
     * More efficient than full unfurl when we just need basic info
     */
    func fetchChipMetadata(url: String) async -> ChipMetadata {
        // Block all network requests in Paranoid Mode
        // Return empty metadata - no title, no favicon (favicon requires network)
        if ParanoidMode.isEnabled {
            return ChipMetadata(title: nil, favicon: nil)
        }

        // Extract domain for favicon caching
        let domain = extractDomainForFavicon(from: url)

        // Get persistent cache reference (lazy init)
        let persistentCache = await getPersistentCache()

        // Check for cached favicon
        var cachedFavicon: String?
        if let domain = domain {
            cachedFavicon = try? await MainActor.run {
                try persistentCache?.getFavicon(domain: domain)
            }
        }

        // Try to get title from cache first (reuse unfurl cache)
        if let cached = cache[url], !cached.isExpired, let data = cached.data {
            let favicon = cachedFavicon ?? buildFaviconUrl(from: url)
            return ChipMetadata(title: data.title, favicon: favicon)
        }

        // Scrape metadata (simpler than full oEmbed)
        guard let requestURL = URL(string: url) else {
            return ChipMetadata(title: nil, favicon: cachedFavicon ?? buildFaviconUrl(from: url))
        }

        do {
            var request = URLRequest(url: requestURL)
            request.timeoutInterval = 10
            request.setValue(
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
                forHTTPHeaderField: "User-Agent"
            )

            let (data, response) = try await URLSession.shared.data(for: request)

            guard let httpResponse = response as? HTTPURLResponse,
                  httpResponse.statusCode == 200,
                  let html = String(data: data, encoding: .utf8) else {
                return ChipMetadata(title: nil, favicon: cachedFavicon ?? buildFaviconUrl(from: url))
            }

            // Extract just the title
            var title: String?
            if let match = extractMetaContent(html: html, property: "og:title") {
                title = match
            } else if let match = extractMetaContent(html: html, name: "twitter:title") {
                title = match
            } else if let match = extractTagContent(html: html, tag: "title") {
                title = match
            }

            // Get favicon - use cached data URL or fetch and cache
            var favicon: String?
            if let cachedFavicon = cachedFavicon {
                favicon = cachedFavicon
            } else if let faviconUrl = buildFaviconUrl(from: url) {
                // Try to convert to data URL and cache
                if let dataUrl = await imageProxy.fetchAsDataURL(url: faviconUrl), let domain = domain {
                    try? await MainActor.run {
                        try persistentCache?.upsertFavicon(domain: domain, dataUrl: dataUrl)
                    }
                    favicon = dataUrl
                } else {
                    favicon = faviconUrl // Fall back to remote URL
                }
            }

            return ChipMetadata(title: title, favicon: favicon)
        } catch {
            NSLog("[OEmbedService] Chip metadata fetch error: \(error)")
            return ChipMetadata(title: nil, favicon: cachedFavicon ?? buildFaviconUrl(from: url))
        }
    }

    /// Extract domain for favicon caching (without www. prefix)
    private func extractDomainForFavicon(from url: String) -> String? {
        guard let urlObj = URL(string: url),
              var host = urlObj.host else {
            return nil
        }
        if host.hasPrefix("www.") {
            host = String(host.dropFirst(4))
        }
        return host
    }

    /**
     * Build a favicon URL for a given page URL
     * Uses Google's favicon service for reliability
     */
    private func buildFaviconUrl(from url: String) -> String? {
        guard let urlObj = URL(string: url),
              let host = urlObj.host else {
            return nil
        }
        // Use Google's favicon service - reliable and handles caching
        return "https://www.google.com/s2/favicons?domain=\(host)&sz=32"
    }

    // MARK: - Provider Matching

    private func findProvider(for url: String) -> OEmbedProvider? {
        for provider in providers {
            for scheme in provider.schemes {
                if matchesScheme(url: url, scheme: scheme) {
                    return provider
                }
            }
        }
        return nil
    }

    private func matchesScheme(url: String, scheme: String) -> Bool {
        // Convert oEmbed scheme pattern to regex
        // * matches any characters
        var pattern = NSRegularExpression.escapedPattern(for: scheme)
        pattern = pattern.replacingOccurrences(of: "\\*", with: ".*")
        pattern = "^" + pattern + "$"

        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else {
            return false
        }

        let range = NSRange(url.startIndex..., in: url)
        return regex.firstMatch(in: url, options: [], range: range) != nil
    }

    // MARK: - oEmbed Fetch

    private func fetchOEmbed(url: String, provider: OEmbedProvider) async -> OEmbedResult {
        guard var components = URLComponents(string: provider.endpoint) else {
            return OEmbedResult.failure(error: "Invalid provider endpoint", errorType: "INVALID_PROVIDER")
        }

        // Add URL parameter
        var queryItems = components.queryItems ?? []
        queryItems.append(URLQueryItem(name: "url", value: url))
        queryItems.append(URLQueryItem(name: "format", value: "json"))
        components.queryItems = queryItems

        guard let requestURL = components.url else {
            return OEmbedResult.failure(error: "Failed to build request URL", errorType: "INVALID_URL")
        }

        do {
            var request = URLRequest(url: requestURL)
            request.timeoutInterval = 10

            let (data, response) = try await URLSession.shared.data(for: request)

            guard let httpResponse = response as? HTTPURLResponse else {
                return OEmbedResult.failure(error: "Invalid response", errorType: "NETWORK_ERROR")
            }

            guard httpResponse.statusCode == 200 else {
                if httpResponse.statusCode == 404 {
                    return OEmbedResult.failure(error: "oEmbed not available", errorType: "NOT_FOUND")
                }
                return OEmbedResult.failure(
                    error: "HTTP \(httpResponse.statusCode)",
                    errorType: "NETWORK_ERROR"
                )
            }

            let decoder = JSONDecoder()
            let oembedData = try decoder.decode(OEmbedData.self, from: data)

            return OEmbedResult.success(data: oembedData)
        } catch {
            NSLog("[OEmbedService] oEmbed fetch error: \(error)")
            return OEmbedResult.failure(error: error.localizedDescription, errorType: "NETWORK_ERROR")
        }
    }

    // MARK: - HTML Metadata Scraping

    private func scrapeMetadata(url: String) async -> OEmbedResult {
        guard let requestURL = URL(string: url) else {
            return OEmbedResult.failure(error: "Invalid URL", errorType: "INVALID_URL")
        }

        do {
            var request = URLRequest(url: requestURL)
            request.timeoutInterval = 10
            // Set a browser-like user agent to avoid blocks
            request.setValue(
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
                forHTTPHeaderField: "User-Agent"
            )

            let (data, response) = try await URLSession.shared.data(for: request)

            guard let httpResponse = response as? HTTPURLResponse else {
                return OEmbedResult.failure(error: "Invalid response", errorType: "NETWORK_ERROR")
            }

            guard httpResponse.statusCode == 200 else {
                if httpResponse.statusCode == 404 {
                    return OEmbedResult.failure(error: "Page not found", errorType: "NOT_FOUND")
                }
                return OEmbedResult.failure(
                    error: "HTTP \(httpResponse.statusCode)",
                    errorType: "NETWORK_ERROR"
                )
            }

            guard let html = String(data: data, encoding: .utf8) else {
                return OEmbedResult.failure(error: "Failed to decode HTML", errorType: "INVALID_RESPONSE")
            }

            // Extract metadata from HTML
            let metadata = parseHTMLMetadata(html: html, url: url)

            if metadata.title == nil && metadata.description == nil {
                return OEmbedResult.failure(
                    error: "No metadata found",
                    errorType: "INVALID_RESPONSE"
                )
            }

            return OEmbedResult.success(data: metadata)
        } catch {
            NSLog("[OEmbedService] Metadata scrape error: \(error)")
            return OEmbedResult.failure(error: error.localizedDescription, errorType: "NETWORK_ERROR")
        }
    }

    private func parseHTMLMetadata(html: String, url: String) -> OEmbedData {
        var title: String?
        var description: String?
        var thumbnailUrl: String?
        var providerName: String?

        // Extract Open Graph title
        if let match = extractMetaContent(html: html, property: "og:title") {
            title = match
        }
        // Fallback to Twitter card
        if title == nil, let match = extractMetaContent(html: html, name: "twitter:title") {
            title = match
        }
        // Fallback to <title> tag
        if title == nil, let match = extractTagContent(html: html, tag: "title") {
            title = match
        }

        // Extract Open Graph description
        if let match = extractMetaContent(html: html, property: "og:description") {
            description = match
        }
        // Fallback to Twitter card
        if description == nil, let match = extractMetaContent(html: html, name: "twitter:description") {
            description = match
        }
        // Fallback to meta description
        if description == nil, let match = extractMetaContent(html: html, name: "description") {
            description = match
        }

        // Extract Open Graph image
        if let match = extractMetaContent(html: html, property: "og:image") {
            thumbnailUrl = resolveURL(match, base: url)
        }
        // Fallback to Twitter card
        if thumbnailUrl == nil, let match = extractMetaContent(html: html, name: "twitter:image") {
            thumbnailUrl = resolveURL(match, base: url)
        }

        // Extract site name
        if let match = extractMetaContent(html: html, property: "og:site_name") {
            providerName = match
        }

        return OEmbedData(
            type: "link",
            title: title,
            description: description,
            thumbnailUrl: thumbnailUrl,
            providerName: providerName ?? extractDomain(from: url),
            providerUrl: nil,
            authorName: nil,
            html: nil,
            width: nil,
            height: nil
        )
    }

    private func extractMetaContent(html: String, property: String? = nil, name: String? = nil) -> String? {
        let pattern: String
        if let property = property {
            pattern = "<meta[^>]+property=[\"']\(property)[\"'][^>]+content=[\"']([^\"']+)[\"']|<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+property=[\"']\(property)[\"']"
        } else if let name = name {
            pattern = "<meta[^>]+name=[\"']\(name)[\"'][^>]+content=[\"']([^\"']+)[\"']|<meta[^>]+content=[\"']([^\"']+)[\"'][^>]+name=[\"']\(name)[\"']"
        } else {
            return nil
        }

        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else {
            return nil
        }

        let range = NSRange(html.startIndex..., in: html)
        if let match = regex.firstMatch(in: html, options: [], range: range) {
            // Try both capture groups
            for i in 1...2 {
                if let range = Range(match.range(at: i), in: html) {
                    return String(html[range]).trimmingCharacters(in: .whitespacesAndNewlines)
                }
            }
        }
        return nil
    }

    private func extractTagContent(html: String, tag: String) -> String? {
        let pattern = "<\(tag)[^>]*>([^<]+)</\(tag)>"
        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else {
            return nil
        }

        let range = NSRange(html.startIndex..., in: html)
        if let match = regex.firstMatch(in: html, options: [], range: range),
           let contentRange = Range(match.range(at: 1), in: html) {
            return String(html[contentRange]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return nil
    }

    private func resolveURL(_ urlString: String, base: String) -> String {
        // If already absolute, return as-is
        if urlString.starts(with: "http://") || urlString.starts(with: "https://") {
            return urlString
        }

        // Resolve relative URL
        guard let baseURL = URL(string: base),
              let resolved = URL(string: urlString, relativeTo: baseURL) else {
            return urlString
        }
        return resolved.absoluteString
    }

    private func extractDomain(from url: String) -> String {
        guard let urlObj = URL(string: url),
              var host = urlObj.host else {
            return url
        }

        if host.hasPrefix("www.") {
            host = String(host.dropFirst(4))
        }
        return host.capitalized
    }
}

// MARK: - Data Types

struct OEmbedProvider {
    let name: String
    let schemes: [String]
    let endpoint: String
}

/// Lightweight metadata for link chips
struct ChipMetadata {
    let title: String?
    let favicon: String?

    func toDictionary() -> [String: Any?] {
        return [
            "title": title,
            "favicon": favicon
        ]
    }
}

struct OEmbedData: Codable {
    let type: String
    var title: String?
    var description: String?
    var thumbnailUrl: String?
    var providerName: String?
    var providerUrl: String?
    var authorName: String?
    var html: String?
    var width: Int?
    var height: Int?

    // Handle various naming conventions in oEmbed responses
    enum CodingKeys: String, CodingKey {
        case type
        case title
        case description
        case thumbnailUrl = "thumbnail_url"
        case providerName = "provider_name"
        case providerUrl = "provider_url"
        case authorName = "author_name"
        case html
        case width
        case height
    }
}

struct OEmbedResult {
    let success: Bool
    let data: OEmbedData?
    let error: String?
    let errorType: String?
    let timestamp: Date

    var isExpired: Bool {
        Date().timeIntervalSince(timestamp) > 300 // 5 minutes
    }

    static func success(data: OEmbedData) -> OEmbedResult {
        OEmbedResult(success: true, data: data, error: nil, errorType: nil, timestamp: Date())
    }

    static func failure(error: String, errorType: String) -> OEmbedResult {
        OEmbedResult(success: false, data: nil, error: error, errorType: errorType, timestamp: Date())
    }

    /// Convert to dictionary for JSON serialization to JavaScript
    func toDictionary() -> [String: Any] {
        var dict: [String: Any] = ["success": success]

        if let data = data {
            var dataDict: [String: Any] = ["type": data.type]
            if let title = data.title { dataDict["title"] = title }
            if let description = data.description { dataDict["description"] = description }
            if let thumbnailUrl = data.thumbnailUrl { dataDict["thumbnail_url"] = thumbnailUrl }
            if let providerName = data.providerName { dataDict["provider_name"] = providerName }
            if let providerUrl = data.providerUrl { dataDict["provider_url"] = providerUrl }
            if let authorName = data.authorName { dataDict["author_name"] = authorName }
            if let html = data.html { dataDict["html"] = html }
            if let width = data.width { dataDict["width"] = width }
            if let height = data.height { dataDict["height"] = height }
            dict["data"] = dataDict
        }

        if let error = error { dict["error"] = error }
        if let errorType = errorType { dict["errorType"] = errorType }

        return dict
    }
}

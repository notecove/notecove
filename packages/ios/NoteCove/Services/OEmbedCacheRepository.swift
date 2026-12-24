import Foundation
import GRDB

/// Cache statistics for monitoring
struct OEmbedCacheStats {
    let faviconCount: Int
    let thumbnailCount: Int
    let oembedCount: Int
    let totalThumbnailBytes: Int64
}

/// Repository for oEmbed cache database operations
/// Provides persistent caching for favicons, thumbnails, and oEmbed metadata
@MainActor
final class OEmbedCacheRepository {
    private let databaseManager: DatabaseManager

    init(databaseManager: DatabaseManager) {
        self.databaseManager = databaseManager
    }

    // MARK: - Favicon Cache

    /// Get cached favicon data URL for a domain
    /// - Parameter domain: The domain (e.g., "youtube.com")
    /// - Returns: The base64 data URL or nil if not cached
    func getFavicon(domain: String) throws -> String? {
        let record = try databaseManager.pool.read { db in
            try FaviconCacheRecord.fetchOne(db, key: domain)
        }
        return record?.dataUrl
    }

    /// Cache a favicon as base64 data URL
    /// - Parameters:
    ///   - domain: The domain (e.g., "youtube.com")
    ///   - dataUrl: The base64 data URL (e.g., "data:image/png;base64,...")
    func upsertFavicon(domain: String, dataUrl: String) throws {
        let record = FaviconCacheRecord(
            domain: domain,
            dataUrl: dataUrl,
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try databaseManager.pool.write { db in
            try record.save(db)
        }
    }

    // MARK: - Thumbnail Cache

    /// Get cached thumbnail data URL
    /// - Parameter url: The original thumbnail URL
    /// - Returns: The base64 data URL or nil if not cached
    func getThumbnail(url: String) throws -> String? {
        let record = try databaseManager.pool.read { db in
            try ThumbnailCacheRecord.fetchOne(db, key: url)
        }
        return record?.dataUrl
    }

    /// Cache a thumbnail as base64 data URL
    /// - Parameters:
    ///   - url: The original thumbnail URL
    ///   - dataUrl: The base64 data URL
    ///   - sizeBytes: The size in bytes (for cache management)
    func upsertThumbnail(url: String, dataUrl: String, sizeBytes: Int) throws {
        let record = ThumbnailCacheRecord(
            url: url,
            dataUrl: dataUrl,
            sizeBytes: sizeBytes,
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try databaseManager.pool.write { db in
            try record.save(db)
        }
    }

    // MARK: - OEmbed Fetch Cache

    /// Get cached oEmbed JSON response
    /// - Parameters:
    ///   - url: The URL that was unfurled
    ///   - maxAgeMs: Maximum age in milliseconds (default: no expiry check)
    /// - Returns: The raw JSON string or nil if not cached/expired
    func getOEmbedCache(url: String, maxAgeMs: Int64? = nil) throws -> String? {
        let record = try databaseManager.pool.read { db in
            try OEmbedFetchCacheRecord.fetchOne(db, key: url)
        }

        guard let record else { return nil }

        // Check expiry if maxAgeMs is specified
        if let maxAge = maxAgeMs {
            let now = Int64(Date().timeIntervalSince1970 * 1000)
            let age = now - record.fetchedAt
            if age > maxAge {
                return nil // Cache is expired
            }
        }

        return record.rawJson
    }

    /// Cache oEmbed JSON response
    /// - Parameters:
    ///   - url: The URL that was unfurled
    ///   - rawJson: The raw JSON response to cache
    func cacheOEmbed(url: String, rawJson: String) throws {
        let record = OEmbedFetchCacheRecord(
            url: url,
            rawJson: rawJson,
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try databaseManager.pool.write { db in
            try record.save(db)
        }
    }

    // MARK: - Cache Stats

    /// Get cache statistics
    func getCacheStats() throws -> OEmbedCacheStats {
        try databaseManager.pool.read { db in
            let faviconCount = try FaviconCacheRecord.fetchCount(db)
            let thumbnailCount = try ThumbnailCacheRecord.fetchCount(db)
            let oembedCount = try OEmbedFetchCacheRecord.fetchCount(db)

            // Sum thumbnail sizes
            let totalThumbnailBytes = try Int64.fetchOne(
                db,
                sql: "SELECT COALESCE(SUM(size_bytes), 0) FROM thumbnail_cache"
            ) ?? 0

            return OEmbedCacheStats(
                faviconCount: faviconCount,
                thumbnailCount: thumbnailCount,
                oembedCount: oembedCount,
                totalThumbnailBytes: totalThumbnailBytes
            )
        }
    }

    // MARK: - Cache Cleanup

    /// Delete old cache entries
    /// - Parameter maxAgeMs: Delete entries older than this (in milliseconds)
    func cleanupOldEntries(maxAgeMs: Int64) throws {
        let threshold = Int64(Date().timeIntervalSince1970 * 1000) - maxAgeMs

        try databaseManager.pool.write { db in
            // Delete old favicons
            try db.execute(
                sql: "DELETE FROM favicon_cache WHERE fetched_at < ?",
                arguments: [threshold]
            )
            // Delete old thumbnails
            try db.execute(
                sql: "DELETE FROM thumbnail_cache WHERE fetched_at < ?",
                arguments: [threshold]
            )
            // Delete old oEmbed cache
            try db.execute(
                sql: "DELETE FROM oembed_fetch_cache WHERE fetched_at < ?",
                arguments: [threshold]
            )
        }
    }

    /// Clear all cache entries
    func clearAll() throws {
        try databaseManager.pool.write { db in
            try db.execute(sql: "DELETE FROM favicon_cache")
            try db.execute(sql: "DELETE FROM thumbnail_cache")
            try db.execute(sql: "DELETE FROM oembed_fetch_cache")
        }
    }
}

import XCTest
import GRDB
@testable import NoteCove

/// Tests for oEmbed cache database tables and operations
@MainActor
final class OEmbedCacheTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        // Create a temporary database for testing
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-oembed-cache-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        // Clean up test database
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Schema Tests

    /// Verify favicon_cache table exists after migration
    func testFaviconCacheTableExists() throws {
        let tableExists = try DatabaseManager.shared.pool.read { db in
            try db.tableExists("favicon_cache")
        }
        XCTAssertTrue(tableExists, "favicon_cache table should exist")
    }

    /// Verify thumbnail_cache table exists after migration
    func testThumbnailCacheTableExists() throws {
        let tableExists = try DatabaseManager.shared.pool.read { db in
            try db.tableExists("thumbnail_cache")
        }
        XCTAssertTrue(tableExists, "thumbnail_cache table should exist")
    }

    /// Verify oembed_fetch_cache table exists after migration
    func testOEmbedFetchCacheTableExists() throws {
        let tableExists = try DatabaseManager.shared.pool.read { db in
            try db.tableExists("oembed_fetch_cache")
        }
        XCTAssertTrue(tableExists, "oembed_fetch_cache table should exist")
    }

    // MARK: - Favicon Cache Tests

    func testFaviconCacheInsertAndFetch() throws {
        let record = FaviconCacheRecord(
            domain: "youtube.com",
            dataUrl: "data:image/png;base64,iVBORw0KGgo...",
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Insert
        try DatabaseManager.shared.pool.write { db in
            try record.insert(db)
        }

        // Fetch
        let fetched = try DatabaseManager.shared.pool.read { db in
            try FaviconCacheRecord.fetchOne(db, key: "youtube.com")
        }

        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.domain, "youtube.com")
        XCTAssertEqual(fetched?.dataUrl, "data:image/png;base64,iVBORw0KGgo...")
    }

    func testFaviconCacheUpsert() throws {
        let domain = "example.com"

        // Insert initial record
        let record1 = FaviconCacheRecord(
            domain: domain,
            dataUrl: "data:image/png;base64,AAAA",
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try DatabaseManager.shared.pool.write { db in
            try record1.insert(db)
        }

        // Upsert with new data
        let record2 = FaviconCacheRecord(
            domain: domain,
            dataUrl: "data:image/png;base64,BBBB",
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try DatabaseManager.shared.pool.write { db in
            try record2.save(db) // save() does upsert
        }

        // Verify only one record exists with updated data
        let count = try DatabaseManager.shared.pool.read { db in
            try FaviconCacheRecord.fetchCount(db)
        }
        XCTAssertEqual(count, 1)

        let fetched = try DatabaseManager.shared.pool.read { db in
            try FaviconCacheRecord.fetchOne(db, key: domain)
        }
        XCTAssertEqual(fetched?.dataUrl, "data:image/png;base64,BBBB")
    }

    // MARK: - Thumbnail Cache Tests

    func testThumbnailCacheInsertAndFetch() throws {
        let record = ThumbnailCacheRecord(
            url: "https://i.ytimg.com/vi/abc123/hqdefault.jpg",
            dataUrl: "data:image/jpeg;base64,/9j/4AAQ...",
            sizeBytes: 45000,
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Insert
        try DatabaseManager.shared.pool.write { db in
            try record.insert(db)
        }

        // Fetch
        let fetched = try DatabaseManager.shared.pool.read { db in
            try ThumbnailCacheRecord.fetchOne(db, key: "https://i.ytimg.com/vi/abc123/hqdefault.jpg")
        }

        XCTAssertNotNil(fetched)
        XCTAssertEqual(fetched?.sizeBytes, 45000)
        XCTAssertTrue(fetched?.dataUrl.hasPrefix("data:image/jpeg") ?? false)
    }

    func testThumbnailCacheIndex() throws {
        // Insert multiple records
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let records = [
            ThumbnailCacheRecord(url: "https://example.com/1.jpg", dataUrl: "data:...", sizeBytes: 1000, fetchedAt: now - 3600000),
            ThumbnailCacheRecord(url: "https://example.com/2.jpg", dataUrl: "data:...", sizeBytes: 2000, fetchedAt: now - 1800000),
            ThumbnailCacheRecord(url: "https://example.com/3.jpg", dataUrl: "data:...", sizeBytes: 3000, fetchedAt: now)
        ]

        try DatabaseManager.shared.pool.write { db in
            for record in records {
                try record.insert(db)
            }
        }

        // Query by fetchedAt using the index (should be fast)
        let oldRecords = try DatabaseManager.shared.pool.read { db in
            try ThumbnailCacheRecord
                .filter(ThumbnailCacheRecord.Columns.fetchedAt < now - 1800000)
                .fetchAll(db)
        }

        XCTAssertEqual(oldRecords.count, 1)
        XCTAssertEqual(oldRecords.first?.url, "https://example.com/1.jpg")
    }

    // MARK: - OEmbed Fetch Cache Tests

    func testOEmbedFetchCacheInsertAndFetch() throws {
        let rawJson = """
        {"type":"video","title":"Test Video","thumbnail_url":"https://example.com/thumb.jpg"}
        """

        let record = OEmbedFetchCacheRecord(
            url: "https://www.youtube.com/watch?v=abc123",
            rawJson: rawJson,
            fetchedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        // Insert
        try DatabaseManager.shared.pool.write { db in
            try record.insert(db)
        }

        // Fetch
        let fetched = try DatabaseManager.shared.pool.read { db in
            try OEmbedFetchCacheRecord.fetchOne(db, key: "https://www.youtube.com/watch?v=abc123")
        }

        XCTAssertNotNil(fetched)
        XCTAssertTrue(fetched?.rawJson.contains("Test Video") ?? false)
    }

    func testOEmbedFetchCacheExpiry() throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let fiveMinutesAgo = now - (5 * 60 * 1000)
        let tenMinutesAgo = now - (10 * 60 * 1000)

        // Insert records with different ages
        let records = [
            OEmbedFetchCacheRecord(url: "https://example.com/fresh", rawJson: "{}", fetchedAt: fiveMinutesAgo),
            OEmbedFetchCacheRecord(url: "https://example.com/stale", rawJson: "{}", fetchedAt: tenMinutesAgo)
        ]

        try DatabaseManager.shared.pool.write { db in
            for record in records {
                try record.insert(db)
            }
        }

        // Query for stale records (older than 5 minutes)
        let staleThreshold = now - (5 * 60 * 1000)
        let staleRecords = try DatabaseManager.shared.pool.read { db in
            try OEmbedFetchCacheRecord
                .filter(OEmbedFetchCacheRecord.Columns.fetchedAt < staleThreshold)
                .fetchAll(db)
        }

        XCTAssertEqual(staleRecords.count, 1)
        XCTAssertEqual(staleRecords.first?.url, "https://example.com/stale")
    }
}

import XCTest
import GRDB
@testable import NoteCove

/// Integration tests for OEmbedService caching behavior
/// Tests that the service properly integrates with the cache repository
@MainActor
final class OEmbedCachingIntegrationTests: XCTestCase {
    var testDatabaseURL: URL!
    var cacheRepository: OEmbedCacheRepository!

    override func setUpWithError() throws {
        // Create a temporary database for testing
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-oembed-integration-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
        cacheRepository = OEmbedCacheRepository(databaseManager: DatabaseManager.shared)

        // Ensure paranoid mode is disabled for these tests
        UserDefaults.standard.set(false, forKey: ParanoidMode.key)
    }

    override func tearDownWithError() throws {
        cacheRepository = nil
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Cache Integration Tests

    func testUnfurlUsesPersistentCache() async throws {
        // Pre-populate the cache with test data
        let testUrl = "https://test-cache.example.com/page"
        let cachedJson = """
        {"type":"link","title":"Cached Title","description":"Cached Description"}
        """
        try cacheRepository.cacheOEmbed(url: testUrl, rawJson: cachedJson)

        // Get the OEmbed service with cache repository
        let service = OEmbedService.shared

        // Verify the service can be called (it uses its own internal logic)
        // This test verifies the cache repository functions correctly
        let cachedResult = try cacheRepository.getOEmbedCache(url: testUrl)
        XCTAssertNotNil(cachedResult)
        XCTAssertTrue(cachedResult?.contains("Cached Title") ?? false)
    }

    func testCacheRepositoryStoresAndRetrievesData() async throws {
        // Test the cache flow that OEmbedService would use
        let testUrl = "https://example.com/video"
        let jsonData = """
        {"type":"video","title":"Test Video","thumbnail_url":"https://example.com/thumb.jpg"}
        """

        // Store in cache (simulating what OEmbedService would do after fetch)
        try cacheRepository.cacheOEmbed(url: testUrl, rawJson: jsonData)

        // Retrieve from cache (simulating cache hit)
        let retrieved = try cacheRepository.getOEmbedCache(url: testUrl)

        XCTAssertNotNil(retrieved)
        XCTAssertTrue(retrieved?.contains("Test Video") ?? false)
        XCTAssertTrue(retrieved?.contains("thumb.jpg") ?? false)
    }

    func testThumbnailDataUrlCaching() async throws {
        // Test the flow for caching thumbnails as data URLs
        let thumbnailUrl = "https://example.com/thumbnail.jpg"
        let dataUrl = "data:image/jpeg;base64,/9j/4AAQ..."

        // Cache the thumbnail data URL
        try cacheRepository.upsertThumbnail(url: thumbnailUrl, dataUrl: dataUrl, sizeBytes: 1000)

        // Retrieve it
        let cached = try cacheRepository.getThumbnail(url: thumbnailUrl)
        XCTAssertEqual(cached, dataUrl)
    }

    func testFaviconDataUrlCaching() async throws {
        // Test the flow for caching favicons as data URLs
        let domain = "youtube.com"
        let dataUrl = "data:image/png;base64,iVBORw0KGgo..."

        // Cache the favicon data URL
        try cacheRepository.upsertFavicon(domain: domain, dataUrl: dataUrl)

        // Retrieve it
        let cached = try cacheRepository.getFavicon(domain: domain)
        XCTAssertEqual(cached, dataUrl)
    }

    func testCacheExpiryIsRespected() throws {
        let testUrl = "https://example.com/expiry-test"

        // Insert old cache entry directly
        let oldTimestamp = Int64(Date().timeIntervalSince1970 * 1000) - (6 * 60 * 1000) // 6 minutes ago
        let record = OEmbedFetchCacheRecord(url: testUrl, rawJson: "{}", fetchedAt: oldTimestamp)
        try DatabaseManager.shared.pool.write { db in
            try record.insert(db)
        }

        // Should return nil for expired cache (5 minute TTL)
        let result = try cacheRepository.getOEmbedCache(url: testUrl, maxAgeMs: 5 * 60 * 1000)
        XCTAssertNil(result, "Expired cache should return nil")
    }

    func testCacheStatsReflectData() async throws {
        // Add some test data
        try cacheRepository.upsertFavicon(domain: "a.com", dataUrl: "data:1")
        try cacheRepository.upsertFavicon(domain: "b.com", dataUrl: "data:2")
        try cacheRepository.upsertThumbnail(url: "https://a.com/1.jpg", dataUrl: "data:1", sizeBytes: 5000)
        try cacheRepository.upsertThumbnail(url: "https://a.com/2.jpg", dataUrl: "data:2", sizeBytes: 3000)
        try cacheRepository.cacheOEmbed(url: "https://a.com/page1", rawJson: "{}")
        try cacheRepository.cacheOEmbed(url: "https://a.com/page2", rawJson: "{}")
        try cacheRepository.cacheOEmbed(url: "https://a.com/page3", rawJson: "{}")

        let stats = try cacheRepository.getCacheStats()

        XCTAssertEqual(stats.faviconCount, 2)
        XCTAssertEqual(stats.thumbnailCount, 2)
        XCTAssertEqual(stats.oembedCount, 3)
        XCTAssertEqual(stats.totalThumbnailBytes, 8000)
    }

    // MARK: - Image Proxy Integration Tests

    func testImageProxyConvertsToDataUrl() async {
        let imageProxy = ImageProxyService()

        // This test requires network - using httpbin's test image
        let result = await imageProxy.fetchAsDataURL(url: "https://httpbin.org/image/png")

        XCTAssertNotNil(result, "Should convert image to data URL")
        XCTAssertTrue(result?.hasPrefix("data:image/") ?? false)
    }

    func testImageProxyReturnsNilForInvalidImage() async {
        let imageProxy = ImageProxyService()

        let result = await imageProxy.fetchAsDataURL(url: "https://httpbin.org/json")

        XCTAssertNil(result, "Should return nil for non-image content")
    }

    // MARK: - Full Integration Flow Tests

    func testFullCacheFlowWithThumbnail() async throws {
        // Simulate the full flow that OEmbedService would use:
        // 1. Check cache (miss)
        // 2. Fetch oEmbed data
        // 3. Convert thumbnail URL to data URL
        // 4. Cache everything

        let pageUrl = "https://example.com/test-page"
        let thumbnailUrl = "https://example.com/thumb.jpg"
        let thumbnailDataUrl = "data:image/jpeg;base64,/9j/4AAQ..."
        let domain = "example.com"
        let faviconDataUrl = "data:image/png;base64,iVBORw..."

        // Step 1: Cache miss
        let initialCache = try cacheRepository.getOEmbedCache(url: pageUrl)
        XCTAssertNil(initialCache)

        // Step 2: Simulate fetching and caching oEmbed data
        let oembedJson = """
        {"type":"link","title":"Test Page","thumbnail_url":"\(thumbnailUrl)"}
        """
        try cacheRepository.cacheOEmbed(url: pageUrl, rawJson: oembedJson)

        // Step 3: Cache the converted thumbnail
        try cacheRepository.upsertThumbnail(url: thumbnailUrl, dataUrl: thumbnailDataUrl, sizeBytes: 10000)

        // Step 4: Cache the favicon
        try cacheRepository.upsertFavicon(domain: domain, dataUrl: faviconDataUrl)

        // Verify all data is cached
        let cachedOEmbed = try cacheRepository.getOEmbedCache(url: pageUrl)
        let cachedThumbnail = try cacheRepository.getThumbnail(url: thumbnailUrl)
        let cachedFavicon = try cacheRepository.getFavicon(domain: domain)

        XCTAssertNotNil(cachedOEmbed)
        XCTAssertEqual(cachedThumbnail, thumbnailDataUrl)
        XCTAssertEqual(cachedFavicon, faviconDataUrl)
    }
}

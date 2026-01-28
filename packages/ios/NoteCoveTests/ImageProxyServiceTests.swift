import XCTest
@testable import NoteCove

/// Tests for ImageProxyService
final class ImageProxyServiceTests: XCTestCase {
    var imageProxy: ImageProxyService!

    override func setUpWithError() throws {
        imageProxy = ImageProxyService()
    }

    override func tearDownWithError() throws {
        imageProxy = nil
    }

    // MARK: - Basic Fetch Tests

    func testFetchImageReturnsDataURLForValidImage() async throws {
        // Use a small, reliable test image (1x1 pixel PNG from httpbin)
        let testUrl = "https://httpbin.org/image/png"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNotNil(result, "Should return data URL for valid image")
        XCTAssertTrue(result?.hasPrefix("data:image/") ?? false, "Should be a data URL")
        XCTAssertTrue(result?.contains(";base64,") ?? false, "Should contain base64 encoding")
    }

    func testFetchImageReturnsNilFor404() async throws {
        let testUrl = "https://httpbin.org/status/404"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNil(result, "Should return nil for 404 response")
    }

    func testFetchImageReturnsNilForInvalidURL() async throws {
        let testUrl = "not-a-valid-url"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNil(result, "Should return nil for invalid URL")
    }

    func testFetchImageReturnsNilForNonImageContent() async throws {
        // This URL returns JSON, not an image
        let testUrl = "https://httpbin.org/json"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNil(result, "Should return nil for non-image content")
    }

    // MARK: - MIME Type Tests

    func testFetchJPEGImageReturnCorrectMimeType() async throws {
        let testUrl = "https://httpbin.org/image/jpeg"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNotNil(result)
        XCTAssertTrue(result?.hasPrefix("data:image/jpeg;base64,") ?? false, "Should detect JPEG mime type")
    }

    func testFetchPNGImageReturnCorrectMimeType() async throws {
        let testUrl = "https://httpbin.org/image/png"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNotNil(result)
        XCTAssertTrue(result?.hasPrefix("data:image/png;base64,") ?? false, "Should detect PNG mime type")
    }

    // MARK: - Size Limit Tests

    func testFetchImageReturnsNilForOversizedImage() async throws {
        // Create a service with a very small size limit for testing
        let smallLimitProxy = ImageProxyService(maxSizeBytes: 100)

        // Even the smallest httpbin image is larger than 100 bytes
        let testUrl = "https://httpbin.org/image/png"

        let result = await smallLimitProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNil(result, "Should return nil for images exceeding size limit")
    }

    func testDefaultSizeLimitIs2MB() async {
        let maxSize = await imageProxy.maxSizeBytes
        XCTAssertEqual(maxSize, 2 * 1024 * 1024, "Default size limit should be 2MB")
    }

    // MARK: - Timeout Tests

    func testFetchImageRespectsTimeout() async throws {
        // Create a service with a very short timeout
        let shortTimeoutProxy = ImageProxyService(timeoutSeconds: 0.001)

        // Any URL should timeout with 1ms timeout
        let testUrl = "https://httpbin.org/image/png"

        let result = await shortTimeoutProxy.fetchAsDataURL(url: testUrl)

        // Should return nil due to timeout (or network error)
        // Note: This test may be flaky depending on network conditions
        // but demonstrates the timeout behavior exists
        XCTAssertNil(result, "Should return nil when timeout is too short")
    }

    // MARK: - Error Handling Tests

    func testFetchImageHandlesNetworkErrorGracefully() async throws {
        // Use a non-routable IP to simulate network error
        let testUrl = "https://192.0.2.1/image.png"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNil(result, "Should return nil gracefully for network errors")
    }

    func testFetchImageHandlesConnectionRefusedGracefully() async throws {
        // Use localhost with unlikely port
        let testUrl = "https://127.0.0.1:59999/image.png"

        let result = await imageProxy.fetchAsDataURL(url: testUrl)

        XCTAssertNil(result, "Should return nil gracefully for connection refused")
    }
}

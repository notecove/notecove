import XCTest
@testable import NoteCove

/// Tests for OEmbed service functionality, particularly Paranoid Mode enforcement
final class OEmbedServiceTests: XCTestCase {
    
    override func setUp() {
        super.setUp()
        // Reset paranoid mode before each test
        UserDefaults.standard.removeObject(forKey: "paranoidMode")
    }
    
    override func tearDown() {
        // Clean up after tests
        UserDefaults.standard.removeObject(forKey: "paranoidMode")
        super.tearDown()
    }
    
    // MARK: - Paranoid Mode Tests
    
    /// When Paranoid Mode is enabled, unfurl should return an error without making network requests
    func testUnfurlBlockedWhenParanoidModeEnabled() async {
        // Given: Paranoid mode is enabled
        UserDefaults.standard.set(true, forKey: "paranoidMode")
        XCTAssertTrue(ParanoidMode.isEnabled)
        
        // When: We attempt to unfurl a URL
        let result = await OEmbedService.shared.unfurl(url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        
        // Then: We get an error indicating paranoid mode blocked the request
        XCTAssertFalse(result.success)
        XCTAssertEqual(result.errorType, "PARANOID_MODE")
        XCTAssertNotNil(result.error)
    }
    
    /// When Paranoid Mode is enabled, fetchChipMetadata should return empty metadata without network requests
    func testFetchChipMetadataBlockedWhenParanoidModeEnabled() async {
        // Given: Paranoid mode is enabled
        UserDefaults.standard.set(true, forKey: "paranoidMode")
        XCTAssertTrue(ParanoidMode.isEnabled)
        
        // When: We attempt to fetch chip metadata
        let result = await OEmbedService.shared.fetchChipMetadata(url: "https://example.com")
        
        // Then: We get empty metadata (no title, no favicon - no network allowed)
        XCTAssertNil(result.title)
        XCTAssertNil(result.favicon) // Favicon uses Google's service, also blocked
    }
    
    /// When Paranoid Mode is disabled, unfurl should proceed normally
    func testUnfurlAllowedWhenParanoidModeDisabled() async {
        // Given: Paranoid mode is disabled
        UserDefaults.standard.set(false, forKey: "paranoidMode")
        XCTAssertFalse(ParanoidMode.isEnabled)
        
        // When: We attempt to unfurl a URL (using a known provider)
        // Note: This will make a real network request in tests
        // We just verify it doesn't return PARANOID_MODE error
        let result = await OEmbedService.shared.unfurl(url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        
        // Then: The error type should NOT be PARANOID_MODE
        // (It may succeed or fail for other reasons like network, but not paranoid mode)
        XCTAssertNotEqual(result.errorType, "PARANOID_MODE")
    }
    
    // MARK: - ParanoidMode Helper Tests
    
    func testParanoidModeHelperReadsFromUserDefaults() {
        // Default should be false
        UserDefaults.standard.removeObject(forKey: "paranoidMode")
        XCTAssertFalse(ParanoidMode.isEnabled)
        
        // Setting to true should be reflected
        UserDefaults.standard.set(true, forKey: "paranoidMode")
        XCTAssertTrue(ParanoidMode.isEnabled)
        
        // Setting to false should be reflected
        UserDefaults.standard.set(false, forKey: "paranoidMode")
        XCTAssertFalse(ParanoidMode.isEnabled)
    }
}

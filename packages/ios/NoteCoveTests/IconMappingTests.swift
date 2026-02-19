import XCTest
@testable import NoteCove

/// Tests for the shared icon ID → SF Symbol mapping
final class IconMappingTests: XCTestCase {

    /// All canonical icon IDs that must be supported
    private let allIconIds = [
        "bug", "feature", "chore", "task", "question",
        "docs", "security", "performance", "config"
    ]

    func testAllIconIdsHaveSFSymbolMapping() {
        for iconId in allIconIds {
            let sfSymbol = iconIdToSFSymbol(iconId)
            XCTAssertNotEqual(sfSymbol, "tag", "Icon ID '\(iconId)' should have a specific mapping, not the fallback")
        }
    }

    func testUnknownIconIdReturnsFallback() {
        let sfSymbol = iconIdToSFSymbol("nonexistent")
        XCTAssertEqual(sfSymbol, "tag", "Unknown icon ID should return 'tag' as fallback")
    }

    func testMappingReturnsExpectedSymbols() {
        // Verify specific mappings
        XCTAssertEqual(iconIdToSFSymbol("bug"), "ladybug")
        XCTAssertEqual(iconIdToSFSymbol("feature"), "sparkles")
        XCTAssertEqual(iconIdToSFSymbol("chore"), "wrench.and.screwdriver")
        XCTAssertEqual(iconIdToSFSymbol("task"), "checklist")
        XCTAssertEqual(iconIdToSFSymbol("question"), "questionmark.circle")
        XCTAssertEqual(iconIdToSFSymbol("docs"), "book")
        XCTAssertEqual(iconIdToSFSymbol("security"), "lock.shield")
        XCTAssertEqual(iconIdToSFSymbol("performance"), "gauge.with.needle")
        XCTAssertEqual(iconIdToSFSymbol("config"), "gearshape")
    }

    func testNilIconReturnsFallback() {
        let sfSymbol = iconIdToSFSymbol(nil)
        XCTAssertEqual(sfSymbol, "tag", "Nil icon should return 'tag' as fallback")
    }
}

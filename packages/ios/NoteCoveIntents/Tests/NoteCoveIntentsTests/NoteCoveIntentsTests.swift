import XCTest
@testable import NoteCoveIntents

/// Placeholder test target — meaningful tests land in Phases 2–4.
final class NoteCoveIntentsTests: XCTestCase {
    func testContentFormatCasesExist() {
        XCTAssertEqual(ContentFormat.allCases.count, 2)
        XCTAssertTrue(ContentFormat.allCases.contains(.markdown))
        XCTAssertTrue(ContentFormat.allCases.contains(.plainText))
    }

    func testIntentErrorDescriptions() {
        XCTAssertNotNil(IntentError.serviceUnavailable.errorDescription)
        XCTAssertNotNil(IntentError.crossSDMoveNotSupported.errorDescription)
    }
}

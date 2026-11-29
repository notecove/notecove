import XCTest
@testable import NoteCove

/// Tests for the preference that warns before discarding an unsaved comment
/// reply draft when the comment sheet is dismissed (GH #79, iOS Phase 2).
final class CommentReplyDiscardWarningTests: XCTestCase {

    override func tearDown() {
        super.tearDown()
        UserDefaults.standard.removeObject(forKey: CommentReplyDiscardPreference.key)
    }

    func testDefaultsToTrueWhenUnset() {
        UserDefaults.standard.removeObject(forKey: CommentReplyDiscardPreference.key)
        XCTAssertTrue(CommentReplyDiscardPreference.isEnabled)
    }

    func testCanBeDisabled() {
        UserDefaults.standard.set(false, forKey: CommentReplyDiscardPreference.key)
        XCTAssertFalse(CommentReplyDiscardPreference.isEnabled)
    }

    func testCanBeExplicitlyEnabled() {
        UserDefaults.standard.set(true, forKey: CommentReplyDiscardPreference.key)
        XCTAssertTrue(CommentReplyDiscardPreference.isEnabled)
    }
}

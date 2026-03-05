import XCTest
@testable import NoteCove

/// Tests for EmojiTitleTextField logic — pure functions for trigger detection and shortcode insertion
class EmojiTitleTextFieldTests: XCTestCase {

    // MARK: - Trigger detection

    func testDetectsEmojiTriggerAtEnd() {
        let query = EmojiTitleTextFieldLogic.emojiQuery(in: ":smi", cursorPosition: 4)
        XCTAssertEqual(query, "smi", "Should detect 'smi' as active emoji query")
    }

    func testDetectsEmojiTriggerInMiddle() {
        let query = EmojiTitleTextFieldLogic.emojiQuery(in: "Fix :smi bug", cursorPosition: 8)
        XCTAssertEqual(query, "smi", "Should detect query within text")
    }

    func testReturnsNilWhenNoTrigger() {
        let query = EmojiTitleTextFieldLogic.emojiQuery(in: "hello world", cursorPosition: 11)
        XCTAssertNil(query, "No : trigger should return nil")
    }

    func testReturnsNilWhenColonIsCompletedShortcode() {
        // After a completed :smile: there's no active query
        let query = EmojiTitleTextFieldLogic.emojiQuery(in: ":smile: done", cursorPosition: 12)
        XCTAssertNil(query, "Completed :shortcode: should not trigger autocomplete")
    }

    func testEmptyQueryAfterColon() {
        // Just typed `:` — query is empty string
        let query = EmojiTitleTextFieldLogic.emojiQuery(in: "Fix :", cursorPosition: 5)
        XCTAssertEqual(query, "", "Just-typed colon should return empty query")
    }

    func testReturnsNilWhenCursorBeforeColon() {
        // Cursor before the `:` — no active trigger
        let query = EmojiTitleTextFieldLogic.emojiQuery(in: ":smile", cursorPosition: 0)
        XCTAssertNil(query, "Cursor at position 0 should return nil")
    }

    // MARK: - Shortcode insertion

    func testInsertsShortcodeReplacingQuery() {
        let result = EmojiTitleTextFieldLogic.insertShortcode(
            "smile",
            in: ":smi",
            cursorPosition: 4
        )
        XCTAssertEqual(result.text, ":smile: ", "Should replace :smi with :smile: (with trailing space)")
        XCTAssertEqual(result.newCursorPosition, 8, "Cursor should be after the inserted shortcode + space")
    }

    func testInsertsShortcodeInMiddleOfText() {
        let result = EmojiTitleTextFieldLogic.insertShortcode(
            "thumbsup",
            in: "Fix :thu bug",
            cursorPosition: 8
        )
        XCTAssertEqual(result.text, "Fix :thumbsup:  bug", "Should replace partial query in middle")
        XCTAssertTrue(result.text.contains(":thumbsup:"), "Should contain completed shortcode")
    }

    func testInsertsShortcodeWhenQueryIsEmpty() {
        // Just typed `:` and immediately selected an emoji
        let result = EmojiTitleTextFieldLogic.insertShortcode(
            "smile",
            in: "Test :",
            cursorPosition: 6
        )
        XCTAssertEqual(result.text, "Test :smile: ", "Should insert :smile: after bare :")
    }
}

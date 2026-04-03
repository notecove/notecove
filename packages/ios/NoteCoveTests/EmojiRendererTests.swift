import XCTest
@testable import NoteCove

/// Tests for EmojiRenderer — verifies shortcode rendering used in task and note title displays
class EmojiRendererTests: XCTestCase {

    // MARK: - Basic rendering

    func testRendersKnownUnicodeEmoji() {
        // :rocket: should render to 🚀 (no variation selector, clean comparison)
        let result = EmojiRenderer.render(":rocket:")
        XCTAssertTrue(result.contains("🚀"), "Should render :rocket: as 🚀")
        XCTAssertFalse(result.contains(":rocket:"), "Should not leave raw shortcode")
    }

    func testRendersEmojiInMiddleOfText() {
        let input = "Great work :rocket: keep it up"
        let result = EmojiRenderer.render(input)
        XCTAssertTrue(result.contains("🚀"), "Should render emoji in the middle of text")
        XCTAssertFalse(result.contains(":rocket:"), "Should not leave raw shortcode")
    }

    func testRendersEmojiAtStartOfTitle() {
        // Common use case: emoji at start of task title
        let input = ":rocket: Great PR"
        let result = EmojiRenderer.render(input)
        XCTAssertTrue(result.contains("🚀"), "Should render emoji at start of title")
    }

    func testRendersMultipleEmojisInTitle() {
        let input = ":rocket: Done :fire:"
        let result = EmojiRenderer.render(input)
        XCTAssertTrue(result.contains("🚀"), "Should render first emoji")
        XCTAssertTrue(result.contains("🔥"), "Should render second emoji")
        XCTAssertFalse(result.contains(":rocket:"), "Should replace first shortcode")
        XCTAssertFalse(result.contains(":fire:"), "Should replace second shortcode")
    }

    // MARK: - Edge cases

    func testReturnsEmptyStringUnchanged() {
        let result = EmojiRenderer.render("")
        XCTAssertEqual(result, "", "Should return empty string unchanged")
    }

    func testReturnsTextWithNoShortcodesUnchanged() {
        let input = "Fix the login bug"
        let result = EmojiRenderer.render(input)
        XCTAssertEqual(result, input, "Should return plain text unchanged")
    }

    func testLeavesUnknownShortcodeUnchanged() {
        let input = "Task with :notarealemoji123: shortcode"
        let result = EmojiRenderer.render(input)
        XCTAssertTrue(result.contains(":notarealemoji123:"), "Should leave unknown shortcodes unchanged")
    }

    func testDoesNotRenderPartialShortcode() {
        // A colon without closing colon should not be replaced
        let input = "Fix: the bug"
        let result = EmojiRenderer.render(input)
        XCTAssertEqual(result, input, "Partial shortcode without closing colon should be unchanged")
    }

    // MARK: - Task title use case

    func testTaskTitleWithEmojiPrefix() {
        // Simulate the task title rendering pattern used in task views
        let rawTitle = ":rocket: Implement feature"
        let rendered = EmojiRenderer.render(rawTitle.isEmpty ? "Untitled Task" : rawTitle)
        XCTAssertTrue(rendered.contains("🚀"), "Task title with emoji prefix should be rendered")
        XCTAssertFalse(rendered.contains(":rocket:"), "Raw shortcode should not appear in rendered title")
    }

    func testEmptyTaskTitleFallback() {
        // Simulate the "Untitled Task" fallback pattern
        let rawTitle = ""
        let rendered = EmojiRenderer.render(rawTitle.isEmpty ? "Untitled Task" : rawTitle)
        XCTAssertEqual(rendered, "Untitled Task", "Empty task title should show Untitled Task")
    }

    // MARK: - Bundle correctness

    func testRenderIsIdempotent() {
        // Rendering already-rendered text should produce the same result — important
        // because titles edited on iOS are stored as emoji chars and then displayed
        // through EmojiRenderer.render() which must be a no-op for actual emoji.
        let input = ":rocket: Launch :fire:"
        let once = EmojiRenderer.render(input)
        let twice = EmojiRenderer.render(once)
        XCTAssertEqual(once, twice, "render() should be idempotent — rendering twice must equal rendering once")
    }

    func testAppBundleHasEmojiJson() {
        // Verifies that EmojiRenderer.appBundle resolves to the app bundle (not the XCTest runner).
        // In XCTest, Bundle.main is the test runner and does NOT contain emojis.json.
        // This test would fail (no such property) until EmojiRenderer.appBundle is exposed,
        // and would fail at runtime if it resolved to the wrong bundle.
        let url = EmojiRenderer.appBundle.url(forResource: "emojis", withExtension: "json")
        XCTAssertNotNil(url, "EmojiRenderer.appBundle must resolve emojis.json — Bundle.main is wrong in test context")
    }
}

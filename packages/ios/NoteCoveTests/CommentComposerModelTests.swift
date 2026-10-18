import WebKit
import XCTest
@testable import NoteCove

/// Tests for the Swift side of the rich-text comment composer (GH #53).
/// The TipTap logic itself is covered by the shared comment-composer jest tests.
@MainActor
final class CommentComposerModelTests: XCTestCase {
    func testStartsEmptyAndNotReady() {
        let model = CommentComposerModel()
        XCTAssertTrue(model.isEmpty)
        XCTAssertTrue(model.active.isEmpty)
        XCTAssertFalse(model.isReady)
    }

    func testStateMessageUpdatesPublishedState() {
        let model = CommentComposerModel()
        model.handleMessage(["action": "commentComposerState", "isEmpty": false,
                             "active": ["bold", "link"], "canUndo": true, "canRedo": false])
        XCTAssertFalse(model.isEmpty)
        XCTAssertEqual(model.active, ["bold", "link"])
        XCTAssertTrue(model.canUndo)
        XCTAssertFalse(model.canRedo)
    }

    func testReadyMessageSetsReady() {
        let model = CommentComposerModel()
        model.handleMessage(["action": "commentComposerReady"])
        XCTAssertTrue(model.isReady)
    }

    func testUnrelatedMessagesAreIgnored() {
        let model = CommentComposerModel()
        model.handleMessage(["action": "somethingElse", "isEmpty": false])
        XCTAssertTrue(model.isEmpty)
    }

    func testJavaScriptLiteralEscapesQuotesAndNewlines() {
        XCTAssertEqual(CommentComposerModel.jsLiteral("a\"b\nc</script>"), #""a\"b\nc<\/script>""#)
    }

    func testRunScriptBuildsSafeCall() {
        XCTAssertEqual(CommentComposerModel.runScript("bold", arg: nil),
                       #"NoteCoveCommentComposer.run("bold")"#)
        XCTAssertEqual(CommentComposerModel.runScript("link", arg: "https://x.y/?q=\"1\""),
                       #"NoteCoveCommentComposer.run("link", "https:\/\/x.y\/?q=\"1\"")"#)
    }

    func testInitScriptCarriesOptions() {
        let script = CommentComposerModel.initScript(contentJson: #"{"type":"doc"}"#,
                                                     placeholder: "Add a comment", ariaLabel: "Comment")
        XCTAssertTrue(script.hasPrefix("NoteCoveCommentComposer.init(\"composer\", "))
        XCTAssertTrue(script.contains(#"\"type\":\"doc\""#))
        XCTAssertTrue(script.contains("Add a comment"))
        XCTAssertFalse(script.contains("emojis"))
    }

    func testInitScriptCarriesEmojiMap() {
        let script = CommentComposerModel.initScript(contentJson: nil, placeholder: "p", ariaLabel: "c",
                                                     emojis: ["smile": "😄"])
        XCTAssertTrue(script.contains(#"emojis: {"smile":"😄"}"#))
    }
}

/// Loads the real bundled composer page in a WKWebView to prove the JS bundle runs on iOS.
@MainActor
final class CommentComposerWebViewTests: XCTestCase {
    func testBundledComposerInitialisesAndRoundTripsContent() async throws {
        let html = try XCTUnwrap(CommentComposerModel.composerHTML(), "composer resources missing from bundle")
        XCTAssertFalse(html.contains("ios-comment-composer-bundle.js"), "bundle should be inlined")

        let model = CommentComposerModel()
        let handler = TestHandler(model: model)
        let config = WKWebViewConfiguration()
        config.userContentController.add(handler, name: "noteCove")
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 320, height: 200), configuration: config)
        model.webView = webView

        let loaded = expectation(description: "loaded")
        let delegate = LoadDelegate { loaded.fulfill() }
        webView.navigationDelegate = delegate
        webView.loadHTMLString(html, baseURL: nil)
        await fulfillment(of: [loaded], timeout: 20)

        let doc = #"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"hi @al"}]}]}"#
        _ = try await webView.evaluateJavaScript(
            CommentComposerModel.initScript(contentJson: doc, placeholder: "p", ariaLabel: "Comment"))
        _ = try await webView.evaluateJavaScript("NoteCoveCommentComposer.run('focusEnd')")

        for _ in 0..<50 where !(model.isReady && model.trigger != nil) { try await Task.sleep(nanoseconds: 100_000_000) }
        XCTAssertTrue(model.isReady)
        XCTAssertFalse(model.isEmpty)
        XCTAssertEqual(model.trigger, CommentComposerModel.Trigger(kind: .mention, query: "al"))

        model.apply(CommentSuggestion(id: "u", label: "@alice", detail: nil, insertText: "@alice "))
        try await Task.sleep(nanoseconds: 300_000_000)
        let json = await model.contentJson()
        XCTAssertTrue(try XCTUnwrap(json).contains("hi @alice "))
    }

    private final class TestHandler: NSObject, WKScriptMessageHandler {
        let model: CommentComposerModel
        init(model: CommentComposerModel) { self.model = model }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            guard let body = m.body as? [String: Any] else { return }
            Task { @MainActor in self.model.handleMessage(body) }
        }
    }

    private final class LoadDelegate: NSObject, WKNavigationDelegate {
        let onFinish: () -> Void
        init(onFinish: @escaping () -> Void) { self.onFinish = onFinish }
        func webView(_ w: WKWebView, didFinish n: WKNavigation!) { onFinish() }
    }
}

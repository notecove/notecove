import XCTest
@testable import NoteCove

/// Tests for rendering a comment's ProseMirror JSON (contentJson) as an AttributedString (GH #53)
final class RichCommentRendererTests: XCTestCase {
    private func doc(_ content: String) -> String { #"{"type":"doc","content":[\#(content)]}"# }

    func testFallsBackToLegacyContentWhenNoContentJson() {
        XCTAssertEqual(String(RichCommentRenderer.render(contentJson: nil, fallback: "legacy").characters), "legacy")
        XCTAssertEqual(String(RichCommentRenderer.render(contentJson: "{nope", fallback: "kept").characters), "kept")
    }

    func testRendersParagraphsSeparatedByNewline() {
        let json = doc(#"{"type":"paragraph","content":[{"type":"text","text":"one"}]},{"type":"paragraph","content":[{"type":"text","text":"two"}]}"#)
        XCTAssertEqual(String(RichCommentRenderer.render(contentJson: json, fallback: "").characters), "one\ntwo")
    }

    func testBoldAndItalicMarks() {
        let json = doc(#"{"type":"paragraph","content":[{"type":"text","text":"b","marks":[{"type":"bold"}]},{"type":"text","text":"i","marks":[{"type":"italic"}]}]}"#)
        let out = RichCommentRenderer.render(contentJson: json, fallback: "")
        let runs = Array(out.runs)
        XCTAssertEqual(runs.count, 2)
        XCTAssertEqual(runs[0].inlinePresentationIntent, .stronglyEmphasized)
        XCTAssertEqual(runs[1].inlinePresentationIntent, .emphasized)
    }

    func testSafeLinksOnlyBecomeLinks() {
        func link(_ href: String) -> AttributedString {
            RichCommentRenderer.render(contentJson: doc(#"{"type":"paragraph","content":[{"type":"text","text":"go","marks":[{"type":"link","attrs":{"href":"\#(href)"}}]}]}"#), fallback: "")
        }
        XCTAssertEqual(link("https://example.com").runs.first?.link, URL(string: "https://example.com"))
        XCTAssertEqual(link("mailto:a@b.c").runs.first?.link, URL(string: "mailto:a@b.c"))
        XCTAssertNil(link("javascript:alert(1)").runs.first?.link)
        XCTAssertNil(link("file:///etc/passwd").runs.first?.link)
    }

    func testListsTaskItemsQuotesAndImages() {
        let json = doc(#"""
        {"type":"bulletList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"a"}]}]}]},
        {"type":"orderedList","content":[{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"b"}]}]},{"type":"listItem","content":[{"type":"paragraph","content":[{"type":"text","text":"c"}]}]}]},
        {"type":"taskList","content":[{"type":"taskItem","attrs":{"checked":true},"content":[{"type":"paragraph","content":[{"type":"text","text":"d"}]}]}]},
        {"type":"blockquote","content":[{"type":"paragraph","content":[{"type":"text","text":"q"}]}]},
        {"type":"notecoveImage","attrs":{"imageId":"x","alt":"a cat"}}
        """#)
        let text = String(RichCommentRenderer.render(contentJson: json, fallback: "").characters)
        XCTAssertEqual(text, "• a\n1. b\n2. c\n☑ d\n> q\n[Image: a cat]")
    }

    func testRawHtmlStaysLiteralText() {
        let json = doc(#"{"type":"paragraph","content":[{"type":"text","text":"<img src=x onerror=alert(1)>"}]}"#)
        XCTAssertEqual(String(RichCommentRenderer.render(contentJson: json, fallback: "").characters), "<img src=x onerror=alert(1)>")
    }

    func testPlainTextMatchesRenderedCharacters() {
        let json = doc(#"{"type":"paragraph","content":[{"type":"text","text":"hello"}]}"#)
        XCTAssertEqual(RichCommentRenderer.plainText(contentJson: json, fallback: ""), "hello")
        XCTAssertEqual(RichCommentRenderer.plainText(contentJson: nil, fallback: "old"), "old")
    }
}

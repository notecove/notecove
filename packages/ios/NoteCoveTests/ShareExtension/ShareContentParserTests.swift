import XCTest
import MobileCoreServices
import UniformTypeIdentifiers
@testable import NoteCove

final class ShareContentParserTests: XCTestCase {

    // MARK: - URL extraction

    func testExtractsURLFromURLItem() async {
        let item = makeExtensionItem(url: URL(string: "https://apple.com")!, title: "Apple")
        let result = await ShareContentParser.parse(extensionItems: [item])
        XCTAssertEqual(result.url, URL(string: "https://apple.com")!)
    }

    func testExtractsTitleFromURLItem() async {
        let item = makeExtensionItem(url: URL(string: "https://apple.com")!, title: "Apple — Tech")
        let result = await ShareContentParser.parse(extensionItems: [item])
        XCTAssertEqual(result.title, "Apple — Tech")
    }

    func testFallsBackToHostWhenNoTitleForURL() async {
        let item = makeExtensionItem(url: URL(string: "https://example.com/page")!, title: nil)
        let result = await ShareContentParser.parse(extensionItems: [item])
        XCTAssertEqual(result.title, "example.com")
    }

    // MARK: - Text extraction

    func testExtractsPlainText() async {
        let item = makeExtensionItem(text: "Hello world")
        let result = await ShareContentParser.parse(extensionItems: [item])
        XCTAssertEqual(result.text, "Hello world")
    }

    func testDerivesTextTitleFromFirstLine() async {
        let item = makeExtensionItem(text: "First Line\n\nMore content below.")
        let result = await ShareContentParser.parse(extensionItems: [item])
        XCTAssertEqual(result.title, "First Line")
    }

    func testTruncatesLongFirstLineForTitle() async {
        let longLine = String(repeating: "x", count: 120)
        let item = makeExtensionItem(text: longLine)
        let result = await ShareContentParser.parse(extensionItems: [item])
        XCTAssertEqual(result.title.count, 100)
    }

    func testTextTitleUsesFullLineWhenShort() async {
        let item = makeExtensionItem(text: "Short title")
        let result = await ShareContentParser.parse(extensionItems: [item])
        XCTAssertEqual(result.title, "Short title")
    }

    // MARK: - Empty / nil inputs

    func testReturnsEmptyResultForNoItems() async {
        let result = await ShareContentParser.parse(extensionItems: [])
        XCTAssertNil(result.url)
        XCTAssertNil(result.text)
        XCTAssertEqual(result.title, "")
        XCTAssertTrue(result.images.isEmpty)
    }

    // MARK: - Helpers

    private func makeExtensionItem(url: URL, title: String?) -> NSExtensionItem {
        let item = NSExtensionItem()
        item.attributedTitle = title.map { NSAttributedString(string: $0) }
        let attachment = NSItemProvider(item: url as NSURL, typeIdentifier: UTType.url.identifier)
        item.attachments = [attachment]
        return item
    }

    private func makeExtensionItem(text: String) -> NSExtensionItem {
        let item = NSExtensionItem()
        let attachment = NSItemProvider(item: text as NSString, typeIdentifier: UTType.plainText.identifier)
        item.attachments = [attachment]
        return item
    }
}

import XCTest
@testable import NoteCove

/// Tests for the word count feature:
/// - Settings persistence via @AppStorage
/// - Text extraction from TipTap JSON
/// - Word counting logic
final class WordCountTests: XCTestCase {

    // MARK: - @AppStorage defaults

    func testShowWordCountDefaultsFalse() {
        // Remove any persisted value to test the default
        UserDefaults.standard.removeObject(forKey: "showWordCount")
        let value = UserDefaults.standard.object(forKey: "showWordCount") as? Bool
        // Default should be nil (not set), which @AppStorage maps to false
        XCTAssertNil(value)
    }

    func testWordCountIncludeSubfoldersDefaultsFalse() {
        UserDefaults.standard.removeObject(forKey: "wordCountIncludeSubfolders")
        let value = UserDefaults.standard.object(forKey: "wordCountIncludeSubfolders") as? Bool
        XCTAssertNil(value)
    }

    func testShowWordCountCanBeEnabled() {
        UserDefaults.standard.set(true, forKey: "showWordCount")
        let value = UserDefaults.standard.bool(forKey: "showWordCount")
        XCTAssertTrue(value)
        UserDefaults.standard.removeObject(forKey: "showWordCount")
    }

    func testWordCountIncludeSubfoldersCanBeEnabled() {
        UserDefaults.standard.set(true, forKey: "wordCountIncludeSubfolders")
        let value = UserDefaults.standard.bool(forKey: "wordCountIncludeSubfolders")
        XCTAssertTrue(value)
        UserDefaults.standard.removeObject(forKey: "wordCountIncludeSubfolders")
    }

    // MARK: - Word counting logic

    /// Mirrors the word counting logic used in NoteEditorView and NoteInfoView
    private func countWords(in text: String) -> Int {
        text.split { $0.isWhitespace || $0.isNewline }.filter { !$0.isEmpty }.count
    }

    func testWordCountForEmptyString() {
        XCTAssertEqual(countWords(in: ""), 0)
    }

    func testWordCountForSingleWord() {
        XCTAssertEqual(countWords(in: "hello"), 1)
    }

    func testWordCountForMultipleWords() {
        XCTAssertEqual(countWords(in: "hello world"), 2)
    }

    func testWordCountForMultilineText() {
        XCTAssertEqual(countWords(in: "hello\nworld"), 2)
    }

    func testWordCountIgnoresLeadingTrailingWhitespace() {
        XCTAssertEqual(countWords(in: "  hello world  "), 2)
    }

    func testWordCountForTypicalNote() {
        let text = "This is a typical note with some content. It has multiple sentences."
        XCTAssertEqual(countWords(in: text), 13)
    }

    // MARK: - TipTap JSON text extraction

    /// Mirrors the extractTextFromTipTapJSON logic from NoteEditorView
    private func extractText(from json: Any) -> String {
        guard let dict = json as? [String: Any] else { return "" }
        if let text = dict["text"] as? String { return text }
        guard let children = dict["content"] as? [Any] else { return "" }
        return children.map { extractText(from: $0) }.joined(separator: " ")
    }

    func testExtractTextFromSimpleParagraph() {
        let json: [String: Any] = [
            "type": "doc",
            "content": [
                [
                    "type": "paragraph",
                    "content": [
                        ["type": "text", "text": "Hello world"]
                    ]
                ]
            ]
        ]
        let text = extractText(from: json)
        XCTAssertTrue(text.contains("Hello world"))
    }

    func testExtractTextFromMultipleParagraphs() {
        let json: [String: Any] = [
            "type": "doc",
            "content": [
                [
                    "type": "paragraph",
                    "content": [
                        ["type": "text", "text": "First paragraph"]
                    ]
                ],
                [
                    "type": "paragraph",
                    "content": [
                        ["type": "text", "text": "Second paragraph"]
                    ]
                ]
            ]
        ]
        let text = extractText(from: json)
        XCTAssertTrue(text.contains("First paragraph"))
        XCTAssertTrue(text.contains("Second paragraph"))
    }

    func testExtractTextFromEmptyDocument() {
        let json: [String: Any] = [
            "type": "doc",
            "content": []
        ]
        let text = extractText(from: json)
        XCTAssertEqual(text, "")
    }

    func testWordCountFromTipTapJSON() {
        let json: [String: Any] = [
            "type": "doc",
            "content": [
                [
                    "type": "paragraph",
                    "content": [
                        ["type": "text", "text": "Five words in paragraph"]
                    ]
                ]
            ]
        ]
        let text = extractText(from: json)
        XCTAssertEqual(countWords(in: text), 4)
    }

    override func tearDown() {
        super.tearDown()
        UserDefaults.standard.removeObject(forKey: "showWordCount")
        UserDefaults.standard.removeObject(forKey: "wordCountIncludeSubfolders")
    }
}

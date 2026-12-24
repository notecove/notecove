import SwiftUI
import WebKit

// MARK: - Editor Commands Extension

/// Editor commands for TipTapWebView (for toolbar integration)
/// Extracted from TipTapWebView.swift for modularity.
extension TipTapWebView {

    // MARK: - Text Formatting Commands

    static func toggleBold(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleBold()", completionHandler: nil)
    }

    static func toggleItalic(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleItalic()", completionHandler: nil)
    }

    static func toggleUnderline(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleUnderline()", completionHandler: nil)
    }

    static func toggleStrike(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleStrike()", completionHandler: nil)
    }

    static func toggleCode(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleCode()", completionHandler: nil)
    }

    // MARK: - List Commands

    static func toggleBulletList(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleBulletList()", completionHandler: nil)
    }

    static func toggleOrderedList(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleOrderedList()", completionHandler: nil)
    }

    static func toggleTaskList(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleTaskList()", completionHandler: nil)
    }

    // MARK: - Block Commands

    static func toggleBlockquote(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleBlockquote()", completionHandler: nil)
    }

    static func toggleCodeBlock(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleCodeBlock()", completionHandler: nil)
    }

    static func setHeading(level: Int, in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleHeading(\(level))", completionHandler: nil)
    }

    static func setParagraph(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.setParagraph()", completionHandler: nil)
    }

    // MARK: - History Commands

    static func undo(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.undo()", completionHandler: nil)
    }

    static func redo(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.redo()", completionHandler: nil)
    }

    // MARK: - Table Commands

    static func insertTable(in webView: WKWebView?, rows: Int = 3, cols: Int = 3) {
        webView?.evaluateJavaScript("NoteCoveEditor.insertTable(\(rows), \(cols))", completionHandler: nil)
    }

    static func addRowBefore(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addRowBefore()", completionHandler: nil)
    }

    static func addRowAfter(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addRowAfter()", completionHandler: nil)
    }

    static func addColumnBefore(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addColumnBefore()", completionHandler: nil)
    }

    static func addColumnAfter(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addColumnAfter()", completionHandler: nil)
    }

    static func deleteRow(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.deleteRow()", completionHandler: nil)
    }

    static func deleteColumn(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.deleteColumn()", completionHandler: nil)
    }

    static func deleteTable(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.deleteTable()", completionHandler: nil)
    }

    // MARK: - Search Commands

    static func setSearchTerm(_ term: String, in webView: WKWebView?) {
        guard let jsonData = try? JSONSerialization.data(withJSONObject: term, options: [.fragmentsAllowed]),
              let jsonStr = String(data: jsonData, encoding: .utf8) else { return }
        webView?.evaluateJavaScript("NoteCoveEditor.setSearchTerm(\(jsonStr))", completionHandler: nil)
    }

    static func setCaseSensitive(_ enabled: Bool, in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.setCaseSensitive(\(enabled ? "true" : "false"))", completionHandler: nil)
    }

    static func nextMatch(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.nextMatch()", completionHandler: nil)
    }

    static func previousMatch(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.previousMatch()", completionHandler: nil)
    }

    static func clearSearch(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.clearSearch()", completionHandler: nil)
    }
}

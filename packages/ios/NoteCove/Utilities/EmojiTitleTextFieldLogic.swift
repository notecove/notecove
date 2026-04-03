import Foundation

/// Pure-function logic for emoji autocomplete in title text fields.
/// Handles `:query` trigger detection and shortcode insertion.
/// Separated from UIKit/SwiftUI for testability.
struct EmojiTitleTextFieldLogic {

    /// Result of inserting a shortcode into a text string
    struct InsertionResult {
        let text: String
        let newCursorPosition: Int
    }

    /// Detects an active emoji query (`:query`) at or before the given cursor position.
    ///
    /// Returns the query string (characters after `:`, may be empty) if a trigger is active,
    /// or `nil` if no trigger is present at the cursor.
    ///
    /// - Parameters:
    ///   - text: The full text of the field
    ///   - cursorPosition: The cursor position (index into UTF-16 code units)
    /// - Returns: The emoji query string, or `nil` if no trigger is active
    static func emojiQuery(in text: String, cursorPosition: Int) -> String? {
        guard cursorPosition > 0 else { return nil }
        let prefix = String(text.prefix(cursorPosition))

        // Find rightmost `:` not followed by another `:` or whitespace before cursor
        // Pattern: `:` followed by non-whitespace, non-colon characters up to cursor
        let pattern = ":([^\\s:]*)$"
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }

        let nsPrefix = prefix as NSString
        let range = NSRange(location: 0, length: nsPrefix.length)
        guard let match = regex.firstMatch(in: prefix, range: range) else { return nil }

        // Make sure the colon is not part of a completed shortcode
        // (i.e., there's no closing `:` already)
        let matchRange = match.range(at: 1)
        let query = nsPrefix.substring(with: matchRange)

        // The full text after cursor should not start with `:` (which would indicate completed shortcode)
        let afterCursor = String(text.dropFirst(cursorPosition))
        if afterCursor.hasPrefix(":") {
            return nil
        }

        return query
    }

    /// Inserts a completed emoji shortcode into text, replacing the active `:query`.
    ///
    /// - Parameters:
    ///   - shortcode: The emoji shortcode to insert (without colons)
    ///   - text: The full text
    ///   - cursorPosition: Current cursor position
    /// - Returns: The new text and new cursor position
    static func insertShortcode(
        _ shortcode: String,
        in text: String,
        cursorPosition: Int
    ) -> InsertionResult {
        let prefix = String(text.prefix(cursorPosition))
        let suffix = String(text.dropFirst(cursorPosition))

        // Find the start of the active `:query` in prefix
        let pattern = ":([^\\s:]*)$"
        guard let regex = try? NSRegularExpression(pattern: pattern),
              let match = regex.firstMatch(
                in: prefix,
                range: NSRange(location: 0, length: (prefix as NSString).length)
              )
        else {
            // Fallback: just append and render
            let inserted = ":\(shortcode): "
            let newText = text + inserted
            let rendered = EmojiRenderer.render(newText)
            let delta = rendered.count - newText.count
            return InsertionResult(text: rendered, newCursorPosition: cursorPosition + inserted.count + delta)
        }

        let triggerStart = match.range.location
        let beforeTrigger = String(prefix.prefix(triggerStart))
        let completion = ":\(shortcode): "
        let newText = beforeTrigger + completion + suffix
        let newCursor = triggerStart + completion.count

        // Render the inserted shortcode to an emoji character immediately so the
        // text field shows the emoji while the user is still editing.
        let rendered = EmojiRenderer.render(newText)
        // Cursor offset may shift if the shortcode rendered to a different-length string.
        let delta = rendered.count - newText.count
        return InsertionResult(text: rendered, newCursorPosition: newCursor + delta)
    }
}

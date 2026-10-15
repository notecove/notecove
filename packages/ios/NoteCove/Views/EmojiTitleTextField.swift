import SwiftUI

/// A SwiftUI text field with emoji shortcode autocomplete.
/// When the user types `:query`, shows a popup of matching emojis.
/// Selecting an emoji inserts the `:shortcode:` into the text.
///
/// Wraps SwiftUI `TextField` (UIKit-backed) and adds autocomplete overlay.
struct EmojiTitleTextField: View {
    let placeholder: String
    @Binding var text: String
    var font: Font = .body
    var fontWeight: Font.Weight? = nil

    @State private var suggestions: [EmojiSuggestion] = []
    @State private var showSuggestions = false

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            TextField(placeholder, text: $text)
                .font(font)
                .fontWeight(fontWeight)
                .textFieldStyle(.plain)
                .onChange(of: text) { _, newValue in
                    updateSuggestions(for: newValue)
                }

            if showSuggestions && !suggestions.isEmpty {
                EmojiAutocompleteView(
                    items: suggestions,
                    onSelect: { shortcode in
                        insertShortcode(shortcode)
                    },
                    onDismiss: {
                        showSuggestions = false
                    }
                )
            }
        }
    }

    private func updateSuggestions(for newValue: String) {
        // Use the end of text as cursor position (typical mobile typing pattern)
        let cursorPos = newValue.count
        guard let query = EmojiTitleTextFieldLogic.emojiQuery(in: newValue, cursorPosition: cursorPos),
              !query.isEmpty
        else {
            showSuggestions = false
            suggestions = []
            return
        }

        let results = searchEmojis(query: query)
        suggestions = results
        showSuggestions = !results.isEmpty
        if !results.isEmpty {
            // Tell VoiceOver users the suggestion grid appeared (it is not focused automatically).
            let count = results.count
            AccessibilityNotification.Announcement("\(count) emoji suggestion\(count == 1 ? "" : "s") available").post()
        }
    }

    private func searchEmojis(query: String) -> [EmojiSuggestion] {
        // Load emoji registry from the bundled JSON (same source as EmojiRenderer)
        guard let url = EmojiRenderer.appBundle.url(forResource: "emojis", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let emojis = json["emojis"] as? [[String: Any]]
        else { return [] }

        let lowerQuery = query.lowercased()
        let matched = emojis.compactMap { emojiData -> EmojiSuggestion? in
            guard let shortcode = emojiData["shortcode"] as? String,
                  let unicode = emojiData["unicode"] as? String,
                  shortcode.contains(lowerQuery)
            else { return nil }
            return EmojiSuggestion(id: shortcode, shortcode: shortcode, unicode: unicode)
        }

        // Sort: exact prefix matches first
        let sorted = matched.sorted { a, b in
            let aPrefix = a.shortcode.hasPrefix(lowerQuery)
            let bPrefix = b.shortcode.hasPrefix(lowerQuery)
            if aPrefix != bPrefix { return aPrefix }
            return a.shortcode < b.shortcode
        }

        return Array(sorted.prefix(20))
    }

    private func insertShortcode(_ shortcode: String) {
        let result = EmojiTitleTextFieldLogic.insertShortcode(
            shortcode,
            in: text,
            cursorPosition: text.count
        )
        text = result.text
        showSuggestions = false
        suggestions = []
    }
}

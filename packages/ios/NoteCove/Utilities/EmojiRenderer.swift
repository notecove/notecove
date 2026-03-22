import Foundation

/// Token class used to locate the bundle containing emoji resources.
/// Using Bundle(for:) with a class is more reliable than Bundle.allBundles in test environments.
class EmojiRendererToken {}

/// Renders emoji shortcodes (e.g., :smile:) as actual emoji characters
/// Used for displaying emojis in note titles, previews, etc.
struct EmojiRenderer {
    /// The bundle containing emoji resources. Use this instead of Bundle.main — in XCTest,
    /// Bundle.main is the test runner and does not contain app resources.
    static var appBundle: Bundle { Bundle(for: EmojiRendererToken.self) }
    /// Shared emoji registry (loaded lazily on first use)
    private nonisolated(unsafe) static var registry: [String: String]?

    /// Load emoji registry from bundled JSON
    private static func loadRegistry() -> [String: String] {
        if let cached = registry {
            return cached
        }

        var emojiMap: [String: String] = [:]

        // Load Unicode emojis from bundled JSON.
        // Resources are flattened to the bundle root in iOS, so the file is "emojis.json".
        // Use Bundle(for:) with a private token class to find the correct bundle in test environments
        // where Bundle.main is the XCTest runner rather than the app bundle.
        if let url = Bundle(for: EmojiRendererToken.self).url(forResource: "emojis", withExtension: "json"),
           let data = try? Data(contentsOf: url),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let emojis = json["emojis"] as? [[String: Any]] {

            for emojiData in emojis {
                if let shortcode = emojiData["shortcode"] as? String,
                   let unicode = emojiData["unicode"] as? String {
                    emojiMap[shortcode] = unicode
                }
            }

            print("[EmojiRenderer] Loaded \(emojiMap.count) emojis")
        } else {
            print("[EmojiRenderer] Warning: Could not load emoji JSON")
        }

        registry = emojiMap
        return emojiMap
    }

    /// Render emoji shortcodes in a string
    /// Replaces :shortcode: with actual emoji characters
    ///
    /// - Parameter text: The input text with shortcodes
    /// - Returns: The text with shortcodes replaced by emoji characters
    static func render(_ text: String) -> String {
        let emojiMap = loadRegistry()

        // Pattern: :shortcode:
        let pattern = ":([^\\s:]+):"
        guard let regex = try? NSRegularExpression(pattern: pattern) else {
            return text
        }

        var result = text
        let matches = regex.matches(in: text, range: NSRange(location: 0, length: text.utf16.count))

        // Process matches in reverse to maintain correct indices
        for match in matches.reversed() {
            guard let shortcodeRange = Range(match.range(at: 1), in: text) else {
                continue
            }

            let shortcode = String(text[shortcodeRange])

            // Look up emoji in registry
            if let emoji = emojiMap[shortcode] {
                // Replace :shortcode: with emoji
                guard let fullRange = Range(match.range, in: result) else {
                    continue
                }
                result.replaceSubrange(fullRange, with: emoji)
            }
        }

        return result
    }
}

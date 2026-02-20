import Foundation

/// Utility for extracting hashtags from note content
/// Mirrors the logic in packages/shared/src/utils/tag-extractor.ts
enum TagExtractor {
    /// Maximum allowed length for a tag name (excluding the # prefix)
    static let maxTagLength = 50

    /// Pattern for matching hashtags: # followed by a letter, then letters/numbers/underscores/hyphens
    /// Note: Swift regex uses different syntax than JavaScript
    private static let hashtagPattern = try! NSRegularExpression(
        pattern: "#[a-zA-Z][a-zA-Z0-9_-]*",
        options: []
    )

    /// Pattern for detecting URLs (simplified version for hashtag filtering)
    private static let urlPattern = try! NSRegularExpression(
        pattern: "https?://[^\\s]+",
        options: [.caseInsensitive]
    )

    /// Pattern for heading IDs (h_XXXXXXXX format - 8 alphanumeric chars)
    private static let headingIdPattern = try! NSRegularExpression(
        pattern: "^h_[a-zA-Z0-9]{8}$",
        options: []
    )

    /// Extract all hashtags from text
    ///
    /// Hashtags that appear within URLs are NOT extracted.
    /// Heading IDs (h_XXXXXXXX format) are also excluded.
    ///
    /// - Parameter text: Plain text content
    /// - Returns: Array of unique tag names (lowercase, without # prefix)
    static func extractTags(from text: String) -> [String] {
        guard !text.isEmpty else { return [] }

        // Find all URL ranges first so we can skip hashtags inside URLs
        let urlRanges = findUrlRanges(in: text)

        var tags = Set<String>()
        let nsText = text as NSString
        let textRange = NSRange(location: 0, length: nsText.length)

        hashtagPattern.enumerateMatches(in: text, options: [], range: textRange) { match, _, _ in
            guard let match = match else { return }

            // Skip this hashtag if it's inside a URL
            let matchRange = match.range
            if isRangeInsideUrl(matchRange, urlRanges: urlRanges) {
                return
            }

            // Get the tag without # prefix
            let matchString = nsText.substring(with: matchRange)
            let tagWithoutHash = String(matchString.dropFirst())

            // Skip if this looks like a heading ID
            if isHeadingId(tagWithoutHash) {
                return
            }

            // Convert to lowercase and enforce max length
            var tag = tagWithoutHash.lowercased()
            if tag.count > maxTagLength {
                tag = String(tag.prefix(maxTagLength))
            }

            tags.insert(tag)
        }

        return Array(tags).sorted()
    }

    /// Find all URL ranges in the text
    private static func findUrlRanges(in text: String) -> [NSRange] {
        let nsText = text as NSString
        let textRange = NSRange(location: 0, length: nsText.length)
        var ranges: [NSRange] = []

        urlPattern.enumerateMatches(in: text, options: [], range: textRange) { match, _, _ in
            if let match = match {
                ranges.append(match.range)
            }
        }

        return ranges
    }

    /// Check if a range falls within any URL range
    private static func isRangeInsideUrl(_ range: NSRange, urlRanges: [NSRange]) -> Bool {
        for urlRange in urlRanges {
            if range.location >= urlRange.location &&
               range.location < urlRange.location + urlRange.length {
                return true
            }
        }
        return false
    }

    /// Check if a tag looks like a heading ID (h_XXXXXXXX format)
    private static func isHeadingId(_ tag: String) -> Bool {
        let range = NSRange(location: 0, length: tag.utf16.count)
        return headingIdPattern.firstMatch(in: tag, options: [], range: range) != nil
    }
}

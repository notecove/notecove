import Foundation

/// Utility for counting tag occurrences across notes
enum TagCounter {
    /// Count how many times each tag appears across all notes
    /// - Parameter notes: Notes to count tags from
    /// - Returns: Dictionary of tag -> count
    static func countTags(from notes: [Note]) -> [String: Int] {
        var counts: [String: Int] = [:]

        for note in notes {
            for tag in note.tags {
                counts[tag, default: 0] += 1
            }
        }

        return counts
    }

    /// Get sorted list of tags with their counts
    /// - Parameter notes: Notes to count tags from
    /// - Returns: Array of (tag, count) tuples sorted by count descending, then tag name ascending
    static func countTagsSorted(from notes: [Note]) -> [(tag: String, count: Int)] {
        let counts = countTags(from: notes)
        return counts.map { ($0.key, $0.value) }
            .sorted { lhs, rhs in
                if lhs.1 != rhs.1 {
                    return lhs.1 > rhs.1  // Sort by count descending
                }
                return lhs.0 < rhs.0  // Then by tag name ascending
            }
    }
}

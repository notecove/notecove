import Foundation

/// Utility for filtering notes by tags using include/exclude logic
enum TagFilterer {
    /// Filter notes by included and excluded tags
    /// - Parameters:
    ///   - notes: Notes to filter
    ///   - includedTags: Tags that notes MUST have (AND logic - must have ALL)
    ///   - excludedTags: Tags that notes MUST NOT have (AND logic - must have NONE)
    /// - Returns: Filtered notes
    static func filterNotes(
        _ notes: [Note],
        includedTags: Set<String>,
        excludedTags: Set<String>
    ) -> [Note] {
        // If no filters, return all notes
        if includedTags.isEmpty && excludedTags.isEmpty {
            return notes
        }

        return notes.filter { note in
            let noteTags = Set(note.tags)

            // Check included tags: note must have ALL included tags (AND logic)
            if !includedTags.isEmpty {
                let hasAllIncluded = includedTags.isSubset(of: noteTags)
                if !hasAllIncluded {
                    return false
                }
            }

            // Check excluded tags: note must have NONE of the excluded tags (AND logic)
            if !excludedTags.isEmpty {
                let hasAnyExcluded = !excludedTags.isDisjoint(with: noteTags)
                if hasAnyExcluded {
                    return false
                }
            }

            return true
        }
    }
}

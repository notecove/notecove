import WidgetKit

// MARK: - NewNoteEntry

/// Timeline entry for the new note widget.
/// Carries the configured folder info needed to build the deep link URL.
struct NewNoteEntry: TimelineEntry {
    let date: Date
    /// The configured folder ID, or nil if no folder is configured.
    let folderId: String?
    /// The configured folder name for display, or nil if no folder is configured.
    let folderName: String?
}

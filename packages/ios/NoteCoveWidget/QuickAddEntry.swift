import WidgetKit

// MARK: - QuickAddEntry

/// Timeline entry for the Quick Add task widget.
/// Carries the configured project info needed to build the deep link URL.
struct QuickAddEntry: TimelineEntry {
    let date: Date
    /// The configured project ID, or nil if no project is configured.
    let projectId: String?
    /// The configured project name for display, or nil if no project is configured.
    let projectName: String?
}

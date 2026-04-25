import WidgetKit
import AppIntents

// MARK: - WidgetDisplayItem

/// A single row shown in the widget — either a note or a task.
struct WidgetDisplayItem: Identifiable {
    enum Kind {
        /// Plain note — no task record
        case note
        /// Task note — has state dot
        case task(stateColor: String?, stateName: String?)
    }

    let id: String
    let title: String
    let preview: String?
    let kind: Kind
}

// MARK: - SmartFolderEntry

/// Timeline entry carrying all data needed to render the widget.
struct SmartFolderEntry: TimelineEntry {
    let date: Date
    let configuration: SmartFolderWidgetIntent
    let folderName: String
    let folderIcon: String
    let items: [WidgetDisplayItem]
    /// Raw smart folder ID used to build the deep link for the title tap.
    /// Empty when no folder is configured (placeholder state).
    let smartFolderId: String
}

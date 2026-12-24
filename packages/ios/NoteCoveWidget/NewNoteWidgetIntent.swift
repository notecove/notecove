import AppIntents
import WidgetKit

/// Configuration intent for the NoteCove new note widget.
/// Used by WidgetKit's AppIntentConfiguration to present the "Edit Widget" picker.
struct NewNoteWidgetIntent: WidgetConfigurationIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Quick Add Note"
    nonisolated(unsafe) static var description = IntentDescription("Choose a folder to create notes in.")

    @Parameter(title: "Folder")
    var folder: WidgetFolderEntity?

    init() {}
}

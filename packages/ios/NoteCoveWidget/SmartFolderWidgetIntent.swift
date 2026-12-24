import AppIntents
import WidgetKit

/// Configuration intent for the NoteCove smart folder widget.
/// Used by WidgetKit's AppIntentConfiguration to present the "Edit Widget" picker.
struct SmartFolderWidgetIntent: WidgetConfigurationIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Smart Folder"
    nonisolated(unsafe) static var description = IntentDescription("Choose which smart folder to display.")

    @Parameter(title: "Smart Folder")
    var smartFolder: SmartFolderEntity?

    @Parameter(title: "Show Title", default: true)
    var showTitle: Bool

    init() {
        self.showTitle = true
    }
}

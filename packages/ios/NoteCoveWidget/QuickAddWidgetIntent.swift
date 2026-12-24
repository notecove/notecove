import AppIntents
import WidgetKit

/// Configuration intent for the NoteCove quick-add task widget.
/// Used by WidgetKit's AppIntentConfiguration to present the "Edit Widget" picker.
struct QuickAddWidgetIntent: WidgetConfigurationIntent {
    nonisolated(unsafe) static var title: LocalizedStringResource = "Quick Add Task"
    nonisolated(unsafe) static var description = IntentDescription("Choose a project to create tasks in.")

    @Parameter(title: "Project")
    var project: WidgetProjectEntity?

    init() {}
}

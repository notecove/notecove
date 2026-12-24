import WidgetKit
import SwiftUI

// MARK: - Smart Folder Widget

struct SmartFolderWidget: Widget {
    let kind = "NoteCoveSmartFolderWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(
            kind: kind,
            intent: SmartFolderWidgetIntent.self,
            provider: SmartFolderProvider()
        ) { entry in
            SmartFolderWidgetView(entry: entry)
        }
        .configurationDisplayName("Smart Folder")
        .description("Show items from a smart folder.")
        .supportedFamilies([
            .systemSmall,
            .systemMedium,
            .systemLarge,
            .accessoryCircular,
            .accessoryRectangular,
            .accessoryInline,
        ])
    }
}

// MARK: - Quick Add Widget

struct QuickAddWidget: Widget {
    let kind = "NoteCoveQuickAddWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(
            kind: kind,
            intent: QuickAddWidgetIntent.self,
            provider: QuickAddProvider()
        ) { entry in
            QuickAddWidgetView(entry: entry)
        }
        .configurationDisplayName("Quick Add Task")
        .description("Tap to create a new task.")
        .supportedFamilies([
            .systemSmall,
            .accessoryCircular,
            .accessoryRectangular,
            .accessoryInline,
        ])
    }
}

// MARK: - New Note Widget

struct NewNoteWidget: Widget {
    let kind = "NoteCoveNewNoteWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(
            kind: kind,
            intent: NewNoteWidgetIntent.self,
            provider: NewNoteProvider()
        ) { entry in
            NewNoteWidgetView(entry: entry)
        }
        .configurationDisplayName("Quick Add Note")
        .description("Tap to create a new note.")
        .supportedFamilies([
            .systemSmall,
            .accessoryCircular,
            .accessoryRectangular,
            .accessoryInline,
        ])
    }
}

// MARK: - Bundle

@main
struct NoteCoveWidgetBundle: WidgetBundle {
    var body: some Widget {
        SmartFolderWidget()
        QuickAddWidget()
        NewNoteWidget()
    }
}

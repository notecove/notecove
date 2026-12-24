import SwiftUI
import WidgetKit

// MARK: - Brand palette (mirrors SmartFolderWidgetView)

private let ncTeal = WidgetPalette.teal

private var ncBackground: some ShapeStyle { WidgetPalette.background }

// MARK: - Deep link URL builder

private func quickAddURL(projectId: String?) -> URL {
    if let id = projectId {
        return URL(string: "notecove://new-task/\(id)")!
    }
    return URL(string: "notecove://new-task")!
}

// MARK: - Home widget (systemSmall)

private struct QuickAddHomeView: View {
    let entry: QuickAddEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // "Add Task" label
            HStack(spacing: 4) {
                Image(systemName: "plus.circle.fill")
                    .font(.caption2)
                    .foregroundStyle(ncTeal)
                Text("Add Task")
                    .font(.caption2)
                    .fontWeight(.semibold)
                    .foregroundStyle(.white)
            }

            Spacer()

            // Project name (if configured)
            if let name = entry.projectName {
                Text(name)
                    .font(.caption)
                    .fontWeight(.medium)
                    .foregroundStyle(.white.opacity(WidgetPalette.secondaryTextOpacity))
                    .lineLimit(2)
            } else {
                Text("Tap to add a task")
                    .font(.caption)
                    .foregroundStyle(.white.opacity(WidgetPalette.subduedTextOpacity))
                    .lineLimit(2)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        // BoatMark watermark — matches SmartFolderWidgetView style
        .overlay(alignment: .bottomTrailing) {
            Image("BoatMark")
                .resizable()
                .renderingMode(.template)
                .foregroundStyle(.white.opacity(0.15))
                .scaledToFit()
                .frame(width: 80, height: 80)
                .rotationEffect(.degrees(-8))
                .padding(.trailing, -8)
                .padding(.bottom, -8)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
        .containerBackground(ncBackground, for: .widget)
        .widgetURL(quickAddURL(projectId: entry.projectId))
    }
}

// MARK: - Lock screen: circular

private struct QuickAddCircularView: View {
    let entry: QuickAddEntry

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            Image(systemName: "plus")
                .font(.title2)
                .fontWeight(.semibold)
        }
        .containerBackground(.fill.tertiary, for: .widget)
        .widgetURL(quickAddURL(projectId: entry.projectId))
    }
}

// MARK: - Lock screen: rectangular

private struct QuickAddRectangularView: View {
    let entry: QuickAddEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Label("Add Task", systemImage: "plus.circle")
                .font(.caption2)
                .fontWeight(.semibold)
                .lineLimit(1)
            if let name = entry.projectName {
                Text(name)
                    .font(.caption2)
                    .lineLimit(1)
                    .foregroundStyle(.secondary)
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
        .widgetURL(quickAddURL(projectId: entry.projectId))
    }
}

// MARK: - Lock screen: inline

private struct QuickAddInlineView: View {
    let entry: QuickAddEntry

    var body: some View {
        Label("Add Task", systemImage: "plus")
            .containerBackground(.fill.tertiary, for: .widget)
            .widgetURL(quickAddURL(projectId: entry.projectId))
    }
}

// MARK: - Main entry point

struct QuickAddWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: QuickAddEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            QuickAddCircularView(entry: entry)
        case .accessoryRectangular:
            QuickAddRectangularView(entry: entry)
        case .accessoryInline:
            QuickAddInlineView(entry: entry)
        default:
            QuickAddHomeView(entry: entry)
        }
    }
}

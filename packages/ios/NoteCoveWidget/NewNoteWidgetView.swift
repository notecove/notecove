import SwiftUI
import WidgetKit

// MARK: - Brand palette (mirrors QuickAddWidgetView)

private let ncTeal = WidgetPalette.teal

private var ncBackground: some ShapeStyle { WidgetPalette.background }

// MARK: - Deep link URL builder

private func newNoteURL(folderId: String?) -> URL {
    if let id = folderId {
        return URL(string: "notecove://new-note/\(id)")!
    }
    return URL(string: "notecove://new-note")!
}

// MARK: - Home widget (systemSmall)

private struct NewNoteHomeView: View {
    let entry: NewNoteEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 4) {
                Image(systemName: "square.and.pencil")
                    .font(.caption2)
                    .foregroundStyle(ncTeal)
                Text("Add Note")
                    .font(.caption2)
                    .fontWeight(.semibold)
                    .foregroundStyle(.white)
            }

            Spacer()

            if let name = entry.folderName {
                Text(name)
                    .font(.caption)
                    .fontWeight(.medium)
                    .foregroundStyle(.white.opacity(WidgetPalette.secondaryTextOpacity))
                    .lineLimit(2)
            } else {
                Text("Tap to add a note")
                    .font(.caption)
                    .foregroundStyle(.white.opacity(WidgetPalette.subduedTextOpacity))
                    .lineLimit(2)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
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
        .widgetURL(newNoteURL(folderId: entry.folderId))
    }
}

// MARK: - Lock screen: circular

private struct NewNoteCircularView: View {
    let entry: NewNoteEntry

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            Image(systemName: "square.and.pencil")
                .font(.title2)
                .fontWeight(.semibold)
        }
        .containerBackground(.fill.tertiary, for: .widget)
        .widgetURL(newNoteURL(folderId: entry.folderId))
    }
}

// MARK: - Lock screen: rectangular

private struct NewNoteRectangularView: View {
    let entry: NewNoteEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Label("Add Note", systemImage: "square.and.pencil")
                .font(.caption2)
                .fontWeight(.semibold)
                .lineLimit(1)
            if let name = entry.folderName {
                Text(name)
                    .font(.caption2)
                    .lineLimit(1)
                    .foregroundStyle(.secondary)
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
        .widgetURL(newNoteURL(folderId: entry.folderId))
    }
}

// MARK: - Lock screen: inline

private struct NewNoteInlineView: View {
    let entry: NewNoteEntry

    var body: some View {
        Label("Add Note", systemImage: "square.and.pencil")
            .containerBackground(.fill.tertiary, for: .widget)
            .widgetURL(newNoteURL(folderId: entry.folderId))
    }
}

// MARK: - Main entry point

struct NewNoteWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: NewNoteEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            NewNoteCircularView(entry: entry)
        case .accessoryRectangular:
            NewNoteRectangularView(entry: entry)
        case .accessoryInline:
            NewNoteInlineView(entry: entry)
        default:
            NewNoteHomeView(entry: entry)
        }
    }
}

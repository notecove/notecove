import SwiftUI
import WidgetKit

// MARK: - Brand palette

private let ncNavy  = Color(red: 0.10, green: 0.16, blue: 0.28)
private let ncNavy2 = Color(red: 0.13, green: 0.20, blue: 0.34)
private let ncTeal  = Color(red: 0.18, green: 0.73, blue: 0.57)

private var ncBackground: some ShapeStyle {
    LinearGradient(
        colors: [ncNavy, ncNavy2],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )
}

// MARK: - Helpers

private func colorFromHex(_ hex: String) -> Color {
    var h = hex.trimmingCharacters(in: .whitespacesAndNewlines)
    h = h.replacingOccurrences(of: "#", with: "")
    var rgb: UInt64 = 0
    Scanner(string: h).scanHexInt64(&rgb)
    return Color(
        red:   Double((rgb & 0xFF0000) >> 16) / 255,
        green: Double((rgb & 0x00FF00) >> 8)  / 255,
        blue:  Double(rgb & 0x0000FF)          / 255
    )
}

private func systemImage(for icon: String) -> String {
    switch icon {
    case "star":      return "star"
    case "flag":      return "flag"
    case "clock":     return "clock"
    case "archive":   return "archivebox"
    case "inbox":     return "tray"
    case "tag":       return "tag"
    case "bookmark":  return "bookmark"
    case "lightning": return "bolt"
    case "filter":    return "line.3.horizontal.decrease"
    default:          return "folder"
    }
}

// MARK: - Row view

private struct ItemRowView: View {
    let item: WidgetDisplayItem
    let showPreview: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 6) {
            stateDot
            VStack(alignment: .leading, spacing: 1) {
                Text(item.title)
                    .font(.caption)
                    .fontWeight(.medium)
                    .lineLimit(showPreview ? 1 : 2)
                    .foregroundStyle(.white)
                // Always render the second line to keep row height consistent.
                // When showPreview=false, an invisible placeholder holds the space.
                Text(showPreview ? (item.preview ?? "") : " ")
                    .font(.caption2)
                    .lineLimit(1)
                    .foregroundStyle(.white.opacity(showPreview && item.preview?.isEmpty == false ? 0.6 : 0))
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white.opacity(0.10), in: RoundedRectangle(cornerRadius: 5))
    }

    @ViewBuilder
    private var stateDot: some View {
        if case .task(let hexColor, _) = item.kind {
            Circle()
                .fill(hexColor.map { colorFromHex($0) } ?? Color.white.opacity(0.4))
                .frame(width: 7, height: 7)
                .padding(.top, 3)
        } else {
            Spacer().frame(width: 7)
        }
    }
}

// MARK: - Home widget (system sizes)

private struct SmartFolderHomeView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SmartFolderEntry

    private var showPreview: Bool {
        family == .systemMedium || family == .systemLarge || family == .systemExtraLarge
    }

    private var outerPadding: CGFloat { family == .systemSmall ? 2 : 4 }
    private var itemSpacing: CGFloat  { 3 }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Header (shown only when showTitle is enabled)
            if entry.configuration.showTitle {
                if !entry.smartFolderId.isEmpty {
                    Link(destination: smartFolderDeepLinkURL()) {
                        titleHeader
                    }
                } else {
                    titleHeader
                }

                Divider().overlay(ncTeal.opacity(0.4))
            }

            if entry.items.isEmpty {
                Spacer()
                Text("No items")
                    .font(.caption)
                    .foregroundStyle(.white.opacity(0.4))
                    .frame(maxWidth: .infinity, alignment: .center)
                Spacer()
            } else if family == .systemSmall {
                // Distribute items evenly across remaining height for small widget
                Spacer(minLength: 3)
                ForEach(Array(entry.items.enumerated()), id: \.element.id) { idx, item in
                    Link(destination: deepLinkURL(for: item)) {
                        ItemRowView(item: item, showPreview: false)
                    }
                    if idx < entry.items.count - 1 {
                        Spacer(minLength: 3)
                    }
                }
                Spacer(minLength: 3)
            } else {
                VStack(alignment: .leading, spacing: itemSpacing) {
                    ForEach(entry.items) { item in
                        Link(destination: deepLinkURL(for: item)) {
                            ItemRowView(item: item, showPreview: showPreview)
                        }
                    }
                }
                .padding(.top, itemSpacing)
                Spacer(minLength: 0)
            }
        }
        .padding(outerPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        // Boat logo watermark — actual SVG from website assets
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
        }
        .containerBackground(ncBackground, for: .widget)
    }

    @ViewBuilder private var titleHeader: some View {
        HStack(spacing: 4) {
            Image(systemName: systemImage(for: entry.folderIcon))
                .font(.caption2)
                .foregroundStyle(ncTeal)
            Text(entry.folderName)
                .font(.caption2)
                .fontWeight(.semibold)
                .foregroundStyle(.white)
                .lineLimit(1)
        }
        .padding(.bottom, 2)
    }

    private func deepLinkURL(for item: WidgetDisplayItem) -> URL {
        switch item.kind {
        case .task: return URL(string: "notecove://task/\(item.id)")!
        case .note: return URL(string: "notecove://note/\(item.id)")!
        }
    }

    private func smartFolderDeepLinkURL() -> URL {
        URL(string: "notecove://smart-folder/\(entry.smartFolderId)")!
    }
}

// MARK: - Lock screen: rectangular

private struct SmartFolderRectangularView: View {
    let entry: SmartFolderEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Label(entry.folderName, systemImage: systemImage(for: entry.folderIcon))
                .font(.caption2)
                .fontWeight(.semibold)
                .lineLimit(1)
            ForEach(entry.items.prefix(2)) { item in
                Text(item.title)
                    .font(.caption2)
                    .lineLimit(1)
                    .foregroundStyle(.secondary)
            }
            if entry.items.isEmpty {
                Text("No items")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
    }
}

// MARK: - Lock screen: circular

private struct SmartFolderCircularView: View {
    let entry: SmartFolderEntry

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 2) {
                Image(systemName: systemImage(for: entry.folderIcon))
                    .font(.title3)
                Text("\(entry.items.count)")
                    .font(.caption2)
                    .fontWeight(.semibold)
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
    }
}

// MARK: - Lock screen: inline

private struct SmartFolderInlineView: View {
    let entry: SmartFolderEntry

    var body: some View {
        Label(
            "\(entry.folderName): \(entry.items.count)",
            systemImage: systemImage(for: entry.folderIcon)
        )
        .containerBackground(.fill.tertiary, for: .widget)
    }
}

// MARK: - Main entry point

struct SmartFolderWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: SmartFolderEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            SmartFolderCircularView(entry: entry)
        case .accessoryRectangular:
            SmartFolderRectangularView(entry: entry)
        case .accessoryInline:
            SmartFolderInlineView(entry: entry)
        default:
            SmartFolderHomeView(entry: entry)
        }
    }
}

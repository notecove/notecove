import SwiftUI

/// Simplified tags section optimized for embedding in sidebar List
struct TagsListSection: View {
    let notes: [Note]
    @Binding var tagFilters: [String: TagFilterState]
    @State private var isExpanded = true
    @State private var searchText = ""

    var body: some View {
        Section {
            if isExpanded {
                if tagCounts.isEmpty {
                    Text("No tags")
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                        .padding(.vertical, 8)
                } else {
                    VStack(spacing: 8) {
                        // Search field
                        HStack {
                            Image(systemName: "magnifyingglass")
                                .foregroundStyle(.secondary)
                                .font(.caption)
                                .accessibilityHidden(true)

                            TextField("Search tags", text: $searchText)
                                .textFieldStyle(.plain)
                                .font(.subheadline)
                                .accessibilityLabel("Search tags")

                            if !searchText.isEmpty {
                                Button(action: { searchText = "" }) {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(.secondary)
                                        .font(.caption)
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Clear search")
                                .accessibilityHint("Clears the tag search field")
                            }
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                        .background(Color(uiColor: .systemBackground))
                        .clipShape(RoundedRectangle(cornerRadius: 8))

                        // Tags as pills
                        TagPillsView(
                            tags: filteredTags,
                            tagFilters: $tagFilters,
                            onToggle: toggleTagFilter
                        )

                        // Clear filters button
                        if activeFilterCount > 0 {
                            Button(action: clearAllFilters) {
                                Label("Clear Filters", systemImage: "xmark.circle")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            .buttonStyle(.plain)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityLabel("Clear Filters")
                            .accessibilityHint("Removes all active tag filters")
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
        } header: {
            Button(action: { isExpanded.toggle() }) {
                HStack {
                    Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                        .font(.caption)
                        .accessibilityHidden(true)

                    Text("Tags")
                        .font(.headline)

                    Spacer()

                    if activeFilterCount > 0 {
                        Text("\(activeFilterCount)")
                            .font(.caption)
                            .foregroundStyle(.white)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(Color.blue)
                            .clipShape(Capsule())
                            .accessibilityHidden(true)
                    }
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(isExpanded ? "Tags, expanded" : "Tags, collapsed")
            .accessibilityHint("Tap to " + (isExpanded ? "collapse" : "expand") + " the tags section")
            .accessibilityValue(activeFilterCount > 0 ? "\(activeFilterCount) active filter" + (activeFilterCount == 1 ? "" : "s") : "")
        }
    }

    private func toggleTagFilter(_ tag: String) {
        var state = tagFilters[tag] ?? .none
        state.cycle()

        if state == .none {
            tagFilters.removeValue(forKey: tag)
        } else {
            tagFilters[tag] = state
        }
    }

    private func clearAllFilters() {
        tagFilters.removeAll()
    }

    private var tagCounts: [String: Int] {
        TagCounter.countTags(from: notes)
    }

    private var sortedTags: [(tag: String, count: Int)] {
        TagCounter.countTagsSorted(from: notes)
    }

    private var filteredTags: [(tag: String, count: Int)] {
        if searchText.isEmpty {
            return sortedTags
        }
        let lowercasedSearch = searchText.lowercased()
        return sortedTags.filter { $0.tag.lowercased().contains(lowercasedSearch) }
    }

    private var activeFilterCount: Int {
        tagFilters.values.filter { $0 != .none }.count
    }
}

/// View that displays tags as wrapping pills
private struct TagPillsView: View {
    let tags: [(tag: String, count: Int)]
    @Binding var tagFilters: [String: TagFilterState]
    let onToggle: (String) -> Void

    var body: some View {
        FlowLayout(spacing: 6) {
            ForEach(tags, id: \.tag) { item in
                TagPill(
                    tag: item.tag,
                    count: item.count,
                    state: tagFilters[item.tag] ?? .none,
                    onTap: { onToggle(item.tag) }
                )
            }
        }
    }
}

/// A single tag pill with tri-state visualization
private struct TagPill: View {
    let tag: String
    let count: Int
    let state: TagFilterState
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            HStack(spacing: 4) {
                if state != .none {
                    Image(systemName: iconName)
                        .font(.caption2)
                        .foregroundStyle(.white)
                        .accessibilityHidden(true)
                }

                Text("#\(tag)")
                    .font(.caption)
                    .foregroundStyle(state == .none ? Color.primary : Color.white)

                Text("(\(count))")
                    .font(.caption2)
                    .foregroundStyle(state == .none ? Color.secondary : Color.white.opacity(0.7))
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(backgroundColor)
            .clipShape(Capsule())
            .overlay(
                Capsule()
                    .strokeBorder(state == .none ? Color.secondary.opacity(0.3) : Color.clear, lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel("#\(tag), \(count) note" + (count == 1 ? "" : "s"))
        .accessibilityValue(state == .none ? "Not filtered" : state == .include ? "Included" : "Excluded")
        .accessibilityHint("Tap to cycle filter: not filtered, include, exclude")
    }

    private var iconName: String {
        switch state {
        case .none:
            return ""
        case .include:
            return "checkmark.circle.fill"
        case .exclude:
            return "xmark.circle.fill"
        }
    }

    private var backgroundColor: Color {
        switch state {
        case .none:
            return Color(uiColor: .systemBackground)
        case .include:
            return .blue
        case .exclude:
            return .red
        }
    }
}

/// A layout that flows items horizontally and wraps to new lines
private struct FlowLayout: Layout {
    var spacing: CGFloat = 8

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let result = FlowResult(
            in: proposal.replacingUnspecifiedDimensions().width,
            subviews: subviews,
            spacing: spacing
        )
        return result.size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let result = FlowResult(
            in: bounds.width,
            subviews: subviews,
            spacing: spacing
        )
        for (index, subview) in subviews.enumerated() {
            subview.place(at: CGPoint(x: bounds.minX + result.frames[index].minX,
                                     y: bounds.minY + result.frames[index].minY),
                         proposal: ProposedViewSize(result.frames[index].size))
        }
    }

    struct FlowResult {
        var frames: [CGRect] = []
        var size: CGSize = .zero

        init(in maxWidth: CGFloat, subviews: Subviews, spacing: CGFloat) {
            var x: CGFloat = 0
            var y: CGFloat = 0
            var lineHeight: CGFloat = 0

            for subview in subviews {
                let size = subview.sizeThatFits(.unspecified)

                if x + size.width > maxWidth && x > 0 {
                    // Move to next line
                    x = 0
                    y += lineHeight + spacing
                    lineHeight = 0
                }

                frames.append(CGRect(x: x, y: y, width: size.width, height: size.height))
                lineHeight = max(lineHeight, size.height)
                x += size.width + spacing
            }

            self.size = CGSize(width: maxWidth, height: y + lineHeight)
        }
    }
}


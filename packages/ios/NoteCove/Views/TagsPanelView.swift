import SwiftUI

/// Filter state for a tag
enum TagFilterState {
    case none      // No filter
    case include   // Must have this tag
    case exclude   // Must NOT have this tag

    /// Cycle to next state: none → include → exclude → none
    mutating func cycle() {
        switch self {
        case .none:
            self = .include
        case .include:
            self = .exclude
        case .exclude:
            self = .none
        }
    }
}

/// Tags panel view for filtering notes by tags
struct TagsPanelView: View {
    let notes: [Note]
    @Binding var tagFilters: [String: TagFilterState]

    @State private var isExpanded = true

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Header
            Button(action: { isExpanded.toggle() }) {
                HStack {
                    Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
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
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(isExpanded ? "Tags, expanded" : "Tags, collapsed")
            .accessibilityHint("Tap to " + (isExpanded ? "collapse" : "expand") + " the tags panel")
            .accessibilityValue(accessibilityFilterCountValue)

            if isExpanded {
                if tagCounts.isEmpty {
                    // Empty state
                    Text("No tags")
                        .font(.caption)
                        .foregroundStyle(.ncTertiary)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 8)
                } else {
                    // Tag list
                    ScrollView {
                        VStack(alignment: .leading, spacing: 4) {
                            ForEach(sortedTags, id: \.tag) { item in
                                tagRow(tag: item.tag, count: item.count)
                            }

                            // Clear filters button (only show if there are active filters)
                            if activeFilterCount > 0 {
                                Button(action: clearAllFilters) {
                                    Label("Clear Filters", systemImage: "xmark.circle")
                                        .font(.caption)
                                        .foregroundStyle(.ncSecondary)
                                }
                                .buttonStyle(.plain)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 4)
                                .accessibilityLabel("Clear Filters")
                                .accessibilityHint("Removes all active tag filters")
                            }
                        }
                        .padding(.vertical, 8)
                    }
                    .frame(maxHeight: 300)  // Limit height, make scrollable
                }
            }
        }
        .background(Color(uiColor: .secondarySystemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    @ViewBuilder
    private func tagRow(tag: String, count: Int) -> some View {
        let state = tagFilters[tag] ?? .none

        Button(action: { toggleTagFilter(tag) }) {
            HStack(spacing: 8) {
                // Tag name with count
                HStack(spacing: 4) {
                    Text("#\(tag)")
                        .font(.subheadline)
                        .foregroundStyle(state == .none ? Color.primary : Color.white)

                    Text("(\(count))")
                        .font(.caption)
                        .foregroundStyle(state == .none ? Color.secondary : Color.white.opacity(0.8))
                        .accessibilityHidden(true)
                }

                Spacer()

                // Filter state indicator
                if state != .none {
                    Image(systemName: filterIcon(for: state))
                        .font(.caption)
                        .foregroundStyle(.white)
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(filterBackground(for: state))
            .clipShape(RoundedRectangle(cornerRadius: 6))
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 8)
        .accessibilityLabel("#\(tag), \(count) note" + (count == 1 ? "" : "s"))
        .accessibilityValue(state == .none ? "Not filtered" : state == .include ? "Included" : "Excluded")
        .accessibilityHint("Tap to cycle filter: not filtered, include, exclude")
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

    private func filterIcon(for state: TagFilterState) -> String {
        switch state {
        case .none:
            return ""
        case .include:
            return "checkmark.circle.fill"
        case .exclude:
            return "xmark.circle.fill"
        }
    }

    private func filterColor(for state: TagFilterState) -> Color {
        switch state {
        case .none:
            return .secondary
        case .include:
            return .blue
        case .exclude:
            return .red
        }
    }

    private func filterBackground(for state: TagFilterState) -> Color {
        switch state {
        case .none:
            return .clear
        case .include:
            return .blue  // Solid blue background
        case .exclude:
            return .red  // Solid red background
        }
    }

    /// Count tags from all notes
    private var tagCounts: [String: Int] {
        TagCounter.countTags(from: notes)
    }

    /// Sorted tags by count descending, then alphabetically
    private var sortedTags: [(tag: String, count: Int)] {
        TagCounter.countTagsSorted(from: notes)
    }

    /// Number of active filters (include or exclude)
    private var activeFilterCount: Int {
        tagFilters.values.filter { $0 != .none }.count
    }

    private var accessibilityFilterCountValue: String {
        guard activeFilterCount > 0 else { return "" }
        let suffix = activeFilterCount == 1 ? "" : "s"
        return "\(activeFilterCount) active filter\(suffix)"
    }
}

#Preview {
    TagsPanelView(
        notes: [
            Note(
                id: "1",
                sdId: "sd1",
                title: "Note 1",
                preview: "",
                folderId: nil,
                createdAt: Date(),
                modifiedAt: Date(),
                isPinned: false,
                tags: ["work", "urgent"]
            ),
            Note(
                id: "2",
                sdId: "sd1",
                title: "Note 2",
                preview: "",
                folderId: nil,
                createdAt: Date(),
                modifiedAt: Date(),
                isPinned: false,
                tags: ["work"]
            ),
            Note(
                id: "3",
                sdId: "sd1",
                title: "Note 3",
                preview: "",
                folderId: nil,
                createdAt: Date(),
                modifiedAt: Date(),
                isPinned: false,
                tags: ["personal"]
            )
        ],
        tagFilters: .constant([:])
    )
    .padding()
}

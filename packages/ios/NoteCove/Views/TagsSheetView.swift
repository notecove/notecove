import SwiftUI

/// Standalone tags filtering sheet
struct TagsSheetView: View {
    let notes: [Note]
    @Binding var tagFilters: [String: TagFilterState]
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if tagCounts.isEmpty {
                    ContentUnavailableView(
                        "No Tags",
                        systemImage: "tag",
                        description: Text("Add tags to your notes using #tag syntax")
                    )
                } else {
                    ForEach(sortedTags, id: \.tag) { item in
                        tagRow(tag: item.tag, count: item.count)
                    }
                }
            }
            .navigationTitle("Filter by Tags")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") {
                        dismiss()
                    }
                    .accessibilityLabel("Done")
                    .accessibilityHint("Closes the tag filter sheet")
                }

                if activeFilterCount > 0 {
                    ToolbarItem(placement: .primaryAction) {
                        Button("Clear All") {
                            clearAllFilters()
                        }
                        .accessibilityLabel("Clear All")
                        .accessibilityHint("Removes all active tag filters")
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func tagRow(tag: String, count: Int) -> some View {
        Button(action: { toggleTagFilter(tag) }) {
            HStack {
                HStack(spacing: 4) {
                    Text("#\(tag)")
                        .font(.body)
                        .foregroundStyle(.primary)

                    Text("(\(count))")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                        .accessibilityHidden(true)
                }

                Spacer()

                if let state = tagFilters[tag], state != .none {
                    Label(filterLabel(for: state), systemImage: filterIcon(for: state))
                        .font(.caption)
                        .foregroundStyle(filterColor(for: state))
                        .labelStyle(.iconOnly)
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .listRowBackground(filterBackground(for: tagFilters[tag] ?? .none))
        .accessibilityLabel("#\(tag), \(count) note" + (count == 1 ? "" : "s"))
        .accessibilityValue(tagFilters[tag].map { filterLabel(for: $0) } ?? "Not filtered")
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

    private func filterLabel(for state: TagFilterState) -> String {
        switch state {
        case .none:
            return ""
        case .include:
            return "Include"
        case .exclude:
            return "Exclude"
        }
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
            return .blue.opacity(0.1)
        case .exclude:
            return .red.opacity(0.1)
        }
    }

    private var tagCounts: [String: Int] {
        TagCounter.countTags(from: notes)
    }

    private var sortedTags: [(tag: String, count: Int)] {
        TagCounter.countTagsSorted(from: notes)
    }

    private var activeFilterCount: Int {
        tagFilters.values.filter { $0 != .none }.count
    }
}

#Preview {
    TagsSheetView(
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
                tags: ["work", "project"]
            )
        ],
        tagFilters: .constant([:])
    )
}

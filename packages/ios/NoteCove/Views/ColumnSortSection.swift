import SwiftUI

/// Form section for choosing how a board column orders its cards (GH #54).
/// Up to two sort keys, each with a direction worded for the key. No keys means manual order.
struct ColumnSortSection: View {
    /// The column's sort JSON; nil when the column is not sorted
    @Binding var sortJson: String?

    @State private var criteria: [KanbanSortCriterion] = []

    var body: some View {
        Section {
            ForEach(criteria.indices, id: \.self) { index in
                criterionRows(index)
            }
            if criteria.isEmpty {
                keyPicker(index: 0)
            } else if criteria.count < KanbanColumnSort.maxCriteria {
                keyPicker(index: criteria.count)
            }
        } header: {
            Text("Sort")
        } footer: {
            Text(footerText)
        }
        .onAppear { criteria = KanbanColumnSort.parse(json: sortJson)?.criteria ?? [] }
    }

    private var hasIncompleteTagKey: Bool {
        criteria.contains { $0.key == .tag && KanbanSorter.normalizePrefix($0.tagPrefix ?? "").isEmpty }
    }

    private var footerText: String {
        if criteria.isEmpty { return "Cards in this column are ordered by hand." }
        var text = "Cards are ordered by these keys. Manual ordering is off for this column; tasks without a value go last."
        if hasIncompleteTagKey {
            text += " A tag key needs a prefix; until you enter one it is ignored and not saved."
        }
        return text
    }

    // MARK: - Rows

    /// Picks the key for row `index`, or "None" to remove it (and any rows after it)
    private func keyPicker(index: Int) -> some View {
        let taken = Set(criteria.indices.filter { $0 != index }.map { criteria[$0].key })
        let title = index == 0 ? "Sort by" : "Then by"
        return Picker(title, selection: Binding<KanbanSortKey?>(
            get: { criteria.indices.contains(index) ? criteria[index].key : nil },
            set: { setKey($0, at: index) }
        )) {
            Text(index == 0 ? "No sort" : "None").tag(KanbanSortKey?.none)
            ForEach(allKeys.filter { !taken.contains($0) }, id: \.self) { key in
                Text(key.label).tag(KanbanSortKey?.some(key))
            }
        }
        .accessibilityIdentifier("column-sort-key-\(index)")
    }

    /// Bindings below can be read once more after a key is removed and `criteria` has shrunk, so
    /// every access is bounds-checked instead of indexing directly.
    private func update(_ index: Int, _ change: (inout KanbanSortCriterion) -> Void) {
        guard criteria.indices.contains(index) else { return }
        change(&criteria[index])
        commit()
    }

    @ViewBuilder
    private func criterionRows(_ index: Int) -> some View {
        let criterion = criteria.indices.contains(index) ? criteria[index] : nil
        if let criterion {
            keyPicker(index: index)

            Picker("Direction", selection: Binding(
                get: { criteria.indices.contains(index) ? criteria[index].direction : criterion.direction },
                set: { value in update(index) { $0.direction = value } }
            )) {
                Text(criterion.key.directionLabel(.asc)).tag(KanbanSortDirection.asc)
                Text(criterion.key.directionLabel(.desc)).tag(KanbanSortDirection.desc)
            }
            .accessibilityIdentifier("column-sort-direction-\(index)")

            if criterion.key == .tag {
                tagRows(index, criterion)
            }
        }
    }

    @ViewBuilder
    private func tagRows(_ index: Int, _ criterion: KanbanSortCriterion) -> some View {
        TextField("Tag prefix, e.g. #pr-", text: Binding(
            get: { criteria.indices.contains(index) ? (criteria[index].tagPrefix ?? "") : "" },
            set: { value in update(index) { $0.tagPrefix = value } }
        ))
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .accessibilityLabel("Tag prefix")
        .accessibilityIdentifier("column-sort-tag-prefix-\(index)")

        Picker("Compare as", selection: Binding(
            get: { criteria.indices.contains(index) ? criteria[index].tagMode : criterion.tagMode },
            set: { value in update(index) { $0.tagMode = value } }
        )) {
            Text("Number").tag(KanbanTagSortMode.numeric)
            Text("Natural").tag(KanbanTagSortMode.natural)
            Text("Text").tag(KanbanTagSortMode.lexical)
        }
    }

    // MARK: - State

    private var allKeys: [KanbanSortKey] { [.priority, .created, .modified, .type, .state, .tag] }

    private func setKey(_ key: KanbanSortKey?, at index: Int) {
        guard let key else {
            // Removing a key drops it and everything after it
            criteria = Array(criteria.prefix(index))
            commit()
            return
        }
        if criteria.indices.contains(index) {
            criteria[index].key = key
            if key != .tag { criteria[index].tagPrefix = nil }
        } else {
            criteria.append(KanbanSortCriterion(key: key, direction: .asc))
        }
        commit()
    }

    /// Write the edited criteria back. A tag key without a prefix has no value to sort by, so it
    /// is not stored until a prefix is typed.
    private func commit() {
        let usable = criteria.filter { $0.key != .tag || !KanbanSorter.normalizePrefix($0.tagPrefix ?? "").isEmpty }
        sortJson = usable.isEmpty ? nil : KanbanColumnSort(criteria: usable).serialized()
    }
}

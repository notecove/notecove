import SwiftUI

/// Editor for a single Kanban board column
struct ColumnEditorView: View {
    @Binding var column: EditableColumnItem
    let boardType: String
    let project: Project
    let availableColors: [String]

    // Local filter state (parsed from column.filter JSON)
    @State private var selectedStateIds: Set<String> = []
    @State private var selectedTypeIds: Set<String> = []
    @State private var selectedPriorities: Set<TaskPriority> = []
    @State private var selectedBlockerFilter: Set<String> = []
    @State private var isTerminalFilter: Bool?

    var body: some View {
        Form {
            // Column name
            Section("Column Name") {
                TextField("Column Name", text: $column.name)
                    .accessibilityLabel("Column name")
            }

            // Color
            Section("Color") {
                LazyVGrid(columns: Array(repeating: GridItem(.fixed(40)), count: 5), spacing: 12) {
                    ForEach(availableColors, id: \.self) { hex in
                        Circle()
                            .fill(colorFromHex(hex))
                            .frame(width: 32, height: 32)
                            .overlay(
                                Circle()
                                    .strokeBorder(Color.primary, lineWidth: column.color == hex ? 2 : 0)
                            )
                            .onTapGesture {
                                column.color = hex
                            }
                            .accessibilityLabel("Color: \(hex)")
                            .accessibilityHint(column.color == hex ? "Currently selected" : "Tap to select this color")
                            .accessibilityAddTraits(column.color == hex ? .isSelected : [])
                    }
                }
                .padding(.vertical, 4)
            }

            if boardType == "state-based" {
                stateBasedSection
            } else {
                customFilterSection
            }
        }
        .navigationTitle("Edit Column")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { loadFilter() }
        .onChange(of: selectedStateIds) { _ in serializeFilter() }
        .onChange(of: selectedTypeIds) { _ in serializeFilter() }
        .onChange(of: selectedPriorities) { _ in serializeFilter() }
        .onChange(of: selectedBlockerFilter) { _ in serializeFilter() }
        .onChange(of: isTerminalFilter) { _ in serializeFilter() }
    }

    // MARK: - State-Based Column

    private var stateBasedSection: some View {
        Section("Linked State") {
            Picker("State", selection: Binding(
                get: { column.stateId ?? "" },
                set: { column.stateId = $0.isEmpty ? nil : $0 }
            )) {
                Text("None").tag("")
                ForEach(project.states.sorted(by: { $0.sortOrder < $1.sortOrder })) { state in
                    HStack {
                        Circle()
                            .fill(colorFromHex(state.color))
                            .frame(width: 8, height: 8)
                        Text(state.name)
                    }
                    .tag(state.id)
                }
            }
        }
    }

    // MARK: - Custom Filter Section

    private var customFilterSection: some View {
        Group {
            // State filter
            if !project.states.isEmpty {
                Section("State Filter") {
                    ForEach(project.states.sorted(by: { $0.sortOrder < $1.sortOrder })) { state in
                        Toggle(isOn: Binding(
                            get: { selectedStateIds.contains(state.id) },
                            set: { isOn in
                                if isOn { selectedStateIds.insert(state.id) } else { selectedStateIds.remove(state.id) }
                            }
                        )) {
                            HStack(spacing: 6) {
                                Circle()
                                    .fill(colorFromHex(state.color))
                                    .frame(width: 8, height: 8)
                                Text(state.name)
                            }
                        }
                    }
                }
            }

            // Type filter
            if !project.types.isEmpty {
                Section("Type Filter") {
                    ForEach(project.types) { type in
                        Toggle(isOn: Binding(
                            get: { selectedTypeIds.contains(type.id) },
                            set: { isOn in
                                if isOn { selectedTypeIds.insert(type.id) } else { selectedTypeIds.remove(type.id) }
                            }
                        )) {
                            HStack(spacing: 4) {
                                if let icon = type.icon {
                                    Text(icon).font(.caption)
                                }
                                Text(type.name)
                            }
                        }
                    }
                }
            }

            // Priority filter
            Section("Priority Filter") {
                ForEach(TaskPriority.allCases, id: \.self) { priority in
                    Toggle(isOn: Binding(
                        get: { selectedPriorities.contains(priority) },
                        set: { isOn in
                            if isOn { selectedPriorities.insert(priority) } else { selectedPriorities.remove(priority) }
                        }
                    )) {
                        Text(priority.displayName)
                    }
                }
            }

            // Blocker Status filter
            Section("Blocker Status") {
                Toggle("No blockers", isOn: Binding(
                    get: { selectedBlockerFilter.contains("none") },
                    set: { isOn in
                        if isOn { selectedBlockerFilter.insert("none") } else { selectedBlockerFilter.remove("none") }
                    }
                ))
                Toggle("All blockers completed", isOn: Binding(
                    get: { selectedBlockerFilter.contains("all-completed") },
                    set: { isOn in
                        if isOn { selectedBlockerFilter.insert("all-completed") } else { selectedBlockerFilter.remove("all-completed") }
                    }
                ))
                Toggle("Has uncompleted blockers", isOn: Binding(
                    get: { selectedBlockerFilter.contains("has-uncompleted") },
                    set: { isOn in
                        if isOn { selectedBlockerFilter.insert("has-uncompleted") } else { selectedBlockerFilter.remove("has-uncompleted") }
                    }
                ))
            }

            // Completion State filter
            Section("Completion State") {
                Picker("Terminal State", selection: Binding(
                    get: { isTerminalFilter.map { $0 ? 1 : 0 } ?? -1 },
                    set: { val in isTerminalFilter = val == -1 ? nil : val == 1 }
                )) {
                    Text("Any").tag(-1)
                    Text("Terminal").tag(1)
                    Text("Non-Terminal").tag(0)
                }
            }
        }
    }

    // MARK: - Filter Serialization

    private func loadFilter() {
        guard let filterJson = column.filter,
              let filter = KanbanFilterMatcher.parseFilter(json: filterJson) else {
            return
        }

        if let ids = filter.stateIds { selectedStateIds = Set(ids) }
        if let ids = filter.typeIds { selectedTypeIds = Set(ids) }
        if let priorities = filter.priorities { selectedPriorities = Set(priorities) }
        if let blockerFilter = filter.blockerFilter { selectedBlockerFilter = Set(blockerFilter) }
        isTerminalFilter = filter.isTerminal
    }

    private func serializeFilter() {
        var dict: [String: Any] = [:]

        if !selectedStateIds.isEmpty {
            dict["stateIds"] = Array(selectedStateIds)
        }
        if !selectedTypeIds.isEmpty {
            dict["typeIds"] = Array(selectedTypeIds)
        }
        if !selectedPriorities.isEmpty {
            dict["priorities"] = selectedPriorities.map(\.rawValue).sorted()
        }
        if !selectedBlockerFilter.isEmpty {
            dict["blockerFilter"] = Array(selectedBlockerFilter).sorted()
        }
        if let isTerminal = isTerminalFilter {
            dict["isTerminal"] = isTerminal
        }

        if dict.isEmpty {
            column.filter = nil
        } else if let data = try? JSONSerialization.data(withJSONObject: dict),
                  let json = String(data: data, encoding: .utf8) {
            column.filter = json
        }
    }

    // MARK: - Helpers

    private func colorFromHex(_ hex: String) -> Color {
        var hexSanitized = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        hexSanitized = hexSanitized.replacingOccurrences(of: "#", with: "")
        var rgb: UInt64 = 0
        Scanner(string: hexSanitized).scanHexInt64(&rgb)
        let r = Double((rgb & 0xFF0000) >> 16) / 255.0
        let g = Double((rgb & 0x00FF00) >> 8) / 255.0
        let b = Double(rgb & 0x0000FF) / 255.0
        return Color(red: r, green: g, blue: b)
    }
}

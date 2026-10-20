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
    @State private var includedTagNames: Set<String> = []
    @State private var excludedTagNames: Set<String> = []
    @State private var availableTags: [TagRecord] = []
    @State private var selectedDepths: Set<String> = []
    @State private var subtreeTaskId: String?
    @State private var subtreeTask: NCTask?
    @State private var showingSubtreePicker = false
    @State private var createdAfterDate: Date?
    @State private var createdBeforeDate: Date?
    @State private var modifiedAfterDate: Date?
    @State private var modifiedBeforeDate: Date?
    @State private var showingDatePicker = false
    @State private var datePickerField: DateFilterField?

    private static let depthOptions: [(value: String, label: String)] = [
        ("root", "Top-level (no parent)"),
        ("has-parent", "Has parent"),
        ("leaf", "Leaf (no children)"),
        ("parent", "Has children"),
        ("has-grandchildren", "Has grandchildren"),
        ("has-great-grandchildren", "Has great-grandchildren"),
    ]

    private static let dateFilterFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        return formatter
    }()

    /// A date-range boundary editable in the Date Range section. `inclusiveEnd` fields
    /// (the "to" fields) store an exclusive upper bound one day past the picked date.
    private enum DateFilterField: String, CaseIterable {
        case createdAfter, createdBefore, modifiedAfter, modifiedBefore

        var label: String {
            switch self {
            case .createdAfter: return "Created from"
            case .createdBefore: return "Created to"
            case .modifiedAfter: return "Modified from"
            case .modifiedBefore: return "Modified to"
            }
        }

        var inclusiveEnd: Bool {
            self == .createdBefore || self == .modifiedBefore
        }
    }

    /// True if this column's filter has criteria iOS can't edit (set on desktop). Editing is
    /// blocked so saving can't silently drop them.
    private var hasDesktopOnlyCriteria: Bool {
        boardType != "state-based" && KanbanFilterMatcher.hasDesktopOnlyCriteria(json: column.filter)
    }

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

            ColumnSortSection(sortJson: $column.sort)

            if boardType == "state-based" {
                stateBasedSection
            } else if hasDesktopOnlyCriteria {
                desktopOnlySection
            } else {
                customFilterSection
            }
        }
        .navigationTitle("Edit Column")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            if !hasDesktopOnlyCriteria { loadFilter() }
            loadAvailableTags()
        }
        .onChange(of: selectedStateIds) { _ in serializeFilter() }
        .onChange(of: selectedTypeIds) { _ in serializeFilter() }
        .onChange(of: selectedPriorities) { _ in serializeFilter() }
        .onChange(of: selectedBlockerFilter) { _ in serializeFilter() }
        .onChange(of: isTerminalFilter) { _ in serializeFilter() }
        .onChange(of: includedTagNames) { _ in serializeFilter() }
        .onChange(of: excludedTagNames) { _ in serializeFilter() }
        .onChange(of: selectedDepths) { _ in serializeFilter() }
        .onChange(of: subtreeTaskId) { _ in serializeFilter() }
        .onChange(of: createdAfterDate) { _ in serializeFilter() }
        .onChange(of: createdBeforeDate) { _ in serializeFilter() }
        .onChange(of: modifiedAfterDate) { _ in serializeFilter() }
        .onChange(of: modifiedBeforeDate) { _ in serializeFilter() }
        .sheet(isPresented: $showingSubtreePicker) {
            TaskPickerView(
                mode: .generic,
                currentProjectId: project.id,
                onSelect: { task in
                    subtreeTaskId = task.id
                    subtreeTask = task
                    showingSubtreePicker = false
                },
                onCancel: {
                    showingSubtreePicker = false
                }
            )
        }
        .sheet(isPresented: $showingDatePicker) {
            DatePickerSheet(initialDate: datePickerField.flatMap { dateBinding(for: $0).wrappedValue }) { selectedDate in
                if let field = datePickerField {
                    dateBinding(for: field).wrappedValue = selectedDate
                }
                datePickerField = nil
            }
        }
    }

    /// Binding to the @State Date for a given date-range field, for shared use by the sheet
    /// and the Date Range section's rows.
    private func dateBinding(for field: DateFilterField) -> Binding<Date?> {
        switch field {
        case .createdAfter: return $createdAfterDate
        case .createdBefore: return $createdBeforeDate
        case .modifiedAfter: return $modifiedAfterDate
        case .modifiedBefore: return $modifiedBeforeDate
        }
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

    // MARK: - Desktop-only filter

    private var desktopOnlySection: some View {
        Section("Column Filter") {
            Text("This column's filter uses criteria that can only be edited on desktop. It still applies on this device.")
                .font(.callout)
                .accessibilityLabel("This column's filter must be edited on desktop. It still applies on this device.")
            if let json = column.filter,
               let filter = KanbanFilterMatcher.parseFilter(json: json) {
                Text("Editable here: \(editableSummary(filter))")
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
            }
        }
    }

    private func editableSummary(_ filter: KanbanColumnFilter) -> String {
        var parts: [String] = []
        if let ids = filter.stateIds, !ids.isEmpty { parts.append("states") }
        if let ids = filter.typeIds, !ids.isEmpty { parts.append("types") }
        if let p = filter.priorities, !p.isEmpty { parts.append("priority") }
        if let b = filter.blockerFilter, !b.isEmpty { parts.append("blockers") }
        if filter.isTerminal != nil { parts.append("completion state") }
        if let tags = filter.tagIds, !tags.isEmpty { parts.append("included tags") }
        if let excludeTags = filter.excludeTagIds, !excludeTags.isEmpty { parts.append("excluded tags") }
        if let depths = filter.depths, !depths.isEmpty { parts.append("task depth") }
        if let subtree = filter.subtreeTaskId, !subtree.isEmpty { parts.append("subtree root") }
        if filter.createdAfter != nil || filter.createdBefore != nil
            || filter.modifiedAfter != nil || filter.modifiedBefore != nil {
            parts.append("date range")
        }
        return parts.isEmpty ? "nothing" : parts.joined(separator: ", ")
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

            // Tag filter
            Section("Tags") {
                if availableTags.isEmpty {
                    Text("No tags in this space yet")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                        .accessibilityLabel("No tags available for filtering")
                }
                ForEach(availableTags, id: \.id) { (tag: TagRecord) in
                    HStack {
                        Text(tag.name)
                        Spacer()
                        if includedTagNames.contains(tag.name) {
                            Image(systemName: "plus.circle.fill")
                                .foregroundStyle(.green)
                                .accessibilityHidden(true)
                        } else if excludedTagNames.contains(tag.name) {
                            Image(systemName: "minus.circle.fill")
                                .foregroundStyle(.red)
                                .accessibilityHidden(true)
                        } else {
                            Image(systemName: "circle")
                                .foregroundStyle(.ncSecondary)
                                .accessibilityHidden(true)
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture {
                        cycleTagState(tagName: tag.name)
                    }
                    .accessibilityLabel(tag.name)
                    .accessibilityValue(includedTagNames.contains(tag.name) ? "Include" : excludedTagNames.contains(tag.name) ? "Exclude" : "Not filtered")
                    .accessibilityHint("Tap to cycle: not filtered, include, exclude")
                }
                if !includedTagNames.isEmpty || !excludedTagNames.isEmpty {
                    Text("Tap to cycle: neutral → include → exclude")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                }
            }

            // Depth filter
            Section("Task Depth") {
                ForEach(Self.depthOptions, id: \.value) { option in
                    Toggle(isOn: Binding(
                        get: { selectedDepths.contains(option.value) },
                        set: { isOn in
                            if isOn { selectedDepths.insert(option.value) } else { selectedDepths.remove(option.value) }
                        }
                    )) {
                        Text(option.label)
                    }
                    .accessibilityIdentifier("depth-filter-\(option.value)")
                }
            }

            // Subtree filter
            Section("Subtree") {
                Button {
                    showingSubtreePicker = true
                } label: {
                    HStack {
                        if let subtreeTask = subtreeTask {
                            Text(subtreeTask.title.isEmpty ? "Untitled Task" : subtreeTask.title)
                                .foregroundStyle(.primary)
                        } else {
                            Text("Select Task")
                        }
                        Spacer()
                    }
                }
                .accessibilityIdentifier("subtree-filter-select")
                .accessibilityLabel(subtreeTask.map { "Subtree root: \($0.title)" } ?? "Select subtree root task")
                if subtreeTaskId != nil {
                    Button("Clear", role: .destructive) {
                        subtreeTaskId = nil
                        subtreeTask = nil
                    }
                    .accessibilityIdentifier("subtree-filter-clear")
                }
            }

            // Date range filter
            Section("Date Range") {
                ForEach(DateFilterField.allCases, id: \.self) { field in
                    HStack {
                        Text(field.label)
                        Spacer()
                        Button {
                            datePickerField = field
                            showingDatePicker = true
                        } label: {
                            Text(dateBinding(for: field).wrappedValue.map { Self.dateFilterFormatter.string(from: $0) } ?? "Any date")
                        }
                        .accessibilityIdentifier("date-filter-\(field.rawValue)")
                        .accessibilityLabel(dateBinding(for: field).wrappedValue.map { "\(field.label): \(Self.dateFilterFormatter.string(from: $0))" } ?? "\(field.label): any date")
                        if dateBinding(for: field).wrappedValue != nil {
                            Button {
                                dateBinding(for: field).wrappedValue = nil
                            } label: {
                                Image(systemName: "xmark.circle.fill")
                            }
                            .accessibilityIdentifier("date-filter-\(field.rawValue)-clear")
                            .accessibilityLabel("Clear \(field.label)")
                        }
                    }
                }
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
        if let tagIds = filter.tagIds { includedTagNames = Set(tagIds) }
        if let excludeTagIds = filter.excludeTagIds { excludedTagNames = Set(excludeTagIds) }
        if let depths = filter.depths { selectedDepths = Set(depths) }
        if let subtreeId = filter.subtreeTaskId, !subtreeId.isEmpty {
            subtreeTaskId = subtreeId
            subtreeTask = (try? DatabaseManager.shared.getTask(id: subtreeId)).flatMap { $0 }.map { NCTask(from: $0) }
        }
        if let ms = filter.createdAfter { createdAfterDate = Self.displayDate(storedMs: ms, inclusiveEnd: false) }
        if let ms = filter.createdBefore { createdBeforeDate = Self.displayDate(storedMs: ms, inclusiveEnd: true) }
        if let ms = filter.modifiedAfter { modifiedAfterDate = Self.displayDate(storedMs: ms, inclusiveEnd: false) }
        if let ms = filter.modifiedBefore { modifiedBeforeDate = Self.displayDate(storedMs: ms, inclusiveEnd: true) }
    }

    /// Port of desktop's `fromDateInputValue`: the local day a date falls on, converted to the
    /// stored boundary (start of that day, or start of the next day for an exclusive "to" bound).
    private static func storedMs(_ date: Date, inclusiveEnd: Bool) -> Int64 {
        let startOfDay = Calendar.current.startOfDay(for: date)
        let boundary = inclusiveEnd ? (Calendar.current.date(byAdding: .day, value: 1, to: startOfDay) ?? startOfDay) : startOfDay
        return Int64((boundary.timeIntervalSince1970 * 1000).rounded())
    }

    /// Port of desktop's `toDateInputValue(inclusiveEnd ? stored - 1 : stored)`: recovers the
    /// local day the user picked from a stored boundary.
    private static func displayDate(storedMs: Int64, inclusiveEnd: Bool) -> Date {
        let adjustedMs = inclusiveEnd ? storedMs - 1 : storedMs
        return Date(timeIntervalSince1970: Double(adjustedMs) / 1000)
    }

    private func loadAvailableTags() {
        availableTags = (try? DatabaseManager.shared.fetchAllTags()) ?? []
    }

    private func cycleTagState(tagName: String) {
        if includedTagNames.contains(tagName) {
            includedTagNames.remove(tagName)
            excludedTagNames.insert(tagName)
        } else if excludedTagNames.contains(tagName) {
            excludedTagNames.remove(tagName)
        } else {
            includedTagNames.insert(tagName)
        }
    }

    private func serializeFilter() {
        // Never rewrite a filter that has criteria we can't represent
        guard !hasDesktopOnlyCriteria else { return }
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
        if !includedTagNames.isEmpty {
            dict["tagIds"] = Array(includedTagNames).sorted()
        }
        if !excludedTagNames.isEmpty {
            dict["excludeTagIds"] = Array(excludedTagNames).sorted()
        }
        if !selectedDepths.isEmpty {
            dict["depths"] = Array(selectedDepths).sorted()
        }
        if let subtreeTaskId = subtreeTaskId, !subtreeTaskId.isEmpty {
            dict["subtreeTaskId"] = subtreeTaskId
        }
        if let date = createdAfterDate {
            dict["createdAfter"] = Self.storedMs(date, inclusiveEnd: false)
        }
        if let date = createdBeforeDate {
            dict["createdBefore"] = Self.storedMs(date, inclusiveEnd: true)
        }
        if let date = modifiedAfterDate {
            dict["modifiedAfter"] = Self.storedMs(date, inclusiveEnd: false)
        }
        if let date = modifiedBeforeDate {
            dict["modifiedBefore"] = Self.storedMs(date, inclusiveEnd: true)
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

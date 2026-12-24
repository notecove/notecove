import SwiftUI

/// Editor view for creating and editing smart folders
struct SmartFolderEditorView: View {
    let sdId: String
    let existingFolder: SmartFolder?
    let onSave: () -> Void
    let onCancel: () -> Void

    @State private var name = ""
    @State private var selectedIcon: SmartFolderIcon = .folder
    @State private var isSaving = false
    @State private var errorMessage: String?

    // Filter state
    @State private var includeNotes = true
    @State private var includeTasks = true
    @State private var combineMode = "and"
    @State private var folderScope = "all"  // "all" or "specific"
    @State private var selectedFolderIds: Set<String> = []
    @State private var includeSubfolders = true
    @State private var includedTagIds: Set<String> = []
    @State private var excludedTagIds: Set<String> = []
    @State private var createdAfter: Date?
    @State private var createdBefore: Date?
    @State private var modifiedAfter: Date?
    @State private var modifiedBefore: Date?
    @State private var filterState = SmartFolderEditorFilterState()

    // Sort state
    @State private var sortField = "modified"
    @State private var sortDirection = "desc"
    @State private var secondarySortField = "none"
    @State private var secondarySortDirection = "asc"

    // Data for pickers
    @State private var availableFolders: [FolderRecord] = []
    @State private var availableTags: [TagRecord] = []
    @State private var availableProjects: [Project] = []

    private var isEditing: Bool { existingFolder != nil }

    private var isValid: Bool {
        !name.trimmingCharacters(in: .whitespaces).isEmpty && (includeNotes || includeTasks)
    }

    var body: some View {
        NavigationStack {
            Form {
                basicInfoSection
                filterSection
                sortSection
            }
            .navigationTitle(isEditing ? "Edit Smart Folder" : "New Smart Folder")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isEditing ? "Save" : "Create") {
                        save()
                    }
                    .disabled(!isValid || isSaving)
                }
            }
            .disabled(isSaving)
            .overlay {
                if isSaving {
                    ProgressView()
                }
            }
            .onAppear {
                loadData()
                if let folder = existingFolder {
                    loadExistingFolder(folder)
                }
            }
        }
    }

    // MARK: - Basic Info Section

    private var basicInfoSection: some View {
        Section(header: Text("Basic Info").foregroundStyle(.ncSecondary)) {
            TextField("Name", text: $name)
                .textInputAutocapitalization(.words)

            VStack(alignment: .leading, spacing: 8) {
                Text("Icon")
                    .font(.subheadline)
                    .foregroundStyle(.ncSecondary)

                LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 12) {
                    ForEach(SmartFolderIcon.allCases, id: \.self) { icon in
                        Button {
                            selectedIcon = icon
                        } label: {
                            Image(systemName: icon.systemImage)
                                .font(.title3)
                                .frame(width: 40, height: 40)
                                .background(
                                    RoundedRectangle(cornerRadius: 8)
                                        .fill(selectedIcon == icon ? Color.accentColor.opacity(0.2) : Color.clear)
                                )
                                .overlay(
                                    RoundedRectangle(cornerRadius: 8)
                                        .strokeBorder(selectedIcon == icon ? Color.accentColor : Color.clear, lineWidth: 2)
                                )
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Icon: \(icon.rawValue)")
                        .accessibilityHint(selectedIcon == icon ? "Currently selected" : "Tap to use this icon")
                        .accessibilityAddTraits(selectedIcon == icon ? .isSelected : [])
                    }
                }
            }

            if let error = errorMessage {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
            }
        }
    }

    // MARK: - Filter Section

    private var filterSection: some View {
        Section(header: Text("Filters").foregroundStyle(.ncSecondary)) {
            // Item types
            VStack(alignment: .leading, spacing: 12) {
                Text("Item Types")
                    .font(.subheadline)
                    .foregroundStyle(.ncSecondary)
                Toggle("Notes", isOn: $includeNotes)
                Toggle("Tasks", isOn: $includeTasks)
            }

            // Folder scope
            Picker("Folder Scope", selection: $folderScope) {
                Text("All folders").tag("all")
                Text("Specific folders").tag("specific")
            }

            if folderScope == "specific" {
                folderPicker
                Toggle("Include subfolders", isOn: $includeSubfolders)
            }

            // Tags (always show; empty state when no tags exist)
            tagPicker

            // Date filters
            dateFilters

            // Combine mode
            Picker("Combine Conditions", selection: $combineMode) {
                Text("All conditions (AND)").tag("and")
                Text("Any condition (OR)").tag("or")
            }

            // Task-specific filters
            if includeTasks {
                taskFilters
            }
        }
    }

    @ViewBuilder
    private var folderPicker: some View {
        DisclosureGroup("Selected Folders (\(selectedFolderIds.count))") {
            folderPickerList
        }
    }

    @ViewBuilder
    private var folderPickerList: some View {
        ForEach(availableFolders, id: \.id) { (folder: FolderRecord) in
            HStack {
                Text(folder.name)
                Spacer()
                if selectedFolderIds.contains(folder.id) {
                    Image(systemName: "checkmark")
                        .foregroundStyle(Color.accentColor)
                        .accessibilityHidden(true)
                }
            }
            .contentShape(Rectangle())
            .onTapGesture {
                if selectedFolderIds.contains(folder.id) {
                    selectedFolderIds.remove(folder.id)
                } else {
                    selectedFolderIds.insert(folder.id)
                }
            }
            .accessibilityLabel(folder.name)
            .accessibilityHint(selectedFolderIds.contains(folder.id) ? "Tap to deselect" : "Tap to select")
            .accessibilityAddTraits(selectedFolderIds.contains(folder.id) ? .isSelected : [])
        }
    }

    @ViewBuilder
    private var tagPicker: some View {
        DisclosureGroup("Tags") {
            tagPickerList
        }
    }

    @ViewBuilder
    private var tagPickerList: some View {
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

                // Tri-state: neutral → include → exclude → neutral
                if includedTagIds.contains(tag.id) {
                    Image(systemName: "plus.circle.fill")
                        .foregroundStyle(.green)
                        .accessibilityHidden(true)
                } else if excludedTagIds.contains(tag.id) {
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
                cycleTagState(tagId: tag.id)
            }
            .accessibilityLabel(tag.name)
            .accessibilityValue(includedTagIds.contains(tag.id) ? "Include" : excludedTagIds.contains(tag.id) ? "Exclude" : "Not filtered")
            .accessibilityHint("Tap to cycle: not filtered, include, exclude")
        }
        if !includedTagIds.isEmpty || !excludedTagIds.isEmpty {
            Text("Tap to cycle: neutral → include → exclude")
                .font(.caption)
                .foregroundStyle(.ncSecondary)
        }
    }

    @ViewBuilder
    private var dateFilters: some View {
        DisclosureGroup("Date Filters") {
            optionalDatePicker("Created after", date: $createdAfter)
            optionalDatePicker("Created before", date: $createdBefore)
            optionalDatePicker("Modified after", date: $modifiedAfter)
            optionalDatePicker("Modified before", date: $modifiedBefore)
        }
    }

    @ViewBuilder
    private func optionalDatePicker(_ label: String, date: Binding<Date?>) -> some View {
        HStack {
            Text(label)
            Spacer()
            if let d = date.wrappedValue {
                DatePicker("", selection: Binding(
                    get: { d },
                    set: { date.wrappedValue = $0 }
                ), displayedComponents: .date)
                .labelsHidden()
                Button {
                    date.wrappedValue = nil
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(.ncSecondary)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Clear \(label) date")
                .accessibilityHint("Removes this date filter")
            } else {
                Button("Set") {
                    date.wrappedValue = Date()
                }
            }
        }
    }

    @ViewBuilder
    private var taskFilters: some View {
        DisclosureGroup("Task Filters") {
            Picker("Status", selection: $filterState.taskTerminalFilter) {
                Text("All tasks").tag("all")
                Text("Active only").tag("active")
                Text("Completed only").tag("completed")
            }

            Picker("Min Priority", selection: $filterState.minPriority) {
                Text("Any").tag("")
                ForEach(TaskPriority.allCases, id: \.self) { priority in
                    Text(priority.displayName).tag("\(priority.rawValue)")
                }
            }
            .accessibilityHint("Show tasks at this priority or higher importance")

            Picker("Max Priority", selection: $filterState.maxPriority) {
                Text("Any").tag("")
                ForEach(TaskPriority.allCases, id: \.self) { priority in
                    Text(priority.displayName).tag("\(priority.rawValue)")
                }
            }
            .accessibilityHint("Show tasks at this priority or lower importance")

            if !availableProjects.isEmpty {
                projectFilterPicker
            }

            if selectedProjects.contains(where: { !$0.states.isEmpty }) {
                stateFilterPicker
            }

            if selectedProjects.contains(where: { !$0.types.isEmpty }) {
                typeFilterPicker
            }

            booleanFilters
        }
    }

    @ViewBuilder
    private var projectFilterPicker: some View {
        DisclosureGroup("Projects (\(filterState.selectedProjectIds.count))") {
            ForEach(availableProjects, id: \.id) { project in
                HStack {
                    Text(project.name)
                    Spacer()
                    if filterState.selectedProjectIds.contains(project.id) {
                        Image(systemName: "checkmark")
                            .foregroundStyle(Color.accentColor)
                            .accessibilityHidden(true)
                    }
                }
                .contentShape(Rectangle())
                .onTapGesture { toggleProject(project.id) }
                .accessibilityLabel(project.name)
                .accessibilityHint(filterState.selectedProjectIds.contains(project.id) ? "Tap to deselect" : "Tap to select")
                .accessibilityAddTraits(filterState.selectedProjectIds.contains(project.id) ? .isSelected : [])
            }
        }
    }

    @ViewBuilder
    private var stateFilterPicker: some View {
        let totalSelected = filterState.selectedStatesByProject.values.reduce(0) { $0 + $1.count }
        DisclosureGroup("States (\(totalSelected))") {
            ForEach(selectedProjects.filter { !$0.states.isEmpty }, id: \.id) { project in
                Text(project.name)
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .padding(.top, 4)
                ForEach(project.states, id: \.id) { state in
                    stateRow(state, projectId: project.id)
                }
            }
        }
    }

    @ViewBuilder
    private func stateRow(_ state: StateConfig, projectId: String) -> some View {
        let isSelected = filterState.selectedStatesByProject[projectId]?.contains(state.id) == true
        HStack {
            Text(state.name)
            Spacer()
            if isSelected {
                Image(systemName: "checkmark")
                    .foregroundStyle(Color.accentColor)
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture {
            if isSelected {
                filterState.selectedStatesByProject[projectId]?.remove(state.id)
            } else {
                if filterState.selectedStatesByProject[projectId] == nil {
                    filterState.selectedStatesByProject[projectId] = []
                }
                filterState.selectedStatesByProject[projectId]?.insert(state.id)
            }
        }
        .accessibilityLabel(state.name)
        .accessibilityHint(isSelected ? "Tap to deselect" : "Tap to select")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    @ViewBuilder
    private var typeFilterPicker: some View {
        let totalSelected = filterState.selectedTypesByProject.values.reduce(0) { $0 + $1.count }
        DisclosureGroup("Types (\(totalSelected))") {
            ForEach(selectedProjects.filter { !$0.types.isEmpty }, id: \.id) { project in
                Text(project.name)
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .padding(.top, 4)
                ForEach(project.types, id: \.id) { taskType in
                    typeRow(taskType, projectId: project.id)
                }
            }
        }
    }

    @ViewBuilder
    private func typeRow(_ taskType: TypeConfig, projectId: String) -> some View {
        let isSelected = filterState.selectedTypesByProject[projectId]?.contains(taskType.id) == true
        HStack {
            Text(taskType.name)
            Spacer()
            if isSelected {
                Image(systemName: "checkmark")
                    .foregroundStyle(Color.accentColor)
                    .accessibilityHidden(true)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture {
            if isSelected {
                filterState.selectedTypesByProject[projectId]?.remove(taskType.id)
            } else {
                if filterState.selectedTypesByProject[projectId] == nil {
                    filterState.selectedTypesByProject[projectId] = []
                }
                filterState.selectedTypesByProject[projectId]?.insert(taskType.id)
            }
        }
        .accessibilityLabel(taskType.name)
        .accessibilityHint(isSelected ? "Tap to deselect" : "Tap to select")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    @ViewBuilder
    private var booleanFilters: some View {
        Picker("Has parent", selection: hasParentBinding) {
            Text("Any").tag("any")
            Text("Yes").tag("yes")
            Text("No").tag("no")
        }
        Picker("Has children", selection: hasChildrenBinding) {
            Text("Any").tag("any")
            Text("Yes").tag("yes")
            Text("No").tag("no")
        }
        Picker("Has blockers", selection: hasBlockersBinding) {
            Text("Any").tag("any")
            Text("Yes").tag("yes")
            Text("No").tag("no")
        }
        Picker("Has uncompleted blockers", selection: hasUncompletedBlockersBinding) {
            Text("Any").tag("any")
            Text("Yes").tag("yes")
            Text("No").tag("no")
        }
    }

    // MARK: - Sort Section

    private var sortSection: some View {
        Section(header: Text("Sort").foregroundStyle(.ncSecondary)) {
            Picker("Sort by", selection: $sortField) {
                Text("Date Modified").tag("modified")
                Text("Date Created").tag("created")
                Text("Title").tag("title")
            }

            Picker("Direction", selection: $sortDirection) {
                Text("Ascending").tag("asc")
                Text("Descending").tag("desc")
            }

            Picker("Then by", selection: $secondarySortField) {
                Text("None").tag("none")
                ForEach(secondarySortOptions, id: \.self) { field in
                    Text(sortFieldLabel(field)).tag(field)
                }
            }

            if secondarySortField != "none" {
                Picker("Secondary Direction", selection: $secondarySortDirection) {
                    Text("Ascending").tag("asc")
                    Text("Descending").tag("desc")
                }
            }
        }
    }

    private var secondarySortOptions: [String] {
        ["modified", "created", "title"].filter { $0 != sortField }
    }

    private func sortFieldLabel(_ field: String) -> String {
        switch field {
        case "modified": return "Date Modified"
        case "created": return "Date Created"
        case "title": return "Title"
        default: return field.capitalized
        }
    }

    // MARK: - Data Loading

    private func loadData() {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        do {
            availableFolders = try dbManager.fetchFolders(sdId: sdId)
            availableTags = try dbManager.fetchAllTags()
            let projectRecords = try dbManager.getProjects(sdId: sdId)
            availableProjects = projectRecords.compactMap { try? dbManager.getFullProject(id: $0.id) }
        } catch {
            NSLog("[SmartFolderEditorView] Error loading data: \(error)")
        }
    }

    func loadExistingFolder(_ folder: SmartFolder) {
        name = folder.name
        selectedIcon = folder.icon

        // Parse filter JSON
        if let filterData = folder.filterJson.data(using: .utf8),
           let filter = try? JSONDecoder().decode(SmartFolderFilterConfig.self, from: filterData) {
            includeNotes = filter.itemTypes.contains("note")
            includeTasks = filter.itemTypes.contains("task")
            combineMode = filter.combineMode
            includeSubfolders = filter.includeSubfolders ?? false

            if let folderIds = filter.folderIds, !folderIds.isEmpty {
                folderScope = "specific"
                selectedFolderIds = Set(folderIds)
            }

            if let tagFilter = filter.tagFilter {
                includedTagIds = Set(tagFilter.includeTagIds ?? [])
                excludedTagIds = Set(tagFilter.excludeTagIds ?? [])
            }

            if let ts = filter.createdAfter {
                createdAfter = Date(timeIntervalSince1970: TimeInterval(ts) / 1000.0)
            }
            if let ts = filter.createdBefore {
                createdBefore = Date(timeIntervalSince1970: TimeInterval(ts) / 1000.0)
            }
            if let ts = filter.modifiedAfter {
                modifiedAfter = Date(timeIntervalSince1970: TimeInterval(ts) / 1000.0)
            }
            if let ts = filter.modifiedBefore {
                modifiedBefore = Date(timeIntervalSince1970: TimeInterval(ts) / 1000.0)
            }

            if let taskFilter = filter.task {
                filterState.load(from: taskFilter)
            }
        }

        // Parse sort JSON
        if let sortData = folder.sortJson.data(using: .utf8),
           let sort = try? JSONDecoder().decode(SmartFolderSortConfig.self, from: sortData) {
            sortField = sort.field
            sortDirection = sort.direction
            if let secondary = sort.secondaryField {
                secondarySortField = secondary
                secondarySortDirection = sort.secondaryDirection ?? "asc"
            }
        }
    }

    // MARK: - Tag Cycling

    private func cycleTagState(tagId: String) {
        if includedTagIds.contains(tagId) {
            includedTagIds.remove(tagId)
            excludedTagIds.insert(tagId)
        } else if excludedTagIds.contains(tagId) {
            excludedTagIds.remove(tagId)
        } else {
            includedTagIds.insert(tagId)
        }
    }

    // MARK: - Project/State/Type filter helpers

    private var selectedProjects: [Project] {
        availableProjects.filter { filterState.selectedProjectIds.contains($0.id) }
    }

    private func toggleProject(_ projectId: String) {
        if filterState.selectedProjectIds.contains(projectId) {
            filterState.selectedProjectIds.remove(projectId)
            filterState.selectedStatesByProject.removeValue(forKey: projectId)
            filterState.selectedTypesByProject.removeValue(forKey: projectId)
        } else {
            filterState.selectedProjectIds.insert(projectId)
        }
    }

    // MARK: - Boolean filter bindings

    private func boolToFilter(_ val: Bool?) -> String {
        guard let val = val else { return "any" }
        return val ? "yes" : "no"
    }

    private func filterToBool(_ val: String) -> Bool? {
        switch val {
        case "yes": return true
        case "no": return false
        default: return nil
        }
    }

    private var hasParentBinding: Binding<String> {
        Binding(get: { boolToFilter(filterState.hasParent) },
                set: { filterState.hasParent = filterToBool($0) })
    }

    private var hasChildrenBinding: Binding<String> {
        Binding(get: { boolToFilter(filterState.hasChildren) },
                set: { filterState.hasChildren = filterToBool($0) })
    }

    private var hasBlockersBinding: Binding<String> {
        Binding(get: { boolToFilter(filterState.hasBlockers) },
                set: { filterState.hasBlockers = filterToBool($0) })
    }

    private var hasUncompletedBlockersBinding: Binding<String> {
        Binding(get: { boolToFilter(filterState.hasUncompletedBlockers) },
                set: { filterState.hasUncompletedBlockers = filterToBool($0) })
    }

    // MARK: - Build Config JSON

    func buildFilterJson() -> String {
        var itemTypes: [String] = []
        if includeNotes { itemTypes.append("note") }
        if includeTasks { itemTypes.append("task") }

        var dict: [String: Any] = [
            "version": 1,
            "itemTypes": itemTypes,
            "includeSubfolders": includeSubfolders,
            "combineMode": combineMode,
        ]

        if folderScope == "specific" && !selectedFolderIds.isEmpty {
            dict["folderIds"] = Array(selectedFolderIds)
        }

        if !includedTagIds.isEmpty || !excludedTagIds.isEmpty {
            var tagFilter: [String: Any] = [:]
            if !includedTagIds.isEmpty {
                tagFilter["includeTagIds"] = Array(includedTagIds)
            }
            if !excludedTagIds.isEmpty {
                tagFilter["excludeTagIds"] = Array(excludedTagIds)
            }
            dict["tagFilter"] = tagFilter
        }

        if let date = createdAfter {
            dict["createdAfter"] = Int64(date.timeIntervalSince1970 * 1000)
        }
        if let date = createdBefore {
            dict["createdBefore"] = Int64(date.timeIntervalSince1970 * 1000)
        }
        if let date = modifiedAfter {
            dict["modifiedAfter"] = Int64(date.timeIntervalSince1970 * 1000)
        }
        if let date = modifiedBefore {
            dict["modifiedBefore"] = Int64(date.timeIntervalSince1970 * 1000)
        }

        if includeTasks {
            if let taskDict = filterState.buildTaskDict() {
                dict["task"] = taskDict
            }
        }

        guard let data = try? JSONSerialization.data(withJSONObject: dict, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return json
    }

    func buildSortJson() -> String {
        var dict: [String: String] = [
            "field": sortField,
            "direction": sortDirection,
        ]

        if secondarySortField != "none" {
            dict["secondaryField"] = secondarySortField
            dict["secondaryDirection"] = secondarySortDirection
        }

        guard let data = try? JSONSerialization.data(withJSONObject: dict, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else {
            return "{}"
        }
        return json
    }

    // MARK: - Save

    private func save() {
        let trimmedName = name.trimmingCharacters(in: .whitespaces)
        guard !trimmedName.isEmpty else { return }

        isSaving = true
        errorMessage = nil

        let filterJson = buildFilterJson()
        let sortJson = buildSortJson()

        Task { @MainActor in
            do {
                let folderBridge = FolderDataBridge.shared
                if let existing = existingFolder {
                    // Update existing
                    try await folderBridge.updateSmartFolder(
                        sdId: sdId,
                        folderId: existing.id,
                        name: trimmedName,
                        icon: selectedIcon.rawValue,
                        filterJson: filterJson,
                        sortJson: sortJson
                    )

                    // Update local DB
                    let record = SmartFolderRecord(
                        id: existing.id,
                        sdId: sdId,
                        name: trimmedName,
                        icon: selectedIcon.rawValue,
                        filterJson: filterJson,
                        sortJson: sortJson,
                        created: Int64(existing.createdAt.timeIntervalSince1970 * 1000),
                        modified: Int64(Date().timeIntervalSince1970 * 1000),
                        deleted: false,
                        sortOrder: existing.order
                    )
                    try DatabaseManager.shared.saveSmartFolder(record)
                } else {
                    // Create new
                    let folderId = try await folderBridge.createSmartFolder(
                        sdId: sdId,
                        name: trimmedName,
                        icon: selectedIcon.rawValue,
                        filterJson: filterJson,
                        sortJson: sortJson
                    )

                    // Save to local DB
                    let now = Int64(Date().timeIntervalSince1970 * 1000)
                    let record = SmartFolderRecord(
                        id: folderId,
                        sdId: sdId,
                        name: trimmedName,
                        icon: selectedIcon.rawValue,
                        filterJson: filterJson,
                        sortJson: sortJson,
                        created: now,
                        modified: now,
                        deleted: false,
                        sortOrder: 0
                    )
                    try DatabaseManager.shared.saveSmartFolder(record)
                }

                // Notify sidebar to refresh
                NotificationCenter.default.post(name: .smartFoldersDidChange, object: nil)

                isSaving = false
                onSave()
            } catch {
                NSLog("[SmartFolderEditorView] Save error: \(error)")
                errorMessage = "Failed to save: \(error.localizedDescription)"
                isSaving = false
            }
        }
    }
}

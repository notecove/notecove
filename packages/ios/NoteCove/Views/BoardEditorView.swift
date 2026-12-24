import SwiftUI

/// Editable column state for the board editor
struct EditableColumnItem: Identifiable {
    let id: String
    var name: String
    var stateId: String?
    var filter: String?
    var color: String?
    var sort: String?
    var sortOrder: Int
    var isNew: Bool = false
    var isDeleted: Bool = false
}

/// Editor for Kanban board configuration
struct BoardEditorView: View {
    let project: Project
    let board: KanbanBoardConfig?  // nil for creating a new board
    let onSave: () -> Void
    let onCancel: () -> Void

    @State private var boardName: String = ""
    @State private var boardType: String = "state-based"
    @State private var columns: [EditableColumnItem] = []
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var showDeleteConfirmation = false
    /// Column whose editor is open. Rows are buttons driving this, because the board editor is
    /// always in edit mode (for drag reordering) and SwiftUI disables NavigationLink rows there.
    @State private var editingColumnId: String?
    @State private var hasLoaded = false

    private let availableColors = [
        "#6B7280", "#EF4444", "#F59E0B", "#10B981",
        "#3B82F6", "#8B5CF6", "#EC4899", "#14B8A6", "#84CC16"
    ]

    var body: some View {
        NavigationStack {
            Form {
                // Board settings
                Section("Board Settings") {
                    TextField("Board Name", text: $boardName)
                        .accessibilityLabel("Board name")

                    Picker("Board Type", selection: $boardType) {
                        Text("State-Based").tag("state-based")
                        Text("Custom").tag("custom")
                    }
                }

                // Columns
                Section("Columns") {
                    ForEach($columns) { $column in
                        if !column.isDeleted {
                            columnRow(column: $column)
                        }
                    }
                    .onMove { source, destination in
                        columns.move(fromOffsets: source, toOffset: destination)
                        updateOrders()
                    }

                    Button {
                        addColumn()
                    } label: {
                        Label("Add Column", systemImage: "plus.circle")
                    }
                    .accessibilityLabel("Add column")
                    .accessibilityHint("Adds a new column to the board")
                }

                if let error = errorMessage {
                    Section {
                        Text(error)
                            .foregroundStyle(.red)
                    }
                }

                // Delete board (only for existing boards)
                if board != nil {
                    Section {
                        Button(role: .destructive) {
                            showDeleteConfirmation = true
                        } label: {
                            Label("Delete Board", systemImage: "trash")
                        }
                        .accessibilityLabel("Delete board")
                        .accessibilityHint("Permanently removes the board and all column configurations")
                    }
                }
            }
            .navigationTitle(board == nil ? "New Board" : "Edit Board")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { onCancel() }
                        .accessibilityLabel("Cancel")
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(boardName.isEmpty || isSaving)
                        .accessibilityLabel("Save board")
                }
            }
            .environment(\.editMode, .constant(.active))
            .confirmationDialog("Delete Board?", isPresented: $showDeleteConfirmation) {
                Button("Delete", role: .destructive) { deleteBoard() }
                Button("Cancel", role: .cancel) { }
            } message: {
                Text("This will permanently remove the board and all column configurations.")
            }
            .navigationDestination(item: $editingColumnId) { columnId in
                if let index = columns.firstIndex(where: { $0.id == columnId }) {
                    ColumnEditorView(
                        column: $columns[index],
                        boardType: boardType,
                        project: project,
                        availableColors: availableColors
                    )
                }
            }
            .onAppear {
                // Fires again whenever a pushed column editor pops; reloading then would discard
                // every unsaved edit.
                guard !hasLoaded else { return }
                hasLoaded = true
                loadBoard()
            }
        }
    }

    // MARK: - Column Row

    @ViewBuilder
    private func columnRow(column: Binding<EditableColumnItem>) -> some View {
        Button {
            editingColumnId = column.wrappedValue.id
        } label: {
            HStack(spacing: 8) {
                if let color = column.wrappedValue.color {
                    Circle()
                        .fill(colorFromHex(color))
                        .frame(width: 10, height: 10)
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(column.wrappedValue.name.isEmpty ? "Untitled Column" : column.wrappedValue.name)
                        .font(.body)

                    if boardType == "state-based", let stateId = column.wrappedValue.stateId {
                        if let state = project.states.first(where: { $0.id == stateId }) {
                            Text(state.name)
                                .font(.caption)
                                .foregroundStyle(.ncSecondary)
                        }
                    } else if boardType == "custom", let filterJson = column.wrappedValue.filter {
                        if let filter = KanbanFilterMatcher.parseFilter(json: filterJson) {
                            Text(filterSummary(filter))
                                .font(.caption)
                                .foregroundStyle(.ncSecondary)
                                .lineLimit(1)
                        }
                    }
                }

                Spacer()

                Image(systemName: "chevron.right")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.ncSecondary)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(.primary)
        }
        .accessibilityLabel("Column: " + (column.wrappedValue.name.isEmpty ? "Untitled Column" : column.wrappedValue.name))
        .accessibilityHint("Tap to edit column settings")
        .swipeActions(edge: .trailing) {
            Button(role: .destructive) {
                if let index = columns.firstIndex(where: { $0.id == column.wrappedValue.id }) {
                    columns[index].isDeleted = true
                }
            } label: {
                Label("Delete", systemImage: "trash")
            }
            .accessibilityLabel("Delete column")
        }
    }

    // MARK: - Actions

    private func loadBoard() {
        if let board = board {
            boardName = board.name
            boardType = board.boardType
            columns = board.columns.map { col in
                EditableColumnItem(
                    id: col.id,
                    name: col.name,
                    stateId: col.stateId,
                    filter: col.filter,
                    color: col.color,
                    sort: col.sort,
                    sortOrder: col.sortOrder
                )
            }.sorted(by: { $0.sortOrder < $1.sortOrder })
        } else {
            boardName = "New Board"
            boardType = "state-based"
            columns = []
        }
    }

    private func addColumn() {
        let newId = Base32IdGenerator.generate()
        let newOrder = (columns.filter { !$0.isDeleted }.map(\.sortOrder).max() ?? -1) + 1
        columns.append(EditableColumnItem(
            id: newId,
            name: "",
            stateId: nil,
            filter: nil,
            color: availableColors[newOrder % availableColors.count],
            sortOrder: newOrder,
            isNew: true
        ))
    }

    private func updateOrders() {
        for (index, _) in columns.enumerated() where !columns[index].isDeleted {
            columns[index].sortOrder = index
        }
    }

    private func save() {
        isSaving = true
        errorMessage = nil

        Task { @MainActor in
            do {
                let boardBridge = BoardDataBridge.shared
                if !boardBridge.isInitialized {
                    try await boardBridge.initialize()
                }

                if let existingBoard = board {
                    // Update existing board
                    if boardName != existingBoard.name || boardType != existingBoard.boardType {
                        try await boardBridge.updateBoard(
                            sdId: project.sdId,
                            projectId: project.id,
                            boardId: existingBoard.id,
                            name: boardName,
                            boardType: boardType
                        )
                    }

                    // Handle column changes
                    let activeColumns = columns.filter { !$0.isDeleted }

                    for col in columns where col.isDeleted && !col.isNew {
                        try await boardBridge.removeBoardColumn(
                            sdId: project.sdId,
                            projectId: project.id,
                            boardId: existingBoard.id,
                            columnId: col.id
                        )
                    }

                    for col in activeColumns where col.isNew {
                        try await boardBridge.addBoardColumn(
                            sdId: project.sdId,
                            projectId: project.id,
                            boardId: existingBoard.id,
                            column: KanbanColumnConfig(
                                id: col.id,
                                name: col.name,
                                stateId: col.stateId,
                                filter: col.filter,
                                color: col.color,
                                sortOrder: col.sortOrder,
                                sort: col.sort
                            )
                        )
                    }

                    // Update existing columns
                    for col in activeColumns where !col.isNew {
                        let original = existingBoard.columns.first(where: { $0.id == col.id })
                        let sortUpdate = KanbanColumnSort.updateArgument(original: original?.sort, edited: col.sort)
                        if col.name != original?.name
                            || col.stateId != original?.stateId
                            || col.filter != original?.filter
                            || col.color != original?.color
                            || col.sortOrder != original?.sortOrder
                            || sortUpdate != nil {
                            try await boardBridge.updateBoardColumn(
                                sdId: project.sdId,
                                projectId: project.id,
                                boardId: existingBoard.id,
                                columnId: col.id,
                                name: col.name,
                                stateId: col.stateId,
                                filter: col.filter,
                                color: col.color,
                                order: col.sortOrder,
                                sort: sortUpdate
                            )
                        }
                    }

                    // Reorder if needed
                    let orderedIds = activeColumns.sorted(by: { $0.sortOrder < $1.sortOrder }).map(\.id)
                    let originalIds = existingBoard.columns.sorted(by: { $0.sortOrder < $1.sortOrder }).map(\.id)
                    if orderedIds != originalIds {
                        try await boardBridge.reorderBoardColumns(
                            sdId: project.sdId,
                            projectId: project.id,
                            boardId: existingBoard.id,
                            columnIds: orderedIds
                        )
                    }
                } else {
                    // Create new board
                    let boardColumns = columns.filter { !$0.isDeleted }.map { col in
                        KanbanColumnConfig(
                            id: col.id,
                            name: col.name,
                            stateId: col.stateId,
                            filter: col.filter,
                            color: col.color,
                            sortOrder: col.sortOrder,
                            sort: col.sort
                        )
                    }

                    let newBoard = KanbanBoardConfig(
                        id: Base32IdGenerator.generate(),
                        name: boardName,
                        boardType: boardType,
                        columns: boardColumns
                    )

                    try await boardBridge.addBoard(
                        sdId: project.sdId,
                        projectId: project.id,
                        board: newBoard
                    )
                }

                // Sync CRDT changes to the database so views reading from
                // the DB see the updated board configuration immediately.
                try await ProjectsSyncManager.shared.syncProjects(sdId: project.sdId)

                isSaving = false
                onSave()
            } catch {
                isSaving = false
                errorMessage = "Failed to save: \(error.localizedDescription)"
            }
        }
    }

    private func deleteBoard() {
        guard let board = board else { return }
        isSaving = true

        Task { @MainActor in
            do {
                let boardBridge = BoardDataBridge.shared
                if !boardBridge.isInitialized {
                    try await boardBridge.initialize()
                }

                try await boardBridge.removeBoard(
                    sdId: project.sdId,
                    projectId: project.id,
                    boardId: board.id
                )

                try await ProjectsSyncManager.shared.syncProjects(sdId: project.sdId)

                isSaving = false
                onSave()
            } catch {
                isSaving = false
                errorMessage = "Failed to delete: \(error.localizedDescription)"
            }
        }
    }

    // MARK: - Helpers

    private func filterSummary(_ filter: KanbanColumnFilter) -> String {
        var parts: [String] = []
        if let ids = filter.stateIds, !ids.isEmpty {
            let names = ids.compactMap { id in project.states.first(where: { $0.id == id })?.name }
            parts.append("States: \(names.joined(separator: ", "))")
        }
        if let ids = filter.typeIds, !ids.isEmpty {
            let names = ids.compactMap { id in project.types.first(where: { $0.id == id })?.name }
            parts.append("Types: \(names.joined(separator: ", "))")
        }
        if let priorities = filter.priorities, !priorities.isEmpty {
            parts.append("Priority: \(priorities.map(\.displayName).joined(separator: ", "))")
        }
        if let blockerFilter = filter.blockerFilter, !blockerFilter.isEmpty {
            let labels = blockerFilter.map { value -> String in
                switch value {
                case "none": return "No blockers"
                case "all-completed": return "All blockers done"
                case "has-uncompleted": return "Has blockers"
                default: return value
                }
            }
            parts.append("Blockers: \(labels.joined(separator: "/"))")
        }
        if let isTerminal = filter.isTerminal {
            parts.append(isTerminal ? "Terminal" : "Non-terminal")
        }
        if let tagIds = filter.tagIds, !tagIds.isEmpty {
            parts.append("Tags: \(tagIds.joined(separator: ", "))")
        }
        if let excludeTagIds = filter.excludeTagIds, !excludeTagIds.isEmpty {
            parts.append("Excludes: \(excludeTagIds.joined(separator: ", "))")
        }
        if let depths = filter.depths, !depths.isEmpty {
            parts.append("Depth: \(depths.joined(separator: ", "))")
        }
        if let subtree = filter.subtreeTaskId, !subtree.isEmpty {
            parts.append("Subtree filter")
        }
        if filter.createdAfter != nil || filter.createdBefore != nil
            || filter.modifiedAfter != nil || filter.modifiedBefore != nil {
            parts.append("Date filter")
        }
        return parts.isEmpty ? "No filter" : parts.joined(separator: " · ")
    }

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

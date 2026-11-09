import SwiftUI
import GRDB

/// Kanban board view showing tasks in columns by state or custom filters.
/// For state-based boards, columns map 1:1 to project states.
/// For custom boards, tasks are placed by explicit position first, then filter matching.
struct KanbanBoardView: View {
    /// `Project ==` compares ids only, and SwiftUI uses it when deciding whether a `@State`
    /// write changed anything, so assigning a refreshed project alone is dropped and the board
    /// never shows edited columns. `revision` makes every assignment a visible change.
    private struct ProjectBox {
        var project: Project
        var revision = 0
    }

    @State private var projectBox: ProjectBox
    private let projectId: String

    private var project: Project {
        get { projectBox.project }
        nonmutating set { projectBox = ProjectBox(project: newValue, revision: projectBox.revision + 1) }
    }

    init(project: Project) {
        self._projectBox = State(initialValue: ProjectBox(project: project))
        self.projectId = project.id
    }

    @State private var tasks: [NCTask] = []
    @State private var focusTaskId: String? = nil
    @State private var observationCancellable: AnyDatabaseCancellable?
    @State private var isLoading = true
    @State private var errorMessage: String?
    @State private var boardCreationAttempted = false
    @State private var taskPositions: [String: TaskBoardPositionRecord] = [:] // taskId -> position
    /// Tag names per task, loaded only while a column sorts by tag (GH #54)
    @State private var tagsByTask: [String: [String]] = [:]
    @State private var showingBoardEditor = false
    @State private var showingNewBoardEditor = false
    @State private var selectedBoardIndex = 0
    /// In-flight state changes that haven't propagated to DB yet (taskId → new stateId).
    /// Prevents GRDB observation from overwriting optimistic updates.
    @State private var pendingStateChanges: [String: String] = [:]

    @ObservedObject private var dbManager = DatabaseManager.shared

    /// The active board (selected board, or nil for implicit state-based rendering)
    private var activeBoard: KanbanBoardConfig? {
        guard !project.boards.isEmpty else { return nil }
        let index = min(selectedBoardIndex, project.boards.count - 1)
        return project.boards[index]
    }

    /// Whether this board uses custom filter-based columns
    private var isCustomBoard: Bool {
        activeBoard?.boardType == "custom"
    }

    /// Tasks after applying the active subtree filter (all tasks when no filter is set)
    private var filteredTasks: [NCTask] {
        guard let focusId = focusTaskId else { return tasks }
        let descendantIds = NCTask.getDescendantIds(focusId: focusId, allTasks: tasks)
        return tasks.filter { descendantIds.contains($0.id) }
    }

    /// The parsed sort of a column; nil when it has none
    private func columnSort(_ column: KanbanColumnConfig) -> KanbanColumnSort? {
        KanbanColumnSort.parse(json: column.sort)
    }

    /// Whether any column of the active board sorts by tag (then task tags must be loaded)
    private var needsTagSortLookup: Bool {
        activeBoard?.columns.contains {
            columnSort($0)?.criteria.contains { $0.key == .tag } ?? false
        } ?? false
    }

    /// Whether any column's filter has a tag criterion (then task tags must be loaded)
    private var needsTagFilterLookup: Bool {
        guard let board = activeBoard else { return false }
        return board.columns.contains { column in
            guard let filter = column.filter.flatMap({ KanbanFilterMatcher.parseFilter(json: $0) }) else {
                return false
            }
            return !(filter.tagIds ?? []).isEmpty || !(filter.excludeTagIds ?? []).isEmpty
        }
    }

    private var needsTagLookup: Bool {
        needsTagSortLookup || needsTagFilterLookup
    }

    /// Order a column's tasks by its sort. A sorted column ignores manual positions.
    private func applySort(_ columnTasks: [NCTask], sort: KanbanColumnSort) -> [NCTask] {
        KanbanSorter.sort(
            columnTasks,
            toSortable: { task in
                KanbanSortable(
                    priority: task.priority?.rawValue,
                    createdAt: Int64(task.createdAt.timeIntervalSince1970 * 1000),
                    modifiedAt: Int64(task.modifiedAt.timeIntervalSince1970 * 1000),
                    typeIds: task.typeIds,
                    stateId: task.stateId,
                    hashtags: tagsByTask[task.id] ?? []
                )
            },
            sort: sort,
            typeOrder: project.types.sorted { $0.sortOrder < $1.sortOrder }.map(\.id),
            stateOrder: project.states.sorted { $0.sortOrder < $1.sortOrder }.map(\.id)
        )
    }

    /// Reload task tags for tag-sorted columns
    private func loadTagsIfNeeded() {
        guard needsTagLookup else {
            if !tagsByTask.isEmpty { tagsByTask = [:] }
            return
        }
        let ids = tasks.map(\.id)
        do {
            tagsByTask = try dbManager.fetchTagNames(forNoteIds: ids)
        } catch {
            NSLog("[KanbanBoardView] Error loading task tags: \(error)")
        }
    }

    /// Group tasks by stateId for state-based board columns
    private var tasksByState: [String: [NCTask]] {
        Dictionary(grouping: filteredTasks, by: { $0.stateId })
    }

    /// Group tasks into custom board columns using explicit positions + filter matching
    private var tasksByColumn: [String: [NCTask]] {
        guard let board = activeBoard else { return [:] }

        var result: [String: [NCTask]] = [:]
        for column in board.columns {
            result[column.id] = []
        }

        // Ancestry for subtree column filters comes from the unfiltered task list
        var parentById: [String: String] = [:]
        var childrenByParent: [String: [String]] = [:]
        for t in tasks {
            if let p = t.parentTaskId {
                parentById[t.id] = p
                childrenByParent[p, default: []].append(t.id)
            }
        }

        for task in filteredTasks {
            let isTerminal = project.resolveState(stateId: task.stateId)?.isTerminal ?? false
            let ancestorIds = NCTask.ancestorIds(of: task.id, parentById: parentById)
            let hashtags = tagsByTask[task.id] ?? []
            let depthFlags = NCTask.descendantDepthFlags(of: task.id, childrenByParent: childrenByParent)

            // 1. Check explicit position first, but verify it still matches the column's filter
            if let pos = taskPositions[task.id],
               let column = board.columns.first(where: { $0.id == pos.columnId }) {
                let filter = column.filter.flatMap { KanbanFilterMatcher.parseFilter(json: $0) }
                if KanbanFilterMatcher.countMatchingCriteria(
                    task: task, filter: filter, isTerminal: isTerminal, ancestorIds: ancestorIds,
                    hashtags: hashtags, hasGrandchildren: depthFlags.hasGrandchildren,
                    hasGreatGrandchildren: depthFlags.hasGreatGrandchildren) >= 0 {
                    result[column.id]!.append(task)
                    continue
                }
            }

            // 2. Fall back to filter matching
            if let bestColumn = KanbanFilterMatcher.bestMatchingColumn(
                task: task,
                columns: board.columns,
                states: project.states,
                ancestorIds: ancestorIds,
                hashtags: hashtags,
                hasGrandchildren: depthFlags.hasGrandchildren,
                hasGreatGrandchildren: depthFlags.hasGreatGrandchildren
            ) {
                result[bestColumn.id]?.append(task)
            }
        }

        // Sort: positioned tasks by position value, others by modifiedAt
        for columnId in result.keys {
            result[columnId]?.sort { a, b in
                let posA = taskPositions[a.id]?.position
                let posB = taskPositions[b.id]?.position
                if let pA = posA, let pB = posB {
                    return pA < pB
                }
                if posA != nil { return true }
                if posB != nil { return false }
                return a.modifiedAt > b.modifiedAt
            }
        }

        // Sorted columns ignore manual positions
        for column in board.columns {
            if let sort = columnSort(column), let columnTasks = result[column.id] {
                result[column.id] = applySort(columnTasks, sort: sort)
            }
        }

        return result
    }

    var body: some View {
        VStack(spacing: 0) {
            // Board header with selector and settings
            if !project.boards.isEmpty {
                boardHeaderBar
            }

            // Board content
            Group {
                if isLoading {
                    ProgressView("Loading board...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let error = errorMessage {
                    VStack(spacing: 16) {
                        Image(systemName: "exclamationmark.triangle")
                            .font(.largeTitle)
                            .foregroundStyle(.ncSecondary)
                        Text(error)
                            .foregroundStyle(.ncSecondary)
                        Button("Retry") {
                            startObservingTasks()
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if project.states.isEmpty && !isCustomBoard {
                    VStack(spacing: 16) {
                        Image(systemName: "rectangle.3.group")
                            .font(.largeTitle)
                            .foregroundStyle(.ncSecondary)
                        Text("No states configured")
                            .font(.title3)
                            .foregroundStyle(.ncSecondary)
                        Text("Add states in project settings to use the board view")
                            .font(.subheadline)
                            .foregroundStyle(.ncTertiary)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if isCustomBoard {
                    customBoardContent
                } else {
                    stateBoardContent
                }
            }
        }
        .onAppear {
            refreshProject()
            // Only start observing if not already active (avoids restarting
            // observation when returning from a pushed detail view, which
            // would flash the loading spinner and destroy scroll position).
            if observationCancellable == nil {
                startObservingTasks()
                loadTaskPositions()
            }
            autoCreateBoardIfNeeded()
        }
        .onChange(of: tasks) { _, _ in loadTagsIfNeeded() }
        .onChange(of: project.boards) { _, _ in loadTagsIfNeeded() }
        .onReceive(NotificationCenter.default.publisher(for: .notesDidChange)) { _ in
            refreshProject()
        }
        .onReceive(NotificationCenter.default.publisher(for: .tasksDidChange)) { _ in
            startObservingTasks()
        }
        .sheet(isPresented: $showingBoardEditor, onDismiss: refreshProject) {
            BoardEditorView(
                project: project,
                board: activeBoard,
                onSave: { showingBoardEditor = false },
                onCancel: { showingBoardEditor = false }
            )
        }
        .sheet(isPresented: $showingNewBoardEditor, onDismiss: refreshProject) {
            BoardEditorView(
                project: project,
                board: nil,
                onSave: { showingNewBoardEditor = false },
                onCancel: { showingNewBoardEditor = false }
            )
        }
    }

    // MARK: - Board Header

    private var boardHeaderBar: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                if project.boards.count > 1 {
                    Picker("Board", selection: $selectedBoardIndex) {
                        ForEach(Array(project.boards.enumerated()), id: \.offset) { index, board in
                            Text(board.name).tag(index)
                        }
                    }
                    .pickerStyle(.menu)
                    .tint(.primary)
                } else if let board = activeBoard {
                    Text(board.name)
                        .font(.subheadline)
                        .fontWeight(.medium)
                }

                Spacer()

                Button {
                    showingNewBoardEditor = true
                } label: {
                    Image(systemName: "plus")
                        .font(.subheadline)
                }
                .accessibilityLabel("New Board")

                Button {
                    showingBoardEditor = true
                } label: {
                    Image(systemName: "gearshape")
                        .font(.subheadline)
                }
                .accessibilityLabel("Board Settings")
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)

            if let focusId = focusTaskId {
                let focusTitle = tasks.first(where: { $0.id == focusId })?.title ?? focusId
                HStack(spacing: 6) {
                    Image(systemName: "arrow.down.right.and.arrow.up.left")
                        .font(.caption2)
                        .foregroundStyle(.ncSecondary)
                    Text("Focused: \(focusTitle)")
                        .font(.caption)
                        .lineLimit(1)
                    Spacer()
                    Button {
                        focusTaskId = nil
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.caption)
                            .foregroundStyle(.ncSecondary)
                    }
                    .accessibilityLabel("Clear subtree filter")
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 4)
                .background(Color.accentColor.opacity(0.08))
            }
        }
        .background(Color(.secondarySystemBackground))
    }

    // MARK: - State-Based Board Content

    /// Columns for a state-based board, using the board's column order when
    /// available (matches desktop behavior) and falling back to project states
    /// when no board exists yet.
    private var stateBoardColumns: [(id: String, name: String, color: String)] {
        let stateMap = Dictionary(uniqueKeysWithValues: project.states.map { ($0.id, $0) })

        if let board = activeBoard, board.boardType == "state-based" {
            // Use board column order, refreshing name/color from current state data.
            // Filter out columns whose state has been deleted (mirrors desktop behavior).
            return board.columns
                .sorted(by: { $0.sortOrder < $1.sortOrder })
                .compactMap { column -> (id: String, name: String, color: String)? in
                    guard let stateId = column.stateId,
                          let state = stateMap[stateId] else { return nil }
                    return (id: state.id, name: state.name, color: state.color)
                }
        }

        // No board yet — fall back to state order
        return project.states
            .sorted(by: { $0.sortOrder < $1.sortOrder })
            .map { (id: $0.id, name: $0.name, color: $0.color) }
    }

    private var stateBoardContent: some View {
        ScrollView(.horizontal, showsIndicators: true) {
            HStack(alignment: .top, spacing: 12) {
                ForEach(stateBoardColumns, id: \.id) { column in
                    let sort = activeBoard?.columns
                        .first(where: { $0.stateId == column.id })
                        .flatMap { columnSort($0) }
                    let byModified = (tasksByState[column.id] ?? [])
                        .sorted(by: { $0.modifiedAt > $1.modifiedAt })
                    let columnTasks = sort.map { applySort(byModified, sort: $0) } ?? byModified

                    KanbanColumnView(
                        columnName: column.name,
                        columnColor: colorFromHex(column.color),
                        tasks: columnTasks,
                        project: project,
                        sortSummary: sort?.summary,
                        onDrop: { taskId in
                            handleStateDrop(taskId: taskId, toStateId: column.id)
                        },
                        onMoveTaskToState: { taskId, stateId in
                            handleStateDrop(taskId: taskId, toStateId: stateId)
                        },
                        onFocusSubtree: { taskId in
                            focusTaskId = taskId
                        }
                    )
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
        }
    }

    // MARK: - Custom Board Content

    private var customBoardContent: some View {
        guard let board = activeBoard else {
            return AnyView(EmptyView())
        }

        let grouped = tasksByColumn

        return AnyView(
            ScrollView(.horizontal, showsIndicators: true) {
                HStack(alignment: .top, spacing: 12) {
                    ForEach(board.columns.sorted(by: { $0.sortOrder < $1.sortOrder })) { column in
                        let columnTasks = grouped[column.id] ?? []

                        KanbanColumnView(
                            columnName: column.name,
                            columnColor: column.color.flatMap { colorFromHex($0) },
                            tasks: columnTasks,
                            project: project,
                            sortSummary: columnSort(column)?.summary,
                            onDrop: { taskId in
                                handleCustomDrop(taskId: taskId, toColumnId: column.id, boardId: board.id)
                            },
                            onMoveTaskToState: { taskId, stateId in
                                handleStateDrop(taskId: taskId, toStateId: stateId)
                            },
                            onFocusSubtree: { taskId in
                                focusTaskId = taskId
                            }
                        )
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
            }
        )
    }

    // MARK: - Project Refresh

    private func refreshProject() {
        if let fresh = try? DatabaseManager.shared.getFullProject(id: projectId) {
            project = fresh
        }
    }

    // MARK: - Task Observation

    private func startObservingTasks() {
        // Only show loading spinner on initial load — if we already have tasks,
        // keep showing them while the observation restarts.
        if tasks.isEmpty {
            isLoading = true
        }
        errorMessage = nil
        observationCancellable?.cancel()

        let observation = dbManager.observeTasks(projectId: project.id)

        observationCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                NSLog("[KanbanBoardView] Observation error: \(error)")
                Task { @MainActor in
                    self.errorMessage = "Failed to load tasks: \(error.localizedDescription)"
                    self.isLoading = false
                }
            },
            onChange: { taskRecords in
                Task { @MainActor in
                    var newTasks = taskRecords.map { NCTask(from: $0) }

                    // Apply pending state changes on top of DB results so optimistic
                    // updates aren't overwritten before the CRDT propagates to DB.
                    var resolved: [String] = []
                    for (taskId, pendingStateId) in self.pendingStateChanges {
                        if let index = newTasks.firstIndex(where: { $0.id == taskId }) {
                            if newTasks[index].stateId == pendingStateId {
                                // DB caught up — remove from pending
                                resolved.append(taskId)
                            } else {
                                // Still pending — keep optimistic value
                                newTasks[index].stateId = pendingStateId
                            }
                        }
                    }
                    for id in resolved {
                        self.pendingStateChanges.removeValue(forKey: id)
                    }

                    self.tasks = newTasks
                    self.isLoading = false
                }
            }
        )
    }

    // MARK: - Board Position Loading

    private func loadTaskPositions() {
        guard let board = activeBoard, isCustomBoard else { return }

        Task { @MainActor in
            do {
                let positions = try dbManager.getTaskBoardPositions(projectId: project.id, boardId: board.id)
                var posMap: [String: TaskBoardPositionRecord] = [:]
                for pos in positions {
                    posMap[pos.taskId] = pos
                }
                self.taskPositions = posMap
            } catch {
                NSLog("[KanbanBoardView] Error loading task positions: \(error)")
            }
        }
    }

    // MARK: - Board Auto-Creation

    /// Auto-create a state-based "Main Board" in the CRDT if the project has states but no boards.
    /// This matches desktop behavior where boards are persisted so they sync across devices.
    private func autoCreateBoardIfNeeded() {
        guard !boardCreationAttempted else { return }
        guard project.boards.isEmpty, !project.states.isEmpty else { return }

        boardCreationAttempted = true

        Task { @MainActor in
            do {
                let boardBridge = BoardDataBridge.shared
                if !boardBridge.isInitialized {
                    try await boardBridge.initialize()
                }

                let columns = project.states
                    .sorted(by: { $0.sortOrder < $1.sortOrder })
                    .enumerated()
                    .map { index, state in
                        KanbanColumnConfig(
                            id: Base32IdGenerator.generate(),
                            name: state.name,
                            stateId: state.id,
                            filter: nil,
                            color: state.color,
                            sortOrder: index
                        )
                    }

                let board = KanbanBoardConfig(
                    id: Base32IdGenerator.generate(),
                    name: "Main Board",
                    boardType: "state-based",
                    columns: columns
                )

                try await boardBridge.addBoard(
                    sdId: project.sdId,
                    projectId: project.id,
                    board: board
                )

                NSLog("[KanbanBoardView] Auto-created Main Board for project \(project.id)")
            } catch {
                NSLog("[KanbanBoardView] Error auto-creating board: \(error)")
            }
        }
    }

    // MARK: - Drop Handlers

    /// Handle drop for state-based boards: change task state
    private func handleStateDrop(taskId: String, toStateId: String) {
        // Skip if task is already in the target column
        if let task = tasks.first(where: { $0.id == taskId }), task.stateId == toStateId {
            return
        }

        // Track as pending so GRDB observation won't overwrite
        pendingStateChanges[taskId] = toStateId

        // Optimistic local update with animation
        withAnimation(.spring(duration: 0.3)) {
            if let index = tasks.firstIndex(where: { $0.id == taskId }) {
                var updated = tasks[index]
                updated.stateId = toStateId
                tasks[index] = updated
            }
        }

        Task { @MainActor in
            do {
                let taskBridge = TaskDataBridge.shared
                if !taskBridge.isInitialized {
                    try await taskBridge.initialize()
                }
                try await taskBridge.updateTaskState(taskId: taskId, sdId: project.sdId, stateId: toStateId)
                NotificationCenter.default.post(name: .taskDidUpdate, object: nil, userInfo: ["taskId": taskId])
            } catch {
                NSLog("[KanbanBoardView] Error updating task state: \(error)")
            }
        }
    }

    /// Handle drop for custom boards: set explicit board position
    private func handleCustomDrop(taskId: String, toColumnId: String, boardId: String) {
        // Skip if task is already in the target column
        if let existing = taskPositions[taskId], existing.columnId == toColumnId {
            return
        }

        NSLog("[KanbanBoardView] Custom drop task \(taskId) to column \(toColumnId)")

        // Calculate position: last in target column + 1024
        let columnTasks = tasksByColumn[toColumnId] ?? []
        let lastPosition = columnTasks.compactMap { taskPositions[$0.id]?.position }.max() ?? 0
        let newPosition = lastPosition + 1024.0

        // Optimistic local update
        withAnimation(.spring(duration: 0.3)) {
            taskPositions[taskId] = TaskBoardPositionRecord(
                taskId: taskId,
                boardId: boardId,
                projectId: project.id,
                columnId: toColumnId,
                position: newPosition
            )
        }

        Task { @MainActor in
            do {
                let taskBridge = TaskDataBridge.shared
                if !taskBridge.isInitialized {
                    try await taskBridge.initialize()
                }
                try await taskBridge.updateTaskBoardPosition(
                    taskId: taskId,
                    sdId: project.sdId,
                    boardId: boardId,
                    columnId: toColumnId,
                    position: newPosition
                )

                // Save to local DB for immediate reads
                try dbManager.saveTaskBoardPosition(
                    TaskBoardPositionRecord(
                        taskId: taskId,
                        boardId: boardId,
                        projectId: project.id,
                        columnId: toColumnId,
                        position: newPosition
                    )
                )
            } catch {
                NSLog("[KanbanBoardView] Error updating task board position: \(error)")
            }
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

import SwiftUI
import Combine
import GRDB

/// View mode for task display
enum TaskViewMode: String, CaseIterable {
    case list = "List"
    case board = "Board"
}

/// List of tasks for a project with state filtering and Kanban board view
struct TaskListView: View {
    @State private var project: Project
    private let projectId: String
    @Binding var isProjectMaximized: Bool

    // Link navigation callbacks forwarded to TaskDetailView via navigationDestination
    let onNoteLinkClicked: ((String, String?) -> Void)?
    let onTaskLinkClicked: ((String) -> Void)?
    let onFolderLinkClicked: ((String) -> Void)?

    init(
        project: Project,
        isProjectMaximized: Binding<Bool> = .constant(false),
        onNoteLinkClicked: ((String, String?) -> Void)? = nil,
        onTaskLinkClicked: ((String) -> Void)? = nil,
        onFolderLinkClicked: ((String) -> Void)? = nil
    ) {
        self._project = State(initialValue: project)
        self.projectId = project.id
        self._isProjectMaximized = isProjectMaximized
        self.onNoteLinkClicked = onNoteLinkClicked
        self.onTaskLinkClicked = onTaskLinkClicked
        self.onFolderLinkClicked = onFolderLinkClicked
    }

    @State private var tasks: [NCTask] = []
    @State private var selectedStateId: String?
    @State private var isLoading = false
    /// Optimistic field overrides from TaskDetailView, applied on top of GRDB results
    /// until the CRDT write propagates to the SQL cache.
    @State private var pendingTaskChanges: [String: TaskPendingChange] = [:]
    @State private var errorMessage: String?
    @State private var observationCancellable: AnyDatabaseCancellable?
    @State private var taskToDelete: NCTask?
    @State private var showingDeleteConfirmation = false
    @State private var deletedTaskId: String?
    @State private var showingUndoToast = false
    @State private var showingCreateTask = false
    @State private var viewMode: TaskViewMode = .list

    @ObservedObject private var dbManager = DatabaseManager.shared

    var body: some View {
        VStack(spacing: 0) {
            // View mode picker (only show when project has states for board view)
            if !project.states.isEmpty {
                Picker("View", selection: $viewMode) {
                    ForEach(TaskViewMode.allCases, id: \.self) { mode in
                        Label(mode.rawValue, systemImage: mode == .list ? "list.bullet" : "rectangle.3.group")
                            .tag(mode)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal)
                .padding(.vertical, 8)
                .accessibilityIdentifier("viewModePicker")
            }

            if viewMode == .list {
                // State filter picker (list mode only)
                if !project.states.isEmpty {
                    stateFilterPicker
                        .padding(.horizontal)
                        .padding(.bottom, 8)
                    Divider()
                }

                // Task list
                Group {
                    if isLoading {
                        ProgressView("Loading tasks...")
                            .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else if let error = errorMessage {
                        VStack(spacing: 16) {
                            Image(systemName: "exclamationmark.triangle")
                                .font(.largeTitle)
                                .foregroundStyle(.secondary)
                            Text(error)
                                .foregroundStyle(.secondary)
                            Button("Retry") {
                                startObservingTasks()
                            }
                        }
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    } else if tasks.isEmpty {
                        emptyStateView
                    } else {
                        List(tasks) { task in
                            NavigationLink(value: task.id) {
                                TaskRowView(task: task, project: project)
                            }
                            .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                Button(role: .destructive) {
                                    taskToDelete = task
                                    showingDeleteConfirmation = true
                                } label: {
                                    Label("Delete", systemImage: "trash")
                                }
                                .tint(.red)
                            }
                        }
                    }
                }
            } else {
                // Kanban board view
                KanbanBoardView(project: project)
                    .id(project.id)
            }
        }
        // navigationDestination placed on the VStack so it covers both list and kanban paths
        .navigationDestination(for: String.self) { taskId in
            if let task = tasks.first(where: { $0.id == taskId }) {
                TaskDetailView(
                    task: task,
                    project: project,
                    onNoteLinkClicked: onNoteLinkClicked,
                    onTaskLinkClicked: onTaskLinkClicked,
                    onFolderLinkClicked: onFolderLinkClicked
                )
            }
        }
        .navigationTitle(project.name)
        .navigationBarTitleDisplayMode(.large)
        .toolbar(content: {
            ToolbarItem(placement: .navigationBarTrailing) {
                HStack(spacing: 16) {
                    Button(action: {
                        showingCreateTask = true
                    }) {
                        Label("New Task", systemImage: "plus")
                    }
                    .accessibilityLabel("Add task")
                    .accessibilityIdentifier("New Task")

                    NavigationLink(destination: ProjectDetailView(project: project)) {
                        Label("Settings", systemImage: "gearshape")
                    }
                    .accessibilityLabel("Project settings")

                    Button(action: {
                        Task {
                            do {
                                let syncService = BackgroundSyncService.shared
                                try await syncService.fullSync()
                            } catch {
                                NSLog("[TaskListView] Manual sync failed: \(error)")
                            }
                        }
                    }) {
                        Label("Sync", systemImage: "arrow.triangle.2.circlepath")
                    }

                    // Maximize/Restore button — hides sidebar and project list
                    Button(action: { isProjectMaximized.toggle() }) {
                        Label(
                            isProjectMaximized ? "Restore" : "Maximize",
                            systemImage: isProjectMaximized ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right"
                        )
                    }
                }
            }
        })
        .sheet(isPresented: $showingCreateTask) {
            CreateTaskView(project: project) { newTaskId in
                NSLog("[TaskListView] Task created: \(newTaskId)")
                // The task list will automatically update via database observation
            }
        }
        .onAppear {
            NSLog("[TaskListView] onAppear for project: \(project.name)")
            // Restore saved view mode
            if let saved = UserDefaults.standard.string(forKey: "kanban_viewmode_\(projectId)"),
               let mode = TaskViewMode(rawValue: saved) {
                viewMode = mode
            }
            refreshProject()
            // Only start observing if not already active (avoids restarting
            // observation when returning from a pushed detail view, which
            // would flash the loading spinner and destroy scroll position).
            if observationCancellable == nil {
                startObservingTasks()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .notesDidChange)) { _ in
            refreshProject()
        }
        .onReceive(NotificationCenter.default.publisher(for: .tasksDidChange)) { _ in
            startObservingTasks()
        }
        .onReceive(NotificationCenter.default.publisher(for: .taskPendingFieldChange)) { notification in
            guard let userInfo = notification.userInfo,
                  let taskId = userInfo["taskId"] as? String else { return }
            var change = pendingTaskChanges[taskId] ?? TaskPendingChange()
            if let stateId = userInfo["stateId"] as? String {
                change.stateId = stateId
            }
            if userInfo["priority"] != nil {
                change.priority = userInfo["priority"] as? Int
            }
            if let rawTypeId = userInfo["typeId"] {
                // NSNull means the user cleared the type (set to nil) — legacy single-type path
                change.typeId = rawTypeId is NSNull ? Optional<String>.none : (rawTypeId as? String)
            }
            if let newTypeIds = userInfo["typeIds"] as? [String] {
                change.typeIds = newTypeIds
            }
            pendingTaskChanges[taskId] = change
        }
        .onChange(of: project.id) { oldValue, newValue in
            NSLog("[TaskListView] Project changed from \(oldValue) to \(newValue)")
            startObservingTasks()
        }
        .onChange(of: selectedStateId) { oldValue, newValue in
            NSLog("[TaskListView] State filter changed from \(oldValue ?? "nil") to \(newValue ?? "nil")")
            startObservingTasks()
        }
        .onChange(of: viewMode) { _, newValue in
            UserDefaults.standard.set(newValue.rawValue, forKey: "kanban_viewmode_\(projectId)")
        }
        .confirmationDialog(
            "Move task to Recently Deleted?",
            isPresented: $showingDeleteConfirmation,
            titleVisibility: .visible,
            presenting: taskToDelete
        ) { task in
            Button("Delete", role: .destructive) {
                deleteTask(task)
            }
            Button("Cancel", role: .cancel) {}
        }
        .overlay(alignment: .bottom) {
            if showingUndoToast {
                undoToastView
                    .transition(.move(edge: .bottom).combined(with: .opacity))
                    .zIndex(1)
            }
        }
    }

    private var stateFilterPicker: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                // "All" button
                StateFilterButton(
                    label: "All",
                    isSelected: selectedStateId == nil,
                    color: nil
                ) {
                    selectedStateId = nil
                }

                // State buttons
                ForEach(project.states) { state in
                    StateFilterButton(
                        label: state.name,
                        isSelected: selectedStateId == state.id,
                        color: colorFromHex(state.color)
                    ) {
                        selectedStateId = state.id
                    }
                }
            }
        }
    }

    private var emptyStateView: some View {
        VStack(spacing: 16) {
            Image(systemName: "checklist")
                .font(.largeTitle)
                .foregroundStyle(.secondary)
            Text("No Tasks")
                .font(.title2)
                .foregroundStyle(.secondary)

            if let selectedState = project.states.first(where: { $0.id == selectedStateId }) {
                Text("No tasks in \(selectedState.name) state")
                    .font(.subheadline)
                    .foregroundStyle(.tertiary)
            } else {
                Text("Tap + to create your first task")
                    .font(.subheadline)
                    .foregroundStyle(.tertiary)
            }

            Button(action: {
                showingCreateTask = true
            }) {
                Label("Create Task", systemImage: "plus.circle.fill")
                    .font(.headline)
            }
            .buttonStyle(.borderedProminent)
            .padding(.top, 8)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var undoToastView: some View {
        HStack {
            Text("Task moved to Recently Deleted")
                .foregroundStyle(.primary)
            Spacer()
            Button("Undo") {
                undoDelete()
            }
            .buttonStyle(.bordered)
        }
        .padding()
        .background(.thinMaterial)
        .cornerRadius(10)
        .shadow(radius: 10)
        .padding()
    }

    private func refreshProject() {
        if let fresh = try? DatabaseManager.shared.getFullProject(id: projectId) {
            project = fresh
        }
    }

    private func startObservingTasks() {
        // Only show loading spinner on initial load — if we already have tasks,
        // keep showing them while the observation restarts (e.g. state filter change).
        if tasks.isEmpty {
            isLoading = true
        }
        errorMessage = nil
        observationCancellable?.cancel()

        NSLog("[TaskListView] Starting to observe tasks for project: \(project.id), stateId: \(selectedStateId ?? "all")")

        let observation: ValueObservation<ValueReducers.Fetch<[TaskRecord]>>
        if let stateId = selectedStateId {
            observation = dbManager.observeTasksByState(projectId: project.id, stateId: stateId)
        } else {
            observation = dbManager.observeTasks(projectId: project.id)
        }

        observationCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                NSLog("[TaskListView] Observation error: \(error)")
                Task { @MainActor in
                    self.errorMessage = "Failed to load tasks: \(error.localizedDescription)"
                    self.isLoading = false
                }
            },
            onChange: { taskRecords in
                let previousCount = self.tasks.count
                NSLog("[TaskListView] Received \(taskRecords.count) tasks for project \(project.id) (was \(previousCount))")
                if previousCount > 0 && taskRecords.isEmpty {
                    NSLog("⚠️ [TaskListView] ALL tasks disappeared! project=\(project.id), previousCount=\(previousCount)")
                }
                Task { @MainActor in
                    var updatedTasks = taskRecords.map { NCTask(from: $0) }
                    // Apply pending field changes on top of DB results so optimistic
                    // updates from TaskDetailView aren't overwritten before the CRDT
                    // write propagates to the SQL cache.
                    for taskId in Array(self.pendingTaskChanges.keys) {
                        guard let idx = updatedTasks.firstIndex(where: { $0.id == taskId }) else { continue }
                        var pending = self.pendingTaskChanges[taskId]!
                        if let stateId = pending.stateId {
                            if updatedTasks[idx].stateId == stateId {
                                pending.stateId = nil
                            } else {
                                updatedTasks[idx].stateId = stateId
                            }
                        }
                        if let priorityOverride = pending.priority {
                            if updatedTasks[idx].priority?.rawValue == priorityOverride {
                                pending.priority = nil
                            } else {
                                updatedTasks[idx].priority = priorityOverride.flatMap { TaskPriority(rawValue: $0) }
                            }
                        }
                        if let typeIdOverride = pending.typeId {
                            if updatedTasks[idx].typeId == typeIdOverride {
                                pending.typeId = nil
                            } else {
                                updatedTasks[idx].typeId = typeIdOverride
                            }
                        }
                        if let typeIdsOverride = pending.typeIds {
                            let newTypeIds = typeIdsOverride ?? []
                            if updatedTasks[idx].typeIds == newTypeIds {
                                pending.typeIds = nil
                            } else {
                                updatedTasks[idx].typeIds = newTypeIds
                                updatedTasks[idx].typeId = newTypeIds.first
                            }
                        }
                        if pending.isEmpty {
                            self.pendingTaskChanges.removeValue(forKey: taskId)
                        } else {
                            self.pendingTaskChanges[taskId] = pending
                        }
                    }
                    self.tasks = updatedTasks
                    self.isLoading = false
                }
            }
        )
    }

    /// Convert hex color string to Color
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

    private func deleteTask(_ task: NCTask) {
        Task { @MainActor in
            do {
                let taskBridge = TaskDataBridge.shared

                if !taskBridge.isInitialized {
                    try await taskBridge.initialize()
                }

                // Soft delete the task
                try await taskBridge.deleteTask(taskId: task.id, sdId: task.sdId)

                NSLog("[TaskListView] Deleted task \(task.id)")

                // Store the deleted task ID for undo
                deletedTaskId = task.id

                // Show undo toast
                withAnimation {
                    showingUndoToast = true
                }

                // Hide toast after 3 seconds
                Task {
                    try? await Task.sleep(nanoseconds: 3_000_000_000)
                    await MainActor.run {
                        withAnimation {
                            showingUndoToast = false
                        }
                        // Clear the deleted task ID after toast disappears
                        deletedTaskId = nil
                    }
                }

                // Refresh the tasks list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                NSLog("[TaskListView] Error deleting task: \(error)")
                errorMessage = "Could not delete task"
            }
        }
    }

    private func undoDelete() {
        guard let taskId = deletedTaskId else { return }

        Task { @MainActor in
            do {
                let taskBridge = TaskDataBridge.shared

                if !taskBridge.isInitialized {
                    try await taskBridge.initialize()
                }

                // Restore the task
                try await taskBridge.restoreTask(taskId: taskId, sdId: project.sdId)

                NSLog("[TaskListView] Restored task \(taskId)")

                // Hide toast and clear deleted ID
                withAnimation {
                    showingUndoToast = false
                }
                deletedTaskId = nil

                // Refresh the tasks list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                NSLog("[TaskListView] Error restoring task: \(error)")
                errorMessage = "Could not restore task"
            }
        }
    }
}

/// Button for state filter selection
struct StateFilterButton: View {
    let label: String
    let isSelected: Bool
    let color: Color?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let color = color {
                    Circle()
                        .fill(color)
                        .frame(width: 8, height: 8)
                }
                Text(label)
                    .font(.subheadline)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 6)
            .background(isSelected ? Color.accentColor.opacity(0.2) : Color.secondary.opacity(0.1))
            .foregroundStyle(isSelected ? .primary : .secondary)
            .cornerRadius(8)
        }
    }
}

/// Row view for a single task
struct TaskRowView: View {
    let task: NCTask
    let project: Project

    var state: StateConfig? {
        project.resolveState(stateId: task.stateId)
    }

    var type: TypeConfig? {
        guard let typeId = task.typeId else { return nil }
        return project.types.first { $0.id == typeId }
    }

    var body: some View {
        HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 6) {
                // Header row: slug, priority, state
                HStack(spacing: 8) {
                    Text(task.slugShort)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.secondary.opacity(0.1))
                        .cornerRadius(4)

                    if let priority = task.priority {
                        PriorityIndicator(priority: priority)
                    }

                    Spacer()

                    if let state = state {
                        HStack(spacing: 4) {
                            Circle()
                                .fill(colorFromHex(state.color))
                                .frame(width: 8, height: 8)
                            Text(state.name)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                // Title
                HStack(spacing: 2) {
                    Text(EmojiRenderer.render(task.title.isEmpty ? "Untitled Task" : task.title))
                        .font(.body)
                        .lineLimit(2)

                    if task.hasDescription {
                        Text("*")
                            .font(.body)
                            .foregroundStyle(.secondary)
                    }
                }

                // Type and relationships
                HStack(spacing: 12) {
                    if let type = type {
                        Label {
                            Text(type.name)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        } icon: {
                            Image(systemName: iconIdToSFSymbol(type.icon))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }

                    // Parent indicator (subtask badge)
                    if task.parentTaskId != nil {
                        Label("Subtask", systemImage: "arrow.up.right")
                            .font(.caption)
                            .foregroundStyle(.purple)
                    }

                    if task.childCount > 0 {
                        Label("\(task.childCount)", systemImage: "arrow.down.right")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                    }

                    if task.blockerCount > 0 {
                        Label("\(task.blockerCount)", systemImage: "exclamationmark.triangle")
                            .font(.caption)
                            .foregroundStyle(.orange)
                    }

                    if task.discoveredFromCount > 0 {
                        Label("\(task.discoveredFromCount)", systemImage: "link")
                            .font(.caption)
                            .foregroundStyle(.blue)
                    }
                }
            }
            .padding(.vertical, 4)
        }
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

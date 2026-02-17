import SwiftUI
import GRDB
import Combine

/// Detailed view of a task showing all metadata, content, relationships, and comments
struct TaskDetailView: View {
    let task: Task
    let project: Project

    @State private var contentPreview: String = ""
    @State private var parentTask: Task?
    @State private var childTasks: [Task] = []
    @State private var blockerTasks: [Task] = []
    @State private var discoveredFromTasks: [Task] = []
    @State private var comments: [Comment] = []
    @State private var isLoading = true

    // Editable state
    @State private var editableStateId: String
    @State private var editablePriority: TaskPriority?
    @State private var editableTypeId: String?
    @State private var editableColor: String?
    @State private var errorMessage: String?
    @State private var isUpdating = false

    // Relationship picker sheets
    @State private var showingParentPicker = false
    @State private var showingBlockerPicker = false
    @State private var showingDiscoveredFromPicker = false

    @ObservedObject private var dbManager = DatabaseManager.shared

    init(task: Task, project: Project) {
        self.task = task
        self.project = project
        _editableStateId = State(initialValue: task.stateId)
        _editablePriority = State(initialValue: task.priority)
        _editableTypeId = State(initialValue: task.typeId)
        _editableColor = State(initialValue: task.color)
    }

    var state: StateConfig? {
        project.states.first { $0.id == task.stateId }
    }

    var type: TypeConfig? {
        guard let typeId = task.typeId else { return nil }
        return project.types.first { $0.id == typeId }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                // Task header
                taskHeader

                Divider()

                // Metadata section
                metadataSection

                // Content/Description section
                if !contentPreview.isEmpty {
                    Divider()
                    contentSection
                }

                // Relationships section (always shown for editing)
                Divider()
                relationshipsSection

                // Comments section
                if !comments.isEmpty {
                    Divider()
                    commentsSection
                }
            }
            .padding()
        }
        .navigationTitle("Task Details")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            loadTaskDetails()
        }
    }

    private var taskHeader: some View {
        VStack(alignment: .leading, spacing: 12) {
            // Slug and state
            HStack {
                Text(task.slugShort)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .fontDesign(.monospaced)

                Spacer()

                if let state = state {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(colorFromHex(state.color))
                            .frame(width: 10, height: 10)
                        Text(state.name)
                            .font(.subheadline)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(colorFromHex(state.color).opacity(0.1))
                    .cornerRadius(8)
                }
            }

            // Title
            Text(task.title.isEmpty ? "Untitled Task" : task.title)
                .font(.title2)
                .fontWeight(.semibold)
        }
    }

    private var metadataSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Metadata")
                .font(.headline)

            VStack(spacing: 0) {
                // Project (read-only)
                MetadataRow(label: "Project", value: project.name)

                // State (editable)
                HStack {
                    Text("State")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)

                    Spacer()

                    Picker("", selection: $editableStateId) {
                        ForEach(project.states) { state in
                            HStack(spacing: 6) {
                                Circle()
                                    .fill(colorFromHex(state.color))
                                    .frame(width: 8, height: 8)
                                Text(state.name)
                            }
                            .tag(state.id)
                        }
                    }
                    .pickerStyle(.menu)
                    .disabled(isUpdating)
                    .accessibilityIdentifier("StatePicker")
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .onChange(of: editableStateId) { oldValue, newValue in
                    if oldValue != newValue {
                        updateTaskState(newValue)
                    }
                }

                // Priority (editable)
                HStack {
                    Text("Priority")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)

                    Spacer()

                    Picker("", selection: $editablePriority) {
                        ForEach(TaskPriority.allCases, id: \.self) { priority in
                            Text(priority.displayName).tag(priority as TaskPriority?)
                        }
                    }
                    .pickerStyle(.menu)
                    .disabled(isUpdating)
                    .accessibilityIdentifier("PriorityPicker")
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .onChange(of: editablePriority) { oldValue, newValue in
                    if oldValue != newValue, let priority = newValue {
                        updateTaskPriority(priority.rawValue)
                    }
                }

                // Type (editable)
                if !project.types.isEmpty {
                    HStack {
                        Text("Type")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)

                        Spacer()

                        Picker("", selection: $editableTypeId) {
                            Text("None").tag(nil as String?)
                            ForEach(project.types) { type in
                                HStack {
                                    if let icon = type.icon {
                                        Text(icon)
                                    }
                                    Text(type.name)
                                }
                                .tag(type.id as String?)
                            }
                        }
                        .pickerStyle(.menu)
                        .disabled(isUpdating)
                        .accessibilityIdentifier("TypePicker")
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .onChange(of: editableTypeId) { oldValue, newValue in
                        if oldValue != newValue {
                            updateTaskType(newValue)
                        }
                    }
                }

                // Color (editable)
                HStack {
                    Text("Color")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)

                    Spacer()

                    Picker("", selection: $editableColor) {
                        Text("None").tag(nil as String?)
                        ForEach(TaskColor.allCases, id: \.rawValue) { color in
                            HStack(spacing: 6) {
                                Circle()
                                    .fill(color.color)
                                    .frame(width: 12, height: 12)
                                Text(color.displayName)
                            }
                            .tag(color.rawValue as String?)
                        }
                    }
                    .pickerStyle(.menu)
                    .disabled(isUpdating)
                    .accessibilityIdentifier("ColorPicker")
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .onChange(of: editableColor) { oldValue, newValue in
                    if oldValue != newValue {
                        updateTaskColor(newValue)
                    }
                }

                MetadataRow(label: "Created", value: formatDate(task.createdAt))
                MetadataRow(label: "Modified", value: formatDate(task.modifiedAt))
            }
            .background(Color.secondary.opacity(0.05))
            .cornerRadius(10)

            // Error message
            if let error = errorMessage {
                Text(error)
                    .font(.caption)
                    .foregroundStyle(.red)
                    .padding(.top, 8)
            }
        }
    }

    private var contentSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Description")
                .font(.headline)

            Text(contentPreview)
                .font(.body)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.secondary.opacity(0.05))
                .cornerRadius(10)
        }
    }

    private var relationshipsSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Relationships")
                .font(.headline)

            // Parent task
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Parent Task")
                        .font(.subheadline)
                        .fontWeight(.semibold)
                        .foregroundStyle(.secondary)

                    Spacer()

                    if parentTask != nil {
                        Button {
                            removeParentTask()
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("RemoveParentButton")
                    }
                }

                if let parent = parentTask {
                    VStack(spacing: 0) {
                        NavigationLink(destination: TaskDetailView(task: parent, project: project)) {
                            TaskLinkRow(task: parent, project: project)
                        }
                    }
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(8)
                } else {
                    Button {
                        showingParentPicker = true
                    } label: {
                        HStack {
                            Image(systemName: "plus.circle")
                            Text("Set parent task...")
                        }
                        .font(.subheadline)
                        .foregroundStyle(.blue)
                    }
                    .accessibilityIdentifier("SetParentButton")
                    .padding(.vertical, 8)
                }
            }

            // Subtasks (read-only, tasks become subtasks when they set this task as parent)
            if !childTasks.isEmpty {
                RelationshipGroup(title: "Subtasks", count: childTasks.count) {
                    ForEach(childTasks) { child in
                        NavigationLink(destination: TaskDetailView(task: child, project: project)) {
                            TaskLinkRow(task: child, project: project)
                        }
                    }
                }
            }

            // Blocked by
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Blocked By")
                        .font(.subheadline)
                        .fontWeight(.semibold)
                        .foregroundStyle(.secondary)

                    if !blockerTasks.isEmpty {
                        Text("(\(blockerTasks.count))")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                    }

                    Spacer()

                    Button {
                        showingBlockerPicker = true
                    } label: {
                        Image(systemName: "plus.circle")
                            .foregroundStyle(.blue)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("AddBlockerButton")
                }

                if !blockerTasks.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(blockerTasks) { blocker in
                            HStack(spacing: 0) {
                                NavigationLink(destination: TaskDetailView(task: blocker, project: project)) {
                                    TaskLinkRow(task: blocker, project: project)
                                }

                                Button {
                                    removeBlocker(blocker)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(.secondary)
                                        .padding(.trailing, 12)
                                }
                                .buttonStyle(.plain)
                                .accessibilityIdentifier("RemoveBlocker_\(blocker.id)")
                            }
                        }
                    }
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(8)
                } else {
                    Text("No blockers")
                        .font(.subheadline)
                        .foregroundStyle(.tertiary)
                        .padding(.vertical, 4)
                }
            }

            // Discovered from
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Discovered From")
                        .font(.subheadline)
                        .fontWeight(.semibold)
                        .foregroundStyle(.secondary)

                    if !discoveredFromTasks.isEmpty {
                        Text("(\(discoveredFromTasks.count))")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                    }

                    Spacer()

                    Button {
                        showingDiscoveredFromPicker = true
                    } label: {
                        Image(systemName: "plus.circle")
                            .foregroundStyle(.blue)
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("AddDiscoveredFromButton")
                }

                if !discoveredFromTasks.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(discoveredFromTasks) { source in
                            HStack(spacing: 0) {
                                NavigationLink(destination: TaskDetailView(task: source, project: project)) {
                                    TaskLinkRow(task: source, project: project)
                                }

                                Button {
                                    removeDiscoveredFrom(source)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(.secondary)
                                        .padding(.trailing, 12)
                                }
                                .buttonStyle(.plain)
                                .accessibilityIdentifier("RemoveDiscoveredFrom_\(source.id)")
                            }
                        }
                    }
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(8)
                } else {
                    Text("No source tasks")
                        .font(.subheadline)
                        .foregroundStyle(.tertiary)
                        .padding(.vertical, 4)
                }
            }
        }
        .sheet(isPresented: $showingParentPicker) {
            TaskPickerView(
                mode: .parentSelection(excludeTaskId: task.id),
                currentProjectId: task.projectId,
                onSelect: { selectedTask in
                    setParentTask(selectedTask)
                    showingParentPicker = false
                },
                onCancel: {
                    showingParentPicker = false
                }
            )
        }
        .sheet(isPresented: $showingBlockerPicker) {
            TaskPickerView(
                mode: .blockerSelection(excludeTaskId: task.id),
                currentProjectId: task.projectId,
                onSelect: { selectedTask in
                    addBlocker(selectedTask)
                    showingBlockerPicker = false
                },
                onCancel: {
                    showingBlockerPicker = false
                }
            )
        }
        .sheet(isPresented: $showingDiscoveredFromPicker) {
            TaskPickerView(
                mode: .discoveredFromSelection(excludeTaskId: task.id),
                currentProjectId: task.projectId,
                onSelect: { selectedTask in
                    addDiscoveredFrom(selectedTask)
                    showingDiscoveredFromPicker = false
                },
                onCancel: {
                    showingDiscoveredFromPicker = false
                }
            )
        }
    }

    private var commentsSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Discussion (\(comments.count))")
                .font(.headline)

            if comments.isEmpty {
                Text("No comments yet")
                    .font(.body)
                    .foregroundStyle(.secondary)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(10)
            } else {
                ForEach(comments) { comment in
                    CommentRow(comment: comment)
                }
            }
        }
    }

    private func loadTaskDetails() {
        isLoading = true

        // Load content preview
        if let noteRecord = try? DatabaseManager.shared.getNote(id: task.id) {
            contentPreview = noteRecord.contentPreview
        }

        // Load parent task
        if let parentId = task.parentTaskId {
            if let parentRecord = try? DatabaseManager.shared.getTask(id: parentId) {
                parentTask = Task(from: parentRecord)
            }
        }

        // Load child tasks
        if let children = try? DatabaseManager.shared.getChildTasks(parentId: task.id) {
            childTasks = children.map { Task(from: $0) }
        }

        // Load blocker and discovered-from tasks from CRDT
        loadRelationshipsFromCRDT()

        // Load comments from CRDT
        loadCommentsFromCRDT()

        isLoading = false
    }

    private func loadCommentsFromCRDT() {
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Ensure task is open in CRDT (needed to access comments)
                guard let activeDir = StorageDirectoryManager.shared.activeDirectory,
                      let sdURL = activeDir.url else {
                    return
                }

                _ = try crdtManager.loadTaskInfo(taskId: task.id).taskInfo

                // Get comment threads from CRDT
                let threads = try crdtManager.getCommentThreads(noteId: task.id)
                NSLog("[TaskDetailView] Loaded \(threads.count) comment threads from CRDT")

                // Convert to Comment model
                self.comments = threads.map { thread in
                    Comment(
                        id: thread.id,
                        noteId: thread.noteId,
                        content: thread.content,
                        authorId: thread.authorId,
                        authorName: thread.authorName,
                        createdAt: thread.created,
                        resolved: thread.resolved,
                        replyCount: 0  // Could load replies if needed
                    )
                }
            } catch {
                NSLog("[TaskDetailView] Error loading comments from CRDT: \(error)")
                // Fall back to database
                if let commentRecords = try? DatabaseManager.shared.getComments(noteId: task.id) {
                    self.comments = commentRecords.map { Comment(from: $0) }
                }
            }
        }
    }

    private func loadRelationshipsFromCRDT() {
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Get relationship IDs from CRDT
                let (blockerIds, discoveredFromIds) = try crdtManager.getTaskRelationships(taskId: task.id)

                // Load blocker tasks from database
                var loadedBlockers: [Task] = []
                for blockerId in blockerIds {
                    if let record = try? DatabaseManager.shared.getTask(id: blockerId) {
                        loadedBlockers.append(Task(from: record))
                    }
                }
                blockerTasks = loadedBlockers

                // Load discovered-from tasks from database
                var loadedDiscoveredFrom: [Task] = []
                for sourceId in discoveredFromIds {
                    if let record = try? DatabaseManager.shared.getTask(id: sourceId) {
                        loadedDiscoveredFrom.append(Task(from: record))
                    }
                }
                discoveredFromTasks = loadedDiscoveredFrom

                NSLog("[TaskDetailView] Loaded relationships: \(blockerIds.count) blockers, \(discoveredFromIds.count) discovered-from")
            } catch {
                NSLog("[TaskDetailView] Error loading relationships from CRDT: \(error)")
                // Relationships will just be empty, which is fine
            }
        }
    }

    private func formatDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: date)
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

    private func taskColorToSwiftUI(_ taskColor: String) -> Color {
        switch taskColor.lowercased() {
        case "red": return .red
        case "orange": return .orange
        case "yellow": return .yellow
        case "green": return .green
        case "teal": return .teal
        case "blue": return .blue
        case "purple": return .purple
        case "pink": return .pink
        case "gray": return .gray
        default: return .gray
        }
    }

    // MARK: - Update Methods

    private func updateTaskState(_ stateId: String) {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.updateTaskState(taskId: task.id, stateId: stateId)
                NSLog("[TaskDetailView] Updated task state to: \(stateId)")

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error updating task state: \(error)")
                errorMessage = "Failed to update state"
                isUpdating = false
                // Revert the picker
                editableStateId = task.stateId
            }
        }
    }

    private func updateTaskPriority(_ priority: Int) {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.updateTaskPriority(taskId: task.id, priority: priority)
                NSLog("[TaskDetailView] Updated task priority to: \(priority)")

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error updating task priority: \(error)")
                errorMessage = "Failed to update priority"
                isUpdating = false
                // Revert the picker
                editablePriority = task.priority
            }
        }
    }

    private func updateTaskType(_ typeId: String?) {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.updateTaskType(taskId: task.id, typeId: typeId)
                NSLog("[TaskDetailView] Updated task type to: \(typeId ?? "nil")")

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error updating task type: \(error)")
                errorMessage = "Failed to update type"
                isUpdating = false
                // Revert the picker
                editableTypeId = task.typeId
            }
        }
    }

    private func updateTaskColor(_ color: String?) {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.updateTaskColor(taskId: task.id, color: color)
                NSLog("[TaskDetailView] Updated task color to: \(color ?? "nil")")

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error updating task color: \(error)")
                errorMessage = "Failed to update color"
                isUpdating = false
                // Revert the picker
                editableColor = task.color
            }
        }
    }

    // MARK: - Relationship Methods

    private func setParentTask(_ selectedTask: Task) {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.setTaskParent(taskId: task.id, parentTaskId: selectedTask.id)
                NSLog("[TaskDetailView] Set parent task to: \(selectedTask.id)")

                // Update local state
                parentTask = selectedTask

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error setting parent task: \(error)")
                errorMessage = "Failed to set parent task"
                isUpdating = false
            }
        }
    }

    private func removeParentTask() {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.setTaskParent(taskId: task.id, parentTaskId: nil)
                NSLog("[TaskDetailView] Removed parent task")

                // Update local state
                parentTask = nil

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error removing parent task: \(error)")
                errorMessage = "Failed to remove parent task"
                isUpdating = false
            }
        }
    }

    private func addBlocker(_ selectedTask: Task) {
        // Check if already a blocker
        if blockerTasks.contains(where: { $0.id == selectedTask.id }) {
            return
        }

        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.addBlockingTask(taskId: task.id, blockerTaskId: selectedTask.id)
                NSLog("[TaskDetailView] Added blocker: \(selectedTask.id)")

                // Update local state
                blockerTasks.append(selectedTask)

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error adding blocker: \(error)")
                errorMessage = "Failed to add blocker"
                isUpdating = false
            }
        }
    }

    private func removeBlocker(_ blocker: Task) {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.removeBlockingTask(taskId: task.id, blockerTaskId: blocker.id)
                NSLog("[TaskDetailView] Removed blocker: \(blocker.id)")

                // Update local state
                blockerTasks.removeAll { $0.id == blocker.id }

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error removing blocker: \(error)")
                errorMessage = "Failed to remove blocker"
                isUpdating = false
            }
        }
    }

    private func addDiscoveredFrom(_ selectedTask: Task) {
        // Check if already in discovered-from list
        if discoveredFromTasks.contains(where: { $0.id == selectedTask.id }) {
            return
        }

        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.addDiscoveredFromTask(taskId: task.id, sourceTaskId: selectedTask.id)
                NSLog("[TaskDetailView] Added discovered-from: \(selectedTask.id)")

                // Update local state
                discoveredFromTasks.append(selectedTask)

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error adding discovered-from: \(error)")
                errorMessage = "Failed to add source task"
                isUpdating = false
            }
        }
    }

    private func removeDiscoveredFrom(_ source: Task) {
        errorMessage = nil
        isUpdating = true

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try crdtManager.removeDiscoveredFromTask(taskId: task.id, sourceTaskId: source.id)
                NSLog("[TaskDetailView] Removed discovered-from: \(source.id)")

                // Update local state
                discoveredFromTasks.removeAll { $0.id == source.id }

                // Trigger database refresh
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isUpdating = false
            } catch {
                NSLog("[TaskDetailView] Error removing discovered-from: \(error)")
                errorMessage = "Failed to remove source task"
                isUpdating = false
            }
        }
    }
}

/// Group of related tasks with a title and count
struct RelationshipGroup<Content: View>: View {
    let title: String
    let count: Int
    @ViewBuilder let content: () -> Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(title)
                    .font(.subheadline)
                    .fontWeight(.semibold)
                    .foregroundStyle(.secondary)

                Text("(\(count))")
                    .font(.caption)
                    .foregroundStyle(.tertiary)
            }

            VStack(spacing: 0) {
                content()
            }
            .background(Color.secondary.opacity(0.05))
            .cornerRadius(8)
        }
    }
}

/// Clickable task link with slug, title, and state color
struct TaskLinkRow: View {
    let task: Task
    let project: Project

    var state: StateConfig? {
        project.states.first { $0.id == task.stateId }
    }

    var body: some View {
        HStack(spacing: 12) {
            // State color dot
            if let state = state {
                Circle()
                    .fill(colorFromHex(state.color))
                    .frame(width: 8, height: 8)
            }

            // Slug
            Text(task.slugShort)
                .font(.caption)
                .foregroundStyle(.secondary)
                .fontDesign(.monospaced)

            // Title
            Text(task.title.isEmpty ? "Untitled Task" : task.title)
                .font(.body)
                .foregroundStyle(.primary)
                .lineLimit(1)

            Spacer()

            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundStyle(.tertiary)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(Color.clear)
        .contentShape(Rectangle())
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

/// Row displaying a metadata key-value pair
struct MetadataRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(.secondary)

            Spacer()

            Text(value)
                .font(.subheadline)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
    }
}

/// Simple comment model (minimal for display only)
struct Comment: Identifiable {
    let id: String
    let authorName: String
    let content: String
    let created: Date

    init(from record: CommentRecord) {
        self.id = record.id
        self.authorName = record.authorProfileId // Placeholder, would need profile lookup
        self.content = record.content
        self.created = Date(timeIntervalSince1970: TimeInterval(record.created) / 1000)
    }

    init(id: String, noteId: String, content: String, authorId: String, authorName: String, createdAt: Date, resolved: Bool, replyCount: Int) {
        self.id = id
        self.authorName = authorName
        self.content = content
        self.created = createdAt
    }
}

/// Comment display row
struct CommentRow: View {
    let comment: Comment

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text(comment.authorName)
                    .font(.subheadline)
                    .fontWeight(.semibold)

                Spacer()

                Text(formatRelativeTime(comment.created))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }

            Text(comment.content)
                .font(.body)
        }
        .padding(12)
        .background(Color.secondary.opacity(0.05))
        .cornerRadius(8)
    }

    private func formatRelativeTime(_ date: Date) -> String {
        let now = Date()
        let diff = now.timeIntervalSince(date)
        let minutes = Int(diff / 60)
        let hours = Int(diff / 3600)
        let days = Int(diff / 86400)

        if minutes < 1 { return "Just now" }
        if minutes < 60 { return "\(minutes)m ago" }
        if hours < 24 { return "\(hours)h ago" }
        if days < 7 { return "\(days)d ago" }

        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        return formatter.string(from: date)
    }
}

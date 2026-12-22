import SwiftUI
import GRDB
import Combine
import WebKit
import PhotosUI

/// Detailed view of a task showing all metadata, content, relationships, and comments
struct TaskDetailView: View {
    let task: NCTask
    let project: Project

    @State private var parentTask: NCTask?
    @State private var childTasks: [NCTask] = []
    @State private var blockerTasks: [NCTask] = []
    @State private var discoveredFromTasks: [NCTask] = []
    @State private var commentCount: Int = 0
    @State private var commentThreads: [CommentThread] = []
    @State private var isLoading = true

    // Editor state
    @State private var yjsStateBase64: String?
    @State private var editorWebView: WKWebView?
    @State private var isEditing = false
    @State private var isEditorReady = false
    @State private var sdId: String = ""

    // Photo picker
    @State private var showingImagePicker = false
    @State private var selectedPhoto: PhotosPickerItem?

    // Comment panel
    @State private var showCommentPanel = false
    @State private var showAddCommentInput = false
    @StateObject private var newCommentComposer = CommentComposerModel()

    // Editable metadata state
    @State private var editableTitle: String
    @State private var editableStateId: String
    /// Last state ID known to match storage; lets the picker's onChange tell a user edit
    /// from a refresh we applied ourselves (which must not be written back).
    @State private var syncedStateId: String
    /// Last state ID read back from storage. A read equal to this is not a change; it may be a stale
    /// cache read right after a local write (which must not revert the picker).
    @State private var lastStoredStateId: String
    @State private var editablePriority: TaskPriority?
    /// Last priority a picker change we made ourselves settled on; see `syncedStateId` for why this exists.
    @State private var syncedPriority: TaskPriority?
    /// Last priority read back from storage; see `lastStoredStateId` for why this exists.
    @State private var lastStoredPriority: TaskPriority?
    @State private var editableTypeIds: [String]
    /// Last typeIds read back from storage; see `lastStoredStateId` for why this exists.
    @State private var lastStoredTypeIds: [String]
    @State private var showingTypePicker = false
    @State private var errorMessage: String?
    /// Fields with a local write currently in flight. Gated per-field so one write finishing
    /// can't be mistaken for another field's write being safe to overwrite with a storage read.
    @State private var updatingFields: Set<UpdatingField> = []
    /// Last title read back from storage; see `lastStoredStateId` for why this exists.
    @State private var lastStoredTitle: String

    /// Whether any tracked field has a local write in flight. Used to disable the State/Priority/
    /// Type pickers while any of this screen's writes — including relationship/project-move edits
    /// that don't participate in `refreshEditableFieldsFromStorage` — are in progress.
    private var isUpdating: Bool { !updatingFields.isEmpty }

    // Move to project
    @State private var showingMoveToProject = false
    @State private var availableProjects: [Project] = []
    @State private var selectedTargetProjectId: String?

    // Relationship picker sheets
    @State private var showingParentPicker = false
    @State private var showingBlockerPicker = false
    @State private var showingDiscoveredFromPicker = false

    // Remote deletion
    @State private var showDeletedAlert = false
    // Search state
    @State private var showSearchPanel = false
    @State private var searchText = ""
    @State private var searchMatchCurrent = 0
    @State private var searchMatchTotal = 0
    @State private var searchCaseSensitive = false

    // Toolbar delete
    @State private var showingDeleteConfirmation = false

    // Link navigation callbacks (forwarded to TipTapWebView)
    let onNoteLinkClicked: ((String, String?) -> Void)?
    let onTaskLinkClicked: ((String) -> Void)?
    let onFolderLinkClicked: ((String) -> Void)?

    @Environment(\.dismiss) private var dismiss
    @ObservedObject private var dbManager = DatabaseManager.shared
    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @AppStorage("bodyFontFamily") private var bodyFontFamily: BodyFontFamily = .system

    init(
        task: NCTask,
        project: Project,
        onNoteLinkClicked: ((String, String?) -> Void)? = nil,
        onTaskLinkClicked: ((String) -> Void)? = nil,
        onFolderLinkClicked: ((String) -> Void)? = nil
    ) {
        self.task = task
        self.project = project
        self.onNoteLinkClicked = onNoteLinkClicked
        self.onTaskLinkClicked = onTaskLinkClicked
        self.onFolderLinkClicked = onFolderLinkClicked
        _editableTitle = State(initialValue: task.title)
        _editableStateId = State(initialValue: task.stateId)
        _syncedStateId = State(initialValue: task.stateId)
        _lastStoredStateId = State(initialValue: task.stateId)
        _editablePriority = State(initialValue: task.priority)
        _syncedPriority = State(initialValue: task.priority)
        _lastStoredPriority = State(initialValue: task.priority)
        _editableTypeIds = State(initialValue: task.typeIds)
        _lastStoredTypeIds = State(initialValue: task.typeIds)
        _lastStoredTitle = State(initialValue: task.title)
    }

    var state: StateConfig? {
        project.resolveState(stateId: editableStateId)
    }

    var type: TypeConfig? {
        guard let typeId = task.typeIds.first else { return nil }
        return project.types.first { $0.id == typeId }
    }

    var body: some View {
        VStack(spacing: 0) {
            if isLoading {
                ProgressView("Loading task...")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                // Formatting toolbar - only show when editing
                if isEditing {
                    EditorFormattingToolbar(webView: editorWebView, onInsertImage: {
                        showingImagePicker = true
                    }, onOpenSearch: {
                        showSearchPanel = true
                    })
                }

                // Search panel
                if showSearchPanel {
                    EditorSearchPanel(
                        searchText: $searchText,
                        currentMatch: searchMatchCurrent,
                        totalMatches: searchMatchTotal,
                        isCaseSensitive: $searchCaseSensitive,
                        webView: editorWebView,
                        onClose: {
                            showSearchPanel = false
                            searchText = ""
                            TipTapWebView.clearSearch(in: editorWebView)
                        }
                    )
                }

                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        // Task header
                        taskHeader

                        Divider()

                        // Metadata section
                        metadataSection

                        // Content/Description section with TipTap editor
                        Divider()
                        contentSection

                        // Relationships section (always shown for editing)
                        Divider()
                        relationshipsSection

                        // Comments section
                        Divider()
                        commentsSection
                    }
                    .padding()
                }
            }
        }
        .navigationTitle("Task Details")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            // Hidden Cmd+F shortcut for hardware keyboard users
            ToolbarItem(placement: .keyboard) {
                Button(action: { showSearchPanel = true }) {
                    EmptyView()
                }
                .keyboardShortcut("f", modifiers: .command)
            }

            ToolbarItemGroup(placement: .primaryAction) {
                // Edit/Done toggle
                if yjsStateBase64 != nil {
                    Button(action: toggleEditMode) {
                        Label(
                            isEditing ? "Done" : "Edit",
                            systemImage: isEditing ? "checkmark" : "pencil"
                        )
                    }
                }

                Menu {
                    Button(action: { showSearchPanel = true }) {
                        Label("Find in Task", systemImage: "magnifyingglass")
                    }
                    Button(action: { showCommentPanel = true }) {
                        Label("Comments", systemImage: "bubble.left.and.text.bubble.right")
                    }
                    Divider()
                    Button(action: { loadProjectsAndShowMoveSheet() }) {
                        Label("Move to Project...", systemImage: "arrow.right.doc.on.clipboard")
                    }
                    Button(role: .destructive, action: { showingDeleteConfirmation = true }) {
                        Label("Delete", systemImage: "trash")
                    }
                } label: {
                    Label("More", systemImage: "ellipsis.circle")
                }
                .confirmationDialog(
                    "Move task to Recently Deleted?",
                    isPresented: $showingDeleteConfirmation,
                    titleVisibility: .visible
                ) {
                    Button("Delete", role: .destructive) {
                        deleteTask()
                    }
                    Button("Cancel", role: .cancel) {}
                }
            }
        }
        .onAppear {
            loadTaskDetails()
            #if DEBUG
            simulateRemoteStateChangeIfRequested()
            simulateRemoteTitleChangeIfRequested()
            simulateRemotePriorityChangeIfRequested()
            simulateRemoteTypeIdsChangeIfRequested()
            #endif
        }
        .onDisappear {
            // Commit title if user was still editing
            if isEditing {
                commitTitleChange()
            }

            // Trigger flush (fire-and-forget). The JS auto-save handler will
            // write a log file if there are pending changes. We can't await here
            // because the Coordinator (message handler) is about to be deallocated.
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.flushPendingChanges()") { _, _ in }
            }

            // Save snapshot from current JSContext state (may be slightly stale
            // if the flush above hasn't completed, but auto-save log files written
            // during editing fill the gap on next load).
            if !sdId.isEmpty {
                Task { await TaskDataBridge.shared.saveTaskSnapshotAndUpdateMetadata(taskId: task.id, sdId: sdId) }
            }

            Task { await TaskDataBridge.shared.closeTask(taskId: task.id) }
            NoteEditorBridge.shared.unregisterEditor()
        }
        .onReceive(NotificationCenter.default.publisher(for: .tasksDidChange)) { _ in
            checkIfTaskDeleted()
            refreshEditableFieldsFromStorage()
        }
        .alert("Task Deleted", isPresented: $showDeletedAlert) {
            Button("OK") { dismiss() }
        } message: {
            Text("This task was deleted on another device.")
        }
        .photosPicker(isPresented: $showingImagePicker, selection: $selectedPhoto, matching: .images)
        .onChange(of: selectedPhoto) { _, newValue in
            if let photo = newValue {
                handleSelectedPhoto(photo)
            }
        }
        .sheet(isPresented: $showCommentPanel) {
            CommentPanelView(noteId: task.id, sdId: sdId, itemType: "task")
        }
        .sheet(isPresented: $showingMoveToProject) {
            MoveToProjectSheet(
                task: task,
                currentProject: project,
                availableProjects: availableProjects,
                onMove: { targetProject, stateId, typeId in
                    moveTaskToProject(
                        targetProjectId: targetProject.id,
                        stateId: stateId,
                        typeId: typeId,
                        folderId: targetProject.defaultFolderId
                    )
                    showingMoveToProject = false
                },
                onCancel: { showingMoveToProject = false }
            )
        }
    }

    private var taskHeader: some View {
        VStack(alignment: .leading, spacing: 12) {
            // Slug and state
            HStack {
                Text(task.slugShort)
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .fontDesign(.monospaced)
                    .accessibilityIdentifier("TaskHeaderSlug")

                Spacer()

                if let state = state {
                    HStack(spacing: 6) {
                        Circle()
                            .fill(colorFromHex(state.color))
                            .frame(width: 10, height: 10)
                        Text(state.name)
                            .font(.subheadline)
                            .accessibilityIdentifier("StateIndicator")
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(colorFromHex(state.color).opacity(0.1))
                    .cornerRadius(8)
                }
            }

            // Title — editable when in edit mode
            if isEditing {
                EmojiTitleTextField(
                    placeholder: "Task title",
                    text: $editableTitle,
                    font: .title2,
                    fontWeight: .semibold
                )
                .accessibilityIdentifier("TaskTitleField")
            } else {
                Text(EmojiRenderer.render(editableTitle.isEmpty ? "Untitled Task" : editableTitle))
                    .font(.title2)
                    .fontWeight(.semibold)
                    .accessibilityIdentifier("TaskTitleDisplay")
            }
        }
        .padding(.leading, 12)
        .overlay(alignment: .leading) {
            // State colour stripe (GH #52). Decorative: the state name is already
            // exposed by the StateIndicator text above.
            if let hex = Self.stateStripeHex(project: project, stateId: editableStateId) {
                Rectangle()
                    .fill(colorFromHex(hex))
                    .frame(width: 4)
                    .accessibilityHidden(true)
            }
        }
    }

    /// Hex colour of the state stripe for a task state, falling back to the
    /// project's default state for unknown IDs. Nil when the project has no states.
    static func stateStripeHex(project: Project, stateId: String) -> String? {
        project.resolveState(stateId: stateId)?.color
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
                        .foregroundStyle(.ncSecondary)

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
                    if oldValue != newValue && newValue != syncedStateId {
                        updateTaskState(newValue)
                    }
                }

                // Priority (editable)
                HStack {
                    Text("Priority")
                        .font(.subheadline)
                        .foregroundStyle(.ncSecondary)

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
                    if oldValue != newValue, newValue != syncedPriority, let priority = newValue {
                        updateTaskPriority(priority.rawValue)
                    }
                }

                // Type (editable, multi-select)
                if !project.types.isEmpty {
                    Button {
                        showingTypePicker = true
                    } label: {
                        HStack {
                            Text("Type")
                                .font(.subheadline)
                                .foregroundStyle(.ncSecondary)

                            Spacer()

                            let selectedNames = editableTypeIds.compactMap { id in
                                project.types.first { $0.id == id }?.name
                            }
                            Text(selectedNames.isEmpty ? "None" : selectedNames.joined(separator: ", "))
                                .font(.subheadline)
                                .foregroundStyle(.primary)

                            Image(systemName: "chevron.up.chevron.down")
                                .font(.caption)
                                .foregroundStyle(.ncSecondary)
                        }
                        .padding(.horizontal, 12)
                        .padding(.vertical, 10)
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .disabled(isUpdating)
                    .accessibilityIdentifier("TypePicker")
                    .buttonStyle(.plain)
                    .sheet(isPresented: $showingTypePicker) {
                        TypeMultiSelectSheet(
                            types: project.types,
                            selectedTypeIds: editableTypeIds
                        ) { newTypeIds in
                            if newTypeIds != editableTypeIds {
                                editableTypeIds = newTypeIds
                                updateTaskTypes(newTypeIds)
                            }
                        }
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

            if yjsStateBase64 != nil {
                TipTapWebView(
                    noteId: task.id,
                    sdId: sdId,
                    itemType: "task",
                    yjsStateBase64: yjsStateBase64,
                    bodyFontFamilyCss: bodyFontFamily.cssValue,
                    webViewBinding: $editorWebView,
                    onReady: handleEditorReady,
                    onNoteLinkClicked: onNoteLinkClicked,
                    onTaskLinkClicked: onTaskLinkClicked,
                    onFolderLinkClicked: onFolderLinkClicked,
                    onSearchMatchUpdate: { current, total in
                        searchMatchCurrent = current
                        searchMatchTotal = total
                    }
                )
                .frame(minHeight: 200)
                .cornerRadius(10)
            } else {
                Text("No content")
                    .font(.body)
                    .foregroundStyle(.ncSecondary)
                    .padding(12)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(10)
            }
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
                        .foregroundStyle(.ncSecondary)

                    Spacer()

                    if parentTask != nil {
                        Button {
                            removeParentTask()
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .foregroundStyle(.ncSecondary)
                        }
                        .buttonStyle(.plain)
                        .accessibilityIdentifier("RemoveParentButton")
                        .accessibilityLabel("Remove parent task")
                        .accessibilityHint("Removes the parent task relationship")
                    }
                }

                if let parent = parentTask {
                    VStack(spacing: 0) {
                        NavigationLink(destination: TaskDetailView(task: parent, project: project)) {
                            TaskLinkRow(task: parent, project: project)
                        }
                        .accessibilityHint("Tap to view parent task")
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
                    .accessibilityHint("Opens a picker to select a parent task for this task")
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
                        .foregroundStyle(.ncSecondary)

                    if !blockerTasks.isEmpty {
                        Text("(\(blockerTasks.count))")
                            .font(.caption)
                            .foregroundStyle(.ncTertiary)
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
                    .accessibilityLabel("Add blocker")
                    .accessibilityHint("Opens a picker to select a task that blocks this task")
                }

                if !blockerTasks.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(blockerTasks) { blocker in
                            HStack(spacing: 0) {
                                NavigationLink(destination: TaskDetailView(task: blocker, project: project)) {
                                    TaskLinkRow(task: blocker, project: project)
                                }
                                .accessibilityHint("Tap to view blocker task")

                                Button {
                                    removeBlocker(blocker)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(.ncSecondary)
                                        .padding(.trailing, 12)
                                }
                                .buttonStyle(.plain)
                                .accessibilityIdentifier("RemoveBlocker_\(blocker.id)")
                                .accessibilityLabel("Remove blocker")
                                .accessibilityHint("Removes this task as a blocker")
                            }
                        }
                    }
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(8)
                } else {
                    Text("No blockers")
                        .font(.subheadline)
                        .foregroundStyle(.ncTertiary)
                        .padding(.vertical, 4)
                }
            }

            // Discovered from
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Discovered From")
                        .font(.subheadline)
                        .fontWeight(.semibold)
                        .foregroundStyle(.ncSecondary)

                    if !discoveredFromTasks.isEmpty {
                        Text("(\(discoveredFromTasks.count))")
                            .font(.caption)
                            .foregroundStyle(.ncTertiary)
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
                    .accessibilityLabel("Add discovered-from source")
                    .accessibilityHint("Opens a picker to select a task this was discovered from")
                }

                if !discoveredFromTasks.isEmpty {
                    VStack(spacing: 0) {
                        ForEach(discoveredFromTasks) { source in
                            HStack(spacing: 0) {
                                NavigationLink(destination: TaskDetailView(task: source, project: project)) {
                                    TaskLinkRow(task: source, project: project)
                                }
                                .accessibilityHint("Tap to view source task")

                                Button {
                                    removeDiscoveredFrom(source)
                                } label: {
                                    Image(systemName: "xmark.circle.fill")
                                        .foregroundStyle(.ncSecondary)
                                        .padding(.trailing, 12)
                                }
                                .buttonStyle(.plain)
                                .accessibilityIdentifier("RemoveDiscoveredFrom_\(source.id)")
                                .accessibilityLabel("Remove source task")
                                .accessibilityHint("Removes this task as a discovered-from source")
                            }
                        }
                    }
                    .background(Color.secondary.opacity(0.05))
                    .cornerRadius(8)
                } else {
                    Text("No source tasks")
                        .font(.subheadline)
                        .foregroundStyle(.ncTertiary)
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
            HStack {
                Text("Discussion")
                    .font(.headline)

                if commentCount > 0 {
                    Text("(\(commentCount))")
                        .font(.subheadline)
                        .foregroundStyle(.ncSecondary)
                }

                Spacer()
            }

            // Add comment input
            HStack(alignment: .bottom) {
                CommentComposerView(model: newCommentComposer, placeholder: "Add a comment...", ariaLabel: "New comment",
                                    imageContext: CommentImageContext(itemType: "task", itemId: task.id, sdId: sdId))

                Button {
                    Task { await submitNewComment() }
                } label: {
                    Image(systemName: "paperplane.fill")
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .disabled(newCommentComposer.isEmpty)
                .accessibilityLabel("Send comment")
                .accessibilityHint("Submits the comment")
            }

            if commentThreads.isEmpty {
                Text("No comments yet")
                    .font(.subheadline)
                    .foregroundStyle(.ncTertiary)
                    .padding(.vertical, 4)
            } else {
                // Show all comment threads inline
                ForEach(commentThreads) { thread in
                    CommentThreadRow(
                        thread: thread,
                        noteId: task.id,
                        sdId: sdId,
                        itemType: "task",
                        actions: CommentThreadRowActions(
                            onResolveToggle: { Task { await resolveCommentThread(thread) } },
                            onDelete: { Task { await deleteCommentThread(thread) } }
                            // onReplyDraftChanged intentionally omitted (GH #79): this
                            // "Discussion" section is inline in the task detail scroll
                            // content, not inside a dismissible sheet, so there's no Done/
                            // swipe-dismiss action here that could discard an unsaved reply
                            // draft without warning.
                        )
                    )
                    if thread.id != commentThreads.last?.id {
                        Divider()
                    }
                }
            }
        }
    }

    private func deleteTask() {
        Task { @MainActor in
            do {
                let taskBridge = TaskDataBridge.shared
                if !taskBridge.isInitialized {
                    try await taskBridge.initialize()
                }
                try await taskBridge.deleteTask(taskId: task.id, sdId: task.sdId)
                NSLog("[TaskDetailView] Deleted task \(task.id)")
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                dismiss()
            } catch {
                NSLog("[TaskDetailView] Error deleting task: \(error)")
                errorMessage = "Could not delete task"
            }
        }
    }

    private func checkIfTaskDeleted() {
        guard dbManager.isInitialized else { return }
        do {
            let noteRecord = try dbManager.fetchNote(id: task.id)
            if noteRecord == nil || noteRecord!.deleted {
                showDeletedAlert = true
            }
        } catch {
            print("[TaskDetailView] Error checking task deletion: \(error)")
        }
    }

    /// A field with a local write currently in flight. Tracked individually (rather than one
    /// shared "is anything updating" flag) so one write finishing can't be mistaken for a
    /// different field's write being safe to overwrite with a storage read.
    enum UpdatingField: Hashable {
        case state, priority, typeIds, title
        /// Writes that don't participate in `refreshEditableFieldsFromStorage` (relationships,
        /// project moves) but still disable the State/Priority/Type pickers while in flight.
        case other
    }

    /// The 4 fields `refreshEditableFieldsFromStorage` reconciles against storage, as currently
    /// shown on screen (or last known to match storage).
    struct TrackedFields: Equatable {
        var stateId: String
        var priority: TaskPriority?
        var typeIds: [String]
        var title: String
    }

    /// The same 4 fields as read back from storage. `nil` for `stateId`/`title` means storage
    /// couldn't supply a value, as opposed to an empty string, which is a value.
    struct StoredFields: Equatable {
        var stateId: String?
        var priority: TaskPriority?
        var typeIds: [String]
        var title: String?
    }

    /// Result of reconciling `TrackedFields` against `StoredFields`: `nil` means "keep the
    /// current value", matching each field's individual `xToApply` function.
    struct FieldsToApply {
        var stateId: String?
        var priority: TaskPriority??
        var typeIds: [String]?
        var title: String?
    }

    /// Reconcile all 4 tracked fields against storage in one pass, gating each one by its own
    /// membership in `updatingFields` rather than a single shared flag.
    static func fieldsToApply(
        current: TrackedFields, stored: StoredFields, lastStored: TrackedFields,
        updatingFields: Set<UpdatingField>, isEditingTitle: Bool
    ) -> FieldsToApply {
        FieldsToApply(
            stateId: stateToApply(
                current: current.stateId, stored: stored.stateId, lastStored: lastStored.stateId,
                isUpdating: updatingFields.contains(.state)),
            priority: priorityToApply(
                current: current.priority, stored: stored.priority, lastStored: lastStored.priority,
                isUpdating: updatingFields.contains(.priority)),
            typeIds: typeIdsToApply(
                current: current.typeIds, stored: stored.typeIds, lastStored: lastStored.typeIds,
                isUpdating: updatingFields.contains(.typeIds)),
            title: titleToApply(
                current: current.title, stored: stored.title, lastStored: lastStored.title,
                isUpdating: updatingFields.contains(.title), isEditing: isEditingTitle))
    }

    /// State to show after storage changed under us (an agent, the CLI, or sync), or nil to keep the current one.
    static func stateToApply(current: String, stored: String?, lastStored: String, isUpdating: Bool) -> String? {
        guard !isUpdating, let stored, !stored.isEmpty, stored != current, stored != lastStored else { return nil }
        return stored
    }

    /// Priority to show after storage changed under us, or nil to keep the current one.
    /// The outer optional is "no change"; the inner optional is the value to apply, which may
    /// itself be nil — storage clearing the priority remotely is a legitimate change to apply,
    /// distinct from "nothing changed".
    static func priorityToApply(
        current: TaskPriority?, stored: TaskPriority?, lastStored: TaskPriority?, isUpdating: Bool
    ) -> TaskPriority?? {
        guard !isUpdating, stored != current, stored != lastStored else { return nil }
        return stored
    }

    /// TypeIds to show after storage changed under us, or nil to keep the current ones.
    /// Compared as sets: storage/CRDT order isn't guaranteed to match the UI's.
    static func typeIdsToApply(
        current: [String], stored: [String], lastStored: [String], isUpdating: Bool
    ) -> [String]? {
        guard !isUpdating, Set(stored) != Set(current), Set(stored) != Set(lastStored) else { return nil }
        return stored
    }

    /// Title to show after storage changed under us, or nil to keep the current one.
    /// Also ignored while the user is actively editing, so a remote change can't clobber a keystroke.
    /// A remotely-cleared title (empty string) is applied, consistent with how `priorityToApply`/
    /// `typeIdsToApply` apply their own "cleared" values.
    static func titleToApply(
        current: String, stored: String?, lastStored: String, isUpdating: Bool, isEditing: Bool
    ) -> String? {
        guard !isUpdating, !isEditing, let stored, stored != current, stored != lastStored else {
            return nil
        }
        return stored
    }

    #if DEBUG
    /// UI-test hook: UI tests run in another process and cannot change storage under an open screen,
    /// so this flag does what a sync / agent write does: updates the task's state in the DB, then posts
    /// `.tasksDidChange`.
    private func simulateRemoteStateChangeIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains("--test-simulate-remote-state-change") else { return }
        let taskId = task.id
        let currentStateId = editableStateId
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(4))
            // A different state *name*, so the change is visible (the task's stored ID may not be in the list).
            let currentName = project.resolveState(stateId: currentStateId)?.name
            guard let target = project.states.first(where: { $0.id != currentStateId && $0.name != currentName }) else { return }
            try? dbManager.updateTaskState(id: taskId, stateId: target.id)
            NotificationCenter.default.post(name: .tasksDidChange, object: nil)
        }
    }

    /// UI-test hook: see `simulateRemoteStateChangeIfRequested`.
    private func simulateRemoteTitleChangeIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains("--test-simulate-remote-title-change") else { return }
        let taskId = task.id
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(4))
            try? dbManager.updateTaskTitle(id: taskId, title: "Remotely changed title")
            NotificationCenter.default.post(name: .tasksDidChange, object: nil)
        }
    }

    /// UI-test hook: see `simulateRemoteStateChangeIfRequested`.
    private func simulateRemotePriorityChangeIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains("--test-simulate-remote-priority-change") else { return }
        let taskId = task.id
        let currentPriority = editablePriority
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(4))
            let target = TaskPriority.allCases.first { $0 != currentPriority } ?? .medium
            try? dbManager.updateTaskPriority(id: taskId, priority: target.rawValue)
            NotificationCenter.default.post(name: .tasksDidChange, object: nil)
        }
    }

    /// UI-test hook: see `simulateRemoteStateChangeIfRequested`.
    private func simulateRemoteTypeIdsChangeIfRequested() {
        guard ProcessInfo.processInfo.arguments.contains("--test-simulate-remote-typeids-change") else { return }
        let taskId = task.id
        let currentTypeIds = Set(editableTypeIds)
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(4))
            guard let target = project.types.first(where: { !currentTypeIds.contains($0.id) }) else { return }
            try? dbManager.updateTaskTypes(id: taskId, typeIds: [target.id])
            NotificationCenter.default.post(name: .tasksDidChange, object: nil)
        }
    }
    #endif

    /// Pick up a state/title/priority/typeIds change made outside this screen (an agent, the CLI,
    /// or sync from another device) so the open screen stays current.
    private func refreshEditableFieldsFromStorage() {
        guard dbManager.isInitialized else { return }
        do {
            guard let record = try dbManager.getTask(id: task.id) else { return }
            let stored = NCTask(from: record)

            let current = TrackedFields(
                stateId: editableStateId, priority: editablePriority, typeIds: editableTypeIds, title: editableTitle)
            let lastStored = TrackedFields(
                stateId: lastStoredStateId, priority: lastStoredPriority, typeIds: lastStoredTypeIds, title: lastStoredTitle)
            let storedFields = StoredFields(
                stateId: stored.stateId, priority: stored.priority, typeIds: stored.typeIds, title: stored.title)

            let toApply = Self.fieldsToApply(
                current: current, stored: storedFields, lastStored: lastStored,
                updatingFields: updatingFields, isEditingTitle: isEditing)

            // Record what storage holds per field, but not mid-write for that field: a remote
            // change landing then must still be seen once the write completes.
            if !updatingFields.contains(.state) { lastStoredStateId = stored.stateId }
            if let newState = toApply.stateId {
                syncedStateId = newState
                editableStateId = newState
            }

            if !updatingFields.contains(.priority) { lastStoredPriority = stored.priority }
            if let newPriority = toApply.priority {
                syncedPriority = newPriority
                editablePriority = newPriority
            }

            if !updatingFields.contains(.typeIds) { lastStoredTypeIds = stored.typeIds }
            if let newTypeIds = toApply.typeIds {
                editableTypeIds = newTypeIds
            }

            if !updatingFields.contains(.title) { lastStoredTitle = stored.title }
            if let newTitle = toApply.title {
                editableTitle = newTitle
            }
        } catch {
            print("[TaskDetailView] Error refreshing task fields: \(error)")
        }
    }

    private func loadTaskDetails() {
        isLoading = true

        // Use the task's own SD, not the active directory.
        // ae62c602 fixed all write paths; this fixes the read path missed in that commit.
        sdId = task.sdId

        // Load parent task
        if let parentId = task.parentTaskId {
            if let parentRecord = try? DatabaseManager.shared.getTask(id: parentId) {
                parentTask = NCTask(from: parentRecord)
            }
        }

        // Load child tasks
        if let children = try? DatabaseManager.shared.getChildTasks(parentId: task.id) {
            childTasks = children.map { NCTask(from: $0) }
        }

        // Load blocker and discovered-from tasks from CRDT
        loadRelationships()

        // Load task content for TipTap editor
        loadTaskForEditor()
    }

    private func loadTaskForEditor() {
        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                guard !sdId.isEmpty else {
                    NSLog("[TaskDetailView] No active SD for task editor")
                    isLoading = false
                    return
                }

                let state = try await bridge.loadTaskStateForEditor(taskId: task.id, sdId: sdId)
                yjsStateBase64 = state

                // Load comment count while doc is open
                loadCommentCount()

                isLoading = false
            } catch {
                NSLog("[TaskDetailView] Error loading task for editor: \(error)")
                errorMessage = "Could not load task content"
                isLoading = false
            }
        }
    }

    /// Load comments from DB cache (ADR/architecture/data-flow.md)
    private func loadCommentCount() {
        do {
            let records = try DatabaseManager.shared.getCommentThreads(noteId: task.id)
            commentThreads = records.map { TaskDataBridge.recordToThread($0) }
            commentThreads.sort { $0.created > $1.created }
            commentCount = commentThreads.count
            NSLog("[TaskDetailView] Loaded \(commentCount) comment threads from DB")
        } catch {
            NSLog("[TaskDetailView] Error loading comments: \(error)")
            commentCount = 0
            commentThreads = []
        }
    }

    private func submitNewComment() async {
        guard let contentJson = await newCommentComposer.contentJson() else { return }

        let input = CommentThreadInput(
            noteId: task.id,
            anchorStartBase64: "",
            anchorEndBase64: "",
            originalText: "",
            authorId: ProfileID.shared.id,
            authorName: "You",
            authorHandle: "@me",
            content: "",
            contentJson: contentJson
        )

        do {
            let threadId = try await TaskDataBridge.shared.addCommentThread(noteId: task.id, thread: input, sdId: sdId, itemType: "task")

            // Write-through: insert into DB cache
            let now = Date()
            let record = CommentThreadRecord(
                id: threadId,
                noteId: task.id,
                anchorStart: Data(),
                anchorEnd: Data(),
                originalText: "",
                authorId: ProfileID.shared.id,
                authorName: "You",
                authorHandle: "@me",
                content: "",
                contentJson: contentJson,
                created: Int64(now.timeIntervalSince1970 * 1000),
                modified: Int64(now.timeIntervalSince1970 * 1000),
                resolved: false,
                resolvedBy: nil,
                resolvedAt: nil
            )
            try? DatabaseManager.shared.upsertCommentThread(record)

            newCommentComposer.clear()
            loadCommentCount()
            notifyAndSync()
            NSLog("[TaskDetailView] Added new comment thread")
        } catch {
            NSLog("[TaskDetailView] Error adding comment: \(error)")
            errorMessage = "Failed to add comment"
        }
    }

    @MainActor
    private func resolveCommentThread(_ thread: CommentThread) async {
        let updates = CommentThreadUpdate(
            resolved: !thread.resolved,
            resolvedBy: thread.resolved ? nil : ProfileID.shared.id,
            resolvedAt: thread.resolved ? nil : Date()
        )

        do {
            try await TaskDataBridge.shared.updateCommentThread(
                noteId: task.id,
                threadId: thread.id,
                updates: updates,
                sdId: sdId,
                itemType: "task"
            )

            let now = Date()
            var updatedRecord = TaskDataBridge.threadToRecord(thread)
            updatedRecord.resolved = !thread.resolved
            updatedRecord.resolvedBy = thread.resolved ? nil : ProfileID.shared.id
            updatedRecord.resolvedAt = thread.resolved ? nil : Int64(now.timeIntervalSince1970 * 1000)
            updatedRecord.modified = Int64(now.timeIntervalSince1970 * 1000)
            try? DatabaseManager.shared.upsertCommentThread(updatedRecord)

            loadCommentCount()
        } catch {
            NSLog("[TaskDetailView] Error resolving comment: \(error)")
            errorMessage = error.localizedDescription
        }
    }

    @MainActor
    private func deleteCommentThread(_ thread: CommentThread) async {
        do {
            try await TaskDataBridge.shared.deleteCommentThread(noteId: task.id, threadId: thread.id, sdId: sdId, itemType: "task")

            try? DatabaseManager.shared.deleteCommentRepliesForThread(threadId: thread.id)
            try? DatabaseManager.shared.deleteCommentThread(id: thread.id)

            commentThreads.removeAll { $0.id == thread.id }
            commentCount = commentThreads.count
        } catch {
            NSLog("[TaskDetailView] Error deleting comment: \(error)")
            errorMessage = error.localizedDescription
        }
    }

    /// Load relationships from DB cache (ADR/architecture/data-flow.md)
    private func loadRelationships() {
        do {
            let dbManager = DatabaseManager.shared
            let blockerIds = try dbManager.getBlockerTaskIds(taskId: task.id)
            let discoveredFromIds = try dbManager.getDiscoveredFromTaskIds(taskId: task.id)

            // Load blocker tasks from database
            var loadedBlockers: [NCTask] = []
            for blockerId in blockerIds {
                if let record = try? dbManager.getTask(id: blockerId) {
                    loadedBlockers.append(NCTask(from: record))
                }
            }
            blockerTasks = loadedBlockers

            // Load discovered-from tasks from database
            var loadedDiscoveredFrom: [NCTask] = []
            for sourceId in discoveredFromIds {
                if let record = try? dbManager.getTask(id: sourceId) {
                    loadedDiscoveredFrom.append(NCTask(from: record))
                }
            }
            discoveredFromTasks = loadedDiscoveredFrom

            NSLog("[TaskDetailView] Loaded relationships from DB: \(blockerIds.count) blockers, \(discoveredFromIds.count) discovered-from")
        } catch {
            NSLog("[TaskDetailView] Error loading relationships: \(error)")
            // Relationships will just be empty, which is fine
        }
    }

    private func formatDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: date)
    }

    /// Write-through: sync current local relationship state to DB
    private func syncRelationshipsToDb() {
        let blockerIds = blockerTasks.map { $0.id }
        let discoveredFromIds = discoveredFromTasks.map { $0.id }
        try? DatabaseManager.shared.syncTaskRelationships(
            taskId: task.id,
            blockerIds: blockerIds,
            discoveredFromIds: discoveredFromIds
        )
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

    // MARK: - Editor Lifecycle

    private func handleEditorReady() {
        isEditorReady = true
        editorWebView?.evaluateJavaScript("NoteCoveEditor.setEditable(\(isEditing))") { _, _ in }
        if let webView = editorWebView {
            NoteEditorBridge.shared.registerEditor(webView: webView, noteId: task.id, sdId: task.sdId)
        }
    }

    /// Persist the title if the user changed it
    private func commitTitleChange() {
        let newTitle = editableTitle.trimmingCharacters(in: .whitespacesAndNewlines)
        // Compare against the rendered version of the stored title: editableTitle is rendered
        // (emoji chars) while task.title may still contain shortcodes from desktop sync.
        guard newTitle != EmojiRenderer.render(task.title) else { return }

        updatingFields.insert(.title)
        Task { @MainActor in
            do {
                try await TaskDataBridge.shared.updateTaskTitle(taskId: task.id, sdId: task.sdId, title: newTitle)
                NSLog("[TaskDetailView] Updated title to: \(newTitle)")
                notifyAndSync()
                updatingFields.remove(.title)
            } catch {
                NSLog("[TaskDetailView] Error updating title: \(error)")
                errorMessage = "Failed to update title"
                updatingFields.remove(.title)
            }
        }
    }

    private func toggleEditMode() {
        if isEditing {
            // Commit title change if modified
            commitTitleChange()

            // Exiting edit mode - save and switch to read-only
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.flushPendingChanges()") { _, _ in
                    webView.evaluateJavaScript("NoteCoveEditor.setEditable(false)") { _, _ in }
                }
            }
            isEditing = false

            // Update metadata now that user finished editing
            if !sdId.isEmpty {
                Task { await TaskDataBridge.shared.saveTaskSnapshotAndUpdateMetadata(taskId: task.id, sdId: sdId) }
            }
        } else {
            // Entering edit mode — render shortcodes to emoji so the user sees emoji while editing.
            // task.title may contain :shortcode: format (e.g. from desktop sync); we show the
            // rendered form and save it back as actual emoji characters.
            editableTitle = EmojiRenderer.render(editableTitle)
            isEditing = true
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.setEditable(true)") { _, _ in }
            }
        }
    }

    private func handleSelectedPhoto(_ photo: PhotosPickerItem) {
        Task { @MainActor in
            do {
                guard let imageData = try await photo.loadTransferable(type: Data.self) else {
                    print("[TaskDetailView] Failed to load image data")
                    selectedPhoto = nil
                    return
                }

                guard let uiImage = UIImage(data: imageData) else {
                    print("[TaskDetailView] Failed to create UIImage from data")
                    selectedPhoto = nil
                    return
                }

                let mimeType = "image/jpeg"

                let (attachmentId, resolvedSdId) = try MediaStorage.shared.saveMedia(
                    uiImage,
                    itemType: "task",
                    itemId: task.id,
                    sdId: task.sdId,
                    originalFilename: "photo.jpg",
                    mimeType: mimeType
                )

                let imageId = "tasks_\(task.id)_\(attachmentId)"
                print("[TaskDetailView] Image saved: imageId=\(imageId), sdId=\(resolvedSdId)")

                // Insert the image into the editor
                if let webView = editorWebView {
                    let js = "NoteCoveEditor.insertNotecoveImage('\(imageId)', '\(resolvedSdId)')"
                    webView.evaluateJavaScript(js) { _, error in
                        if let error = error {
                            print("[TaskDetailView] Failed to insert image: \(error)")
                        }
                    }
                }
                selectedPhoto = nil
            } catch {
                print("[TaskDetailView] Failed to save image: \(error)")
                selectedPhoto = nil
            }
        }
    }

    // MARK: - Sync Helper

    /// Post notification for UI refresh and trigger background sync
    private func notifyAndSync() {
        NotificationCenter.default.post(name: .notesDidChange, object: nil)
        // Also notify that this specific task was updated (for live task link chips in editors)
        NotificationCenter.default.post(
            name: .taskDidUpdate,
            object: nil,
            userInfo: ["taskId": task.id]
        )
        Task.detached { try? await BackgroundSyncService.shared.fullSync() }
    }

    // MARK: - Update Methods

    private func updateTaskState(_ stateId: String) {
        errorMessage = nil
        updatingFields.insert(.state)

        // Notify list views immediately so they can show the new value before the
        // async CRDT write propagates to the SQL cache (avoids stale state on back-nav).
        NotificationCenter.default.post(
            name: .taskPendingFieldChange,
            object: nil,
            userInfo: ["taskId": task.id, "stateId": stateId]
        )

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.updateTaskState(taskId: task.id, sdId: task.sdId, stateId: stateId)
                NSLog("[TaskDetailView] Updated task state to: \(stateId)")
                syncedStateId = stateId

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.state)
            } catch {
                NSLog("[TaskDetailView] Error updating task state: \(error)")
                errorMessage = "Failed to update state"
                updatingFields.remove(.state)
                // Revert the picker
                editableStateId = syncedStateId
            }
        }
    }

    private func updateTaskPriority(_ priority: Int) {
        errorMessage = nil
        updatingFields.insert(.priority)

        // Notify list views immediately (see updateTaskState comment)
        NotificationCenter.default.post(
            name: .taskPendingFieldChange,
            object: nil,
            userInfo: ["taskId": task.id, "priority": priority as Any]
        )

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.updateTaskPriority(taskId: task.id, sdId: task.sdId, priority: priority)
                NSLog("[TaskDetailView] Updated task priority to: \(priority)")
                syncedPriority = TaskPriority(rawValue: priority)

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.priority)
            } catch {
                NSLog("[TaskDetailView] Error updating task priority: \(error)")
                errorMessage = "Failed to update priority"
                updatingFields.remove(.priority)
                // Revert the picker
                editablePriority = task.priority
            }
        }
    }

    private func updateTaskTypes(_ typeIds: [String]) {
        errorMessage = nil
        updatingFields.insert(.typeIds)

        // Notify list views immediately so they can apply optimistic updates.
        NotificationCenter.default.post(
            name: .taskPendingFieldChange,
            object: nil,
            userInfo: ["taskId": task.id, "typeIds": typeIds]
        )

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.updateTaskTypes(taskId: task.id, sdId: task.sdId, typeIds: typeIds)
                NSLog("[TaskDetailView] Updated task types to: \(typeIds)")

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.typeIds)
            } catch {
                NSLog("[TaskDetailView] Error updating task types: \(error)")
                errorMessage = "Failed to update type"
                updatingFields.remove(.typeIds)
                // Revert the picker
                editableTypeIds = task.typeIds
            }
        }
    }

    // MARK: - Move to Project

    private func loadProjectsAndShowMoveSheet() {
        do {
            let sdId = task.sdId
            let records = try DatabaseManager.shared.getProjects(sdId: sdId)
            availableProjects = records.compactMap { record -> Project? in
                guard record.id != task.projectId, !record.deleted else { return nil }
                return try? DatabaseManager.shared.getFullProject(id: record.id)
            }
            showingMoveToProject = true
        } catch {
            NSLog("[TaskDetailView] Error loading projects: \(error)")
            errorMessage = "Failed to load projects"
        }
    }

    private func moveTaskToProject(targetProjectId: String, stateId: String, typeId: String?, folderId: String?) {
        errorMessage = nil
        updatingFields.insert(.other)

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.moveTaskToProject(
                    taskId: task.id,
                    sdId: task.sdId,
                    projectId: targetProjectId,
                    stateId: stateId,
                    typeId: typeId,
                    folderId: folderId
                )
                NSLog("[TaskDetailView] Moved task to project: \(targetProjectId)")

                notifyAndSync()
                updatingFields.remove(.other)
            } catch {
                NSLog("[TaskDetailView] Error moving task to project: \(error)")
                errorMessage = "Failed to move task"
                updatingFields.remove(.other)
            }
        }
    }

    // MARK: - Relationship Methods

    private func setParentTask(_ selectedTask: NCTask) {
        errorMessage = nil
        updatingFields.insert(.other)

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.setTaskParent(taskId: task.id, sdId: task.sdId, parentTaskId: selectedTask.id)
                NSLog("[TaskDetailView] Set parent task to: \(selectedTask.id)")

                // Update local state
                parentTask = selectedTask

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.other)
            } catch {
                NSLog("[TaskDetailView] Error setting parent task: \(error)")
                errorMessage = "Failed to set parent task"
                updatingFields.remove(.other)
            }
        }
    }

    private func removeParentTask() {
        errorMessage = nil
        updatingFields.insert(.other)

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.setTaskParent(taskId: task.id, sdId: task.sdId, parentTaskId: nil)
                NSLog("[TaskDetailView] Removed parent task")

                // Update local state
                parentTask = nil

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.other)
            } catch {
                NSLog("[TaskDetailView] Error removing parent task: \(error)")
                errorMessage = "Failed to remove parent task"
                updatingFields.remove(.other)
            }
        }
    }

    private func addBlocker(_ selectedTask: NCTask) {
        // Check if already a blocker
        if blockerTasks.contains(where: { $0.id == selectedTask.id }) {
            return
        }

        errorMessage = nil
        updatingFields.insert(.other)

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.addBlockingTask(taskId: task.id, sdId: task.sdId, blockerTaskId: selectedTask.id)
                NSLog("[TaskDetailView] Added blocker: \(selectedTask.id)")

                // Update local state
                blockerTasks.append(selectedTask)

                // Write-through: sync relationships to DB
                syncRelationshipsToDb()

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.other)
            } catch {
                NSLog("[TaskDetailView] Error adding blocker: \(error)")
                errorMessage = "Failed to add blocker"
                updatingFields.remove(.other)
            }
        }
    }

    private func removeBlocker(_ blocker: NCTask) {
        errorMessage = nil
        updatingFields.insert(.other)

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.removeBlockingTask(taskId: task.id, sdId: task.sdId, blockerTaskId: blocker.id)
                NSLog("[TaskDetailView] Removed blocker: \(blocker.id)")

                // Update local state
                blockerTasks.removeAll { $0.id == blocker.id }

                // Write-through: sync relationships to DB
                syncRelationshipsToDb()

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.other)
            } catch {
                NSLog("[TaskDetailView] Error removing blocker: \(error)")
                errorMessage = "Failed to remove blocker"
                updatingFields.remove(.other)
            }
        }
    }

    private func addDiscoveredFrom(_ selectedTask: NCTask) {
        // Check if already in discovered-from list
        if discoveredFromTasks.contains(where: { $0.id == selectedTask.id }) {
            return
        }

        errorMessage = nil
        updatingFields.insert(.other)

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.addDiscoveredFromTask(taskId: task.id, sdId: task.sdId, sourceTaskId: selectedTask.id)
                NSLog("[TaskDetailView] Added discovered-from: \(selectedTask.id)")

                // Update local state
                discoveredFromTasks.append(selectedTask)

                // Write-through: sync relationships to DB
                syncRelationshipsToDb()

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.other)
            } catch {
                NSLog("[TaskDetailView] Error adding discovered-from: \(error)")
                errorMessage = "Failed to add source task"
                updatingFields.remove(.other)
            }
        }
    }

    private func removeDiscoveredFrom(_ source: NCTask) {
        errorMessage = nil
        updatingFields.insert(.other)

        Task { @MainActor in
            do {
                let bridge = TaskDataBridge.shared

                if !bridge.isInitialized {
                    try await bridge.initialize()
                }

                try await bridge.removeDiscoveredFromTask(taskId: task.id, sdId: task.sdId, sourceTaskId: source.id)
                NSLog("[TaskDetailView] Removed discovered-from: \(source.id)")

                // Update local state
                discoveredFromTasks.removeAll { $0.id == source.id }

                // Write-through: sync relationships to DB
                syncRelationshipsToDb()

                // Trigger database refresh and sync
                notifyAndSync()

                updatingFields.remove(.other)
            } catch {
                NSLog("[TaskDetailView] Error removing discovered-from: \(error)")
                errorMessage = "Failed to remove source task"
                updatingFields.remove(.other)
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
                    .foregroundStyle(.ncSecondary)

                Text("(\(count))")
                    .font(.caption)
                    .foregroundStyle(.ncTertiary)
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
    let task: NCTask
    let project: Project

    var state: StateConfig? {
        project.resolveState(stateId: task.stateId)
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
                .foregroundStyle(.ncSecondary)
                .fontDesign(.monospaced)

            // Title
            Text(task.title.isEmpty ? "Untitled Task" : task.title)
                .font(.body)
                .foregroundStyle(.primary)
                .lineLimit(1)

            Spacer()

            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundStyle(.ncTertiary)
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
                .foregroundStyle(.ncSecondary)

            Spacer()

            Text(value)
                .font(.subheadline)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
    }
}

/// Sheet for moving a task to a different project with state/type mapping
struct MoveToProjectSheet: View {
    let task: NCTask
    let currentProject: Project
    let availableProjects: [Project]
    let onMove: (Project, String, String?) -> Void
    let onCancel: () -> Void

    @State private var selectedProjectId: String?
    @State private var selectedStateId: String?
    @State private var selectedTypeId: String?
    @State private var stateNeedsOverride = false
    @State private var typeNeedsOverride = false

    private var selectedProject: Project? {
        guard let id = selectedProjectId else { return nil }
        return availableProjects.first { $0.id == id }
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Current Project") {
                    Text(currentProject.name)
                        .foregroundStyle(.ncSecondary)
                }

                Section("Move To") {
                    if availableProjects.isEmpty {
                        Text("No other projects available")
                            .foregroundStyle(.ncSecondary)
                    } else {
                        Picker("Project", selection: $selectedProjectId) {
                            Text("Select a project...").tag(nil as String?)
                            ForEach(availableProjects) { project in
                                Text(project.name).tag(project.id as String?)
                            }
                        }
                    }
                }

                if let targetProject = selectedProject {
                    // State mapping
                    if stateNeedsOverride {
                        Section {
                            Text("No matching state found in target project.")
                                .font(.caption)
                                .foregroundStyle(.orange)
                            Picker("Map to State", selection: $selectedStateId) {
                                ForEach(targetProject.states) { state in
                                    HStack(spacing: 6) {
                                        Circle()
                                            .fill(colorFromHex(state.color))
                                            .frame(width: 8, height: 8)
                                        Text(state.name)
                                        if state.isTerminal {
                                            Text("(done)")
                                                .font(.caption)
                                                .foregroundStyle(.ncSecondary)
                                        }
                                    }
                                    .tag(state.id as String?)
                                }
                            }
                        } header: {
                            Text("State Mapping")
                        }
                    }

                    // Type auto-mapped confirmation
                    if !typeNeedsOverride,
                       let typeId = task.typeId,
                       let currentTypeName = currentProject.types.first(where: { $0.id == typeId })?.name {
                        Text("Type \"\(currentTypeName)\" will be preserved.")
                            .font(.footnote)
                            .foregroundStyle(.ncSecondary)
                    }

                    // Type mapping (only shown when no match found)
                    if typeNeedsOverride {
                        Section {
                            Text("No matching type found in target project.")
                                .font(.caption)
                                .foregroundStyle(.orange)
                            // "None" uses "" tag (not nil) so selecting it changes selectedTypeId
                            // from nil (unset) to "" (explicit None), unblocking the Move button
                            Picker("Map to Type", selection: $selectedTypeId) {
                                Text("None").tag("" as String?)
                                ForEach(targetProject.types) { type in
                                    Text(type.name).tag(type.id as String?)
                                }
                            }
                        } header: {
                            Text("Type Mapping")
                        }
                    }

                    // Subtask warning
                    if task.childCount > 0 {
                        Section {
                            Label(
                                "This task has \(task.childCount) subtask\(task.childCount > 1 ? "s" : ""). They will stay in the current project.",
                                systemImage: "exclamationmark.triangle"
                            )
                            .foregroundStyle(.orange)
                            .font(.subheadline)
                        }
                    }
                }
            }
            .navigationTitle("Move to Project")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Move") {
                        guard let targetProject = selectedProject,
                              let stateId = selectedStateId else { return }
                        // Convert "" (explicit None sentinel) back to nil for the actual typeId
                        let resolvedTypeId: String? = selectedTypeId == "" ? nil : selectedTypeId
                        onMove(targetProject, stateId, resolvedTypeId)
                    }
                    .disabled(
                        selectedProject == nil ||
                        selectedStateId == nil ||
                        (typeNeedsOverride && selectedTypeId == nil)
                    )
                }
            }
            .onChange(of: selectedProjectId) { _, _ in
                resolveMapping()
            }
        }
    }

    private func resolveMapping() {
        guard let targetProject = selectedProject else {
            stateNeedsOverride = false
            typeNeedsOverride = false
            selectedStateId = nil
            selectedTypeId = nil
            return
        }

        // Auto-map state by name
        let currentStateName = currentProject.resolveState(stateId: task.stateId)?.name
        if let stateName = currentStateName,
           let matched = targetProject.states.first(where: { $0.name == stateName }) {
            selectedStateId = matched.id
            stateNeedsOverride = false
        } else {
            // Default to first non-terminal state
            let firstNonTerminal = targetProject.states.first { !$0.isTerminal }
            selectedStateId = firstNonTerminal?.id ?? targetProject.states.first?.id
            stateNeedsOverride = true
        }

        // Auto-map type by name
        if let typeId = task.typeId,
           let currentTypeName = currentProject.types.first(where: { $0.id == typeId })?.name {
            if let matched = targetProject.types.first(where: { $0.name == currentTypeName }) {
                selectedTypeId = matched.id
                typeNeedsOverride = false
            } else {
                selectedTypeId = nil
                typeNeedsOverride = true
            }
        } else {
            selectedTypeId = nil
            typeNeedsOverride = false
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


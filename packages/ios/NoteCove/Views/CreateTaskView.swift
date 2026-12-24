import SwiftUI

/// Simplified folder representation for picker
struct FolderItem: Identifiable {
    let id: String
    let name: String
}

/// Modal sheet for creating a new task with full options
struct CreateTaskView: View {
    let project: Project
    let onTaskCreated: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var description = ""
    @State private var selectedPriority: TaskPriority = .medium
    @State private var selectedTypeIds: [String] = []
    @State private var showingTypePicker = false
    @State private var selectedParentTaskId: String?
    @State private var selectedFolderId: String?
    @State private var selectedStateId: String?
    @State private var isCreating = false
    @State private var errorMessage: String?

    /// Snapshot of project.types captured at sheet-open time.
    /// @State is never overwritten by parent re-renders — prevents the type picker
    /// from showing types from a different project if the parent re-renders mid-session.
    @State private var capturedTypes: [TypeConfig] = []

    @ObservedObject private var dbManager = DatabaseManager.shared
    @State private var folders: [FolderItem] = []
    @State private var potentialParents: [NCTask] = []

    var body: some View {
        NavigationView {
            Form {
                Section {
                    EmojiTitleTextField(placeholder: "Task Title", text: $title)
                } header: {
                    Text("Title")
                }

                Section {
                    TextEditor(text: $description)
                        .frame(minHeight: 80)
                        .accessibilityIdentifier("CreateTaskDescriptionEditor")
                } header: {
                    Text("Description (Optional)")
                }

                Section {
                    Picker("Priority", selection: $selectedPriority) {
                        ForEach(TaskPriority.allCases, id: \.self) { priority in
                            Text(priority.displayName).tag(priority)
                        }
                    }
                } header: {
                    Text("Priority")
                } footer: {
                    Text("Default is Medium")
                }

                if !project.states.isEmpty {
                    Section {
                        Picker("State", selection: $selectedStateId) {
                            ForEach(project.states) { state in
                                HStack(spacing: 6) {
                                    Circle()
                                        .fill(colorFromHex(state.color))
                                        .frame(width: 8, height: 8)
                                    Text(state.name)
                                }
                                .tag(state.id as String?)
                            }
                        }
                        .pickerStyle(.menu)
                        .accessibilityIdentifier("CreateTaskStatePicker")
                    } header: {
                        Text("State")
                    }
                }

                if !capturedTypes.isEmpty {
                    Section {
                        Button {
                            showingTypePicker = true
                        } label: {
                            HStack {
                                Text("Type")
                                    .foregroundStyle(.primary)
                                Spacer()
                                let selectedNames = selectedTypeIds.compactMap { id in
                                    capturedTypes.first { $0.id == id }?.name
                                }
                                Text(selectedNames.isEmpty ? "None" : selectedNames.joined(separator: ", "))
                                    .foregroundStyle(.ncSecondary)
                            }
                        }
                        .accessibilityIdentifier("TypePicker")
                        .sheet(isPresented: $showingTypePicker) {
                            TypeMultiSelectSheet(
                                types: capturedTypes,
                                selectedTypeIds: selectedTypeIds
                            ) { newTypeIds in
                                selectedTypeIds = newTypeIds
                            }
                        }
                    } header: {
                        Text("Type (Optional)")
                    }
                }

                if !potentialParents.isEmpty {
                    Section {
                        Picker("Parent Task", selection: $selectedParentTaskId) {
                            Text("None").tag(nil as String?)
                            ForEach(potentialParents) { task in
                                Text("\(task.slugShort): \(EmojiRenderer.render(task.title))")
                                    .tag(task.id as String?)
                            }
                        }
                    } header: {
                        Text("Parent Task (Optional)")
                    } footer: {
                        Text("Create this as a subtask of another task")
                    }
                }

                if !folders.isEmpty {
                    Section {
                        Picker("Folder", selection: $selectedFolderId) {
                            Text("All Notes and Tasks").tag(nil as String?)
                            ForEach(folders, id: \.id) { folder in
                                Text(folder.name).tag(folder.id as String?)
                            }
                        }
                    } header: {
                        Text("Folder (Optional)")
                    }
                }

                if let error = errorMessage {
                    Section {
                        Text(error)
                            .foregroundStyle(.red)
                            .font(.caption)
                    }
                }
            }
            .navigationTitle("New Task")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        dismiss()
                    }
                    .accessibilityHint("Dismisses the new task form without saving")
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        NSLog("[CreateTaskView] ⚠️⚠️⚠️ CREATE BUTTON TAPPED - title: '\(title)', isEmpty: \(title.isEmpty), isCreating: \(isCreating)")
                        createTask()
                    }
                    .disabled(title.isEmpty || isCreating)
                    .accessibilityHint("Creates the new task with the entered details")
                    .onAppear {
                        NSLog("[CreateTaskView] Create button appeared - disabled: \(title.isEmpty || isCreating)")
                    }
                }
            }
            .onAppear {
                // Reset all form fields so a re-presented sheet always starts clean
                title = ""
                description = ""
                selectedPriority = .medium
                selectedTypeIds = []
                showingTypePicker = false
                selectedParentTaskId = nil
                selectedStateId = project.states.first(where: { !$0.isTerminal })?.id
                selectedFolderId = nil
                isCreating = false
                errorMessage = nil
                capturedTypes = project.types
                loadFolders()
                loadPotentialParents()
            }
        }
    }

    private func loadFolders() {
        Task { @MainActor in
            do {
                guard let activeSD = StorageDirectoryManager.shared.activeDirectory else {
                    return
                }
                let folderRecords = try dbManager.fetchFolders(sdId: activeSD.id)
                folders = folderRecords.map { FolderItem(id: $0.id, name: $0.name) }
            } catch {
                NSLog("[CreateTaskView] Error loading folders: \(error)")
            }
        }
    }

    private func loadPotentialParents() {
        Task { @MainActor in
            do {
                // Load all non-deleted tasks in this project as potential parents
                // getTasks already filters deleted=0
                let taskRecords = try dbManager.getTasks(projectId: project.id)
                potentialParents = taskRecords.map { NCTask(from: $0) }
            } catch {
                NSLog("[CreateTaskView] Error loading potential parents: \(error)")
            }
        }
    }

    private func createTask() {
        guard !title.isEmpty else {
            NSLog("[CreateTaskView] Cannot create task: title is empty")
            return
        }

        NSLog("[CreateTaskView] Starting task creation with title: '\(title)'")
        isCreating = true
        errorMessage = nil

        Task { @MainActor in
            do {
                let taskBridge = TaskDataBridge.shared

                if !taskBridge.isInitialized {
                    NSLog("[CreateTaskView] Initializing CRDT manager")
                    try await taskBridge.initialize()
                }

                guard let activeSD = StorageDirectoryManager.shared.activeDirectory else {
                    NSLog("[CreateTaskView] ERROR: No active storage directory")
                    throw CRDTError.fileNotFound("No active storage directory")
                }

                NSLog("[CreateTaskView] Using active SD: \(activeSD.id)")

                // Create the task with basic metadata
                let taskId = try await taskBridge.createNewTask(
                    folderId: selectedFolderId,
                    projectId: project.id
                )

                NSLog("[CreateTaskView] Created task: \(taskId)")

                // Load the task to apply updates
                _ = try await taskBridge.loadTaskState(taskId: taskId, sdId: activeSD.id)

                // Set the task title
                try await taskBridge.updateTaskTitle(taskId: taskId, sdId: activeSD.id, title: title)

                // Set optional description
                if !description.isEmpty {
                    try await taskBridge.updateTaskDescription(taskId: taskId, sdId: activeSD.id, description: description)
                }

                // Set priority if not default
                if selectedPriority != .medium {
                    try await taskBridge.updateTaskPriority(taskId: taskId, sdId: activeSD.id, priority: selectedPriority.rawValue)
                }

                // Set types if selected (supports multiple types)
                if !selectedTypeIds.isEmpty {
                    try await taskBridge.updateTaskTypes(taskId: taskId, sdId: activeSD.id, typeIds: selectedTypeIds)
                }

                // Set parent if selected
                if let parentId = selectedParentTaskId {
                    try await taskBridge.setTaskParent(taskId: taskId, sdId: activeSD.id, parentTaskId: parentId)
                }

                // Set initial state to user-selected state (defaults to first non-terminal)
                if let stateId = selectedStateId {
                    try await taskBridge.updateTaskState(taskId: taskId, sdId: activeSD.id, stateId: stateId)
                } else if let firstState = project.states.first(where: { !$0.isTerminal }) {
                    try await taskBridge.updateTaskState(taskId: taskId, sdId: activeSD.id, stateId: firstState.id)
                }
                NotificationCenter.default.post(name: .taskDidUpdate, object: nil, userInfo: ["taskId": taskId])

                // Close the task
                await taskBridge.closeTask(taskId: taskId)

                NSLog("[CreateTaskView] Task creation complete: \(taskId)")

                // Immediately sync task into DB so it appears in kanban without waiting for fullSync
                try await ProjectsSyncManager.shared.syncTask(taskId: taskId, sdId: activeSD.id)
                NotificationCenter.default.post(name: .tasksDidChange, object: nil)

                // Notify parent and dismiss
                onTaskCreated(taskId)
                dismiss()

                // Background sync to propagate activity log to other instances
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }

            } catch {
                NSLog("[CreateTaskView] Error creating task: \(error)")
                errorMessage = "Failed to create task: \(error.localizedDescription)"
                isCreating = false
            }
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

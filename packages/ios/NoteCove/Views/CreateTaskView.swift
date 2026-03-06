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
    @State private var selectedPriority: TaskPriority = .p3
    @State private var selectedTypeId: String?
    @State private var selectedColor: String?
    @State private var selectedParentTaskId: String?
    @State private var selectedFolderId: String?
    @State private var isCreating = false
    @State private var errorMessage: String?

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
                    Picker("Priority", selection: $selectedPriority) {
                        ForEach(TaskPriority.allCases, id: \.self) { priority in
                            Text(priority.displayName).tag(priority)
                        }
                    }
                } header: {
                    Text("Priority")
                } footer: {
                    Text("Default is P3 (Medium)")
                }

                if !project.types.isEmpty {
                    Section {
                        Picker("Type", selection: $selectedTypeId) {
                            Text("None").tag(nil as String?)
                            ForEach(project.types) { type in
                                Label {
                                    Text(type.name)
                                } icon: {
                                    if let icon = type.icon {
                                        Text(icon)
                                    }
                                }
                                .tag(type.id as String?)
                            }
                        }
                    } header: {
                        Text("Type (Optional)")
                    }
                }

                Section {
                    Picker("Color", selection: $selectedColor) {
                        Text("None").tag(nil as String?)
                        ForEach(TaskColor.allCases, id: \.rawValue) { color in
                            HStack {
                                Circle()
                                    .fill(color.color)
                                    .frame(width: 16, height: 16)
                                Text(color.displayName)
                            }
                            .tag(color.rawValue as String?)
                        }
                    }
                } header: {
                    Text("Color (Optional)")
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
                            Text("All Notes").tag(nil as String?)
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
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        NSLog("[CreateTaskView] ⚠️⚠️⚠️ CREATE BUTTON TAPPED - title: '\(title)', isEmpty: \(title.isEmpty), isCreating: \(isCreating)")
                        createTask()
                    }
                    .disabled(title.isEmpty || isCreating)
                    .onAppear {
                        NSLog("[CreateTaskView] Create button appeared - disabled: \(title.isEmpty || isCreating)")
                    }
                }
            }
            .onAppear {
                // Reset all form fields so a re-presented sheet always starts clean
                title = ""
                selectedPriority = .p3
                selectedTypeId = nil
                selectedColor = nil
                selectedParentTaskId = nil
                selectedFolderId = nil
                isCreating = false
                errorMessage = nil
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
                    try taskBridge.initialize()
                }

                guard let activeSD = StorageDirectoryManager.shared.activeDirectory else {
                    NSLog("[CreateTaskView] ERROR: No active storage directory")
                    throw CRDTError.fileNotFound("No active storage directory")
                }

                NSLog("[CreateTaskView] Using active SD: \(activeSD.id)")

                // Create the task with basic metadata
                let taskId = try taskBridge.createNewTask(
                    folderId: selectedFolderId,
                    projectId: project.id
                )

                NSLog("[CreateTaskView] Created task: \(taskId)")

                // Load the task to apply updates
                _ = try taskBridge.loadTaskState(taskId: taskId, sdId: activeSD.id)

                // Set the task title
                try taskBridge.updateTaskTitle(taskId: taskId, title: title)

                // Set priority if not default
                if selectedPriority != .p3 {
                    try taskBridge.updateTaskPriority(taskId: taskId, priority: selectedPriority.rawValue)
                }

                // Set type if selected
                if let typeId = selectedTypeId {
                    try taskBridge.updateTaskType(taskId: taskId, typeId: typeId)
                }

                // Set color if selected
                if let color = selectedColor {
                    try taskBridge.updateTaskColor(taskId: taskId, color: color)
                }

                // Set parent if selected
                if let parentId = selectedParentTaskId {
                    try taskBridge.setTaskParent(taskId: taskId, parentTaskId: parentId)
                }

                // Set initial state to first non-terminal state
                if let firstState = project.states.first(where: { !$0.isTerminal }) {
                    try taskBridge.updateTaskState(taskId: taskId, stateId: firstState.id)
                }

                // Close the task
                taskBridge.closeTask(taskId: taskId)

                NSLog("[CreateTaskView] Task creation complete: \(taskId)")

                // Notify parent and dismiss
                onTaskCreated(taskId)
                dismiss()

                // Trigger UI refresh and sync
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }

            } catch {
                NSLog("[CreateTaskView] Error creating task: \(error)")
                errorMessage = "Failed to create task: \(error.localizedDescription)"
                isCreating = false
            }
        }
    }
}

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
    @State private var potentialParents: [Task] = []

    var body: some View {
        NavigationView {
            Form {
                Section {
                    TextField("Task Title", text: $title)
                        .textFieldStyle(.plain)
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
                                HStack {
                                    if let icon = type.icon {
                                        Text(icon)
                                    }
                                    Text(type.name)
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
                                Text("\(task.slugShort): \(task.title)")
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
                        createTask()
                    }
                    .disabled(title.isEmpty || isCreating)
                }
            }
            .onAppear {
                loadFolders()
                loadPotentialParents()
            }
        }
    }

    private func loadFolders() {
        _Concurrency.Task { @MainActor in
            do {
                guard let activeSD = StorageDirectoryManager.shared.activeDirectory else {
                    return
                }
                let folderRecords = try dbManager.getFolders(sdId: activeSD.id)
                folders = folderRecords.map { FolderItem(id: $0.id, name: $0.name) }
            } catch {
                NSLog("[CreateTaskView] Error loading folders: \(error)")
            }
        }
    }

    private func loadPotentialParents() {
        _Concurrency.Task { @MainActor in
            do {
                // Load all non-deleted tasks in this project as potential parents
                let taskRecords = try dbManager.getTasks(projectId: project.id, deleted: false)
                potentialParents = taskRecords.map { Task(from: $0) }
            } catch {
                NSLog("[CreateTaskView] Error loading potential parents: \(error)")
            }
        }
    }

    private func createTask() {
        guard !title.isEmpty else { return }

        isCreating = true
        errorMessage = nil

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                guard let activeSD = StorageDirectoryManager.shared.activeDirectory else {
                    throw CRDTError.fileNotFound("No active storage directory")
                }

                // Create the task with basic metadata
                let taskId = try crdtManager.createNewTask(
                    folderId: selectedFolderId,
                    projectId: project.id
                )

                NSLog("[CreateTaskView] Created task: \(taskId)")

                // Load the task to apply updates
                _ = try crdtManager.loadTaskState(taskId: taskId, sdId: activeSD.id)

                // Set the task title
                try crdtManager.updateTaskTitle(taskId: taskId, title: title)

                // Set priority if not default
                if selectedPriority != .p3 {
                    try crdtManager.updateTaskPriority(taskId: taskId, priority: selectedPriority.rawValue)
                }

                // Set type if selected
                if let typeId = selectedTypeId {
                    try crdtManager.updateTaskType(taskId: taskId, typeId: typeId)
                }

                // Set color if selected
                if let color = selectedColor {
                    try crdtManager.updateTaskColor(taskId: taskId, color: color)
                }

                // Set parent if selected
                if let parentId = selectedParentTaskId {
                    try crdtManager.setTaskParent(taskId: taskId, parentTaskId: parentId)
                }

                // Set initial state to first non-terminal state
                if let firstState = project.states.first(where: { !$0.isTerminal }) {
                    try crdtManager.updateTaskState(taskId: taskId, stateId: firstState.id)
                }

                // Close the task
                crdtManager.closeTask(taskId: taskId)

                NSLog("[CreateTaskView] Task creation complete: \(taskId)")

                // Notify parent and dismiss
                onTaskCreated(taskId)
                dismiss()

                // Trigger sync
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

            } catch {
                NSLog("[CreateTaskView] Error creating task: \(error)")
                errorMessage = "Failed to create task: \(error.localizedDescription)"
                isCreating = false
            }
        }
    }
}

/// Task color options (matches shared task-types.ts)
enum TaskColor: String, CaseIterable {
    case red = "red"
    case orange = "orange"
    case yellow = "yellow"
    case green = "green"
    case teal = "teal"
    case blue = "blue"
    case purple = "purple"
    case pink = "pink"
    case gray = "gray"

    var displayName: String {
        rawValue.capitalized
    }

    var color: Color {
        switch self {
        case .red: return .red
        case .orange: return .orange
        case .yellow: return .yellow
        case .green: return .green
        case .teal: return .teal
        case .blue: return .blue
        case .purple: return .purple
        case .pink: return .pink
        case .gray: return .gray
        }
    }
}

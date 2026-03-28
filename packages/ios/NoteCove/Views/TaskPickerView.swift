import SwiftUI

/// Mode for TaskPickerView to control filtering behavior
enum TaskPickerMode {
    /// Selecting a parent task - filters out self and descendants
    case parentSelection(excludeTaskId: String)
    /// Selecting a blocker task - filters out self
    case blockerSelection(excludeTaskId: String)
    /// Selecting a discovered-from task - filters out self
    case discoveredFromSelection(excludeTaskId: String)
    /// Generic selection with no filtering
    case generic
}

/// A searchable picker view for selecting tasks
struct TaskPickerView: View {
    let mode: TaskPickerMode
    let currentProjectId: String?
    let onSelect: (NCTask) -> Void
    let onCancel: () -> Void

    @State private var searchText = ""
    @State private var allTasks: [NCTask] = []
    @State private var isLoading = true
    @State private var selectedProjectFilter: String? = nil
    @State private var projects: [Project] = []

    @ObservedObject private var dbManager = DatabaseManager.shared
    @ObservedObject private var storageManager = StorageDirectoryManager.shared

    private var filteredTasks: [NCTask] {
        var tasks = allTasks

        // Apply mode-specific filtering
        switch mode {
        case .parentSelection(let excludeTaskId):
            // Filter out self and all descendants
            let descendantIds = getDescendantIds(of: excludeTaskId)
            tasks = tasks.filter { task in
                task.id != excludeTaskId && !descendantIds.contains(task.id)
            }
        case .blockerSelection(let excludeTaskId):
            // Filter out self only
            tasks = tasks.filter { $0.id != excludeTaskId }
        case .discoveredFromSelection(let excludeTaskId):
            // Filter out self only
            tasks = tasks.filter { $0.id != excludeTaskId }
        case .generic:
            break
        }

        // Apply project filter
        if let projectId = selectedProjectFilter {
            tasks = tasks.filter { $0.projectId == projectId }
        }

        // Apply search filter
        if !searchText.isEmpty {
            let lowercased = searchText.lowercased()
            tasks = tasks.filter { task in
                task.title.lowercased().contains(lowercased) ||
                task.slugShort.lowercased().contains(lowercased)
            }
        }

        return tasks
    }

    /// Get all descendant task IDs for a given task (recursive)
    private func getDescendantIds(of taskId: String) -> Set<String> {
        var descendants: Set<String> = []
        var queue = [taskId]

        while !queue.isEmpty {
            let currentId = queue.removeFirst()
            let children = allTasks.filter { $0.parentTaskId == currentId }
            for child in children {
                if !descendants.contains(child.id) {
                    descendants.insert(child.id)
                    queue.append(child.id)
                }
            }
        }

        return descendants
    }

    private var groupedTasks: [(project: Project?, tasks: [NCTask])] {
        // Group tasks by project
        var grouped: [String: [NCTask]] = [:]
        for task in filteredTasks {
            let key = task.projectId
            grouped[key, default: []].append(task)
        }

        // Convert to array with project info
        return grouped.map { (projectId, tasks) in
            let project = projects.first { $0.id == projectId }
            return (project: project, tasks: tasks.sorted { $0.title < $1.title })
        }.sorted { ($0.project?.name ?? "") < ($1.project?.name ?? "") }
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                // Project filter picker
                if projects.count > 1 {
                    Picker("Project", selection: $selectedProjectFilter) {
                        Text("All Projects").tag(nil as String?)
                        ForEach(projects) { project in
                            Text(project.name).tag(project.id as String?)
                        }
                    }
                    .pickerStyle(.segmented)
                    .padding(.horizontal)
                    .padding(.vertical, 8)
                }

                if isLoading {
                    ProgressView("Loading tasks...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if filteredTasks.isEmpty {
                    VStack(spacing: 16) {
                        Image(systemName: "magnifyingglass")
                            .font(.largeTitle)
                            .foregroundStyle(.secondary)
                        Text(searchText.isEmpty ? "No tasks available" : "No matching tasks")
                            .font(.title3)
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    List {
                        ForEach(groupedTasks, id: \.project?.id) { group in
                            Section(header: Text(group.project?.name ?? "Unknown Project")) {
                                ForEach(group.tasks) { task in
                                    Button {
                                        onSelect(task)
                                    } label: {
                                        TaskPickerRow(task: task, project: group.project)
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityLabel(task.title.isEmpty ? "Untitled Task" : task.title)
                                    .accessibilityHint("Select this task")
                                }
                            }
                        }
                    }
                    .listStyle(.insetGrouped)
                }
            }
            .searchable(text: $searchText, prompt: "Search tasks...")
            .navigationTitle(navigationTitle)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        onCancel()
                    }
                }
            }
            .onAppear {
                loadTasks()
            }
        }
    }

    private var navigationTitle: String {
        switch mode {
        case .parentSelection:
            return "Select Parent Task"
        case .blockerSelection:
            return "Select Blocker"
        case .discoveredFromSelection:
            return "Select Source Task"
        case .generic:
            return "Select Task"
        }
    }

    private func loadTasks() {
        isLoading = true

        guard let activeDir = storageManager.activeDirectory else {
            isLoading = false
            return
        }

        // Load all projects first
        if let projectRecords = try? dbManager.getProjects(sdId: activeDir.id) {
            projects = projectRecords.compactMap { record in
                var project = Project(from: record)
                if let states = try? dbManager.getProjectStates(projectId: project.id) {
                    project.states = states
                }
                if let types = try? dbManager.getProjectTypes(projectId: project.id) {
                    project.types = types
                }
                return project
            }
        }

        // Load all tasks
        if let taskRecords = try? dbManager.getAllTasks() {
            allTasks = taskRecords.map { NCTask(from: $0) }
        }

        // Default to current project filter if provided
        if let currentProjectId = currentProjectId, projects.contains(where: { $0.id == currentProjectId }) {
            selectedProjectFilter = currentProjectId
        }

        isLoading = false
    }
}

/// Row view for a task in the picker
struct TaskPickerRow: View {
    let task: NCTask
    let project: Project?

    private var state: StateConfig? {
        project?.states.first { $0.id == task.stateId }
    }

    var body: some View {
        HStack(spacing: 12) {
            // State color indicator
            if let state = state {
                Circle()
                    .fill(colorFromHex(state.color))
                    .frame(width: 10, height: 10)
            } else {
                Circle()
                    .fill(Color.gray)
                    .frame(width: 10, height: 10)
            }

            VStack(alignment: .leading, spacing: 2) {
                // Task title
                Text(EmojiRenderer.render(task.title.isEmpty ? "Untitled Task" : task.title))
                    .font(.body)
                    .foregroundStyle(.primary)
                    .lineLimit(1)

                // Slug and state
                HStack(spacing: 6) {
                    Text(task.slugShort)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .fontDesign(.monospaced)

                    if let state = state {
                        Text("•")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                        Text(state.name)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }

                    if let priority = task.priority {
                        Text("•")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                        Text(priority.displayName)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }

            Spacer()
        }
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

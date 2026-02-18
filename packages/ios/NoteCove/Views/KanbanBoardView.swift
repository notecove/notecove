import SwiftUI
import GRDB

/// Kanban board view showing tasks in columns by state
/// For state-based boards, columns are auto-generated from project states
struct KanbanBoardView: View {
    let project: Project

    @State private var tasks: [Task] = []
    @State private var observationCancellable: AnyDatabaseCancellable?
    @State private var isLoading = true
    @State private var errorMessage: String?

    @ObservedObject private var dbManager = DatabaseManager.shared

    /// Group tasks by stateId for the board columns
    private var tasksByState: [String: [Task]] {
        Dictionary(grouping: tasks, by: { $0.stateId })
    }

    var body: some View {
        Group {
            if isLoading {
                ProgressView("Loading board...")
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
            } else if project.states.isEmpty {
                VStack(spacing: 16) {
                    Image(systemName: "rectangle.3.group")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                    Text("No states configured")
                        .font(.title3)
                        .foregroundStyle(.secondary)
                    Text("Add states in project settings to use the board view")
                        .font(.subheadline)
                        .foregroundStyle(.tertiary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                boardContent
            }
        }
        .onAppear {
            startObservingTasks()
        }
        .onDisappear {
            observationCancellable?.cancel()
        }
    }

    private var boardContent: some View {
        ScrollView(.horizontal, showsIndicators: true) {
            HStack(alignment: .top, spacing: 12) {
                ForEach(project.states.sorted(by: { $0.order < $1.order })) { state in
                    let columnTasks = (tasksByState[state.id] ?? [])
                        .sorted(by: { $0.modifiedAt > $1.modifiedAt })

                    KanbanColumnView(
                        columnName: state.name,
                        columnColor: colorFromHex(state.color),
                        tasks: columnTasks,
                        project: project,
                        onDrop: { taskId in
                            handleDrop(taskId: taskId, toStateId: state.id)
                        }
                    )
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
        }
    }

    private func startObservingTasks() {
        isLoading = true
        errorMessage = nil
        observationCancellable?.cancel()

        let observation = dbManager.observeTasks(projectId: project.id)

        observationCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                NSLog("[KanbanBoardView] Observation error: \(error)")
                _Concurrency.Task { @MainActor in
                    self.errorMessage = "Failed to load tasks: \(error.localizedDescription)"
                    self.isLoading = false
                }
            },
            onChange: { taskRecords in
                _Concurrency.Task { @MainActor in
                    self.tasks = taskRecords.map { Task(from: $0) }
                    self.isLoading = false
                }
            }
        )
    }

    private func handleDrop(taskId: String, toStateId: String) {
        NSLog("[KanbanBoardView] Drop task \(taskId) to state \(toStateId)")

        // Optimistic local update — move the task immediately so the UI doesn't lag
        if let index = tasks.firstIndex(where: { $0.id == taskId }) {
            var updated = tasks[index]
            updated.stateId = toStateId
            tasks[index] = updated
        }

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared
                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }
                try crdtManager.updateTaskState(taskId: taskId, stateId: toStateId)
                NSLog("[KanbanBoardView] Updated task \(taskId) state to \(toStateId)")
            } catch {
                NSLog("[KanbanBoardView] Error updating task state: \(error)")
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

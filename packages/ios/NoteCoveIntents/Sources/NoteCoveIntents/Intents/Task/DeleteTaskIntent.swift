import AppIntents

public struct DeleteTaskIntent: AppIntent {
    public static let title: LocalizedStringResource = "Delete Task"
    public static let description = IntentDescription("Delete a task from NoteCove.")

    @Parameter(title: "Task")
    public var task: TaskEntity

    public init() {}

    public func perform() async throws -> some ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let taskTitle = task.title
        try await service.deleteTask(id: task.id)
        return .result(dialog: "Deleted \"\(taskTitle)\".")
    }
}

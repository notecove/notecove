import AppIntents

public struct AddBlockerIntent: AppIntent {
    public static let title: LocalizedStringResource = "Add Blocker to Task"
    public static let description = IntentDescription("Mark a task as blocked by another task in NoteCove.")

    @Parameter(title: "Task")
    public var task: TaskEntity

    @Parameter(title: "Blocker")
    public var blocker: TaskEntity

    public init() {}

    public func perform() async throws -> some ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        try await service.addBlocker(taskId: task.id, blockerTaskId: blocker.id)
        return .result(dialog: "\"\(blocker.title)\" now blocks \"\(task.title)\".")
    }
}

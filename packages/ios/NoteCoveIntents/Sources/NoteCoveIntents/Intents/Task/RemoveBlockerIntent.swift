import AppIntents

public struct RemoveBlockerIntent: AppIntent {
    public static let title: LocalizedStringResource = "Remove Blocker from Task"
    public static let description = IntentDescription("Remove a blocker from a task in NoteCove.")

    @Parameter(title: "Task")
    public var task: TaskEntity

    @Parameter(title: "Blocker")
    public var blocker: TaskEntity

    public init() {}

    public func perform() async throws -> some ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        try await service.removeBlocker(taskId: task.id, blockerTaskId: blocker.id)
        return .result(dialog: "Removed \"\(blocker.title)\" as a blocker of \"\(task.title)\".")
    }
}

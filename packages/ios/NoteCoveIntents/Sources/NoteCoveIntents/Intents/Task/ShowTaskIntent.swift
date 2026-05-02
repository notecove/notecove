import AppIntents

public struct ShowTaskIntent: AppIntent {
    public static let title: LocalizedStringResource = "Show Task"
    public static let description = IntentDescription("Open a task in NoteCove.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Task")
    public var task: TaskEntity

    public init() {}

    public func perform() async throws -> some IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        try await service.navigateToTask(id: task.id)
        return .result()
    }
}

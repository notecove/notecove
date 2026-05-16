import AppIntents

public struct ShowTaskIntent: AppIntent {
    public static let title: LocalizedStringResource = "Show Task"
    public static let description = IntentDescription("Open a task in NoteCove.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Task")
    public var task: TaskEntity

    public init() {}

    public func perform() async throws -> some IntentResult {
        let service = try await IntentDependencies.resolveService()
        try await service.navigateToTask(id: task.id)
        return .result()
    }
}

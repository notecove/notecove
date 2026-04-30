import AppIntents

public struct GetReadyTasksIntent: AppIntent {
    public static let title: LocalizedStringResource = "Get Ready Tasks"
    public static let description = IntentDescription(
        "Get tasks that are ready to work on (not blocked, not in a terminal state) in NoteCove."
    )

    @Parameter(title: "Project")
    public var project: ProjectEntity?

    @Parameter(title: "Minimum Priority")
    public var minPriority: Int?

    @Parameter(title: "Limit")
    public var limit: Int?

    public init() {}

    public func perform() async throws -> some ReturnsValue<[TaskEntity]> & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let tasks = try await service.getReadyTasks(
            projectId: project?.id,
            minPriority: minPriority,
            limit: limit ?? 20
        )
        return .result(value: tasks.map { TaskEntity(from: $0) })
    }
}

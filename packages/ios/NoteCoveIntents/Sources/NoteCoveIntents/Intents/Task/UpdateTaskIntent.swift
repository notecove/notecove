import AppIntents

public struct UpdateTaskIntent: AppIntent {
    public static let title: LocalizedStringResource = "Update Task"
    public static let description = IntentDescription("Update an existing task in NoteCove.")

    @Parameter(title: "Task")
    public var task: TaskEntity

    @Parameter(title: "New Title")
    public var newTitle: String?

    @Parameter(title: "State ID")
    public var stateId: String?

    @Parameter(title: "Priority")
    public var priority: Int?

    @Parameter(title: "Content")
    public var content: String?

    @Parameter(title: "Content Format")
    public var contentFormat: ContentFormatAppEnum?

    public init() {}

    public func perform() async throws -> some ReturnsValue<TaskEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let fmt = contentFormat?.contentFormat ?? .plainText
        let result = try await service.updateTask(
            id: task.id,
            title: newTitle,
            stateId: stateId,
            priority: priority,
            content: content,
            contentFormat: fmt
        )
        return .result(value: TaskEntity(from: result), dialog: "Updated \"\(result.title)\".")
    }
}

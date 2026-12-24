import AppIntents

public struct GetTaskContentIntent: AppIntent {
    public static let title: LocalizedStringResource = "Get Task Content"
    public static let description = IntentDescription("Retrieve the content of a task from NoteCove.")

    @Parameter(title: "Task")
    public var task: TaskEntity

    @Parameter(title: "Format")
    public var format: ContentFormatAppEnum?

    public init() {}

    public func perform() async throws -> some ReturnsValue<String> & IntentResult {
        let service = try await IntentDependencies.resolveService()
        let fmt = format?.contentFormat ?? .markdown
        let content = try await service.getTaskContent(id: task.id, format: fmt)
        return .result(value: content)
    }
}

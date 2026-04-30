import AppIntents

public struct AddCommentIntent: AppIntent {
    public static let title: LocalizedStringResource = "Add Comment to Task"
    public static let description = IntentDescription("Add a comment to a task in NoteCove.")

    @Parameter(title: "Task")
    public var task: TaskEntity

    @Parameter(title: "Comment")
    public var commentText: String

    public init() {}

    public func perform() async throws -> some ReturnsValue<CommentEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let result = try await service.addComment(taskId: task.id, content: commentText)
        return .result(value: CommentEntity(from: result), dialog: "Added comment to \"\(task.title)\".")
    }
}

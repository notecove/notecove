import AppIntents

public struct CreateTaskIntent: AppIntent {
    public static let title: LocalizedStringResource = "Create Task"
    public static let description = IntentDescription("Create a new task in NoteCove.")

    @Parameter(title: "Title")
    public var taskTitle: String

    @Parameter(title: "Project")
    public var project: ProjectEntity

    @Parameter(title: "State ID")
    public var stateId: String?

    @Parameter(title: "Priority")
    public var priority: Int?

    @Parameter(title: "Folder")
    public var folder: FolderEntity?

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
        let result = try await service.createTask(
            title: taskTitle,
            projectId: project.id,
            stateId: stateId,
            priority: priority,
            folderId: folder?.id,
            content: content,
            contentFormat: fmt
        )
        return .result(value: TaskEntity(from: result), dialog: "Created task \"\(result.title)\".")
    }
}

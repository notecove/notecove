import AppIntents

public struct FindTasksIntent: AppIntent {
    public static let title: LocalizedStringResource = "Find Tasks"
    public static let description = IntentDescription("Search for tasks in NoteCove.")

    @Parameter(title: "Search")
    public var searchQuery: String?

    @Parameter(title: "Project")
    public var project: ProjectEntity?

    @Parameter(title: "State ID")
    public var stateId: String?

    @Parameter(title: "Folder")
    public var folder: FolderEntity?

    @Parameter(title: "Limit")
    public var limit: Int?

    public init() {}

    public func perform() async throws -> some ReturnsValue<[TaskEntity]> & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let tasks = try await service.findTasks(
            query: searchQuery,
            projectId: project?.id,
            stateId: stateId,
            folderId: folder?.id,
            limit: limit ?? 20
        )
        return .result(value: tasks.map { TaskEntity(from: $0) })
    }
}

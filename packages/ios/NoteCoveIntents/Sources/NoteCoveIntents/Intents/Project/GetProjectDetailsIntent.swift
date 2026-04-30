import AppIntents

public struct GetProjectDetailsIntent: AppIntent {
    public static let title: LocalizedStringResource = "Get Project Details"
    public static let description = IntentDescription("Get details and states for a project in NoteCove.")

    @Parameter(title: "Project")
    public var project: ProjectEntity

    public init() {}

    public func perform() async throws -> some ReturnsValue<ProjectEntity> & ProvidesDialog & IntentResult {
        guard let service = IntentDependencies.service else {
            throw IntentError.serviceUnavailable
        }
        let result = try await service.getProject(id: project.id)
        return .result(value: ProjectEntity(from: result), dialog: "Project: \"\(result.name)\".")
    }
}

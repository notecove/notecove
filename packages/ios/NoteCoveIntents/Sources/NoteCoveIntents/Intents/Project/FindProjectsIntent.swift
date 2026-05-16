import AppIntents

public struct FindProjectsIntent: AppIntent {
    public static let title: LocalizedStringResource = "Find Projects"
    public static let description = IntentDescription("List all projects in NoteCove.")

    public init() {}

    public func perform() async throws -> some ReturnsValue<[ProjectEntity]> & IntentResult {
        let service = try await IntentDependencies.resolveService()
        let projects = try await service.findProjects()
        return .result(value: projects.map { ProjectEntity(from: $0) })
    }
}

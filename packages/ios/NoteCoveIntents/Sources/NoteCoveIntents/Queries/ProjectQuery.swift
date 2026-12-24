import AppIntents

public struct ProjectQuery: EntityQuery, Sendable {
    public init() {}

    public func entities(for identifiers: [String]) async throws -> [ProjectEntity] {
        guard let service = IntentDependencies.service else { return [] }
        return await identifiers.asyncCompactMap { id in
            try? await ProjectEntity(from: service.getProject(id: id))
        }
    }

    public func suggestedEntities() async throws -> [ProjectEntity] {
        guard let service = IntentDependencies.service else { return [] }
        let projects = try await service.findProjects()
        return projects.map { ProjectEntity(from: $0) }
    }
}

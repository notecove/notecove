import AppIntents

public struct TaskQuery: EntityQuery, EntityStringQuery, Sendable {
    public init() {}

    public func entities(for identifiers: [String]) async throws -> [TaskEntity] {
        guard let service = IntentDependencies.service else { return [] }
        return await identifiers.asyncCompactMap { id in
            try? await TaskEntity(from: service.getTask(id: id))
        }
    }

    public func suggestedEntities() async throws -> [TaskEntity] {
        guard let service = IntentDependencies.service else { return [] }
        let tasks = try await service.findTasks(query: nil, projectId: nil, stateId: nil, folderId: nil, limit: 20)
        return tasks.map { TaskEntity(from: $0) }
    }

    public func entities(matching string: String) async throws -> [TaskEntity] {
        guard let service = IntentDependencies.service else { return [] }
        let tasks = try await service.findTasks(query: string, projectId: nil, stateId: nil, folderId: nil, limit: 50)
        return tasks.map { TaskEntity(from: $0) }
    }
}

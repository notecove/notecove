import AppIntents

/// Phase 2 fully implements suggestedEntities and string-query support.
/// Phase 1 provides a compilable skeleton.
public struct FolderQuery: EntityQuery, EntityStringQuery, Sendable {
    public init() {}

    public func entities(for identifiers: [String]) async throws -> [FolderEntity] {
        guard let service = IntentDependencies.service else { return [] }
        return try await identifiers.asyncCompactMap { id -> FolderEntity? in
            // We don't have an sdId here; try each SD until found.
            let sds = (try? await service.getStorageDirectories()) ?? []
            for sd in sds {
                if let folder = try? await service.getFolder(id: id, storageDirectoryId: sd.id) {
                    return FolderEntity(from: folder)
                }
            }
            return nil
        }
    }

    public func suggestedEntities() async throws -> [FolderEntity] {
        guard let service = IntentDependencies.service else { return [] }
        let folders = try await service.findFolders(query: nil, storageDirectoryId: nil)
        return folders.prefix(20).map { FolderEntity(from: $0) }
    }

    public func entities(matching string: String) async throws -> [FolderEntity] {
        guard let service = IntentDependencies.service else { return [] }
        let folders = try await service.findFolders(query: string, storageDirectoryId: nil)
        return folders.map { FolderEntity(from: $0) }
    }
}

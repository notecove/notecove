import AppIntents

/// Phase 2 fully implements suggestedEntities and string-query support.
/// Phase 1 provides a compilable skeleton.
public struct NoteQuery: EntityQuery, EntityStringQuery, Sendable {
    public init() {}

    public func entities(for identifiers: [String]) async throws -> [NoteEntity] {
        guard let service = IntentDependencies.service else { return [] }
        return try await identifiers.asyncCompactMap { id in
            try? await NoteEntity(from: service.getNote(id: id))
        }
    }

    public func suggestedEntities() async throws -> [NoteEntity] {
        guard let service = IntentDependencies.service else { return [] }
        let notes = try await service.findNotes(query: nil, folderId: nil, storageDirectoryId: nil)
        return notes.prefix(20).map { NoteEntity(from: $0) }
    }

    public func entities(matching string: String) async throws -> [NoteEntity] {
        guard let service = IntentDependencies.service else { return [] }
        let notes = try await service.findNotes(query: string, folderId: nil, storageDirectoryId: nil)
        return notes.map { NoteEntity(from: $0) }
    }
}

// MARK: - Sequence helper

extension Sequence {
    func asyncCompactMap<T>(
        _ transform: (Element) async throws -> T?
    ) async rethrows -> [T] {
        var results: [T] = []
        for element in self {
            if let value = try await transform(element) {
                results.append(value)
            }
        }
        return results
    }
}

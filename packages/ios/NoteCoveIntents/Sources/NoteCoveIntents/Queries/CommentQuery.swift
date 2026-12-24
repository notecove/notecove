import AppIntents

/// Stub query for CommentEntity. Comments are only returned by intents, never
/// used as intent input parameters, so this query always returns empty results.
public struct CommentQuery: EntityQuery, Sendable {
    public init() {}

    public func entities(for identifiers: [String]) async throws -> [CommentEntity] {
        return []
    }

    public func suggestedEntities() async throws -> [CommentEntity] {
        return []
    }
}

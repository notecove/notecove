import AppIntents

/// Stub query for SearchResultEntity. Search results are only returned by
/// UnifiedSearchIntent, never used as intent input parameters.
public struct SearchResultQuery: EntityQuery, Sendable {
    public init() {}

    public func entities(for identifiers: [String]) async throws -> [SearchResultEntity] {
        return []
    }

    public func suggestedEntities() async throws -> [SearchResultEntity] {
        return []
    }
}

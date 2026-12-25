import AppIntents
@preconcurrency import CoreSpotlight

/// Abstraction over Spotlight indexing so sync logic (SpotlightSyncCoordinator, SpotlightReconciler,
/// SpotlightEventSyncCoordinator) can be unit tested without touching the real on-device Spotlight
/// index. `CoreSpotlightIndexing` is the production conformer, wrapping `CSSearchableIndex`.
public protocol SpotlightIndexing: Sendable {
    func index<Entity: IndexedEntity>(entities: [Entity], priority: Int) async throws
    func deleteIdentifiers(_ identifiers: [String], ofType type: String) async throws
}

/// Production `SpotlightIndexing` conformer, backed by the real on-device `CSSearchableIndex`.
public struct CoreSpotlightIndexing: SpotlightIndexing {
    private let index: CSSearchableIndex

    public init(index: CSSearchableIndex = .default()) {
        self.index = index
    }

    public func index<Entity: IndexedEntity>(entities: [Entity], priority: Int) async throws {
        let items = entities.map { entity in
            CSSearchableItem(
                uniqueIdentifier: String(describing: entity.id),
                domainIdentifier: String(describing: Entity.self),
                attributeSet: entity.attributeSet
            )
        }
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            index.indexSearchableItems(items) { error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume()
                }
            }
        }
    }

    public func deleteIdentifiers(_ identifiers: [String], ofType type: String) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, Error>) in
            index.deleteSearchableItems(withIdentifiers: identifiers) { error in
                if let error {
                    continuation.resume(throwing: error)
                } else {
                    continuation.resume()
                }
            }
        }
    }
}

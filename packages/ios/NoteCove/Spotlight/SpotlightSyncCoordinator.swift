import AppIntents
import Foundation
import NoteCoveIntents

/// Reports encryption/lock status for a Storage Directory, decoupled from `StorageDirectoryManager`
/// so `SpotlightSyncCoordinator`'s reconciliation logic can be unit tested with a fake.
/// `@MainActor`-isolated because the production conformer reads `StorageDirectoryManager.shared`.
@MainActor
protocol SpotlightSyncSDStatusProviding: Sendable {
    func isEncrypted(sdId: String) -> Bool
    func isLocked(sdId: String) -> Bool
}

/// Production `SpotlightSyncSDStatusProviding` conformer, backed by the real `StorageDirectoryManager`.
struct StorageDirectorySpotlightStatusProvider: SpotlightSyncSDStatusProviding {
    func isEncrypted(sdId: String) -> Bool {
        StorageDirectoryManager.shared.getDirectory(id: sdId)?.encryption.kind.isEncrypted ?? false
    }

    func isLocked(sdId: String) -> Bool {
        StorageDirectoryManager.shared.isLocked(sdId: sdId)
    }
}

/// Reconciles DatabaseManager's ValueObservation snapshots against Spotlight, keeping the on-device
/// index in sync with notes/folders/tasks/projects across local edits, remote sync, and intents.
///
/// Items belonging to a locked encrypted Storage Directory are excluded from indexing by default;
/// enabling "index encrypted SDs in Spotlight" (`SpotlightEncryptedSDIndexingPreference`) includes
/// them while their SD is unlocked. Items are de-indexed immediately when removed from the DB
/// (including trash, since every "observe all" ValueObservation query already filters out deleted
/// rows) or when their SD locks again.
actor SpotlightSyncCoordinator {
    private let spotlightIndexing: any SpotlightIndexing
    private let sdStatusProvider: SpotlightSyncSDStatusProviding
    private let indexEncryptedSDsEnabled: @Sendable () -> Bool

    /// Previously-indexed identifiers, keyed by entity type name, so each type's diff is independent.
    private var indexedIdsByType: [String: Set<String>] = [:]

    init(
        spotlightIndexing: any SpotlightIndexing,
        sdStatusProvider: SpotlightSyncSDStatusProviding = StorageDirectorySpotlightStatusProvider(),
        indexEncryptedSDsEnabled: @escaping @Sendable () -> Bool = { SpotlightEncryptedSDIndexingPreference.isEnabled }
    ) {
        self.spotlightIndexing = spotlightIndexing
        self.sdStatusProvider = sdStatusProvider
        self.indexEncryptedSDsEnabled = indexEncryptedSDsEnabled
    }

    /// Reconciles one entity type's current full snapshot (as a GRDB ValueObservation's full-replace
    /// `onChange` delivers) against what was previously indexed: indexes eligible items (new or
    /// changed) and deletes items that disappeared from the snapshot or became ineligible for
    /// indexing (e.g. their SD just locked).
    func reconcile<Entity: IndexedEntity & Sendable>(
        current: [Entity],
        sdId: @Sendable (Entity) -> String
    ) async throws {
        let typeName = String(describing: Entity.self)
        var eligible: [Entity] = []
        for entity in current {
            if await isEligibleForIndexing(sdId: sdId(entity)) {
                eligible.append(entity)
            }
        }
        let eligibleIds = Set(eligible.map { String(describing: $0.id) })
        let previouslyIndexed = indexedIdsByType[typeName] ?? []

        let toDelete = previouslyIndexed.subtracting(eligibleIds)
        if !toDelete.isEmpty {
            try await spotlightIndexing.deleteIdentifiers(Array(toDelete), ofType: typeName)
        }
        if !eligible.isEmpty {
            try await spotlightIndexing.index(entities: eligible, priority: 0)
        }
        indexedIdsByType[typeName] = eligibleIds
    }

    private func isEligibleForIndexing(sdId: String) async -> Bool {
        guard await sdStatusProvider.isEncrypted(sdId: sdId) else { return true }
        guard await sdStatusProvider.isLocked(sdId: sdId) else { return indexEncryptedSDsEnabled() }
        return false
    }
}

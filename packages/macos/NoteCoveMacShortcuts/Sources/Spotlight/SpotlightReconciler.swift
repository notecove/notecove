import AppIntents
import Foundation
import NoteCoveIntents

/// Reconciles the companion app's Spotlight index against the CLI API's current bulk-list state:
/// notes, tasks, and folders (Projects are out of scope — neither `CLIProjectResponse` nor
/// `ProjectEntity` carries an `sdId` to evaluate eligibility against, the same gap
/// `SpotlightSyncCoordinator` has on iOS). Reuses the shared `NoteCoveIntents` `SpotlightIndexing`
/// implementation as-is.
///
/// Per Plan Questions 2 (Q10/Q11): items belonging to a locked encrypted Storage Directory are
/// excluded from indexing by default; the CLI-exposed "index encrypted SDs in Spotlight" setting
/// (`GET /cli/settings/spotlight-index-encrypted`) includes them while their SD is unlocked
/// (the server itself forces this off in paranoid mode, so this type has no separate paranoid-mode
/// branch of its own). Trash is handled implicitly: `GET /cli/notes` and `GET /cli/tasks` already
/// exclude trashed items server-side, so a trashed item simply disappears from the bulk list, same
/// as any other removal.
actor SpotlightReconciler {
    private let apiClient: CLIAPIClient
    private let spotlightIndexing: any SpotlightIndexing

    /// Previously-indexed identifiers, keyed by entity type name, so each type's diff is independent.
    private var indexedIdsByType: [String: Set<String>] = [:]

    init(apiClient: CLIAPIClient, spotlightIndexing: any SpotlightIndexing) {
        self.apiClient = apiClient
        self.spotlightIndexing = spotlightIndexing
    }

    /// Fetches the current full state from the CLI API and reconciles each entity type against
    /// what was indexed on the previous pass.
    func reconcile() async throws {
        let storageDirs = try await apiClient.getStorageDirs()
        let encryptedSDs = Set(storageDirs.filter(\.encrypted).map(\.id))
        let lockedSDs = Set(storageDirs.filter(\.locked).map(\.id))
        let indexEncryptedSDsEnabled = try await apiClient.getSpotlightIndexEncryptedSetting().enabled

        func isEligible(sdId: String) -> Bool {
            guard encryptedSDs.contains(sdId) else { return true }
            guard !lockedSDs.contains(sdId) else { return false }
            return indexEncryptedSDsEnabled
        }

        let notes = try await apiClient.getNotes(folderId: nil, sdId: nil)
        try await reconcileEntities(
            notes.map { NoteEntity(id: $0.id, title: $0.title, folderId: $0.folderId, storageDirectoryId: $0.sdId) },
            sdId: { $0.storageDirectoryId },
            isEligible: isEligible
        )

        let tasks = try await apiClient.getTasks(projectSlugPrefix: nil, stateId: nil, folderId: nil)
        try await reconcileEntities(
            tasks.map {
                TaskEntity(id: $0.id, title: $0.title, projectId: $0.projectId, stateId: $0.stateId,
                           storageDirectoryId: $0.sdId)
            },
            sdId: { $0.storageDirectoryId },
            isEligible: isEligible
        )

        let folders = try await apiClient.getFolders(sdId: nil)
        try await reconcileEntities(
            folders.map { FolderEntity(id: $0.id, name: $0.name, storageDirectoryId: $0.sdId) },
            sdId: { $0.storageDirectoryId },
            isEligible: isEligible
        )
    }

    /// Indexes `entities` and records them in `indexedIdsByType`, so a later `reconcile()` pass
    /// knows they're already indexed and doesn't miss deleting them once they become ineligible.
    /// Used by `SpotlightEventSyncCoordinator` so its event-driven indexing and this actor's own
    /// bulk bookkeeping never fall out of sync.
    func recordIndexed<Entity: IndexedEntity & Sendable>(_ entities: [Entity], priority: Int) async throws {
        guard !entities.isEmpty else { return }
        let typeName = String(describing: Entity.self)
        try await spotlightIndexing.index(entities: entities, priority: priority)
        var ids = indexedIdsByType[typeName] ?? []
        for entity in entities {
            ids.insert(String(describing: entity.id))
        }
        indexedIdsByType[typeName] = ids
    }

    /// Deletes `ids` of `type` and removes them from `indexedIdsByType`. See `recordIndexed`.
    func recordDeleted(ids: [String], type: String) async throws {
        guard !ids.isEmpty else { return }
        try await spotlightIndexing.deleteIdentifiers(ids, ofType: type)
        var remaining = indexedIdsByType[type] ?? []
        for id in ids {
            remaining.remove(id)
        }
        indexedIdsByType[type] = remaining
    }

    private func reconcileEntities<Entity: IndexedEntity & Sendable>(
        _ current: [Entity],
        sdId: (Entity) -> String,
        isEligible: (String) -> Bool
    ) async throws {
        let typeName = String(describing: Entity.self)
        let eligible = current.filter { isEligible(sdId($0)) }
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
}

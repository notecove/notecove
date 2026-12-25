import Foundation
import GRDB
import NoteCoveIntents

/// Starts `SpotlightSyncCoordinator`'s DB-observation-driven indexing at app launch and keeps it in sync
/// with Storage Directory lock/unlock transitions (which can flip an already-indexed item's eligibility
/// without the underlying row changing).
///
/// Call `setupObservation()` once after `DatabaseManager.setupDatabase()`, mirroring `FolderStore`.
@MainActor
final class SpotlightSyncStartup {
    static let shared = SpotlightSyncStartup()

    private let coordinator: SpotlightSyncCoordinator

    private var noteObservation: AnyDatabaseCancellable?
    private var folderObservation: AnyDatabaseCancellable?
    private var taskObservation: AnyDatabaseCancellable?
    private var projectObservation: AnyDatabaseCancellable?
    private var sdLockSubscription: UUID?

    /// Latest snapshot from each GRDB observation, re-reconciled on every SD lock/unlock transition
    /// since that alone can change which of these rows are eligible for indexing.
    private var latestNotes: [NoteRecord] = []
    private var latestFolders: [FolderRecord] = []
    private var latestTasks: [TaskRecord] = []
    private var latestProjects: [ProjectRecord] = []

    /// `coordinator` is injectable so tests can observe real GRDB-driven reconciliation against a
    /// fake `SpotlightIndexing`, without touching the real on-device Spotlight index.
    init(coordinator: SpotlightSyncCoordinator = SpotlightSyncCoordinator(spotlightIndexing: CoreSpotlightIndexing())) {
        self.coordinator = coordinator
    }

    /// Start GRDB observation of notes/folders/tasks/projects, and SD lock-state change notifications.
    /// Must be called once after the database is initialized (from NoteCoveApp after setupDatabase).
    func setupObservation() {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[SpotlightSyncStartup] Database not initialized — observation not started")
            return
        }

        noteObservation?.cancel()
        folderObservation?.cancel()
        taskObservation?.cancel()
        projectObservation?.cancel()
        if let token = sdLockSubscription {
            SDKeyRegistry.shared.unsubscribe(token)
        }

        noteObservation = dbManager.observeAllNotes().start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in MainActor.assumeIsolated {
                print("[SpotlightSyncStartup] note observation error: \(error)")
            } },
            onChange: { [self] records in MainActor.assumeIsolated {
                self.latestNotes = records
                self.reconcileNotes()
            } }
        )
        folderObservation = dbManager.observeFolders().start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in MainActor.assumeIsolated {
                print("[SpotlightSyncStartup] folder observation error: \(error)")
            } },
            onChange: { [self] records in MainActor.assumeIsolated {
                self.latestFolders = records
                self.reconcileFolders()
            } }
        )
        taskObservation = dbManager.observeAllTasks().start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in MainActor.assumeIsolated {
                print("[SpotlightSyncStartup] task observation error: \(error)")
            } },
            onChange: { [self] records in MainActor.assumeIsolated {
                self.latestTasks = records
                self.reconcileTasks()
            } }
        )
        projectObservation = dbManager.observeAllProjects().start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in MainActor.assumeIsolated {
                print("[SpotlightSyncStartup] project observation error: \(error)")
            } },
            onChange: { [self] records in MainActor.assumeIsolated {
                self.latestProjects = records
                self.reconcileProjects()
            } }
        )

        // SDKeyRegistry's listener can fire from any thread, so hop to the main actor before touching state.
        sdLockSubscription = SDKeyRegistry.shared.subscribe { [weak self] _ in
            self?.reconcileAllOnLockChange()
        }
    }

    private nonisolated func reconcileAllOnLockChange() {
        Task { @MainActor [weak self] in
            guard let self else { return }
            self.reconcileNotes()
            self.reconcileFolders()
            self.reconcileTasks()
            self.reconcileProjects()
        }
    }

    private func reconcileNotes() {
        let entities = latestNotes.map { record in
            NoteEntity(id: record.id, title: record.title, folderId: record.folderId, storageDirectoryId: record.sdId)
        }
        Task { try? await coordinator.reconcile(current: entities, sdId: { $0.storageDirectoryId }) }
    }

    private func reconcileFolders() {
        let entities = latestFolders.map { record in
            FolderEntity(id: record.id, name: record.name, storageDirectoryId: record.sdId)
        }
        Task { try? await coordinator.reconcile(current: entities, sdId: { $0.storageDirectoryId }) }
    }

    private func reconcileTasks() {
        let entities = latestTasks.map { record in
            TaskEntity(id: record.id, title: record.title, projectId: record.projectId, stateId: record.stateId, storageDirectoryId: record.sdId)
        }
        Task { try? await coordinator.reconcile(current: entities, sdId: { $0.storageDirectoryId }) }
    }

    private func reconcileProjects() {
        let records = latestProjects
        let entities = records.map { record in
            ProjectEntity(id: record.id, name: record.name, slugPrefix: record.slugPrefix)
        }
        let sdIdsById = Dictionary(uniqueKeysWithValues: records.map { ($0.id, $0.sdId) })
        Task { try? await coordinator.reconcile(current: entities, sdId: { sdIdsById[$0.id] ?? "" }) }
    }

    /// Reset all state — used in tests.
    func reset() {
        noteObservation?.cancel()
        folderObservation?.cancel()
        taskObservation?.cancel()
        projectObservation?.cancel()
        noteObservation = nil
        folderObservation = nil
        taskObservation = nil
        projectObservation = nil
        if let token = sdLockSubscription {
            SDKeyRegistry.shared.unsubscribe(token)
        }
        sdLockSubscription = nil
        latestNotes = []
        latestFolders = []
        latestTasks = []
        latestProjects = []
    }
}

import Foundation
import GRDB

/// Shared in-memory cache of all folders across all Storage Directories.
///
/// Kept in sync via GRDB ValueObservation: whenever any write touches the folders
/// table (local mutations via FolderDataBridge, or sync via BackgroundSyncService),
/// the observation fires and updates `folders` automatically.
///
/// Call `setupObservation()` once after `DatabaseManager.setupDatabase()` is called
/// to start the reactive observation.
///
/// Allows NoteListView and NoteEditorView to access the already-loaded folder list
/// without hitting the database on every move-picker interaction.
@MainActor
final class FolderStore {
    static let shared = FolderStore()
    private init() {}

    /// All non-deleted folders across all SDs.
    private(set) var folders: [Folder] = []

    /// GRDB observation cancellable — held for the lifetime of the store.
    private var observationCancellable: AnyDatabaseCancellable?

    // MARK: - Observation Setup

    /// Start GRDB observation of the folders table.
    /// Must be called once after the database is initialized (from NoteCoveApp after setupDatabase).
    func setupObservation() {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[FolderStore] Database not initialized — observation not started")
            return
        }

        observationCancellable?.cancel()

        let observation = dbManager.observeFolders()
        observationCancellable = observation.start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { error in
                MainActor.assumeIsolated {
                    print("[FolderStore] GRDB folder observation error: \(error)")
                }
            },
            onChange: { [self] records in
                // .immediate scheduling delivers callbacks on the main queue.
                // Use assumeIsolated to update synchronously without an async Task hop.
                MainActor.assumeIsolated {
                    self.folders = records.map { Folder(from: $0) }
                }
            }
        )
    }

    // MARK: - Loading

    /// Load (or reload) all folders from the database.
    /// Used as a fallback when the observation hasn't fired yet.
    func load() async {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        var allFolders: [Folder] = []
        do {
            let records = try dbManager.fetchFolders()
            allFolders = records.map { Folder(from: $0) }
        } catch {
            print("[FolderStore] Error loading folders: \(error)")
        }
        folders = allFolders
    }

    /// Reset all state — used in tests.
    func reset() {
        observationCancellable?.cancel()
        observationCancellable = nil
        folders = []
    }

    /// Directly set the folder list — called by FolderTreeView's GRDB observation handler
    /// so consumers (NoteListView, NoteEditorView) can read without an extra DB hit.
    func update(folders: [Folder]) {
        self.folders = folders
    }

    // MARK: - Queries

    /// Return folders belonging to a specific Storage Directory.
    func foldersForSD(_ sdId: String) -> [Folder] {
        folders.filter { $0.sdId == sdId }
    }

    /// Like foldersForSD but triggers a load if the store is empty, then returns.
    /// Use this in views that may open before FolderTreeView has populated the store.
    func foldersForSDLazy(_ sdId: String) async -> [Folder] {
        if folders.isEmpty {
            await load()
        }
        return foldersForSD(sdId)
    }
}

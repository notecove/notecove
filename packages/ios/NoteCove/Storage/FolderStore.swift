import Foundation

/// Shared in-memory cache of all folders across all Storage Directories.
///
/// Populated by FolderTreeView.loadAllFolders() and kept in sync via
/// .foldersDidChange notifications. Allows NoteListView and NoteEditorView
/// to access the already-loaded folder list without hitting the database on
/// every move-picker interaction.
@MainActor
final class FolderStore {
    static let shared = FolderStore()
    private init() {
        NotificationCenter.default.addObserver(
            forName: .foldersDidChange,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.load()
            }
        }
    }

    /// All non-deleted folders across all SDs.
    private(set) var folders: [Folder] = []

    // MARK: - Loading

    /// Load (or reload) all folders from the database.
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
        folders = []
    }

    /// Directly set the folder list — called by FolderTreeView after it loads from DB,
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

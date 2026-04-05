import Foundation

/**
 * Smart Folders Sync Manager
 *
 * Manages syncing of smart folders from CRDT to database cache.
 * Follows the ProjectsSyncManager pattern.
 *
 * Sync strategy:
 * - Load SmartFolderDoc from disk (log files + snapshots)
 * - Extract smart folder data
 * - Update database cache
 * - Track vector clock for incremental sync
 */

@MainActor
final class SmartFoldersSyncManager: ObservableObject {
    static let shared = SmartFoldersSyncManager()

    private let crdtManager = CRDTManager.shared
    private let dbManager = DatabaseManager.shared
    private let storageManager = StorageDirectoryManager.shared

    @Published private(set) var lastError: Error?

    /// SDs for which the last sync threw filesDownloading — these need a retry
    /// even if the log directory's mod time hasn't changed.
    private(set) var pendingDownloadRetry: Set<String> = []

    /// Whether a specific SD has a pending download retry
    func hasPendingDownloadRetry(for sdId: String) -> Bool {
        pendingDownloadRetry.contains(sdId)
    }

    private init() {}

    // MARK: - Smart Folder Sync

    /// Sync all smart folders from CRDT to database for a storage directory
    @discardableResult
    func syncSmartFolders(sdId: String) async throws -> BackgroundSyncService.SingletonSyncResult {
        NSLog("[SmartFoldersSyncManager] Syncing smart folders for SD: \(sdId)")

        do {
            let smartFolders = try await crdtManager.loadSmartFolders(sdId: sdId)
            NSLog("[SmartFoldersSyncManager] Loaded \(smartFolders.count) smart folders from CRDT")

            for info in smartFolders {
                if info.deleted {
                    // Remove deleted smart folders from cache
                    try dbManager.deleteSmartFolder(id: info.id)
                    NSLog("[SmartFoldersSyncManager] Removed deleted smart folder: \(info.name)")
                    continue
                }

                let record = SmartFolderRecord(
                    id: info.id,
                    sdId: info.sdId,
                    name: info.name,
                    icon: info.icon,
                    filterJson: info.filterJson,
                    sortJson: info.sortJson,
                    created: info.created,
                    modified: info.modified,
                    deleted: false,
                    sortOrder: info.order
                )
                try dbManager.saveSmartFolder(record)
                NSLog("[SmartFoldersSyncManager] Saved smart folder: \(info.name)")
            }

            // Persist vector clock and document state
            let vectorClockJson = await crdtManager.getSmartFoldersVectorClock(sdId: sdId)
            if let vectorClockJson = vectorClockJson {
                let documentStateBase64 = await crdtManager.getSmartFoldersStateBase64(sdId: sdId) ?? ""
                let documentState = Data(base64Encoded: documentStateBase64) ?? Data()
                let record = SmartFolderSyncStateRecord(
                    sdId: sdId,
                    vectorClock: vectorClockJson,
                    documentState: documentState,
                    updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
                )
                try dbManager.upsertSmartFolderSyncState(record)
            }

            // Close the doc to free memory
            await crdtManager.closeSmartFoldersDoc(sdId: sdId)

            // Notify UI
            NotificationCenter.default.post(name: .smartFoldersDidChange, object: nil)

            lastError = nil
            pendingDownloadRetry.remove(sdId)
            let vectorClock = BackgroundSyncService.parseVectorClock(vectorClockJson)
            NSLog("[SmartFoldersSyncManager] Smart folders sync complete")
            return BackgroundSyncService.SingletonSyncResult(synced: true, vectorClock: vectorClock)
        } catch CRDTError.filesDownloading(let count) {
            NSLog("[SmartFoldersSyncManager] \(count) smart folder log files downloading — will retry")
            pendingDownloadRetry.insert(sdId)
            lastError = CRDTError.filesDownloading(count: count)
            throw CRDTError.filesDownloading(count: count)
        } catch {
            NSLog("[SmartFoldersSyncManager] Error syncing smart folders: \(error)")
            lastError = error
            throw error
        }
    }

    /// Full sync for a storage directory
    func fullSync(sdId: String) async throws {
        try await syncSmartFolders(sdId: sdId)
    }

    /// Check if smart folders need syncing
    func syncIfNeeded(sdId: String) async throws {
        // Skip if CRDT bridge is not ready yet; the sync will be retried on app resume
        guard crdtManager.isInitialized else {
            NSLog("[SmartFoldersSyncManager] CRDT not initialized, skipping sync for SD: \(sdId)")
            return
        }

        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            return
        }

        let smartFoldersDir = await crdtManager.getSmartFoldersDirectory(sdURL: sdURL)
        let logsDir = smartFoldersDir.appendingPathComponent("logs")

        if FileManager.default.fileExists(atPath: logsDir.path) || pendingDownloadRetry.contains(sdId) {
            // Smart folders directory exists (or a previous attempt triggered a download and needs retry)
            pendingDownloadRetry.remove(sdId)
            try await syncSmartFolders(sdId: sdId)
        }
    }
}

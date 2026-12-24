import Foundation
import Combine
import UIKit

/// Monitors all registered storage directories for changes and triggers reloads
/// Polls while app is in foreground, pauses in background
@MainActor
final class SyncMonitor: ObservableObject {
    static let shared = SyncMonitor()

    /// Published event for when notes have been updated
    @Published private(set) var lastSyncTime: Date?
    @Published private(set) var isSyncing = false
    @Published private(set) var syncError: Error?

    /// Polling interval in seconds (while app is in foreground)
    var pollingInterval: TimeInterval = 60

    private var cancellables = Set<AnyCancellable>()
    /// Track mod times per SD: [sdId: [noteId: Date]]
    private var lastKnownNoteModTimes: [String: [String: Date]] = [:]
    /// Track folder mod time per SD: [sdId: Date]
    private var lastKnownFolderModTime: [String: Date] = [:]
    /// Track virtual-folders/logs mod time per SD for smart folder change detection: [sdId: Date]
    private var lastKnownSmartFolderLogModTime: [String: Date] = [:]
    private var pollingTimer: Timer?
    private var isInForeground = true

    private let storageManager = StorageDirectoryManager.shared

    /// Keeps sync running when an encrypted SD is unlocked (by whatever means)
    private var unlockTrigger: SDUnlockSyncTrigger?

    private init() {
        setupLifecycleObservers()
        startPolling()
        unlockTrigger = SDUnlockSyncTrigger(registry: .shared) { [weak self] _ in self?.syncSoon() }
    }

    /// Run a sync pass shortly, from any thread
    nonisolated func syncSoon() {
        Task { @MainActor in await SyncMonitor.shared.performSync() }
    }

    /// The directories a sync pass may read: locked encrypted SDs are left alone entirely, so they
    /// are never mistaken for empty or missing and nothing about them is recorded as caught up.
    nonisolated static func syncableDirectories(_ sds: [StorageDirectoryInfo], registry: SDKeyRegistry) -> [StorageDirectoryInfo] {
        sds.filter { sd in
            guard let url = sd.url else { return true }
            return !registry.isLocked(url)
        }
    }

    // MARK: - Lifecycle

    private func setupLifecycleObservers() {
        // Listen for app becoming active
        NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
            .sink { [weak self] _ in
                self?.isInForeground = true
                self?.startPolling()
                Task { @MainActor in
                    await self?.performSync()
                }
            }
            .store(in: &cancellables)

        // Listen for app entering foreground
        NotificationCenter.default.publisher(for: UIApplication.willEnterForegroundNotification)
            .sink { [weak self] _ in
                self?.isInForeground = true
                self?.startPolling()
                Task { @MainActor in
                    await self?.performSync()
                }
            }
            .store(in: &cancellables)

        // Listen for app going to background
        NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)
            .sink { [weak self] _ in
                self?.isInForeground = false
                self?.stopPolling()
            }
            .store(in: &cancellables)
    }

    // MARK: - Polling

    private func startPolling() {
        stopPolling() // Clear any existing timer

        pollingTimer = Timer.scheduledTimer(withTimeInterval: pollingInterval, repeats: true) { [weak self] _ in
            Task { @MainActor in
                await self?.performSync()
            }
        }
    }

    private func stopPolling() {
        pollingTimer?.invalidate()
        pollingTimer = nil
    }

    // MARK: - Sync

    /// Trigger a manual sync
    func triggerSync() async {
        await performSync()
    }

    private func performSync() async {
        guard !isSyncing else { return }

        let registeredSDs = Self.syncableDirectories(storageManager.registeredDirectories, registry: .shared)
        guard !registeredSDs.isEmpty else {
            NSLog("[SyncMonitor] No registered SDs, skipping sync")
            return
        }
        NSLog("[SyncMonitor] Starting sync for %d SDs", registeredSDs.count)

        isSyncing = true
        syncError = nil

        var totalNewNotes = 0
        var totalModifiedNotes = 0
        var totalDeletedNotes = 0
        var hadFolderChanges = false

        for sd in registeredSDs {
            guard let url = sd.url else {
                print("[SyncMonitor] SD \(sd.id) has no URL, skipping")
                continue
            }

            do {
                // Scan for new/modified notes in this SD
                let changes = try scanForChanges(in: url, sdId: sd.id)

                if changes.hasChanges {
                    // Get all changed note IDs
                    let changedNoteIds = changes.newNotes + changes.modifiedNotes

                    // Update database via BackgroundSyncService
                    await BackgroundSyncService.shared.syncChangedNotes(changedNoteIds, sdId: sd.id)

                    totalNewNotes += changes.newNotes.count
                    totalModifiedNotes += changes.modifiedNotes.count
                    totalDeletedNotes += changes.deletedNotes.count
                }

                // Check for folder changes
                if checkForFolderChanges(in: url, sdId: sd.id) {
                    hadFolderChanges = true
                }

                // Check for smart folder changes (virtual-folders/logs directory) or pending download retry
                let needsSmartFolderSync = smartFolderLogsDidChange(in: url, sdId: sd.id)
                    || SmartFoldersSyncManager.shared.hasPendingDownloadRetry(for: sd.id)
                if needsSmartFolderSync {
                    NSLog("[SyncMonitor] Smart folder sync triggered for SD: %@", sd.id)
                    do {
                        try await SmartFoldersSyncManager.shared.syncIfNeeded(sdId: sd.id)
                    } catch {
                        NSLog("[SyncMonitor] Smart folder sync failed for SD %@: %@", sd.id, error.localizedDescription)
                    }
                }
            } catch {
                print("[SyncMonitor] Sync error for SD \(sd.id): \(error)")
                // Continue with other SDs even if one fails
            }
        }

        // Note: folder changes are handled reactively via GRDB ValueObservation in
        // FolderTreeView and FolderStore — no notification post needed here.

        // Retry any pending downloads
        if totalNewNotes > 0 || totalModifiedNotes > 0 {
            await BackgroundSyncService.shared.retryPendingNotes()
            print("[SyncMonitor] Synced changes across all SDs - new: \(totalNewNotes), modified: \(totalModifiedNotes), deleted: \(totalDeletedNotes)")
        }

        lastSyncTime = Date()
        isSyncing = false
    }

    // MARK: - Change Detection

    private struct SyncChanges {
        var newNotes: [String] = []
        var modifiedNotes: [String] = []
        var deletedNotes: [String] = []

        var hasChanges: Bool {
            !newNotes.isEmpty || !modifiedNotes.isEmpty || !deletedNotes.isEmpty
        }
    }

    private func scanForChanges(in sdURL: URL, sdId: String) throws -> SyncChanges {
        let fm = FileManager.default
        let notesDir = sdURL.appendingPathComponent("notes")

        guard fm.fileExists(atPath: notesDir.path) else {
            return SyncChanges()
        }

        // Initialize per-SD tracking if needed
        if lastKnownNoteModTimes[sdId] == nil {
            lastKnownNoteModTimes[sdId] = [:]
        }

        var changes = SyncChanges()
        var currentNoteIds = Set<String>()

        // Scan note directories (handles both flat and sharded structure)
        let contents = try fm.contentsOfDirectory(
            at: notesDir,
            includingPropertiesForKeys: [.contentModificationDateKey, .isDirectoryKey]
        )

        for itemURL in contents {
            guard let values = try? itemURL.resourceValues(forKeys: [.isDirectoryKey]),
                  values.isDirectory == true else {
                continue
            }

            let name = itemURL.lastPathComponent

            // Shard directories have 1 or 2 character names; note IDs are always longer
            if name.count <= 2 {
                // This is a first-level shard directory - scan recursively
                try scanShardedNotesForChanges(
                    firstLevelDir: itemURL,
                    currentNoteIds: &currentNoteIds,
                    changes: &changes,
                    sdId: sdId,
                    fm: fm
                )
            } else {
                // This is a direct note directory (flat structure)
                try checkNoteForChanges(
                    noteURL: itemURL,
                    noteId: name,
                    currentNoteIds: &currentNoteIds,
                    changes: &changes,
                    sdId: sdId,
                    fm: fm
                )
            }
        }

        // Check for deleted notes in this SD
        if let sdNoteModTimes = lastKnownNoteModTimes[sdId] {
            for (noteId, _) in sdNoteModTimes {
                if !currentNoteIds.contains(noteId) {
                    changes.deletedNotes.append(noteId)
                }
            }
        }

        // Remove deleted notes from tracking
        for noteId in changes.deletedNotes {
            lastKnownNoteModTimes[sdId]?.removeValue(forKey: noteId)
        }

        return changes
    }

    /// Scan sharded notes directory for changes (two-level structure)
    private func scanShardedNotesForChanges(
        firstLevelDir: URL,
        currentNoteIds: inout Set<String>,
        changes: inout SyncChanges,
        sdId: String,
        fm: FileManager
    ) throws {
        let secondLevelDirs = try fm.contentsOfDirectory(
            at: firstLevelDir,
            includingPropertiesForKeys: [.isDirectoryKey]
        )

        for secondLevelURL in secondLevelDirs {
            guard let values = try? secondLevelURL.resourceValues(forKeys: [.isDirectoryKey]),
                  values.isDirectory == true,
                  secondLevelURL.lastPathComponent.count <= 2 else {
                continue
            }

            // Read actual note directories
            let noteDirs = try fm.contentsOfDirectory(
                at: secondLevelURL,
                includingPropertiesForKeys: [.isDirectoryKey]
            )

            for noteURL in noteDirs {
                guard let values = try? noteURL.resourceValues(forKeys: [.isDirectoryKey]),
                      values.isDirectory == true else {
                    continue
                }

                let noteId = noteURL.lastPathComponent
                try checkNoteForChanges(
                    noteURL: noteURL,
                    noteId: noteId,
                    currentNoteIds: &currentNoteIds,
                    changes: &changes,
                    sdId: sdId,
                    fm: fm
                )
            }
        }
    }

    /// Check a single note directory for changes
    private func checkNoteForChanges(
        noteURL: URL,
        noteId: String,
        currentNoteIds: inout Set<String>,
        changes: inout SyncChanges,
        sdId: String,
        fm: FileManager
    ) throws {
        currentNoteIds.insert(noteId)

        // Get latest modification time from logs folder
        let logsDir = noteURL.appendingPathComponent("logs")
        var latestModTime: Date = .distantPast

        if let logFiles = try? fm.contentsOfDirectory(
            at: logsDir,
            includingPropertiesForKeys: [.contentModificationDateKey]
        ) {
            for logFile in logFiles {
                if let logValues = try? logFile.resourceValues(forKeys: [.contentModificationDateKey]),
                   let modDate = logValues.contentModificationDate,
                   modDate > latestModTime {
                    latestModTime = modDate
                }
            }
        }

        // Check against last known state for this SD
        if let lastKnown = lastKnownNoteModTimes[sdId]?[noteId] {
            if latestModTime > lastKnown {
                changes.modifiedNotes.append(noteId)
            }
        } else {
            changes.newNotes.append(noteId)
        }

        lastKnownNoteModTimes[sdId]?[noteId] = latestModTime
    }

    /// Clear the change tracking cache
    func clearCache() {
        lastKnownNoteModTimes.removeAll()
        lastKnownFolderModTime.removeAll()
        lastKnownSmartFolderLogModTime.removeAll()
    }

    /// Clear cache for a specific SD (e.g., when SD is removed)
    func clearCache(forSD sdId: String) {
        lastKnownNoteModTimes.removeValue(forKey: sdId)
        lastKnownFolderModTime.removeValue(forKey: sdId)
        lastKnownSmartFolderLogModTime.removeValue(forKey: sdId)
    }

    /// Check if smart folder log files (virtual-folders/logs) have changed in a specific SD.
    /// Returns true when a change is detected (but not on the very first observation, to avoid
    /// triggering a sync on every cold start before the initial fullSync has run).
    private func smartFolderLogsDidChange(in sdURL: URL, sdId: String) -> Bool {
        let fm = FileManager.default
        let logsDir = sdURL
            .appendingPathComponent("virtual-folders")
            .appendingPathComponent("logs")

        guard fm.fileExists(atPath: logsDir.path) else {
            return false
        }

        var latestModTime: Date = .distantPast

        if let logFiles = try? fm.contentsOfDirectory(
            at: logsDir,
            includingPropertiesForKeys: [.contentModificationDateKey]
        ) {
            for logFile in logFiles where logFile.pathExtension == "crdtlog" || logFile.lastPathComponent.hasSuffix(".crdtlog.zst") {
                if let values = try? logFile.resourceValues(forKeys: [.contentModificationDateKey]),
                   let modDate = values.contentModificationDate,
                   modDate > latestModTime {
                    latestModTime = modDate
                }
            }
        }

        let lastKnown = lastKnownSmartFolderLogModTime[sdId] ?? .distantPast
        let isFirstObservation = lastKnown == .distantPast
        if latestModTime > lastKnown {
            lastKnownSmartFolderLogModTime[sdId] = latestModTime
            // Don't fire on first observation — fullSync already handles the initial load
            return !isFirstObservation
        }

        return false
    }

    /// Check if folder CRDT files have changed in a specific SD
    private func checkForFolderChanges(in sdURL: URL, sdId: String) -> Bool {
        let fm = FileManager.default
        let foldersLogsDir = sdURL.appendingPathComponent("folders").appendingPathComponent("logs")

        guard fm.fileExists(atPath: foldersLogsDir.path) else {
            return false
        }

        var latestModTime: Date = .distantPast

        // Find the latest modification time among folder log files
        if let logFiles = try? fm.contentsOfDirectory(
            at: foldersLogsDir,
            includingPropertiesForKeys: [.contentModificationDateKey]
        ) {
            for logFile in logFiles {
                if let values = try? logFile.resourceValues(forKeys: [.contentModificationDateKey]),
                   let modDate = values.contentModificationDate,
                   modDate > latestModTime {
                    latestModTime = modDate
                }
            }
        }

        // Check if folders have been modified since last check for this SD
        let lastKnown = lastKnownFolderModTime[sdId] ?? .distantPast
        let wasDistantPast = lastKnown == .distantPast
        if latestModTime > lastKnown {
            lastKnownFolderModTime[sdId] = latestModTime
            // Don't trigger on first check (when lastKnownFolderModTime was .distantPast)
            return !wasDistantPast
        }

        return false
    }
}

// MARK: - Notification Names

extension Notification.Name {
    /// Posted when notes have changed in the database (general notification)
    static let notesDidChange = Notification.Name("NoteCove.notesDidChange")

    /// Posted when a note is synced from another instance
    /// userInfo contains: ["noteId": String]
    static let noteDidSyncFromOtherInstance = Notification.Name("NoteCove.noteDidSyncFromOtherInstance")

    /// Posted when tasks have changed in the database (general notification)
    static let tasksDidChange = Notification.Name("NoteCove.tasksDidChange")

    /// Posted when a task is synced from another instance
    /// userInfo contains: ["taskId": String]
    static let taskDidSyncFromOtherInstance = Notification.Name("NoteCove.taskDidSyncFromOtherInstance")

    /// Posted when a task's metadata is updated locally (state, type, priority, etc.)
    /// userInfo contains: ["taskId": String]
    static let taskDidUpdate = Notification.Name("NoteCove.taskDidUpdate")

    /// Posted when smart folders have changed in the database
    static let smartFoldersDidChange = Notification.Name("NoteCove.smartFoldersDidChange")

    /// Posted by StorageDirectoryManager after security-scoped resource access is successfully
    /// restored (both on cold launch and on every foreground cycle). Use this instead of
    /// onChange(of: hasAccess) — hasAccess stays true across background/foreground so its
    /// false→true transition is unreliable.
    static let storageAccessResumed = Notification.Name("NoteCove.storageAccessResumed")
}

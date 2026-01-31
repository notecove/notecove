import Foundation
import Combine

/// Helper for timestamped logging during performance debugging
private let logDateFormatter: DateFormatter = {
    let formatter = DateFormatter()
    formatter.dateFormat = "HH:mm:ss.SSS"
    return formatter
}()

private func logTimestamp() -> String {
    return logDateFormatter.string(from: Date())
}

/// Sync state for tracking progress
enum SyncState: Equatable {
    case notStarted
    case syncing(progress: SyncProgress)
    case complete
    case pendingDownloads(count: Int)
}

/// Progress information for sync
struct SyncProgress: Equatable {
    var totalNotes: Int
    var syncedNotes: Int
    var pendingDownloads: Int
    var isDownloadingFromCloud: Bool

    var fractionComplete: Double {
        guard totalNotes > 0 else { return 0 }
        return Double(syncedNotes) / Double(totalNotes)
    }
}

/// Background sync service that monitors iCloud files and populates the database
/// This ensures the UI always reads from the fast database, never blocking on file I/O
@MainActor
final class BackgroundSyncService: ObservableObject {
    static let shared = BackgroundSyncService()

    /// Current sync state
    @Published private(set) var syncState: SyncState = .notStarted

    /// Error from last sync attempt
    @Published private(set) var lastError: Error?

    private let crdtManager = CRDTManager.shared
    private let dbManager = DatabaseManager.shared
    private let storageManager = StorageDirectoryManager.shared
    private let projectsSyncManager = ProjectsSyncManager.shared

    /// Notes that are pending download
    private var pendingNotes: Set<String> = []

    /// Notes that failed to sync (will retry on next poll)
    private var failedNotes: Set<String> = []

    /// Notes recently synced from other instances (to prevent overwriting with stale data)
    /// Maps noteId -> timestamp of last sync from other instance
    private var recentlySyncedFromOther: [String: Date] = [:]

    /// How long to protect notes from being overwritten after sync from other instance
    private let recentSyncProtectionSeconds: TimeInterval = 10.0

    /// Polling group: notes waiting for CRDT files to sync from other instances
    /// Maps noteId -> (sdId, sdURL, instanceId, expectedSequence, addedTime)
    private var pollingGroup: [String: PollingGroupEntry] = [:]

    /// Polling group entry
    private struct PollingGroupEntry {
        let sdId: String
        let sdURL: URL
        let instanceId: String
        let expectedSequence: Int
        let addedTime: Date
    }

    /// Polling group timer
    private var pollingGroupTimer: Timer?

    /// How often to check the polling group (seconds)
    private let pollingGroupInterval: TimeInterval = 10.0

    private init() {}

    // MARK: - Full Sync

    /// Perform a full sync of all notes to the database
    /// Call this when selecting a storage directory for the first time
    /// - Returns: Number of notes successfully synced
    @discardableResult
    func fullSync() async throws -> Int {
        let tTotal = CFAbsoluteTimeGetCurrent()
        NSLog("🔄 [BackgroundSyncService] fullSync starting...")
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            NSLog("❌ [BackgroundSyncService] No active storage directory!")
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let sdId = activeDir.id
        NSLog("📁 [BackgroundSyncService] Active SD: %@ at %@", sdId, sdURL.path)

        // Initialize CRDT manager if needed
        let tCRDTInit = CFAbsoluteTimeGetCurrent()
        if !crdtManager.isInitialized {
            NSLog("⚙️ [BackgroundSyncService] Initializing CRDT manager...")
            try crdtManager.initialize()
        }
        let crdtInitMs = (CFAbsoluteTimeGetCurrent() - tCRDTInit) * 1000

        // Sync folders first
        let tFolders = CFAbsoluteTimeGetCurrent()
        do {
            try await syncFolders(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing folders: %@", error.localizedDescription)
            print("[BackgroundSyncService] Error syncing folders: \(error)")
            // Continue with notes even if folders fail
        }
        let foldersMs = (CFAbsoluteTimeGetCurrent() - tFolders) * 1000

        // Sync projects
        let tProjects = CFAbsoluteTimeGetCurrent()
        do {
            try await projectsSyncManager.syncProjects(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing projects: %@", error.localizedDescription)
            print("[BackgroundSyncService] Error syncing projects: \(error)")
            // Continue with notes even if projects fail
        }
        let projectsMs = (CFAbsoluteTimeGetCurrent() - tProjects) * 1000

        // Get list of all note IDs
        let noteIds = try listNoteIds(in: sdURL)
        let totalNotes = noteIds.count
        NSLog("📝 [BackgroundSyncService] Found %d notes to sync", totalNotes)

        var syncedCount = 0
        var pendingDownloadCount = 0

        // Update state
        syncState = .syncing(progress: SyncProgress(
            totalNotes: totalNotes,
            syncedNotes: 0,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        ))

        // Sync each note
        let tNotes = CFAbsoluteTimeGetCurrent()
        for noteId in noteIds {
            do {
                let success = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                if success {
                    syncedCount += 1
                } else {
                    pendingDownloadCount += 1
                }
            } catch CRDTError.filesDownloading {
                pendingDownloadCount += 1
                pendingNotes.insert(noteId)
            } catch {
                print("[BackgroundSyncService] Error syncing note \(noteId): \(error)")
                failedNotes.insert(noteId)
            }

            // Update progress
            syncState = .syncing(progress: SyncProgress(
                totalNotes: totalNotes,
                syncedNotes: syncedCount,
                pendingDownloads: pendingDownloadCount,
                isDownloadingFromCloud: pendingDownloadCount > 0
            ))
        }
        let notesMs = (CFAbsoluteTimeGetCurrent() - tNotes) * 1000
        let noteAvgMs = totalNotes > 0 ? notesMs / Double(totalNotes) : 0

        // Sync task metadata for all tasks (notes with isTask=true)
        do {
            let taskCount = try await syncTaskMetadata(sdId: sdId)
            NSLog("✅ [BackgroundSyncService] Synced metadata for %d tasks", taskCount)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing task metadata: %@", error.localizedDescription)
            print("[BackgroundSyncService] Error syncing task metadata: \(error)")
            // Not fatal - tasks can still be synced on-demand when viewing
        }

        // Update final state
        if pendingDownloadCount > 0 {
            syncState = .pendingDownloads(count: pendingDownloadCount)
        } else {
            syncState = .complete
        }

        let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
        NSLog("[Startup] fullSync: crdtInit=%.1fms, folderSync=%.1fms, projectSync=%.1fms, noteSync=%.1fms (%d notes, avg=%.1fms/note), total=%.1fms",
              crdtInitMs, foldersMs, projectsMs, notesMs, totalNotes, noteAvgMs, totalMs)

        print("[BackgroundSyncService] Full sync complete: \(syncedCount)/\(totalNotes) synced, \(pendingDownloadCount) pending")
        return syncedCount
    }

    // MARK: - Incremental Sync (Warm Start)

    /// Perform incremental sync using activity log watermarks.
    /// Only processes items that changed since last session.
    /// Per ADR/storage/startup-sync-strategy.md — used on warm start when DB is populated.
    func incrementalSync() async throws {
        let tTotal = CFAbsoluteTimeGetCurrent()
        NSLog("🔄 [BackgroundSyncService] incrementalSync starting...")

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            NSLog("❌ [BackgroundSyncService] No active storage directory!")
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let sdId = activeDir.id

        // Initialize CRDT manager if needed (loads JS bridge + restores watermarks from DB)
        let tCRDTInit = CFAbsoluteTimeGetCurrent()
        if !crdtManager.isInitialized {
            NSLog("⚙️ [BackgroundSyncService] Initializing CRDT manager...")
            try crdtManager.initialize()
        }
        let crdtInitMs = (CFAbsoluteTimeGetCurrent() - tCRDTInit) * 1000

        // Yield to main thread so GRDB observation callbacks can deliver
        // cached notes to the UI before we start any expensive work
        await _Concurrency.Task.yield()

        // Always sync low-cardinality singletons (cheap, no watermark needed)
        let tFolders = CFAbsoluteTimeGetCurrent()
        do {
            try await syncFolders(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing folders: %@", error.localizedDescription)
        }
        let foldersMs = (CFAbsoluteTimeGetCurrent() - tFolders) * 1000

        let tProjects = CFAbsoluteTimeGetCurrent()
        do {
            try await projectsSyncManager.syncProjects(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing projects: %@", error.localizedDescription)
        }
        let projectsMs = (CFAbsoluteTimeGetCurrent() - tProjects) * 1000

        // Process activity logs since last watermark
        let tActivity = CFAbsoluteTimeGetCurrent()
        let activityDir = sdURL.appendingPathComponent("activity")
        let activitySync = ActivitySync(
            activityDir: activityDir,
            ownInstanceId: InstanceID.shared.id,
            ownProfileId: ProfileID.shared.id
        )
        let entries = activitySync.syncFromOtherInstances()
        let activityMs = (CFAbsoluteTimeGetCurrent() - tActivity) * 1000

        // Sync changed notes from activity entries
        let tNotes = CFAbsoluteTimeGetCurrent()
        let noteEntries = entries.filter { $0.itemType == "note" }
        var noteSyncCount = 0

        // Deduplicate: keep highest sequence per noteId
        var noteEntriesById: [String: ActivityEntry] = [:]
        for entry in noteEntries {
            if let existing = noteEntriesById[entry.itemId] {
                if entry.sequence > existing.sequence {
                    noteEntriesById[entry.itemId] = entry
                }
            } else {
                noteEntriesById[entry.itemId] = entry
            }
        }

        for (noteId, entry) in noteEntriesById {
            do {
                let success = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                if success {
                    noteSyncCount += 1
                }

                // Check if source instance files have arrived, add to polling group if not
                let hasFiles = hasFilesFromInstance(noteId: noteId, sdURL: sdURL, instanceId: entry.instanceId)
                if !hasFiles {
                    addToPollingGroup(
                        noteId: noteId,
                        sdId: sdId,
                        sdURL: sdURL,
                        instanceId: entry.instanceId,
                        expectedSequence: entry.sequence
                    )
                }
            } catch {
                print("[BackgroundSyncService] Error syncing note \(noteId) during incremental sync: \(error)")
            }
        }
        let notesMs = (CFAbsoluteTimeGetCurrent() - tNotes) * 1000

        // Sync changed tasks from activity entries
        let tTasks = CFAbsoluteTimeGetCurrent()
        let taskEntries = entries.filter { $0.itemType == "task" }
        var taskSyncCount = 0

        if !taskEntries.isEmpty {
            // Deduplicate task entries
            let uniqueTaskIds = Set(taskEntries.map { $0.itemId })
            let projectRecords = (try? dbManager.getProjects(sdId: sdId)) ?? []
            var projectSlugPrefixes: [String: String] = [:]
            for project in projectRecords {
                projectSlugPrefixes[project.id] = project.slugPrefix
            }

            for taskId in uniqueTaskIds {
                do {
                    let taskInfo = try crdtManager.loadTaskInfo(taskId: taskId)
                    var task = Task(from: taskInfo, sdId: sdId)

                    if let projectId = taskInfo.projectId,
                       let slugPrefix = projectSlugPrefixes[projectId],
                       let slug = crdtManager.computeTaskSlug(taskId: taskId, projectSlugPrefix: slugPrefix) {
                        task.slugShort = slug.short
                        task.slugFull = slug.full
                    }

                    try dbManager.saveTask(task)
                    taskSyncCount += 1
                } catch {
                    print("[BackgroundSyncService] Error syncing task \(taskId) during incremental sync: \(error)")
                }
            }
        }
        let tasksMs = (CFAbsoluteTimeGetCurrent() - tTasks) * 1000

        // Start polling group timer for any items with pending files
        startPollingGroupTimer()

        syncState = .complete

        let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
        NSLog("[Startup] incrementalSync: crdtInit=%.1fms, folderSync=%.1fms, projectSync=%.1fms, activityLog=%.1fms (%d entries), noteSync=%.1fms (%d notes), taskSync=%.1fms (%d tasks), total=%.1fms",
              crdtInitMs, foldersMs, projectsMs, activityMs, entries.count, notesMs, noteEntriesById.count, tasksMs, taskSyncCount, totalMs)
    }

    /// Sync folders from disk to the database
    /// - Parameter sdId: The storage directory ID
    private func syncFolders(sdId: String) async throws {
        print("[BackgroundSyncService] Syncing folders for SD: \(sdId)")

        // Load folder tree from disk
        _ = try crdtManager.loadFolderTreeState(sdId: sdId)

        // Get all visible folders
        let folderInfos = try crdtManager.getVisibleFolders(sdId: sdId)

        // Convert to database records and upsert
        for folderInfo in folderInfos {
            let record = FolderRecord(
                id: folderInfo.id,
                name: folderInfo.name,
                parentId: folderInfo.parentId,
                sdId: folderInfo.sdId,
                order: folderInfo.order,
                deleted: folderInfo.deleted
            )
            try dbManager.upsertFolder(record)
        }

        // Close folder tree to free memory
        crdtManager.closeFolderTree(sdId: sdId)

        print("[BackgroundSyncService] Synced \(folderInfos.count) folders for SD \(sdId)")
    }

    /// Sync a single note to the database
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID
    ///   - sdURL: The storage directory URL
    /// - Returns: true if synced, false if pending download
    func syncNote(noteId: String, sdId: String, sdURL: URL) async throws -> Bool {
        // Use sharded path: {SD}/notes/{first}/{second}/{noteId}/
        let noteDir = crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = noteDir.appendingPathComponent("logs")

        // Check if files are downloaded
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            if pendingCount > 0 {
                // Start downloads
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                print("[BackgroundSyncService] Note \(noteId) has \(pendingCount) files downloading")
                return false
            }
        }

        // Load note info via CRDT manager and save snapshot (for faster future loads)
        // Skip snapshot if note is currently open in editor (the overload handles this check)
        print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): calling loadNoteInfo...")
        let noteInfo = try crdtManager.loadNoteInfo(noteId: noteId, sdURL: sdURL, sdId: sdId, saveSnapshot: true)
        print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): extracted title='\(noteInfo.title)', preview='\(noteInfo.preview.prefix(50))'")

        // Convert to database record
        let record = NoteRecord(
            id: noteInfo.id,
            title: noteInfo.title,
            sdId: sdId,
            folderId: noteInfo.folderId,
            created: Int64(noteInfo.createdAt.timeIntervalSince1970 * 1000),
            modified: Int64(noteInfo.modifiedAt.timeIntervalSince1970 * 1000),
            deleted: noteInfo.deleted,
            pinned: noteInfo.pinned,
            contentPreview: noteInfo.preview,
            contentText: noteInfo.preview  // For now, just use preview as full text
        )

        // Upsert to database
        print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): calling upsertNote...")
        try dbManager.upsertNote(record)
        print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): upserted to database")

        // Remove from pending/failed sets
        pendingNotes.remove(noteId)
        failedNotes.remove(noteId)

        // Push to editor if note is currently open
        let currentNoteId = NoteEditorBridge.shared.currentNoteId
        if currentNoteId == noteId {
            print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Note is currently open, pushing update to editor")
            // Close the note first to allow loadNoteState to create a fresh ydoc
            crdtManager.closeNote(noteId: noteId)

            if let stateBase64 = try? crdtManager.loadNoteState(noteId: noteId, sdId: sdId) {
                print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Pushing update to editor, state size: \(stateBase64.count)")
                NoteEditorBridge.shared.pushUpdate(noteId: noteId, updateBase64: stateBase64)
                crdtManager.closeNote(noteId: noteId)
                print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Successfully pushed update to editor")
            } else {
                print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Failed to load state for editor push")
            }
        } else {
            print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Note not currently open (currentNoteId=\(currentNoteId ?? "nil")), skipping editor push")
        }

        print("[\(logTimestamp())] [BackgroundSyncService] Synced note \(noteId): \(noteInfo.title)")
        return true
    }

    /// Check if a note has CRDT files from a specific instance
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    ///   - instanceId: The instance ID to look for
    /// - Returns: True if files from the specified instance exist
    private func hasFilesFromInstance(noteId: String, sdURL: URL, instanceId: String) -> Bool {
        // Use sharded path: {SD}/notes/{first}/{second}/{noteId}/logs/
        let noteDir = crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = noteDir.appendingPathComponent("logs")

        guard FileManager.default.fileExists(atPath: logsDir.path) else {
            return false
        }

        do {
            let files = try FileManager.default.contentsOfDirectory(atPath: logsDir.path)
            for file in files {
                guard file.hasSuffix(".crdtlog") else { continue }
                // Filename format: {profileId}.{instanceId}.{timestamp}.crdtlog
                // (Legacy iOS files may use underscores: {profileId}_{instanceId}_{timestamp}.crdtlog)
                // Check for both formats for backward compatibility
                if file.contains("_\(instanceId)_") || file.contains(".\(instanceId).") {
                    return true
                }
            }
        } catch {
            print("[BackgroundSyncService] Error listing log files: \(error)")
        }

        return false
    }

    // MARK: - Activity-Based Sync

    /// Sync notes based on activity entries from other instances
    /// This is the main entry point when ActivityMonitor detects changes
    func syncFromActivity(_ entries: [ActivityEntry]) async {
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            return
        }

        let sdId = activeDir.id

        // Group entries by itemId, keeping highest sequence per instance
        var itemEntries: [String: ActivityEntry] = [:]
        for entry in entries {
            let existing = itemEntries[entry.itemId]
            if existing == nil || entry.sequence > existing!.sequence {
                itemEntries[entry.itemId] = entry
            }
        }

        print("[BackgroundSyncService] syncFromActivity: \(itemEntries.count) items to sync")

        var syncedAny = false
        let now = Date()

        for (itemId, entry) in itemEntries {
            // For now, only sync notes (itemType == "note")
            guard entry.itemType == "note" else { continue }
            let noteId = itemId
            // Sync immediately with whatever CRDT files are available
            do {
                // syncNote now handles pushing to editor if the note is open
                _ = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                syncedAny = true

                // Track sync from other instance
                recentlySyncedFromOther[noteId] = now

                // Check if we have files from the source instance
                let hasFiles = hasFilesFromInstance(noteId: noteId, sdURL: sdURL, instanceId: entry.instanceId)

                // If we didn't find files from the source instance, add to polling group
                // for another sync once the CRDT files arrive via iCloud
                if !hasFiles {
                    print("[BackgroundSyncService] No files from \(entry.instanceId) for \(noteId) yet, adding to polling group")
                    addToPollingGroup(
                        noteId: noteId,
                        sdId: sdId,
                        sdURL: sdURL,
                        instanceId: entry.instanceId,
                        expectedSequence: entry.sequence
                    )
                }

                // Post notification
                NotificationCenter.default.post(
                    name: .noteDidSyncFromOtherInstance,
                    object: nil,
                    userInfo: ["noteId": noteId]
                )
            } catch {
                print("[BackgroundSyncService] Error syncing \(noteId): \(error)")
            }
        }

        if syncedAny {
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        }
    }

    // MARK: - Polling Group

    /// Add a note to the polling group for persistent polling
    private func addToPollingGroup(noteId: String, sdId: String, sdURL: URL, instanceId: String, expectedSequence: Int) {
        pollingGroup[noteId] = PollingGroupEntry(
            sdId: sdId,
            sdURL: sdURL,
            instanceId: instanceId,
            expectedSequence: expectedSequence,
            addedTime: Date()
        )
        startPollingGroupTimer()
        print("[BackgroundSyncService] Added \(noteId) to polling group (waiting for \(instanceId)), now tracking \(pollingGroup.count) notes")
    }

    /// Remove a note from the polling group
    private func removeFromPollingGroup(noteId: String) {
        pollingGroup.removeValue(forKey: noteId)
        if pollingGroup.isEmpty {
            stopPollingGroupTimer()
        }
    }

    /// Start the polling group timer if not already running
    private func startPollingGroupTimer() {
        guard pollingGroupTimer == nil else { return }
        pollingGroupTimer = Timer.scheduledTimer(withTimeInterval: pollingGroupInterval, repeats: true) { [weak self] _ in
            _Concurrency.Task { @MainActor in
                await self?.checkPollingGroup()
            }
        }
        print("[BackgroundSyncService] Started polling group timer (interval: \(pollingGroupInterval)s)")
    }

    /// Stop the polling group timer
    private func stopPollingGroupTimer() {
        pollingGroupTimer?.invalidate()
        pollingGroupTimer = nil
        print("[BackgroundSyncService] Stopped polling group timer")
    }

    /// Check notes in the polling group
    private func checkPollingGroup() async {
        guard !pollingGroup.isEmpty else { return }

        let now = Date()
        var syncedNotes: [String] = []

        print("[BackgroundSyncService] Checking polling group with \(pollingGroup.count) notes")

        for (noteId, entry) in pollingGroup {
            // Check if files from the expected instance have arrived
            if hasFilesFromInstance(noteId: noteId, sdURL: entry.sdURL, instanceId: entry.instanceId) {
                print("[BackgroundSyncService] Found files from \(entry.instanceId) for \(noteId) in polling group, syncing")
                do {
                    _ = try await syncNote(noteId: noteId, sdId: entry.sdId, sdURL: entry.sdURL)
                    syncedNotes.append(noteId)

                    // Track sync and push to editor
                    recentlySyncedFromOther[noteId] = now
                    if NoteEditorBridge.shared.currentNoteId == noteId {
                        // Close the note first - it may be open from editor's initial load
                        crdtManager.closeNote(noteId: noteId)

                        if let stateBase64 = try? crdtManager.loadNoteState(noteId: noteId, sdId: entry.sdId) {
                            print("[BackgroundSyncService] Pushing update to editor for note \(noteId) from polling group")
                            NoteEditorBridge.shared.pushUpdate(noteId: noteId, updateBase64: stateBase64)
                            crdtManager.closeNote(noteId: noteId)
                        } else {
                            print("[BackgroundSyncService] Failed to load state for editor push of note \(noteId) from polling group")
                        }
                    }

                    NotificationCenter.default.post(
                        name: .noteDidSyncFromOtherInstance,
                        object: nil,
                        userInfo: ["noteId": noteId]
                    )
                } catch {
                    print("[BackgroundSyncService] Error syncing note \(noteId) from polling group: \(error)")
                }
            }
        }

        // Remove synced notes from polling group
        for noteId in syncedNotes {
            removeFromPollingGroup(noteId: noteId)
        }

        // Notify UI if we synced anything
        if !syncedNotes.isEmpty {
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
            print("[BackgroundSyncService] Polling group synced \(syncedNotes.count) notes: \(syncedNotes)")
        }
    }

    /// Sync notes that changed (detected by SyncMonitor, ActivityMonitor, or local auto-save)
    /// - Parameter noteIds: IDs of notes that changed
    /// - Parameter fromOtherInstance: If true, posts per-note notifications and pushes live updates to open editor
    /// - Parameter fromLocalAutoSave: If true, this is from local editing - only update modified timestamp, skip title extraction
    func syncChangedNotes(_ noteIds: [String], fromOtherInstance: Bool = false, fromLocalAutoSave: Bool = false) async {
        // Log the caller for debugging
        let caller = fromOtherInstance ? "ActivityMonitor" : (fromLocalAutoSave ? "LocalAutoSave" : "SyncMonitor")
        print("[\(logTimestamp())] [BackgroundSyncService] syncChangedNotes called by \(caller) with \(noteIds.count) notes: \(noteIds.prefix(3))...")

        // For local auto-saves, only update the modified timestamp - skip full title extraction
        // This is a performance optimization to avoid loading all CRDT files on every keystroke
        // Title will be extracted when the user navigates away from the note
        if fromLocalAutoSave {
            for noteId in noteIds {
                do {
                    try dbManager.updateNoteModifiedTimestamp(id: noteId)
                } catch {
                    print("[BackgroundSyncService] Error updating timestamp for \(noteId): \(error)")
                }
            }
            return
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            return
        }

        let sdId = activeDir.id

        // Clean up old entries from recentlySyncedFromOther
        let now = Date()
        recentlySyncedFromOther = recentlySyncedFromOther.filter { _, timestamp in
            now.timeIntervalSince(timestamp) < recentSyncProtectionSeconds
        }

        var syncedAny = false

        for noteId in noteIds {
            // If this is from SyncMonitor (not from other instance),
            // check if we should skip to avoid overwriting fresh remote data
            if !fromOtherInstance {
                if let lastSyncFromOther = recentlySyncedFromOther[noteId] {
                    let elapsed = now.timeIntervalSince(lastSyncFromOther)
                    if elapsed < recentSyncProtectionSeconds {
                        print("[BackgroundSyncService] Skipping note \(noteId) - recently synced from other instance \(String(format: "%.1f", elapsed))s ago")
                        continue
                    }
                }
            }

            do {
                // Note: For activity-based syncing from other instances, use syncFromActivity() instead
                // This path is for SyncMonitor file-change detection
                _ = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                syncedAny = true

                // If this change came from another instance, record the timestamp and push updates
                if fromOtherInstance {
                    // Record that we synced this note from another instance
                    recentlySyncedFromOther[noteId] = now
                    print("[BackgroundSyncService] Marked note \(noteId) as recently synced from other instance")

                    // Check if this note is open in the editor
                    if NoteEditorBridge.shared.currentNoteId == noteId {
                        // Close the note first - it may be open from editor's initial load
                        crdtManager.closeNote(noteId: noteId)

                        // Load the note state to push to editor
                        // This reloads from disk to get the merged state
                        if let stateBase64 = try? crdtManager.loadNoteState(noteId: noteId, sdId: sdId) {
                            print("[BackgroundSyncService] Pushing update to editor for note \(noteId) from syncChangedNotes")
                            NoteEditorBridge.shared.pushUpdate(noteId: noteId, updateBase64: stateBase64)
                            // Close the note we just loaded (editor has its own copy)
                            crdtManager.closeNote(noteId: noteId)
                        } else {
                            print("[BackgroundSyncService] Failed to load state for editor push of note \(noteId) from syncChangedNotes")
                        }
                    }

                    // Post per-note notification for UI updates (e.g., sync indicator)
                    NotificationCenter.default.post(
                        name: .noteDidSyncFromOtherInstance,
                        object: nil,
                        userInfo: ["noteId": noteId]
                    )
                    print("[BackgroundSyncService] Posted sync notification for note \(noteId)")
                }
            } catch {
                print("[BackgroundSyncService] Error syncing changed note \(noteId): \(error)")
            }
        }

        // Only notify if we actually synced something
        if syncedAny {
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        }
    }

    /// Retry syncing notes that are pending download
    func retryPendingNotes() async {
        guard !pendingNotes.isEmpty else { return }
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            return
        }

        let sdId = activeDir.id
        var stillPending = 0

        for noteId in pendingNotes {
            do {
                let success = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                if !success {
                    stillPending += 1
                }
            } catch {
                stillPending += 1
            }
        }

        // Update state
        if stillPending > 0 {
            syncState = .pendingDownloads(count: stillPending)
        } else if pendingNotes.isEmpty && failedNotes.isEmpty {
            syncState = .complete
        }
    }

    // MARK: - Helpers

    /// List all note IDs from a storage directory
    /// Handles both flat (legacy) and two-level sharded structure
    /// Sharded: {SD}/notes/{a}/{b}/{noteId}/
    /// Flat: {SD}/notes/{noteId}/
    private func listNoteIds(in sdURL: URL) throws -> [String] {
        let notesDir = sdURL.appendingPathComponent("notes")

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            return []
        }

        var noteIds: [String] = []

        let contents = try FileManager.default.contentsOfDirectory(
            at: notesDir,
            includingPropertiesForKeys: [.isDirectoryKey]
        )

        for url in contents {
            guard let values = try? url.resourceValues(forKeys: [.isDirectoryKey]),
                  values.isDirectory == true else {
                continue
            }

            let name = url.lastPathComponent

            // Check if this is a sharded directory (single character) or a note directory
            if name.count == 1 {
                // This is a first-level shard directory - scan recursively
                let shardedNotes = try scanShardedNotes(firstLevelDir: url)
                noteIds.append(contentsOf: shardedNotes)
            } else {
                // This is a direct note directory (flat structure)
                noteIds.append(name)
            }
        }

        return noteIds
    }

    /// Scan two-level sharded notes directory structure
    /// {firstLevelDir}/{b}/{noteId}/
    private func scanShardedNotes(firstLevelDir: URL) throws -> [String] {
        var noteIds: [String] = []

        let secondLevelDirs = try FileManager.default.contentsOfDirectory(
            at: firstLevelDir,
            includingPropertiesForKeys: [.isDirectoryKey]
        )

        for secondLevelURL in secondLevelDirs {
            guard let values = try? secondLevelURL.resourceValues(forKeys: [.isDirectoryKey]),
                  values.isDirectory == true,
                  secondLevelURL.lastPathComponent.count == 1 else {
                continue
            }

            // Read actual note directories
            let noteDirs = try FileManager.default.contentsOfDirectory(
                at: secondLevelURL,
                includingPropertiesForKeys: [.isDirectoryKey]
            )

            for noteURL in noteDirs {
                guard let values = try? noteURL.resourceValues(forKeys: [.isDirectoryKey]),
                      values.isDirectory == true else {
                    continue
                }
                noteIds.append(noteURL.lastPathComponent)
            }
        }

        return noteIds
    }

    /// Sync task metadata from task CRDT files to the tasks table
    /// This scans the tasks directory and populates the tasks table
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Number of tasks synced
    private func syncTaskMetadata(sdId: String) async throws -> Int {
        NSLog("🔄 [BackgroundSyncService] Syncing task metadata for SD: \(sdId)")

        // First, load all projects to get their slug prefixes
        let projectRecords = try dbManager.getProjects(sdId: sdId)
        var projectSlugPrefixes: [String: String] = [:]
        for project in projectRecords {
            projectSlugPrefixes[project.id] = project.slugPrefix
        }
        NSLog("📦 [BackgroundSyncService] Loaded \(projectSlugPrefixes.count) projects for slug computation")

        // Get all task IDs from the tasks directory
        let taskIds = try crdtManager.listTaskIds()
        NSLog("📝 [BackgroundSyncService] Found \(taskIds.count) tasks in storage directory")

        var syncedCount = 0

        for taskId in taskIds {
            do {
                // Extract task metadata from CRDT
                let taskInfo = try crdtManager.loadTaskInfo(taskId: taskId)

                // Create task from CRDT info
                var task = Task(from: taskInfo, sdId: sdId)

                // Compute slug if we have a project slug prefix
                if let projectId = taskInfo.projectId,
                   let slugPrefix = projectSlugPrefixes[projectId],
                   let slug = crdtManager.computeTaskSlug(taskId: taskId, projectSlugPrefix: slugPrefix) {
                    task.slugShort = slug.short
                    task.slugFull = slug.full
                    NSLog("🏷️ [BackgroundSyncService] Computed slug for task \(taskId): \(slug.short)")
                } else {
                    NSLog("⚠️ [BackgroundSyncService] Could not compute slug for task \(taskId) - projectId: \(taskInfo.projectId ?? "nil")")
                }

                // Save to tasks table
                try dbManager.saveTask(task)

                syncedCount += 1
                if syncedCount % 10 == 0 {
                    NSLog("📝 [BackgroundSyncService] Synced \(syncedCount)/\(taskIds.count) tasks...")
                }
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Failed to sync task \(taskId): \(error)")
                // Continue with other tasks even if one fails
                continue
            }
        }

        NSLog("✅ [BackgroundSyncService] Synced \(syncedCount) tasks total")
        return syncedCount
    }

    /// Reset sync state (e.g., when switching storage directories)
    func reset() {
        syncState = .notStarted
        pendingNotes.removeAll()
        failedNotes.removeAll()
        recentlySyncedFromOther.removeAll()
        lastError = nil
    }
}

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

// MARK: - Phantom Disk Checker Protocol

/// Result of checking whether an item's CRDT directory exists on disk
enum PhantomDiskStatus {
    case absent              // No directory on disk — true phantom
    case presentAvailable    // Directory exists and files are available locally
    case pendingDownload     // Directory exists but iCloud downloads are pending
}

/// Protocol for checking disk presence of items. Extracted for testability —
/// tests can inject a mock to simulate iCloud pending states.
protocol PhantomDiskChecker {
    func noteDirectoryStatus(noteId: String, sdURL: URL) -> PhantomDiskStatus
    func taskDirectoryStatus(taskId: String, sdURL: URL) -> PhantomDiskStatus
}

/// Default implementation using sharded paths + FileManager + iCloudFileHelper
struct DefaultPhantomDiskChecker: PhantomDiskChecker {

    func noteDirectoryStatus(noteId: String, sdURL: URL) -> PhantomDiskStatus {
        let noteDir = shardedDirectory(base: "notes", itemId: noteId, sdURL: sdURL)
        return directoryStatus(at: noteDir)
    }

    func taskDirectoryStatus(taskId: String, sdURL: URL) -> PhantomDiskStatus {
        let taskDir = shardedDirectory(base: "tasks", itemId: taskId, sdURL: sdURL)
        return directoryStatus(at: taskDir)
    }

    /// Compute sharded path: {SD}/{base}/{first}/{second}/{itemId}/
    private func shardedDirectory(base: String, itemId: String, sdURL: URL) -> URL {
        let baseDir = sdURL.appendingPathComponent(base)
        guard itemId.count >= 2 else {
            return baseDir.appendingPathComponent(itemId)
        }
        let firstChar = String(itemId.prefix(1)).lowercased()
        let secondChar = String(itemId.dropFirst().prefix(1)).lowercased()
        return baseDir
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(itemId)
    }

    private func directoryStatus(at url: URL) -> PhantomDiskStatus {
        guard FileManager.default.fileExists(atPath: url.path) else {
            return .absent
        }
        // Check if the logs subdirectory has pending iCloud downloads
        let logsDir = url.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            if !iCloudFileHelper.isDirectoryFullyDownloaded(logsDir) {
                return .pendingDownload
            }
        }
        return .presentAvailable
    }
}

// MARK: - Phantom Cleanup

/// Remove phantom items from the database — items that exist in DB but have no
/// CRDT files on disk. This is the "In DB but not on disk" direction of reconciliation
/// per ADR/storage/startup-sync-strategy.md.
///
/// For each phantom:
/// 1. If directory exists on disk with pending iCloud downloads → skip (trigger download)
/// 2. Otherwise → hard delete from DB (check if task vs note for proper cleanup)
///
/// Free function (not on BackgroundSyncService) for testability and to avoid
/// growing the class body beyond SwiftLint limits.
@MainActor
func cleanupPhantomItems(
    phantomNoteIds: Set<String>,
    phantomTaskIds: Set<String>,
    dbManager: DatabaseManager,
    diskChecker: PhantomDiskChecker,
    sdURL: URL
) async -> Int {
    let totalPhantoms = phantomNoteIds.count + phantomTaskIds.count

    guard totalPhantoms > 0 else { return 0 }

    NSLog("[Reconciliation] Phantom cleanup: %d notes, %d tasks in DB but not on disk",
          phantomNoteIds.count, phantomTaskIds.count)

    var removedCount = 0
    var skippedPending = 0

    // Clean up phantom notes
    for (index, noteId) in phantomNoteIds.enumerated() {
        let status = diskChecker.noteDirectoryStatus(noteId: noteId, sdURL: sdURL)

        switch status {
        case .pendingDownload:
            skippedPending += 1
            NSLog("[Reconciliation] Phantom note %@ has pending iCloud downloads, skipping", noteId)
        case .absent:
            // True phantom — check if it's actually a task
            do {
                if let _ = try dbManager.getTask(id: noteId) {
                    try dbManager.hardDeleteTask(id: noteId)
                } else {
                    try dbManager.hardDeleteNote(id: noteId)
                }
                removedCount += 1
                NSLog("[Reconciliation] Removed phantom note %@ from database", noteId)
            } catch {
                NSLog("[Reconciliation] Error removing phantom note %@: %@", noteId, error.localizedDescription)
            }
        case .presentAvailable:
            // Directory exists and is available — not actually a phantom
            // (disk scan may have missed it, or it appeared between scan and cleanup)
            break
        }

        if (index + 1) % 5 == 0 {
            await Task.yield()
        }
    }

    // Clean up phantom tasks
    for (index, taskId) in phantomTaskIds.enumerated() {
        let status = diskChecker.taskDirectoryStatus(taskId: taskId, sdURL: sdURL)

        switch status {
        case .pendingDownload:
            skippedPending += 1
            NSLog("[Reconciliation] Phantom task %@ has pending iCloud downloads, skipping", taskId)
        case .absent:
            do {
                try dbManager.hardDeleteTask(id: taskId)
                removedCount += 1
                NSLog("[Reconciliation] Removed phantom task %@ from database", taskId)
            } catch {
                NSLog("[Reconciliation] Error removing phantom task %@: %@", taskId, error.localizedDescription)
            }
        case .presentAvailable:
            break
        }

        if (index + 1) % 5 == 0 {
            await Task.yield()
        }
    }

    NSLog("[Reconciliation] Phantom cleanup completed: removed=%d, skippedPending=%d",
          removedCount, skippedPending)

    return removedCount
}

/// State for background reconciliation (Layer 3 backstop per ADR/storage/startup-sync-strategy.md)
enum ReconciliationState: Equatable {
    case idle
    case reconciling(found: Int)
    case completed(synced: Int)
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
    var totalTasks: Int
    var syncedTasks: Int
    var pendingDownloads: Int
    var isDownloadingFromCloud: Bool

    /// Combined total of notes and tasks
    var totalItems: Int { totalNotes + totalTasks }

    /// Combined synced count of notes and tasks
    var syncedItems: Int { syncedNotes + syncedTasks }

    var fractionComplete: Double {
        guard totalItems > 0 else { return 0 }
        return Double(syncedItems) / Double(totalItems)
    }
}

/// Background sync service that monitors iCloud files and populates the database
/// This ensures the UI always reads from the fast database, never blocking on file I/O
@MainActor
// swiftlint:disable type_body_length
final class BackgroundSyncService: ObservableObject {
    static let shared = BackgroundSyncService()

    /// Current sync state
    @Published private(set) var syncState: SyncState = .notStarted

    /// Error from last sync attempt
    @Published private(set) var lastError: Error?

    /// Reconciliation state (separate from syncState per ADR)
    @Published private(set) var reconciliationState: ReconciliationState = .idle

    let crdtManager = CRDTManager.shared
    private let dbManager = DatabaseManager.shared
    private let storageManager = StorageDirectoryManager.shared
    private let projectsSyncManager = ProjectsSyncManager.shared
    private let smartFoldersSyncManager = SmartFoldersSyncManager.shared

    /// Whether fullSync is currently running (prevents concurrent syncChangedNotes)
    private var isFullSyncRunning = false

    /// How many sync requests were skipped because the SD was locked (diagnostics and tests)
    private(set) var lockedSkipCount = 0

    /// Notes that are pending download — maps noteId → sdId
    private var pendingNotes: [String: String] = [:]

    /// Notes that failed to sync (will retry on next poll) — maps noteId → sdId
    private var failedNotes: [String: String] = [:]

    /// Notes recently synced from other instances (to prevent overwriting with stale data)
    /// Maps noteId -> timestamp of last sync from other instance
    private var recentlySyncedFromOther: [String: Date] = [:]

    /// How long to protect notes from being overwritten after sync from other instance
    private let recentSyncProtectionSeconds: TimeInterval = 10.0

    /// Polling group timer (3-second tick per ADR)
    private var pollingGroupTimer: Timer?

    /// How often to check the polling group (seconds)
    /// Per ADR/storage/startup-sync-strategy.md: iOS tick (vs desktop 500ms); increased from 3s for battery
    private let pollingGroupInterval: TimeInterval = 10.0

    /// Full repoll timer (30 minutes)
    private var fullRepollTimer: Timer?
    private let fullRepollInterval: TimeInterval = 30 * 60

    /// Timestamp when fullSync last completed (used to suppress redundant SyncMonitor re-syncs)
    private var lastFullSyncCompletedAt: Date?

    /// How long after fullSync to suppress SyncMonitor re-syncs (seconds)
    private let fullSyncCooldownSeconds: TimeInterval = 30.0

    private init() {}

    // MARK: - Full Sync

    /// Perform a full sync of all notes to the database
    /// Call this when selecting a storage directory for the first time
    /// - Returns: Number of notes successfully synced
    @discardableResult
    func fullSync() async throws -> Int {
        #if DEBUG
        let tTotal = CFAbsoluteTimeGetCurrent()
        #endif
        NSLog("🔄 [BackgroundSyncService] fullSync starting...")
        isFullSyncRunning = true
        defer { isFullSyncRunning = false }
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            NSLog("❌ [BackgroundSyncService] No active storage directory!")
            throw CRDTError.fileNotFound("No active storage directory")
        }

        if SDKeyRegistry.shared.isLocked(sdURL) {
            NSLog("🔒 [BackgroundSyncService] fullSync skipped: SD %@ is locked", activeDir.id)
            lockedSkipCount += 1
            return 0
        }

        let sdId = activeDir.id
        NSLog("📁 [BackgroundSyncService] Active SD: %@ at %@", sdId, sdURL.path)

        // Initialize CRDT manager if needed
        #if DEBUG
        let tCRDTInit = CFAbsoluteTimeGetCurrent()
        #endif
        if !crdtManager.isInitialized {
            NSLog("⚙️ [BackgroundSyncService] Initializing CRDT manager...")
            try await crdtManager.initialize()
        }
        #if DEBUG
        let crdtInitMs = (CFAbsoluteTimeGetCurrent() - tCRDTInit) * 1000
        #endif

        // Discover and apply deletions from other instances before syncing
        // This ensures we don't sync items that were permanently deleted elsewhere
        let deletionsApplied = await discoverAndApplyDeletions(sdId: sdId, sdURL: sdURL)
        if deletionsApplied > 0 {
            NSLog("🗑️ [BackgroundSyncService] Applied %d permanent deletions from other instances", deletionsApplied)
        }

        // Sync folders first
        #if DEBUG
        let tFolders = CFAbsoluteTimeGetCurrent()
        #endif
        do {
            try await syncFolders(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing folders: %@", error.localizedDescription)
            print("[BackgroundSyncService] Error syncing folders: \(error)")
            // Continue with notes even if folders fail
        }
        #if DEBUG
        let foldersMs = (CFAbsoluteTimeGetCurrent() - tFolders) * 1000
        #endif

        // Sync projects for ALL registered SDs (not just active)
        #if DEBUG
        let tProjects = CFAbsoluteTimeGetCurrent()
        #endif
        await syncProjectsForAllRegisteredSDs()
        #if DEBUG
        let projectsMs = (CFAbsoluteTimeGetCurrent() - tProjects) * 1000
        #endif

        // Sync smart folders
        do {
            try await smartFoldersSyncManager.syncSmartFolders(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing smart folders: %@", error.localizedDescription)
        }

        // Get list of all note IDs and task IDs upfront so the progress bar
        // shows the combined total from the start (Option B: combined count)
        let noteIds = try listNoteIds(in: sdURL)
        let totalNotes = noteIds.count
        NSLog("📝 [BackgroundSyncService] Found %d notes to sync", totalNotes)

        let taskIds = try await crdtManager.listTaskIds()
        let totalTasks = taskIds.count
        NSLog("📝 [BackgroundSyncService] Found %d tasks to sync", totalTasks)

        var syncedCount = 0
        var pendingDownloadCount = 0

        // Update state with combined total so the progress bar shows notes+tasks
        syncState = .syncing(progress: SyncProgress(
            totalNotes: totalNotes,
            syncedNotes: 0,
            totalTasks: totalTasks,
            syncedTasks: 0,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        ))

        // Preload project slug prefixes for inline task sync.
        // This ensures that when we call syncSingleTaskRecord immediately after syncNote,
        // we already have the project metadata needed for slug computation.
        // Prevents the intermediate DB state where task-notes appear as plain notes in
        // smart folders (between note sync and the batch syncTaskMetadata pass).
        let inlineProjectRecords = (try? dbManager.getProjects(sdId: sdId)) ?? []
        var inlineProjectSlugPrefixes: [String: String] = [:]
        var inlineProjectTaskIds: [String: [String]] = [:]
        for project in inlineProjectRecords {
            inlineProjectSlugPrefixes[project.id] = project.slugPrefix
            inlineProjectTaskIds[project.id] = (try? dbManager.getTasks(projectId: project.id))?.map { $0.id } ?? []
        }
        let taskIdSet = Set(taskIds)

        // Sync each note (skip filesystem snapshot writes — they already exist on disk)
        #if DEBUG
        let tNotes = CFAbsoluteTimeGetCurrent()
        #endif
        var processedCount = 0
        for noteId in noteIds {
            var noteSynced = false
            do {
                let result = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL, saveFilesystemSnapshot: false)
                if result.synced {
                    syncedCount += 1
                    noteSynced = true
                } else {
                    pendingDownloadCount += 1
                }
            } catch CRDTError.filesDownloading {
                pendingDownloadCount += 1
                pendingNotes[noteId] = sdId
            } catch {
                print("[BackgroundSyncService] Error syncing note \(noteId): \(error)")
                failedNotes[noteId] = sdId
            }

            // Inline task sync: if this note is a task and was successfully synced,
            // write the task record immediately so smart folders never see the note
            // in the transient "task-as-plain-note" state.
            // Failures are non-fatal — syncTaskMetadata below acts as a safety net.
            if noteSynced && taskIdSet.contains(noteId) {
                do {
                    try await syncSingleTaskRecord(
                        taskId: noteId,
                        sdId: sdId,
                        sdURL: sdURL,
                        projectSlugPrefixes: &inlineProjectSlugPrefixes,
                        projectTaskIds: &inlineProjectTaskIds
                    )
                } catch {
                    NSLog("⚠️ [BackgroundSyncService] Inline task sync failed for %@: %@",
                          noteId, error.localizedDescription)
                    // Not fatal — syncTaskMetadata below will retry
                }
            }

            processedCount += 1

            // Update progress and yield to let SwiftUI render the progress bar
            syncState = .syncing(progress: SyncProgress(
                totalNotes: totalNotes,
                syncedNotes: processedCount,
                totalTasks: totalTasks,
                syncedTasks: 0,
                pendingDownloads: pendingDownloadCount,
                isDownloadingFromCloud: pendingDownloadCount > 0
            ))
            try? await Task.sleep(nanoseconds: 1_000_000) // 1ms yield for UI updates
        }
        #if DEBUG
        let notesMs = (CFAbsoluteTimeGetCurrent() - tNotes) * 1000
        let noteAvgMs = totalNotes > 0 ? notesMs / Double(totalNotes) : 0
        #endif

        // Sync task metadata for all tasks (notes with isTask=true), tracking progress
        do {
            let taskCount = try await syncTaskMetadata(
                sdId: sdId,
                preloadedTaskIds: taskIds,
                totalNotes: totalNotes,
                pendingDownloadCount: pendingDownloadCount
            )
            NSLog("✅ [BackgroundSyncService] Synced metadata for %d tasks", taskCount)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing task metadata: %@", error.localizedDescription)
            print("[BackgroundSyncService] Error syncing task metadata: \(error)")
            // Not fatal - tasks can still be synced on-demand when viewing
        }

        // Sync items (folders, smart folders, notes, tasks) for non-active SDs
        // so views that query across all SDs show the full picture.
        await syncItemsForNonActiveSDs()

        // Update final state
        lastFullSyncCompletedAt = Date()
        if pendingDownloadCount > 0 {
            syncState = .pendingDownloads(count: pendingDownloadCount)
        } else {
            syncState = .complete
        }

        // Start polling group and full repoll timers
        startPollingGroupTimer()
        startFullRepollTimer()

        // Reconcile after timers start — catches items missed during fullSync (mirrors incrementalSync).
        Task { await self.reconcile() }

        #if DEBUG
        let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
        NSLog("[Startup] fullSync: crdtInit=%.1fms, folderSync=%.1fms, projectSync=%.1fms, noteSync=%.1fms (%d notes, avg=%.1fms/note), total=%.1fms",
              crdtInitMs, foldersMs, projectsMs, notesMs, totalNotes, noteAvgMs, totalMs)
        #endif

        print("[BackgroundSyncService] Full sync complete: \(syncedCount)/\(totalNotes) synced, \(pendingDownloadCount) pending")
        return syncedCount
    }

    // MARK: - Incremental Sync (Warm Start)

    /// Perform incremental sync using activity log watermarks.
    /// Only processes items that changed since last session.
    /// Per ADR/storage/startup-sync-strategy.md — used on warm start when DB is populated.
    func incrementalSync() async throws {
        #if DEBUG
        let tTotal = CFAbsoluteTimeGetCurrent()
        #endif
        let isCold = (try? dbManager.isColdStart()) ?? true
        NSLog("🔄 [BackgroundSyncService] incrementalSync starting... (isColdStart=%@)", isCold ? "true" : "false")

        // Sweep peer_pending_updates rows already covered by stored vector clocks.
        // Fast no-op when table is empty; non-fatal.
        runStartupSweep()

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            NSLog("❌ [BackgroundSyncService] No active storage directory!")
            throw CRDTError.fileNotFound("No active storage directory")
        }

        if SDKeyRegistry.shared.isLocked(sdURL) {
            NSLog("🔒 [BackgroundSyncService] incrementalSync skipped: SD %@ is locked", activeDir.id)
            lockedSkipCount += 1
            return
        }

        let sdId = activeDir.id

        // Initialize CRDT manager if needed (loads JS bridge + restores watermarks from DB)
        #if DEBUG
        let tCRDTInit = CFAbsoluteTimeGetCurrent()
        #endif
        if !crdtManager.isInitialized {
            NSLog("⚙️ [BackgroundSyncService] Initializing CRDT manager...")
            try await crdtManager.initialize()
        }
        #if DEBUG
        let crdtInitMs = (CFAbsoluteTimeGetCurrent() - tCRDTInit) * 1000
        #endif

        // Yield to main thread so GRDB observation callbacks can deliver
        // cached notes to the UI before we start any expensive work
        await Task.yield()

        // Discover and apply deletions from other instances before processing activity logs
        // This ensures deleted items aren't re-synced from activity entries
        let deletionsApplied = await discoverAndApplyDeletions(sdId: sdId, sdURL: sdURL)
        if deletionsApplied > 0 {
            NSLog("🗑️ [BackgroundSyncService] Applied %d permanent deletions from other instances", deletionsApplied)
        }

        // Always sync low-cardinality singletons (cheap, no watermark needed)
        #if DEBUG
        let tFolders = CFAbsoluteTimeGetCurrent()
        #endif
        do {
            try await syncFolders(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing folders: %@", error.localizedDescription)
        }
        #if DEBUG
        let foldersMs = (CFAbsoluteTimeGetCurrent() - tFolders) * 1000
        #endif

        #if DEBUG
        let tProjects = CFAbsoluteTimeGetCurrent()
        #endif
        // Sync projects for ALL registered SDs (not just active) so
        // ProjectListView shows projects from every SD.
        await syncProjectsForAllRegisteredSDs()
        #if DEBUG
        let projectsMs = (CFAbsoluteTimeGetCurrent() - tProjects) * 1000
        #endif

        // Sync smart folders
        do {
            try await smartFoldersSyncManager.syncSmartFolders(sdId: sdId)
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Error syncing smart folders: %@", error.localizedDescription)
        }

        // Process activity logs since last watermark
        #if DEBUG
        let tActivity = CFAbsoluteTimeGetCurrent()
        #endif
        let activityDir = sdURL.appendingPathComponent("activity")
        let activitySync = ActivitySync(
            activityDir: activityDir,
            ownInstanceId: InstanceID.shared.id,
            ownProfileId: ProfileID.shared.id
        )
        let entries = await activitySync.syncFromOtherInstances()
        #if DEBUG
        let activityMs = (CFAbsoluteTimeGetCurrent() - tActivity) * 1000
        #endif

        // Pre-load vector clocks from DB to skip CRDT loads for items
        // we already have at the expected sequence (warm-start optimization).
        // Pattern: ADR/storage/startup-sync-strategy.md Layer 1.5
        let preloadedVectorClocks = Self.preloadVectorClocks(sdId: sdId)
        var noteSkipCount = 0
        var taskSkipCount = 0

        // Deduplicate task entries upfront so the note pass can inline-sync tasks.
        // Note and task entries for the same ID arrive in the same sync round (via distinct
        // SD path prefixes), so this covers the common case completely.
        var taskEntriesById: [String: ActivityEntry] = [:]
        for entry in entries.filter({ $0.itemType == "task" }) {
            if let existing = taskEntriesById[entry.itemId] {
                if entry.sequence > existing.sequence { taskEntriesById[entry.itemId] = entry }
            } else {
                taskEntriesById[entry.itemId] = entry
            }
        }

        // Preload project slug prefixes for inline task sync during the note pass.
        let incrementalProjectRecords = (try? dbManager.getProjects(sdId: sdId)) ?? []
        var incrementalProjectSlugPrefixes: [String: String] = [:]
        var incrementalProjectTaskIds: [String: [String]] = [:]
        for project in incrementalProjectRecords {
            incrementalProjectSlugPrefixes[project.id] = project.slugPrefix
            incrementalProjectTaskIds[project.id] =
                (try? dbManager.getTasks(projectId: project.id))?.map { $0.id } ?? []
        }

        // Sync changed notes from activity entries
        #if DEBUG
        let tNotes = CFAbsoluteTimeGetCurrent()
        #endif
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
            // Skip CRDT load if DB already has this sequence
            if Self.shouldSkipActivityEntry(
                itemId: noteId,
                instanceId: entry.instanceId,
                sequence: entry.sequence,
                preloadedVectorClocks: preloadedVectorClocks
            ) {
                noteSkipCount += 1
                continue
            }

            do {
                let result = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                if result.synced {
                    // Verify vector clock sequence — don't mark as fully synced with stale data
                    let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                    if instanceSeq >= entry.sequence {
                        noteSyncCount += 1
                    } else {
                        // File exists but is stale — trigger download and poll
                        let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdURL)
                        let logsDir = noteDir.appendingPathComponent("logs")
                        Task.detached(priority: .utility) {
                            iCloudFileHelper.startDownloadingDirectory(logsDir)
                        }

                        print("[BackgroundSyncService] Note \(noteId) seq \(instanceSeq) < expected \(entry.sequence), adding to polling group")
                        addToPollingGroup(
                            itemId: noteId,
                            itemType: "note",
                            sdId: sdId,
                            expectedSequences: [entry.instanceId: entry.sequence],
                            reason: "sequence-mismatch"
                        )
                    }
                } else {
                    // Files pending download — add to polling group
                    addToPollingGroup(
                        itemId: noteId,
                        itemType: "note",
                        sdId: sdId,
                        expectedSequences: [entry.instanceId: entry.sequence],
                        reason: "fast-path-handoff"
                    )
                }

                // Inline task sync: if this note is also a task (entry arrived in same sync
                // round), sync the task record immediately after the note so smart folders
                // never see the task-note as a plain note.
                if result.synced, let taskEntry = taskEntriesById[noteId] {
                    let alreadyUpToDate = Self.shouldSkipActivityEntry(
                        itemId: noteId,
                        instanceId: taskEntry.instanceId,
                        sequence: taskEntry.sequence,
                        preloadedVectorClocks: preloadedVectorClocks
                    )
                    if alreadyUpToDate {
                        taskSkipCount += 1
                        taskEntriesById.removeValue(forKey: noteId)
                    } else {
                        do {
                            try await syncSingleTaskRecord(
                                taskId: noteId,
                                sdId: sdId,
                                sdURL: sdURL,
                                projectSlugPrefixes: &incrementalProjectSlugPrefixes,
                                projectTaskIds: &incrementalProjectTaskIds
                            )
                            taskEntriesById.removeValue(forKey: noteId)
                        } catch {
                            NSLog("⚠️ [BackgroundSyncService] Inline task sync failed for %@: %@",
                                  noteId, error.localizedDescription)
                            // Entry stays in taskEntriesById for retry in the task pass below
                        }
                    }
                }
            } catch {
                print("[BackgroundSyncService] Error syncing note \(noteId) during incremental sync: \(error)")
            }
        }
        #if DEBUG
        let notesMs = (CFAbsoluteTimeGetCurrent() - tNotes) * 1000
        #endif

        // Sync changed tasks from activity entries
        #if DEBUG
        let tTasks = CFAbsoluteTimeGetCurrent()
        #endif
        var taskSyncCount = 0

        // Process remaining task entries (those not already synced inline in the note pass above).
        // taskEntriesById was populated upfront and has entries removed as they were processed.
        if !taskEntriesById.isEmpty {
            // Re-use the project prefix maps populated before the note pass.
            // (Already updated in-place by syncSingleTaskRecord calls above.)
            var projectSlugPrefixes = incrementalProjectSlugPrefixes
            var projectTaskIds = incrementalProjectTaskIds

            for (taskId, entry) in taskEntriesById {
                // Skip CRDT load if DB already has this sequence
                if Self.shouldSkipActivityEntry(
                    itemId: taskId,
                    instanceId: entry.instanceId,
                    sequence: entry.sequence,
                    preloadedVectorClocks: preloadedVectorClocks
                ) {
                    taskSkipCount += 1
                    continue
                }

                do {
                    let result = try await crdtManager.loadTaskInfo(taskId: taskId)
                    var task = NCTask(from: result.taskInfo, sdId: sdId)

                    if let projectId = result.taskInfo.projectId,
                       let slugPrefix = projectSlugPrefixes[projectId] {
                        // Include this taskId if not already known for the project
                        var allIds = projectTaskIds[projectId] ?? []
                        if !allIds.contains(taskId) { allIds.append(taskId) }
                        if let slug = await crdtManager.computeTaskSlug(taskId: taskId, projectSlugPrefix: slugPrefix, allProjectTaskIds: allIds) {
                            task.slugShort = slug.short
                            task.slugFull = slug.full
                        }
                    }

                    try dbManager.saveTask(task, contentText: result.contentText)
                    taskSyncCount += 1

                    // Check if vector clock confirms the expected sequence
                    let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                    if instanceSeq < entry.sequence {
                        // iCloud hasn't delivered the full file yet — defer to polling
                        addToPollingGroup(
                            itemId: taskId,
                            itemType: "task",
                            sdId: sdId,
                            expectedSequences: [entry.instanceId: entry.sequence],
                            reason: "fast-path-handoff"
                        )
                    }
                } catch {
                    print("[BackgroundSyncService] Error syncing task \(taskId) during incremental sync: \(error)")
                }
            }
        }
        #if DEBUG
        let tasksMs = (CFAbsoluteTimeGetCurrent() - tTasks) * 1000
        #endif

        // Layer 1.5: Activity Log Verification (ADR/storage/startup-sync-strategy.md)
        // Scan activity logs backwards and compare expected sequences against local vector clocks.
        // Items with unmet sequences get added to the polling group — catches items that were
        // in the polling group when the app was killed (watermarks already advanced past them).
        #if DEBUG
        let tVerification = CFAbsoluteTimeGetCurrent()
        #endif
        let verificationCount = verifyActivityLogsOnStartup(sdId: sdId, sdURL: sdURL)
        #if DEBUG
        let verificationMs = (CFAbsoluteTimeGetCurrent() - tVerification) * 1000
        #endif

        if noteSkipCount > 0 || taskSkipCount > 0 {
            NSLog("🔄 [BackgroundSyncService] incrementalSync skipped %d notes and %d tasks (DB vector clock already current)", noteSkipCount, taskSkipCount)
        }

        // Start polling group and full repoll timers
        startPollingGroupTimer()
        startFullRepollTimer()

        syncState = .complete

        #if DEBUG
        let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
        NSLog("[Startup] incrementalSync: crdtInit=%.1fms, folderSync=%.1fms, projectSync=%.1fms, activityLog=%.1fms (%d entries), noteSync=%.1fms (%d notes, %d skipped), taskSync=%.1fms (%d tasks, %d skipped), verification=%.1fms (%d stale), total=%.1fms",
              crdtInitMs, foldersMs, projectsMs, activityMs, entries.count, notesMs, noteEntriesById.count, noteSkipCount, tasksMs, taskSyncCount, taskSkipCount, verificationMs, verificationCount, totalMs)
        #endif

        // Sync items (folders, smart folders, notes, tasks) for non-active SDs
        // so views that query across all SDs show the full picture.
        await syncItemsForNonActiveSDs()

        // Layer 3: Reconciliation backstop (ADR/storage/startup-sync-strategy.md)
        // Compare items on disk vs DB to catch anything missed by activity log
        Task { await self.reconcile() }
    }

    /// Sync folders from disk to the database
    /// - Parameter sdId: The storage directory ID
    @discardableResult
    private func syncFolders(sdId: String) async throws -> SingletonSyncResult {
        print("[BackgroundSyncService] Syncing folders for SD: \(sdId)")

        // Load folder tree from disk
        _ = try await crdtManager.loadFolderTreeState(sdId: sdId)

        // Get ALL folders including deleted ones so that cross-device deletions are
        // written to the local DB (deleted=true). Previously this called getVisibleFolders
        // which silently skipped deleted entries, leaving stale active records in the DB.
        let folderInfos = try await crdtManager.extractFolders(sdId: sdId)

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

        // Persist folder vector clock and document state before closing
        let vectorClockJson = await crdtManager.getFolderVectorClock(sdId: sdId)
        if let vectorClockJson = vectorClockJson {
            let documentStateBase64 = await crdtManager.getFolderTreeStateBase64(sdId: sdId) ?? ""
            let documentState = Data(base64Encoded: documentStateBase64) ?? Data()
            let record = FolderSyncStateRecord(
                sdId: sdId,
                vectorClock: vectorClockJson,
                documentState: documentState,
                updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
            )
            try dbManager.upsertFolderSyncState(record)
            print("[BackgroundSyncService] Persisted folder vector clock for SD \(sdId)")
        }

        // Close folder tree to free memory
        await crdtManager.closeFolderTree(sdId: sdId)

        let vectorClock = BackgroundSyncService.parseVectorClock(vectorClockJson)
        cleanupPeerPendingUpdates(itemId: sdId, itemType: "folder", vectorClock: vectorClock)
        print("[BackgroundSyncService] Synced \(folderInfos.count) folders for SD \(sdId)")
        return SingletonSyncResult(synced: true, vectorClock: vectorClock)
    }

    /// Sync a single note to the database
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID
    ///   - sdURL: The storage directory URL
    ///   - saveFilesystemSnapshot: If true, saves filesystem snapshot after loading. False during fullSync when snapshots already exist.
    /// - Returns: NoteSyncResult with sync status and vector clock for sequence verification
    func syncNote(noteId: String, sdId: String, sdURL: URL, saveFilesystemSnapshot: Bool = true) async throws -> NoteSyncResult {
        // A locked SD is neither empty nor missing: refuse with a distinct error so callers never
        // treat it as a deleted or not-yet-downloaded note
        if SDKeyRegistry.shared.isLocked(sdURL) { throw SDGatewayError.locked(root: sdURL.path) }
        // Use sharded path: {SD}/notes/{first}/{second}/{noteId}/
        let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = noteDir.appendingPathComponent("logs")

        // Check if files are downloaded
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            if pendingCount > 0 {
                // Start downloads
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                print("[BackgroundSyncService] Note \(noteId) has \(pendingCount) files downloading")
                return NoteSyncResult(synced: false, vectorClock: [:])
            }
        }

        // Check if note is currently open in editor BEFORE loading
        let isOpenInEditor = NoteEditorBridge.shared.currentNoteId == noteId

        // Load note info via CRDT manager and save snapshot (for faster future loads).
        // If note is open in editor: keep the doc open so we can get state for editor push
        // without a second full load. Skip snapshot save (editor owns the doc).
        // Apply any peer pending updates so deltas from nearby sync are merged in
        // the moment iCloud delivers this file (rather than waiting for another sync).
        let pendingNoteUpdates = (try? dbManager.fetchPendingUpdates(itemId: noteId, itemType: "note"))?.map { $0.updateData } ?? []
        print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): calling loadNoteInfo (pendingUpdates: \(pendingNoteUpdates.count))...")
        let noteInfoResult = try await crdtManager.loadNoteInfo(
            noteId: noteId, sdURL: sdURL, sdId: sdId,
            saveSnapshot: !isOpenInEditor,
            saveFilesystemSnapshot: saveFilesystemSnapshot,
            keepOpen: isOpenInEditor,
            pendingUpdates: pendingNoteUpdates
        )
        let noteInfo = noteInfoResult.noteInfo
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
            contentText: noteInfo.preview,  // For now, just use preview as full text
            headingsJson: noteInfo.headingsJson
        )

        // Upsert to database
        print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): calling upsertNote...")
        try dbManager.upsertNote(record)
        print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): upserted to database")

        // Clean up peer pending updates now incorporated into the CRDT state
        cleanupPeerPendingUpdates(itemId: noteId, itemType: "note", vectorClock: noteInfoResult.vectorClock)

        // Remove from pending/failed sets
        pendingNotes.removeValue(forKey: noteId)
        failedNotes.removeValue(forKey: noteId)

        // Push to editor if note is currently open.
        // The doc is still open from loadNoteInfo (keepOpen: true) — get state directly
        // instead of doing a second full load via loadNoteState.
        if isOpenInEditor {
            print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Note is open in editor, pushing update from already-loaded doc")
            if let stateBase64 = await crdtManager.getDocumentStateForOpenNote(noteId: noteId) {
                print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Pushing update to editor, state size: \(stateBase64.count)")
                NoteEditorBridge.shared.pushUpdate(noteId: noteId, updateBase64: stateBase64)
                print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Successfully pushed update to editor")
            } else {
                print("[\(logTimestamp())] [BackgroundSyncService] syncNote \(noteId): Failed to get state from open doc for editor push")
            }
            await crdtManager.closeNote(noteId: noteId)
        }

        print("[\(logTimestamp())] [BackgroundSyncService] Synced note \(noteId): \(noteInfo.title)")
        cleanupPeerPendingUpdates(itemId: noteId, itemType: "note", vectorClock: noteInfoResult.vectorClock)
        return NoteSyncResult(synced: true, vectorClock: noteInfoResult.vectorClock)
    }

    /// Result of syncing a task
    struct TaskSyncResult {
        let synced: Bool
        /// Vector clock mapping instanceId → {sequence, offset, file}
        let vectorClock: [String: [String: Any]]
    }

    /// Result of syncing a note
    struct NoteSyncResult {
        let synced: Bool
        /// Vector clock mapping instanceId → {sequence, offset, file}
        let vectorClock: [String: [String: Any]]
    }

    /// Result of syncing a singleton CRDT document (folders, projects, smart folders)
    struct SingletonSyncResult {
        let synced: Bool
        /// Vector clock mapping instanceId → {sequence, offset, file}
        let vectorClock: [String: [String: Any]]
    }

    /// Parse a vector clock JSON string into a structured dictionary
    static func parseVectorClock(_ json: String?) -> [String: [String: Any]] {
        guard let json = json,
              let data = json.data(using: .utf8),
              let clock = try? JSONSerialization.jsonObject(with: data) as? [String: [String: Any]] else {
            return [:]
        }
        return clock
    }

    /// Sync a task from disk to the database
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdId: The storage directory ID
    ///   - sdURL: The storage directory URL
    /// - Returns: TaskSyncResult with sync status and vector clock for sequence verification
    func syncTask(taskId: String, sdId: String, sdURL: URL) async throws -> TaskSyncResult {
        if SDKeyRegistry.shared.isLocked(sdURL) { throw SDGatewayError.locked(root: sdURL.path) }
        // Use sharded path: {SD}/tasks/{first}/{second}/{taskId}/
        let taskDir = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdURL)
        let logsDir = taskDir.appendingPathComponent("logs")

        // Check if files are downloaded
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            if pendingCount > 0 {
                // Start downloads
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                print("[BackgroundSyncService] Task \(taskId) has \(pendingCount) files downloading")
                return TaskSyncResult(synced: false, vectorClock: [:])
            }
        } else {
            // Task directory doesn't exist yet
            return TaskSyncResult(synced: false, vectorClock: [:])
        }

        // Load task info, merging any peer pending updates so deltas from nearby sync
        // are applied the moment iCloud delivers this file.
        let pendingTaskUpdates = (try? dbManager.fetchPendingUpdates(itemId: taskId, itemType: "task"))?.map { $0.updateData } ?? []
        let result = try await crdtManager.loadTaskInfo(taskId: taskId, sdURL: sdURL, pendingUpdates: pendingTaskUpdates)

        // Get project slug prefix for slug computation
        var task = NCTask(from: result.taskInfo, sdId: sdId)

        if let projectId = result.taskInfo.projectId {
            let projectRecords = (try? dbManager.getProjects(sdId: sdId)) ?? []
            if let project = projectRecords.first(where: { $0.id == projectId }) {
                // Include all sibling task IDs so the unique prefix length N is computed correctly
                var existingIds = (try? dbManager.getTasks(projectId: projectId))?.map { $0.id } ?? []
                if !existingIds.contains(taskId) { existingIds.append(taskId) }
                if let slug = await crdtManager.computeTaskSlug(taskId: taskId, projectSlugPrefix: project.slugPrefix, allProjectTaskIds: existingIds) {
                    task.slugShort = slug.short
                    task.slugFull = slug.full
                }
            }
        }

        // Save to database (also updates content_text and note_tags)
        try dbManager.saveTask(task, contentText: result.contentText)

        // Sync relationships (blockers, discovered-from) to task_relationships table
        try dbManager.syncTaskRelationships(taskId: taskId, blockerIds: result.blockerIds, discoveredFromIds: result.discoveredFromIds)

        print("[BackgroundSyncService] Synced task \(taskId): \(result.taskInfo.title)")
        cleanupPeerPendingUpdates(itemId: taskId, itemType: "task", vectorClock: result.vectorClock)
        return TaskSyncResult(synced: true, vectorClock: result.vectorClock)
    }

    /// Delete peer_pending_updates rows covered by a newly-delivered iCloud file.
    /// Skips the local instance (its updates are never in peer_pending_updates).
    func cleanupPeerPendingUpdates(
        itemId: String,
        itemType: String,
        vectorClock: [String: [String: Any]]
    ) {
        let localInstanceId = InstanceID.shared.id
        for (instanceId, entry) in vectorClock {
            guard instanceId != localInstanceId else { continue }
            guard let seqAny = entry["sequence"], let seqInt = seqAny as? Int else { continue }
            do {
                try dbManager.deletePeerPendingUpdates(
                    itemId: itemId,
                    itemType: itemType,
                    senderInstanceId: instanceId,
                    senderSequence: Int64(seqInt)
                )
            } catch {
                print("[BackgroundSyncService] Failed to clean peer_pending_updates for \(itemType)/\(itemId)/\(instanceId): \(error)")
            }
        }
    }

    /// After a nearby sync, apply all peer_pending_updates to the local CRDT and DB.
    ///
    /// For items with CRDT files on disk: merge pending updates into the loaded CRDT state,
    /// update the DB, and clean up the pending rows (they're now baked into the CRDT state).
    ///
    /// For items not yet on disk (iCloud delayed): apply updates to an empty in-memory doc,
    /// update the DB so the UI shows the correct state, but keep the pending rows — they will
    /// be consumed and cleaned up by syncNote/syncTask when iCloud eventually delivers the files.
    func applyAllPeerPendingUpdates() async {
        let groups: [PeerPendingGroup]
        do {
            groups = try dbManager.getAllPeerPendingGroups()
        } catch {
            print("[BackgroundSyncService] applyAllPeerPendingUpdates: failed to fetch groups: \(error)")
            return
        }

        var seen = Set<String>()
        var items: [(itemId: String, itemType: String)] = []
        for group in groups {
            let key = "\(group.itemType):\(group.itemId)"
            if seen.insert(key).inserted {
                items.append((group.itemId, group.itemType))
            }
        }

        guard !items.isEmpty else { return }
        NSLog("[BackgroundSyncService] applyAllPeerPendingUpdates: processing %d item(s)", items.count)

        var applied = 0
        for (itemId, itemType) in items {
            guard itemType == "note" || itemType == "task" else { continue }

            // Fetch updates and DB row outside the do-catch so both branches can use them.
            guard let updates = try? dbManager.fetchPendingUpdates(itemId: itemId, itemType: itemType),
                  !updates.isEmpty else { continue }
            let updateData = updates.map { $0.updateData }
            guard let noteRow = try? dbManager.fetchNote(id: itemId) else { continue }
            let sdId = noteRow.sdId

            do {
                guard let sdURL = await crdtManager.resolveSDURL(sdId: sdId) else { continue }

                if itemType == "task" {
                    let result = try await crdtManager.loadTaskInfo(taskId: itemId, sdURL: sdURL, pendingUpdates: updateData)
                    var task = NCTask(from: result.taskInfo, sdId: sdId)
                    if let projectId = result.taskInfo.projectId {
                        let projectRecords = (try? dbManager.getProjects(sdId: sdId)) ?? []
                        if let project = projectRecords.first(where: { $0.id == projectId }) {
                            var existingIds = (try? dbManager.getTasks(projectId: projectId))?.map { $0.id } ?? []
                            if !existingIds.contains(itemId) { existingIds.append(itemId) }
                            if let slug = await crdtManager.computeTaskSlug(taskId: itemId, projectSlugPrefix: project.slugPrefix, allProjectTaskIds: existingIds) {
                                task.slugShort = slug.short
                                task.slugFull = slug.full
                            }
                        }
                    }
                    try dbManager.saveTask(task, contentText: result.contentText)
                    // Disk path: the on-disk CRDT state is now authoritative — delete all pending
                    // rows for this item, not just those matching the vector clock, because the
                    // sender_instance_id in a pending row may differ from the CRDT's own clock entries.
                    try dbManager.deleteAllPeerPendingUpdates(itemId: itemId, itemType: itemType)
                } else {
                    let noteResult = try await crdtManager.loadNoteInfo(
                        noteId: itemId, sdURL: sdURL, sdId: sdId,
                        saveSnapshot: false, saveFilesystemSnapshot: false,
                        keepOpen: false, pendingUpdates: updateData
                    )
                    let noteInfo = noteResult.noteInfo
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
                        contentText: noteInfo.preview,
                        headingsJson: noteInfo.headingsJson
                    )
                    try dbManager.upsertNote(record)
                    try dbManager.deleteAllPeerPendingUpdates(itemId: itemId, itemType: itemType)
                }
                applied += 1
            } catch CRDTError.fileNotFound(_) {
                // Item not on disk yet — apply updates to an empty in-memory doc so the DB
                // reflects the peer's state. Keep rows in peer_pending_updates; they'll be
                // consumed by syncNote/syncTask when iCloud eventually delivers the files.
                do {
                    if itemType == "task" {
                        let result = try await crdtManager.loadTaskInfoFromPendingUpdates(taskId: itemId, updates: updateData)
                        var task = NCTask(from: result.taskInfo, sdId: sdId)
                        if let projectId = result.taskInfo.projectId {
                            let projectRecords = (try? dbManager.getProjects(sdId: sdId)) ?? []
                            if let project = projectRecords.first(where: { $0.id == projectId }) {
                                var existingIds = (try? dbManager.getTasks(projectId: projectId))?.map { $0.id } ?? []
                                if !existingIds.contains(itemId) { existingIds.append(itemId) }
                                if let slug = await crdtManager.computeTaskSlug(taskId: itemId, projectSlugPrefix: project.slugPrefix, allProjectTaskIds: existingIds) {
                                    task.slugShort = slug.short
                                    task.slugFull = slug.full
                                }
                            }
                        }
                        try dbManager.saveTask(task, contentText: result.contentText)
                    } else {
                        let noteResult = try await crdtManager.loadNoteInfoFromPendingUpdates(noteId: itemId, sdId: sdId, updates: updateData)
                        let noteInfo = noteResult.noteInfo
                        let record = NoteRecord(
                            id: noteInfo.id, title: noteInfo.title, sdId: sdId,
                            folderId: noteInfo.folderId,
                            created: Int64(noteInfo.createdAt.timeIntervalSince1970 * 1000),
                            modified: Int64(noteInfo.modifiedAt.timeIntervalSince1970 * 1000),
                            deleted: noteInfo.deleted, pinned: noteInfo.pinned,
                            contentPreview: noteInfo.preview, contentText: noteInfo.preview,
                            headingsJson: noteInfo.headingsJson
                        )
                        try dbManager.upsertNote(record)
                    }
                    applied += 1
                } catch {
                    print("[BackgroundSyncService] applyAllPeerPendingUpdates: failed (no-disk path) for \(itemType)/\(itemId): \(error)")
                }
            } catch {
                print("[BackgroundSyncService] applyAllPeerPendingUpdates: failed for \(itemType)/\(itemId): \(error)")
            }

            await Task.yield()
        }

        NSLog("[BackgroundSyncService] applyAllPeerPendingUpdates: applied %d of %d item(s)", applied, items.count)
    }

    /// Sweep peer_pending_updates at startup using stored DB vector clocks.
    /// Cleans up rows that are already covered by the last-synced vector clock for each item,
    /// without loading any CRDT docs. Non-fatal.
    func runStartupSweep() {
        let groups: [PeerPendingGroup]
        do {
            groups = try dbManager.getAllPeerPendingGroups()
        } catch {
            NSLog("⚠️ [BackgroundSyncService] Startup sweep: failed to get pending groups: %@", error.localizedDescription)
            return
        }
        guard !groups.isEmpty else { return }

        NSLog("🔍 [BackgroundSyncService] Startup sweep: processing %d pending group(s)", groups.count)

        // Deduplicate to one vector clock load per (itemId, itemType)
        var seen = Set<String>()
        for group in groups {
            let key = "\(group.itemType):\(group.itemId)"
            guard seen.insert(key).inserted else { continue }

            let vcJson: String?
            switch group.itemType {
            case "note", "task":
                guard let note = try? dbManager.fetchNote(id: group.itemId) else { continue }
                vcJson = (try? dbManager.fetchNoteSyncState(noteId: group.itemId, sdId: note.sdId))?.vectorClock
            case "folder":
                vcJson = (try? dbManager.fetchFolderSyncState(sdId: group.itemId))?.vectorClock
            case "project":
                vcJson = (try? dbManager.fetchProjectsSyncState(sdId: group.itemId))?.vectorClock
            default:
                continue
            }

            guard let json = vcJson else { continue }
            let vectorClock = Self.parseVectorClock(json)
            guard !vectorClock.isEmpty else { continue }

            cleanupPeerPendingUpdates(itemId: group.itemId, itemType: group.itemType, vectorClock: vectorClock)
        }

        NSLog("✅ [BackgroundSyncService] Startup sweep complete")
    }

    /// Check if a task has CRDT files from a specific instance
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdURL: The storage directory URL
    ///   - instanceId: The instance ID to look for
    /// - Returns: True if files from the specified instance exist
    private func hasTaskFilesFromInstance(taskId: String, sdURL: URL, instanceId: String) async -> Bool {
        let taskDir = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdURL)
        let logsDir = taskDir.appendingPathComponent("logs")

        guard FileManager.default.fileExists(atPath: logsDir.path) else {
            return false
        }

        do {
            let files = try FileManager.default.contentsOfDirectory(atPath: logsDir.path)
            for file in files {
                guard file.hasSuffix(".crdtlog") || file.hasSuffix(".crdtlog.zst") else { continue }
                // Check for both formats for backward compatibility
                if file.contains("_\(instanceId)_") || file.contains(".\(instanceId).") {
                    return true
                }
            }
        } catch {
            print("[BackgroundSyncService] Error listing task log files: \(error)")
        }

        return false
    }

    // MARK: - Startup Activity Log Verification (Layer 1.5)

    /// Verify activity logs on startup by scanning backwards from the end.
    /// Compares expected sequences from activity entries against local vector clocks.
    /// Items with unmet sequences are added to the polling group for retry.
    ///
    /// This catches items that were in the polling group when the app was killed —
    /// watermarks already advanced past their activity entries, so they won't be
    /// re-discovered by normal activity processing.
    ///
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - sdURL: The storage directory URL
    /// - Returns: Number of stale items added to polling group
    private func verifyActivityLogsOnStartup(sdId: String, sdURL: URL) -> Int {
        let activityDir = sdURL.appendingPathComponent("activity")
        let ownProfileId = ProfileID.shared.id
        let ownInstanceId = InstanceID.shared.id

        // 1. List activity log files
        guard FileManager.default.fileExists(atPath: activityDir.path) else {
            return 0
        }
        guard let allFiles = try? FileManager.default.contentsOfDirectory(atPath: activityDir.path) else {
            return 0
        }
        let logFiles = allFiles.filter { $0.hasSuffix(".log") }
        if logFiles.isEmpty { return 0 }

        // 2. Pre-load all vector clocks from DB
        // Map<itemKey, Map<instanceId, sequence>>
        var vectorClocks: [String: [String: Int]] = [:]

        // Notes and tasks (stored in note_sync_state with noteId as key)
        if let noteSyncStates = try? dbManager.fetchAllNoteSyncStates(sdId: sdId) {
            for record in noteSyncStates {
                if let clockData = record.vectorClock.data(using: .utf8),
                   let clock = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
                    var instanceSeqs: [String: Int] = [:]
                    for (instanceId, entry) in clock {
                        if let seq = entry["sequence"] as? Int {
                            instanceSeqs[instanceId] = seq
                        }
                    }
                    if !instanceSeqs.isEmpty {
                        vectorClocks[record.noteId] = instanceSeqs
                    }
                }
            }
        }

        // Folders (singleton per SD, key = "folders")
        if let folderState = try? dbManager.fetchFolderSyncState(sdId: sdId) {
            if let clockData = folderState.vectorClock.data(using: .utf8),
               let clock = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
                var instanceSeqs: [String: Int] = [:]
                for (instanceId, entry) in clock {
                    if let seq = entry["sequence"] as? Int {
                        instanceSeqs[instanceId] = seq
                    }
                }
                if !instanceSeqs.isEmpty {
                    vectorClocks["folders"] = instanceSeqs
                }
            }
        }

        // Projects (singleton per SD, key = "projects")
        if let projectsState = try? dbManager.fetchProjectsSyncState(sdId: sdId) {
            if let clockData = projectsState.vectorClock.data(using: .utf8),
               let clock = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
                var instanceSeqs: [String: Int] = [:]
                for (instanceId, entry) in clock {
                    if let seq = entry["sequence"] as? Int {
                        instanceSeqs[instanceId] = seq
                    }
                }
                if !instanceSeqs.isEmpty {
                    vectorClocks["projects"] = instanceSeqs
                }
            }
        }

        // Virtual-folders / smart folders (singleton per SD, key = "virtual-folders")
        if let smartFolderState = try? dbManager.fetchSmartFolderSyncState(sdId: sdId) {
            if let clockData = smartFolderState.vectorClock.data(using: .utf8),
               let clock = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
                var instanceSeqs: [String: Int] = [:]
                for (instanceId, entry) in clock {
                    if let seq = entry["sequence"] as? Int {
                        instanceSeqs[instanceId] = seq
                    }
                }
                if !instanceSeqs.isEmpty {
                    vectorClocks["virtual-folders"] = instanceSeqs
                }
            }
        }

        // 3. Load deleted item IDs
        let deletionEntries = DeletionLogger.readAllDeletions(sdURL: sdURL)
        let deletedIds = Set(deletionEntries.map { $0.itemId })

        // 4. Scan activity logs backwards
        let batchSize = 100
        let knownItemTypes = Set(["note", "task", "folder", "project", "media-note", "media-task", "virtual-folder", "reference"])

        // Accumulate stale items: staleKey → (itemType, itemId, expectedSequences)
        var staleItems: [String: (itemType: String, itemId: String, expectedSequences: [String: Int])] = [:]

        for filename in logFiles {
            // Parse filename to extract instanceId
            // Use bridge parseActivityFilename if available, otherwise simple Swift parsing
            guard let parsed = parseActivityFilenameSwift(filename) else { continue }

            // Skip own files
            if parsed.profileId == ownProfileId || parsed.instanceId == ownInstanceId { continue }

            let sourceInstanceId = parsed.instanceId

            // Read file content
            let filePath = activityDir.appendingPathComponent(filename)
            guard let content = try? SDFileGateway.shared.readText(filePath) else { continue }

            // Split into non-empty lines
            let lines = content.split(separator: "\n", omittingEmptySubsequences: true).map(String.init)
            if lines.isEmpty { continue }

            // Process backwards in batches
            var endIndex = lines.count

            while endIndex > 0 {
                let startIndex = max(0, endIndex - batchSize)
                let batch = Array(lines[startIndex..<endIndex])

                var allSatisfied = true

                for line in batch {
                    let parts = line.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
                    guard parts.count >= 2 else { continue }

                    let firstPart = parts[0]
                    var itemType: String
                    var itemId: String
                    var sequence: Int

                    if knownItemTypes.contains(firstPart) {
                        // Media entries use attachmentId (string) as third field per ADR —
                        // they don't participate in sequence-based vector clock verification
                        if firstPart == "media-note" || firstPart == "media-task" { continue }

                        // New format: itemType|itemId|sequence
                        guard parts.count >= 3,
                              let seq = Int(parts[2]) else { continue }
                        itemType = firstPart
                        itemId = parts[1]
                        sequence = seq
                    } else {
                        // Legacy format: noteId|profileId|sequence or noteId|profileId_sequence
                        itemType = "note"
                        itemId = firstPart
                        if parts.count >= 3 {
                            guard let seq = Int(parts[2]) else { continue }
                            sequence = seq
                        } else {
                            let profileSeq = parts[1]
                            let seqParts = profileSeq.split(separator: "_")
                            guard let lastPart = seqParts.last,
                                  let seq = Int(lastPart) else { continue }
                            sequence = seq
                        }
                    }

                    guard !itemId.isEmpty else { continue }

                    // Determine vector clock key
                    let clockKey: String
                    if itemType == "folder" {
                        clockKey = "folders"
                    } else if itemType == "project" {
                        clockKey = "projects"
                    } else if itemType == "virtual-folder" {
                        clockKey = "virtual-folders"
                    } else {
                        clockKey = itemId
                    }

                    // Check against vector clock
                    let knownSeq = vectorClocks[clockKey]?[sourceInstanceId] ?? 0

                    if knownSeq < sequence {
                        allSatisfied = false

                        let staleKey = "\(itemType):\(itemId)"
                        if var existing = staleItems[staleKey] {
                            let currentExpected = existing.expectedSequences[sourceInstanceId] ?? 0
                            if sequence > currentExpected {
                                existing.expectedSequences[sourceInstanceId] = sequence
                                staleItems[staleKey] = existing
                            }
                        } else {
                            staleItems[staleKey] = (
                                itemType: itemType,
                                itemId: itemId,
                                expectedSequences: [sourceInstanceId: sequence]
                            )
                        }
                    }
                }

                if allSatisfied { break }
                endIndex = startIndex
            }
        }

        // 5. Filter out deleted items and add to polling group
        var addedCount = 0
        for (_, item) in staleItems {
            if deletedIds.contains(item.itemId) { continue }

            addToPollingGroup(
                itemId: item.itemId,
                itemType: item.itemType,
                sdId: sdId,
                expectedSequences: item.expectedSequences,
                reason: "startup-verification"
            )
            addedCount += 1
        }

        if addedCount > 0 {
            NSLog("[BackgroundSyncService] Startup verification: added %d stale items to polling group", addedCount)
        }

        return addedCount
    }

    /// Parse an activity log filename in Swift (mirrors parseActivityFilename in TypeScript).
    /// Returns (profileId, instanceId) or nil if the filename can't be parsed.
    private func parseActivityFilenameSwift(_ filename: String) -> (profileId: String?, instanceId: String)? {
        guard filename.hasSuffix(".log") else { return nil }
        let baseName = String(filename.dropLast(4)) // Remove .log

        let isValidIdLength: (String) -> Bool = { $0.count >= 10 }
        let isTimestamp: (String) -> Bool = { $0.count == 13 && $0.allSatisfy(\.isNumber) }

        let dotParts = baseName.split(separator: ".", omittingEmptySubsequences: false).map(String.init)

        // Try newest format: {profileId}.{instanceId}.{timestamp}.log
        if dotParts.count >= 3, let lastPart = dotParts.last, isTimestamp(lastPart) {
            // Timestamp is last, instance is second-to-last, profile is the rest
            let instanceId = dotParts[dotParts.count - 2]
            let profileId = dotParts[0..<(dotParts.count - 2)].joined(separator: ".")
            if isValidIdLength(instanceId) && isValidIdLength(profileId) {
                return (profileId: profileId, instanceId: instanceId)
            }
        }

        // Try new format: {profileId}.{instanceId}.log
        if dotParts.count == 2 {
            let profileId = dotParts[0]
            let instanceId = dotParts[1]
            if isValidIdLength(profileId) && isValidIdLength(instanceId) {
                return (profileId: profileId, instanceId: instanceId)
            }
        }

        // Try old format: {profileId}_{instanceId}.log
        if let lastUnderscore = baseName.lastIndex(of: "_") {
            let profileId = String(baseName[..<lastUnderscore])
            let instanceId = String(baseName[baseName.index(after: lastUnderscore)...])
            if isValidIdLength(profileId) && isValidIdLength(instanceId) {
                return (profileId: profileId, instanceId: instanceId)
            }
        }

        // Oldest format: {instanceId}.log
        if isValidIdLength(baseName) {
            return (profileId: nil, instanceId: baseName)
        }

        return nil
    }

    // MARK: - Activity-Based Sync

    /// Sync notes and tasks based on activity entries from other instances
    /// This is the main entry point when ActivityMonitor detects changes
    func syncFromActivity(_ entries: [ActivityEntry], sdId: String) async {
        guard let sdInfo = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sdInfo.url else {
            print("[BackgroundSyncService] syncFromActivity: cannot resolve URL for SD \(sdId)")
            return
        }
        if SDKeyRegistry.shared.isLocked(sdURL) {
            lockedSkipCount += 1
            return
        }

        // Group entries by (itemType, itemId), keeping highest sequence per type+item.
        // Composite key prevents cross-type collisions (e.g., note and media-note
        // for the same itemId, or folder|0 vs project|0).
        var itemEntries: [String: ActivityEntry] = [:]
        for entry in entries {
            let key = "\(entry.itemType)|\(entry.itemId)"
            let existing = itemEntries[key]
            if existing == nil || entry.sequence > existing!.sequence {
                itemEntries[key] = entry
            }
        }

        print("[BackgroundSyncService] syncFromActivity: \(itemEntries.count) items to sync")

        var syncedNotes = false
        var syncedTasks = false
        var syncedProjects = false
        var syncedFolders = false
        var syncedSmartFolders = false
        let now = Date()

        for (_, entry) in itemEntries {
            let itemId = entry.itemId
            if entry.itemType == "note" {
                // Sync the note and verify the expected sequence was reached.
                // If the CRDT log file hasn't been fully updated by iCloud yet,
                // the vector clock sequence will be less than expected — defer to polling.
                let noteId = itemId
                do {
                    let result = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)

                    if result.synced {
                        // Check vector clock: did we reach the expected sequence?
                        let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                        if instanceSeq >= entry.sequence {
                            // Sequence verified — sync is complete
                            syncedNotes = true
                            recentlySyncedFromOther[noteId] = now

                            NotificationCenter.default.post(
                                name: .noteDidSyncFromOtherInstance,
                                object: nil,
                                userInfo: ["noteId": noteId]
                            )
                        } else {
                            // File exists but is stale — trigger download and poll
                            let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdURL)
                            let logsDir = noteDir.appendingPathComponent("logs")
                            Task.detached(priority: .utility) {
                                iCloudFileHelper.startDownloadingDirectory(logsDir)
                            }

                            print("[BackgroundSyncService] Note \(noteId) seq \(instanceSeq) < expected \(entry.sequence), adding to polling group")
                            addToPollingGroup(
                                itemId: noteId,
                                itemType: "note",
                                sdId: sdId,
                                expectedSequences: [entry.instanceId: entry.sequence],
                                reason: "sequence-mismatch"
                            )
                        }
                    } else {
                        // Files pending download — trigger and poll
                        let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdURL)
                        let logsDir = noteDir.appendingPathComponent("logs")
                        Task.detached(priority: .utility) {
                            iCloudFileHelper.startDownloadingDirectory(logsDir)
                        }

                        print("[BackgroundSyncService] Note \(noteId) files pending, adding to polling group")
                        addToPollingGroup(
                            itemId: noteId,
                            itemType: "note",
                            sdId: sdId,
                            expectedSequences: [entry.instanceId: entry.sequence],
                            reason: "fast-path-handoff"
                        )
                    }
                } catch {
                    print("[BackgroundSyncService] Error syncing note \(noteId): \(error)")
                }
            } else if entry.itemType == "task" {
                // Sync the task and verify the expected sequence was reached.
                // If the CRDT log file hasn't been fully updated by iCloud yet,
                // the vector clock sequence will be less than expected — defer to polling.
                let taskId = itemId
                do {
                    let result = try await syncTask(taskId: taskId, sdId: sdId, sdURL: sdURL)

                    if result.synced {
                        // Check vector clock: did we reach the expected sequence?
                        let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                        if instanceSeq >= entry.sequence {
                            // Sequence verified — sync is complete
                            syncedTasks = true
                            recentlySyncedFromOther[taskId] = now

                            NotificationCenter.default.post(
                                name: .taskDidSyncFromOtherInstance,
                                object: nil,
                                userInfo: ["taskId": taskId]
                            )
                        } else {
                            // File exists but is stale — trigger download and poll
                            let taskDir = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdURL)
                            let logsDir = taskDir.appendingPathComponent("logs")
                            Task.detached(priority: .utility) {
                                iCloudFileHelper.startDownloadingDirectory(logsDir)
                            }

                            print("[BackgroundSyncService] Task \(taskId) seq \(instanceSeq) < expected \(entry.sequence), adding to polling group")
                            addToPollingGroup(
                                itemId: taskId,
                                itemType: "task",
                                sdId: sdId,
                                expectedSequences: [entry.instanceId: entry.sequence],
                                reason: "sequence-mismatch"
                            )
                        }
                    } else {
                        // Files pending download — trigger and poll
                        let taskDir = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdURL)
                        let logsDir = taskDir.appendingPathComponent("logs")
                        Task.detached(priority: .utility) {
                            iCloudFileHelper.startDownloadingDirectory(logsDir)
                        }

                        print("[BackgroundSyncService] Task \(taskId) files pending, adding to polling group")
                        addToPollingGroup(
                            itemId: taskId,
                            itemType: "task",
                            sdId: sdId,
                            expectedSequences: [entry.instanceId: entry.sequence],
                            reason: "fast-path-handoff"
                        )
                    }
                } catch {
                    print("[BackgroundSyncService] Error syncing task \(taskId): \(error)")
                }
            } else if entry.itemType == "project" {
                do {
                    let result = try await projectsSyncManager.syncProjects(sdId: sdId)
                    let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                    if instanceSeq >= entry.sequence {
                        syncedProjects = true
                    } else {
                        // File exists but is stale — trigger download and poll
                        let projectsDir = await crdtManager.getProjectsDirectory(sdURL: sdURL)
                        let logsDir = projectsDir.appendingPathComponent("logs")
                        Task.detached(priority: .utility) {
                            iCloudFileHelper.startDownloadingDirectory(logsDir)
                        }
                        print("[BackgroundSyncService] Projects seq \(instanceSeq) < expected \(entry.sequence), adding to polling group")
                        addToPollingGroup(
                            itemId: "0",
                            itemType: "project",
                            sdId: sdId,
                            expectedSequences: [entry.instanceId: entry.sequence],
                            reason: "sequence-mismatch"
                        )
                    }
                } catch {
                    print("[BackgroundSyncService] Error syncing projects from activity: \(error)")
                }
            } else if entry.itemType == "folder" {
                do {
                    let result = try await syncFolders(sdId: sdId)
                    let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                    if instanceSeq >= entry.sequence {
                        syncedFolders = true
                    } else {
                        // File exists but is stale — trigger download and poll
                        let foldersDir = sdURL.appendingPathComponent("folders")
                        let logsDir = foldersDir.appendingPathComponent("logs")
                        Task.detached(priority: .utility) {
                            iCloudFileHelper.startDownloadingDirectory(logsDir)
                        }
                        print("[BackgroundSyncService] Folders seq \(instanceSeq) < expected \(entry.sequence), adding to polling group")
                        addToPollingGroup(
                            itemId: "0",
                            itemType: "folder",
                            sdId: sdId,
                            expectedSequences: [entry.instanceId: entry.sequence],
                            reason: "sequence-mismatch"
                        )
                    }
                } catch {
                    print("[BackgroundSyncService] Error syncing folders from activity: \(error)")
                }
            } else if entry.itemType == "virtual-folder" {
                do {
                    let result = try await smartFoldersSyncManager.syncSmartFolders(sdId: sdId)
                    let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                    if instanceSeq >= entry.sequence {
                        syncedSmartFolders = true
                    } else {
                        // File exists but is stale — trigger download and poll
                        let smartFoldersDir = await crdtManager.getSmartFoldersDirectory(sdURL: sdURL)
                        let logsDir = smartFoldersDir.appendingPathComponent("logs")
                        Task.detached(priority: .utility) {
                            iCloudFileHelper.startDownloadingDirectory(logsDir)
                        }
                        print("[BackgroundSyncService] Smart folders seq \(instanceSeq) < expected \(entry.sequence), adding to polling group")
                        addToPollingGroup(
                            itemId: "0",
                            itemType: "virtual-folder",
                            sdId: sdId,
                            expectedSequences: [entry.instanceId: entry.sequence],
                            reason: "sequence-mismatch"
                        )
                    }
                } catch {
                    print("[BackgroundSyncService] Error syncing smart folders from activity: \(error)")
                }
            } else if entry.itemType == "reference" {
                await handleReferenceActivityEntry(entry, sdId: sdId, sdURL: sdURL)
            } else if entry.itemType == "media-note" {
                // Media files sync via iCloud Drive, not CRDT. Trigger download of
                // the attachments directory so files materialize faster.
                let noteId = itemId
                let noteDir = await crdtManager.getNoteDirectory(noteId: noteId, sdURL: sdURL)
                let attachmentsDir = noteDir.appendingPathComponent("attachments")
                Task.detached(priority: .utility) {
                    iCloudFileHelper.startDownloadingDirectory(attachmentsDir)
                }
                print("[BackgroundSyncService] Triggered media download for note \(noteId)")
                syncedNotes = true
            } else if entry.itemType == "media-task" {
                // Media files sync via iCloud Drive, not CRDT. Trigger download of
                // the attachments directory so files materialize faster.
                let taskId = itemId
                let taskDir = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdURL)
                let attachmentsDir = taskDir.appendingPathComponent("attachments")
                Task.detached(priority: .utility) {
                    iCloudFileHelper.startDownloadingDirectory(attachmentsDir)
                }
                print("[BackgroundSyncService] Triggered media download for task \(taskId)")
                syncedTasks = true
            }
        }

        if syncedNotes || syncedProjects {
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        }
        if syncedTasks {
            NotificationCenter.default.post(name: .tasksDidChange, object: nil)
        }
        if syncedSmartFolders {
            NotificationCenter.default.post(name: .smartFoldersDidChange, object: nil)
        }
    }

    // MARK: - Polling Group (Bridge-backed)
    // Uses shared PollingGroup class via JS bridge for priority-based, rate-limited polling.
    // Per ADR/storage/startup-sync-strategy.md — same model as desktop, iOS tick every 3 seconds.

    /// Add an item to the polling group via the JS bridge
    func addToPollingGroup(
        itemId: String,
        itemType: String,
        sdId: String,
        expectedSequences: [String: Int] = [:],
        reason: String
    ) {
        let input: [String: Any] = [
            "itemId": itemId,
            "itemType": itemType,
            "sdId": sdId,
            "expectedSequences": expectedSequences,
            "reason": reason
        ]
        guard let jsonData = try? JSONSerialization.data(withJSONObject: input),
              let jsonString = String(data: jsonData, encoding: .utf8) else {
            print("[BackgroundSyncService] Failed to serialize polling group input")
            return
        }
        crdtManager.getBridge()?.invokeMethod("pollingGroupAdd", withArguments: [jsonString])
        startPollingGroupTimer()
        print("[BackgroundSyncService] Added \(itemId) (\(itemType)) to polling group, reason: \(reason)")
    }

    /// Get the next batch of items to poll from the JS bridge
    private func getNextPollingBatch(maxCount: Int) -> [[String: Any]] {
        guard let result = crdtManager.getBridge()?.invokeMethod(
            "pollingGroupGetNextBatch",
            withArguments: [maxCount]
        ),
        let jsonString = result.toString(),
        let data = jsonString.data(using: .utf8),
        let entries = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return entries
    }

    /// Mark an item as polled and check if it should exit the polling group
    func markPolledAndCheckExit(
        itemId: String,
        itemType: String,
        sdId: String,
        wasHit: Bool
    ) {
        crdtManager.getBridge()?.invokeMethod(
            "pollingGroupMarkPolled",
            withArguments: [itemId, itemType, sdId, wasHit]
        )
        // checkExitCriteria also removes the entry if it should exit
        crdtManager.getBridge()?.invokeMethod(
            "pollingGroupCheckExitCriteria",
            withArguments: [itemId, itemType, sdId]
        )
    }

    /// Start the polling group timer if not already running
    private func startPollingGroupTimer() {
        guard pollingGroupTimer == nil else { return }
        pollingGroupTimer = Timer.scheduledTimer(withTimeInterval: pollingGroupInterval, repeats: true) { [weak self] _ in
            Task { @MainActor in
                await self?.pollingGroupTick()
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

    /// Run one tick of the polling group — get batch, check filesystem, sync, mark polled
    private func pollingGroupTick() async {
        let batch = getNextPollingBatch(maxCount: 5)
        guard !batch.isEmpty else { return }

        let now = Date()
        var syncedNotes = false
        var syncedTasks = false
        var syncedFolders = false
        var syncedProjects = false
        var syncedSmartFolders = false

        for entry in batch {
            guard let itemId = entry["itemId"] as? String,
                  let itemType = entry["itemType"] as? String,
                  let sdId = entry["sdId"] as? String else { continue }

            // Resolve SD URL from the entry's sdId (not from active SD)
            guard let sdInfo = storageManager.getConcurrentDirectory(id: sdId),
                  let sdURL = sdInfo.url else {
                print("[BackgroundSyncService] pollingGroupTick: cannot resolve URL for SD \(sdId), skipping \(itemType) \(itemId)")
                continue
            }

            if itemType == "note" {
                // Trigger iCloud downloads off the main thread
                let noteDir = await crdtManager.getNoteDirectory(noteId: itemId, sdURL: sdURL)
                let noteLogsDir = noteDir.appendingPathComponent("logs")
                Task.detached(priority: .utility) {
                    iCloudFileHelper.startDownloadingDirectory(noteLogsDir)
                }

                let expectedSeqs = entry["expectedSequences"] as? [String: Any] ?? [:]
                var wasHit = false

                do {
                    let result = try await syncNote(noteId: itemId, sdId: sdId, sdURL: sdURL)

                    if result.synced {
                        if expectedSeqs.isEmpty {
                            // No specific expectations — any successful sync is a hit
                            wasHit = true
                            syncedNotes = true
                        } else {
                            // Verify vector clock sequence against expected sequences
                            var allSequencesMet = true
                            for (instanceId, expectedSeqAny) in expectedSeqs {
                                let expectedSeq = (expectedSeqAny as? Int) ?? 0
                                let actualSeq = (result.vectorClock[instanceId]?["sequence"] as? Int) ?? 0
                                if actualSeq < expectedSeq {
                                    allSequencesMet = false
                                    break
                                }
                            }

                            if allSequencesMet {
                                wasHit = true
                                syncedNotes = true
                                recentlySyncedFromOther[itemId] = now

                                NotificationCenter.default.post(
                                    name: .noteDidSyncFromOtherInstance,
                                    object: nil,
                                    userInfo: ["noteId": itemId]
                                )
                            }
                        }
                    }
                } catch {
                    print("[BackgroundSyncService] Polling tick error syncing note \(itemId): \(error)")
                }

                markPolledAndCheckExit(itemId: itemId, itemType: itemType, sdId: sdId, wasHit: wasHit)
            } else if itemType == "task" {
                // Trigger iCloud downloads off the main thread
                let taskDir = await crdtManager.getTaskDirectory(taskId: itemId, sdURL: sdURL)
                let taskLogsDir = taskDir.appendingPathComponent("logs")
                Task.detached(priority: .utility) {
                    iCloudFileHelper.startDownloadingDirectory(taskLogsDir)
                }

                let expectedSeqs = entry["expectedSequences"] as? [String: Any] ?? [:]
                var wasHit = false

                do {
                    let result = try await syncTask(taskId: itemId, sdId: sdId, sdURL: sdURL)

                    if result.synced {
                        if expectedSeqs.isEmpty {
                            // No specific expectations — any successful sync is a hit
                            wasHit = true
                            syncedTasks = true
                        } else {
                            // Verify vector clock sequence against expected sequences
                            var allSequencesMet = true
                            for (instanceId, expectedSeqAny) in expectedSeqs {
                                let expectedSeq = (expectedSeqAny as? Int) ?? 0
                                let actualSeq = (result.vectorClock[instanceId]?["sequence"] as? Int) ?? 0
                                if actualSeq < expectedSeq {
                                    allSequencesMet = false
                                    break
                                }
                            }

                            if allSequencesMet {
                                wasHit = true
                                syncedTasks = true
                                recentlySyncedFromOther[itemId] = now

                                NotificationCenter.default.post(
                                    name: .taskDidSyncFromOtherInstance,
                                    object: nil,
                                    userInfo: ["taskId": itemId]
                                )
                            }
                        }
                    }
                } catch {
                    print("[BackgroundSyncService] Polling tick error syncing task \(itemId): \(error)")
                }

                markPolledAndCheckExit(itemId: itemId, itemType: itemType, sdId: sdId, wasHit: wasHit)
            } else if itemType == "folder" || itemType == "project" || itemType == "virtual-folder" {
                // Singleton types: folders, projects, smart folders
                let logsDir: URL
                if itemType == "folder" {
                    logsDir = sdURL.appendingPathComponent("folders").appendingPathComponent("logs")
                } else if itemType == "project" {
                    logsDir = await crdtManager.getProjectsDirectory(sdURL: sdURL).appendingPathComponent("logs")
                } else {
                    logsDir = await crdtManager.getSmartFoldersDirectory(sdURL: sdURL).appendingPathComponent("logs")
                }

                // Trigger iCloud downloads off the main thread
                Task.detached(priority: .utility) {
                    iCloudFileHelper.startDownloadingDirectory(logsDir)
                }

                let expectedSeqs = entry["expectedSequences"] as? [String: Any] ?? [:]
                var wasHit = false

                do {
                    let result: SingletonSyncResult
                    if itemType == "folder" {
                        result = try await syncFolders(sdId: sdId)
                    } else if itemType == "project" {
                        result = try await projectsSyncManager.syncProjects(sdId: sdId)
                    } else {
                        result = try await smartFoldersSyncManager.syncSmartFolders(sdId: sdId)
                    }

                    if expectedSeqs.isEmpty {
                        // No specific expectations — any successful sync is a hit
                        wasHit = true
                    } else {
                        // Verify vector clock sequences against expected
                        var allSequencesMet = true
                        for (instanceId, expectedSeqAny) in expectedSeqs {
                            let expectedSeq = (expectedSeqAny as? Int) ?? 0
                            let actualSeq = (result.vectorClock[instanceId]?["sequence"] as? Int) ?? 0
                            if actualSeq < expectedSeq {
                                allSequencesMet = false
                                break
                            }
                        }
                        wasHit = allSequencesMet
                    }

                    if wasHit {
                        if itemType == "folder" {
                            syncedFolders = true
                        } else if itemType == "project" {
                            syncedProjects = true
                        } else {
                            syncedSmartFolders = true
                        }
                    }
                } catch {
                    print("[BackgroundSyncService] Polling tick error syncing \(itemType): \(error)")
                }

                markPolledAndCheckExit(itemId: itemId, itemType: itemType, sdId: sdId, wasHit: wasHit)
            } else if itemType == "reference" {
                await handleReferencePollingEntry(entry, itemId: itemId, sdId: sdId, sdURL: sdURL)
            }

            // Yield between items so the main run loop can process UI events
            await Task.yield()
        }

        if syncedNotes {
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        }
        if syncedTasks {
            NotificationCenter.default.post(name: .tasksDidChange, object: nil)
        }
        if syncedProjects {
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        }
        if syncedSmartFolders {
            NotificationCenter.default.post(name: .smartFoldersDidChange, object: nil)
        }
    }

    // MARK: - Polling Group Priority Tracking

    /// Update the open note in the polling group for priority tracking
    func updateOpenNote(noteId: String?, sdId: String) {
        let itemIdsJson: String
        if let noteId = noteId {
            itemIdsJson = "[\"\(noteId)\"]"
        } else {
            itemIdsJson = "[]"
        }
        crdtManager.getBridge()?.invokeMethod(
            "pollingGroupSetOpenItems",
            withArguments: [sdId, "note", itemIdsJson]
        )
    }

    /// Update visible notes in the list for priority tracking
    func updateVisibleNotes(_ noteIds: [String], sdId: String) {
        guard let jsonData = try? JSONSerialization.data(withJSONObject: noteIds),
              let jsonString = String(data: jsonData, encoding: .utf8) else { return }
        crdtManager.getBridge()?.invokeMethod(
            "pollingGroupSetItemsInLists",
            withArguments: [sdId, "note", jsonString]
        )
    }

    // MARK: - Full Repoll

    /// Start the full repoll timer (30 minutes)
    private func startFullRepollTimer() {
        guard fullRepollTimer == nil else { return }
        fullRepollTimer = Timer.scheduledTimer(withTimeInterval: fullRepollInterval, repeats: true) { [weak self] _ in
            Task { @MainActor in
                await self?.runFullRepoll()
            }
        }
        print("[BackgroundSyncService] Started full repoll timer (interval: \(fullRepollInterval)s)")
    }

    /// Stop the full repoll timer
    private func stopFullRepollTimer() {
        fullRepollTimer?.invalidate()
        fullRepollTimer = nil
    }

    /// Add all known items to the polling group for a single poll pass
    private func runFullRepoll() async {
        var items: [[String: String]] = []

        // Get all non-deleted notes from DB
        if let noteRecords = try? dbManager.getAllNotes() {
            for record in noteRecords {
                items.append([
                    "itemId": record.id,
                    "itemType": "note",
                    "sdId": record.sdId
                ])
            }
        }

        // Get all tasks from DB — use each record's sdId
        if let taskRecords = try? dbManager.getAllTasks() {
            for record in taskRecords {
                items.append([
                    "itemId": record.id,
                    "itemType": "task",
                    "sdId": record.sdId
                ])
            }
        }

        guard !items.isEmpty else { return }

        guard let jsonData = try? JSONSerialization.data(withJSONObject: items),
              let jsonString = String(data: jsonData, encoding: .utf8) else { return }

        crdtManager.getBridge()?.invokeMethod("pollingGroupRunFullRepoll", withArguments: [jsonString])
        startPollingGroupTimer()
        print("[BackgroundSyncService] Full repoll queued \(items.count) items")
    }

    /// Sync notes that changed (detected by SyncMonitor, ActivityMonitor, or local auto-save)
    /// - Parameter noteIds: IDs of notes that changed
    /// - Parameter fromOtherInstance: If true, posts per-note notifications and pushes live updates to open editor
    /// - Parameter fromLocalAutoSave: If true, this is from local editing - only update modified timestamp, skip title extraction
    func syncChangedNotes(_ noteIds: [String], sdId: String, fromOtherInstance: Bool = false, fromLocalAutoSave: Bool = false) async {
        // Log the caller for debugging
        let caller = fromOtherInstance ? "ActivityMonitor" : (fromLocalAutoSave ? "LocalAutoSave" : "SyncMonitor")
        if storageManager.isLocked(sdId: sdId) {
            lockedSkipCount += 1
            return
        }
        print("[\(logTimestamp())] [BackgroundSyncService] syncChangedNotes called by \(caller) with \(noteIds.count) notes: \(noteIds.prefix(3))...")

        // Skip if CRDT bridge isn't initialized yet (e.g., SyncMonitor fires before fullSync starts)
        if !CRDTManager.shared.isInitialized {
            print("[\(logTimestamp())] [BackgroundSyncService] Skipping syncChangedNotes (\(noteIds.count) notes) - CRDT bridge not initialized")
            return
        }

        // Skip ALL non-activity syncs while fullSync is running.
        // SyncMonitor discovers all notes as "changed" and would sync them concurrently with fullSync,
        // doubling the work and the time (both interleave on the main actor).
        if isFullSyncRunning && !fromOtherInstance {
            print("[\(logTimestamp())] [BackgroundSyncService] Skipping syncChangedNotes (\(noteIds.count) notes) - fullSync in progress")
            return
        }

        // Skip SyncMonitor-triggered re-syncs shortly after fullSync.
        // After fullSync, ActivitySync processes all activity logs (watermarks start at 0 on fresh install)
        // and flags every note as "changed". SyncMonitor picks this up and would re-sync all notes
        // redundantly. The cooldown prevents this wasted second pass.
        if !fromOtherInstance && !fromLocalAutoSave,
           let lastFull = lastFullSyncCompletedAt,
           Date().timeIntervalSince(lastFull) < fullSyncCooldownSeconds {
            print("[\(logTimestamp())] [BackgroundSyncService] Skipping syncChangedNotes (\(noteIds.count) notes) - within \(Int(fullSyncCooldownSeconds))s of fullSync completion")
            return
        }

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

        // Resolve SD URL from the provided sdId — sync never depends on active SD
        guard let sdInfo = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sdInfo.url else {
            print("[BackgroundSyncService] syncChangedNotes: cannot resolve URL for SD \(sdId)")
            return
        }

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
                        await crdtManager.closeNote(noteId: noteId)

                        // Load the note state to push to editor
                        // This reloads from disk to get the merged state
                        if let stateBase64 = try? await crdtManager.loadNoteState(noteId: noteId, sdId: sdId) {
                            print("[BackgroundSyncService] Pushing update to editor for note \(noteId) from syncChangedNotes")
                            NoteEditorBridge.shared.pushUpdate(noteId: noteId, updateBase64: stateBase64)
                            // Close the note we just loaded (editor has its own copy)
                            await crdtManager.closeNote(noteId: noteId)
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

        var stillPending = 0

        for (noteId, sdId) in pendingNotes {
            guard let sd = storageManager.getConcurrentDirectory(id: sdId),
                  let sdURL = sd.url else {
                stillPending += 1
                continue
            }
            do {
                let result = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                if !result.synced {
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
    /// Sharded: {SD}/notes/{a}/{b}/{noteId}/  (1-char shards, canonical)
    /// Also handles: {SD}/notes/{ab}/{cd}/{noteId}/  (2-char shards, from other code paths)
    /// Flat: {SD}/notes/{noteId}/
    private func listNoteIds(in sdURL: URL) throws -> [String] {
        let notesDir = sdURL.appendingPathComponent("notes")

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            return []
        }

        var noteIdSet = Set<String>()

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

            // Shard directories have 1 or 2 character names; note IDs are always longer
            if name.count <= 2 {
                // This is a first-level shard directory - scan recursively
                let shardedNotes = try scanShardedNotes(firstLevelDir: url)
                noteIdSet.formUnion(shardedNotes)
            } else {
                // This is a direct note directory (flat structure)
                noteIdSet.insert(name)
            }
        }

        return Array(noteIdSet)
    }

    /// Scan two-level sharded notes directory structure
    /// {firstLevelDir}/{b}/{noteId}/  (1-char or 2-char second-level shards)
    private func scanShardedNotes(firstLevelDir: URL) throws -> [String] {
        var noteIds: [String] = []

        let secondLevelDirs = try FileManager.default.contentsOfDirectory(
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

    /// Sync task metadata from task CRDT files to the tasks table.
    /// Updates syncState progress so the UI shows combined notes+tasks progress.
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - preloadedTaskIds: Task IDs already loaded by fullSync (avoids duplicate listTaskIds call)
    ///   - totalNotes: Total notes already synced (for combined progress denominator)
    ///   - pendingDownloadCount: Current pending download count (preserved in progress)
    /// - Returns: Number of tasks synced
    private func syncTaskMetadata(
        sdId: String,
        preloadedTaskIds: [String]? = nil,
        totalNotes: Int = 0,
        pendingDownloadCount: Int = 0
    ) async throws -> Int {
        NSLog("🔄 [BackgroundSyncService] Syncing task metadata for SD: \(sdId)")

        // First, load all projects to get their slug prefixes
        let projectRecords = try dbManager.getProjects(sdId: sdId)
        var projectSlugPrefixes: [String: String] = [:]
        // Pre-build per-project task IDs from DB so unique-prefix-length N is computed correctly
        var projectTaskIds: [String: [String]] = [:]
        for project in projectRecords {
            projectSlugPrefixes[project.id] = project.slugPrefix
            projectTaskIds[project.id] = (try? dbManager.getTasks(projectId: project.id))?.map { $0.id } ?? []
        }
        NSLog("📦 [BackgroundSyncService] Loaded \(projectSlugPrefixes.count) projects for slug computation")

        // Use pre-loaded task IDs when called from fullSync, otherwise load them now
        // Resolve SD URL from the provided sdId — sync never depends on active SD
        guard let sdInfo = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sdInfo.url else {
            NSLog("⚠️ [BackgroundSyncService] syncTaskMetadata: cannot resolve URL for SD \(sdId)")
            return 0
        }

        let taskIds: [String]
        if let preloaded = preloadedTaskIds {
            taskIds = preloaded
        } else {
            taskIds = try await crdtManager.listTaskIds(sdURL: sdURL)
        }
        let totalTasks = taskIds.count
        NSLog("📝 [BackgroundSyncService] Found \(totalTasks) tasks in storage directory")

        var syncedCount = 0

        for taskId in taskIds {
            do {
                try await syncSingleTaskRecord(
                    taskId: taskId,
                    sdId: sdId,
                    sdURL: sdURL,
                    projectSlugPrefixes: &projectSlugPrefixes,
                    projectTaskIds: &projectTaskIds
                )
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Failed to sync task \(taskId): \(error)")
                // Continue with other tasks even if one fails
                continue
            }

            syncedCount += 1

            // Update combined progress so tasks appear in the progress bar
            if preloadedTaskIds != nil {
                syncState = .syncing(progress: SyncProgress(
                    totalNotes: totalNotes,
                    syncedNotes: totalNotes, // notes phase complete
                    totalTasks: totalTasks,
                    syncedTasks: syncedCount,
                    pendingDownloads: pendingDownloadCount,
                    isDownloadingFromCloud: pendingDownloadCount > 0
                ))
            }

            if syncedCount % 10 == 0 {
                NSLog("📝 [BackgroundSyncService] Synced \(syncedCount)/\(totalTasks) tasks...")
            }
        }

        NSLog("✅ [BackgroundSyncService] Synced \(syncedCount) tasks total")
        return syncedCount
    }

    /// Syncs a single task's CRDT metadata into the `tasks` table.
    ///
    /// Called inline during note sync (in `fullSync` and `incrementalSync`) so that
    /// the note record and its task record are written atomically — preventing the
    /// intermediate state where a task-note appears as a plain note in smart folders.
    ///
    /// Also called by `syncTaskMetadata` for its batch sweep and by `syncTaskMetadataForSD`
    /// for non-active SD reconciliation.
    ///
    /// - Parameters:
    ///   - taskId: The note ID that is also a task (note_id in tasks table).
    ///   - sdId: Storage directory ID.
    ///   - sdURL: Resolved URL of the storage directory (caller must provide).
    ///   - projectSlugPrefixes: Per-project slug prefix map (mutated to accumulate new task IDs).
    ///   - projectTaskIds: Per-project task ID lists for slug uniqueness computation (mutated).
    private func syncSingleTaskRecord(
        taskId: String,
        sdId: String,
        sdURL: URL,
        projectSlugPrefixes: inout [String: String],
        projectTaskIds: inout [String: [String]]
    ) async throws {
        // Pending iCloud downloads → nil projectId from CRDT → FK violation in saveTask.
        // Return early; polling group retries when downloads complete.
        let taskDir = await crdtManager.getTaskDirectory(taskId: taskId, sdURL: sdURL)
        let logsDir = taskDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path),
           iCloudFileHelper.pendingDownloadCount(in: logsDir) > 0 {
            iCloudFileHelper.startDownloadingDirectory(logsDir)
            addToPollingGroup(itemId: taskId, itemType: "task", sdId: sdId, reason: "iCloud downloads pending during fullSync")
            return
        }

        // Extract task metadata from CRDT using explicit SD URL
        let result = try await crdtManager.loadTaskInfo(taskId: taskId, sdURL: sdURL)

        // Create task from CRDT info
        var task = NCTask(from: result.taskInfo, sdId: sdId)

        // Compute slug if we have a project slug prefix
        if let projectId = result.taskInfo.projectId,
           let slugPrefix = projectSlugPrefixes[projectId] {
            // Accumulate this task's ID into the project map (handles tasks not yet in DB)
            if projectTaskIds[projectId] == nil { projectTaskIds[projectId] = [] }
            if !(projectTaskIds[projectId]!.contains(taskId)) {
                projectTaskIds[projectId]!.append(taskId)
            }
            let allIds = projectTaskIds[projectId]!
            if let slug = await crdtManager.computeTaskSlug(
                taskId: taskId, projectSlugPrefix: slugPrefix, allProjectTaskIds: allIds
            ) {
                task.slugShort = slug.short
                task.slugFull = slug.full
                NSLog("🏷️ [BackgroundSyncService] Computed slug for task \(taskId): \(slug.short)")
            }
        } else {
            NSLog("⚠️ [BackgroundSyncService] Could not compute slug for task \(taskId) - projectId: \(result.taskInfo.projectId ?? "nil")")
        }

        // Save to tasks table (also updates content_text and note_tags)
        try dbManager.saveTask(task, contentText: result.contentText)

        // Sync relationships (blockers, discovered-from) to task_relationships table
        try dbManager.syncTaskRelationships(
            taskId: taskId,
            blockerIds: result.blockerIds,
            discoveredFromIds: result.discoveredFromIds
        )
    }

    // MARK: - Reconciliation (Layer 3 backstop)

    /// Compare items on disk vs items in DB and sync any missing items.
    /// Always runs after incremental sync on warm start.
    /// Only syncs disk→DB (items on disk but not in DB).
    /// Does NOT remove DB items missing from disk (could be cloud-pending).
    func reconcile() async {
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            return
        }

        let sdId = activeDir.id
        #if DEBUG
        let tStart = CFAbsoluteTimeGetCurrent()
        #endif

        NSLog("[Reconciliation] Starting for SD: %@", sdId)

        // Discover and apply deletions from other instances
        // This handles the case where deletion logs synced but activity logs didn't capture it
        let deletionsApplied = await discoverAndApplyDeletions(sdId: sdId, sdURL: sdURL)
        if deletionsApplied > 0 {
            NSLog("🗑️ [Reconciliation] Applied %d permanent deletions from other instances", deletionsApplied)
        }

        // --- Compute deltas ---
        let diskNoteIds: Set<String>
        let dbNoteIds: Set<String>
        let diskTaskIds: Set<String>
        let dbTaskIds: Set<String>

        do {
            diskNoteIds = Set(try listNoteIds(in: sdURL))
            dbNoteIds = try dbManager.getNoteIds(sdId: sdId)
            diskTaskIds = Set(try await crdtManager.listTaskIds(sdURL: sdURL))
            dbTaskIds = try dbManager.getTaskIds(sdId: sdId)
        } catch {
            NSLog("[Reconciliation] Error listing IDs: %@", error.localizedDescription)
            return
        }

        let missingNoteIds = diskNoteIds.subtracting(dbNoteIds)
        let missingTaskIds = diskTaskIds.subtracting(dbTaskIds)
        let totalMissing = missingNoteIds.count + missingTaskIds.count

        // Phantom items: in DB but not on disk (ADR: "In DB but not on disk" direction)
        // Note: dbNoteIds comes from the `notes` table which contains BOTH notes and tasks
        // (saveTask upserts into notes too). Subtract dbTaskIds so tasks aren't falsely
        // flagged as phantom notes — tasks live under tasks/ on disk, not notes/.
        let phantomNoteIds = dbNoteIds.subtracting(diskNoteIds).subtracting(dbTaskIds)
        let phantomTaskIds = dbTaskIds.subtracting(diskTaskIds)
        let totalPhantoms = phantomNoteIds.count + phantomTaskIds.count

        NSLog("[Reconciliation] Notes: %d on disk, %d in DB, %d missing, %d phantom. Tasks: %d on disk, %d in DB, %d missing, %d phantom.",
              diskNoteIds.count, dbNoteIds.count, missingNoteIds.count, phantomNoteIds.count,
              diskTaskIds.count, dbTaskIds.count, missingTaskIds.count, phantomTaskIds.count)

        guard totalMissing > 0 || totalPhantoms > 0 else {
            #if DEBUG
            let checkMs = (CFAbsoluteTimeGetCurrent() - tStart) * 1000
            NSLog("[Reconciliation] No missing or phantom items, completed in %.1fms", checkMs)
            #endif
            return
        }

        reconciliationState = .reconciling(found: totalMissing)

        var syncedCount = 0

        // Sync missing notes
        for (index, noteId) in missingNoteIds.enumerated() {
            do {
                let result = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                if result.synced { syncedCount += 1 }
            } catch {
                NSLog("[Reconciliation] Error syncing note %@: %@", noteId, error.localizedDescription)
            }

            if (index + 1) % 5 == 0 {
                await Task.yield()
            }
        }

        // Sync missing tasks
        if !missingTaskIds.isEmpty {
            let projectRecords = (try? dbManager.getProjects(sdId: sdId)) ?? []
            var projectSlugPrefixes: [String: String] = [:]
            var projectTaskIds: [String: [String]] = [:]
            for project in projectRecords {
                projectSlugPrefixes[project.id] = project.slugPrefix
                projectTaskIds[project.id] = (try? dbManager.getTasks(projectId: project.id))?.map { $0.id } ?? []
            }

            for (index, taskId) in missingTaskIds.enumerated() {
                do {
                    // Skip tasks with pending iCloud downloads (nil projectId → FK violation).
                    let taskLogsDir = await crdtManager.getTaskLogsDirectory(taskId: taskId, sdURL: sdURL)
                    if FileManager.default.fileExists(atPath: taskLogsDir.path),
                       iCloudFileHelper.pendingDownloadCount(in: taskLogsDir) > 0 {
                        iCloudFileHelper.startDownloadingDirectory(taskLogsDir)
                        addToPollingGroup(itemId: taskId, itemType: "task", sdId: sdId, reason: "iCloud downloads pending during reconcile")
                        continue
                    }

                    let result = try await crdtManager.loadTaskInfo(taskId: taskId, sdURL: sdURL)
                    var task = NCTask(from: result.taskInfo, sdId: sdId)

                    // Skip tasks whose project is absent (old-format) or not yet in DB.
                    // project_id is NOT NULL in schema; FK constraint would fail otherwise.
                    if let projectId = result.taskInfo.projectId {
                        guard projectSlugPrefixes[projectId] != nil else {
                            addToPollingGroup(itemId: taskId, itemType: "task", sdId: sdId, reason: "project not yet in DB during reconcile")
                            continue
                        }
                    } else {
                        NSLog("[Reconciliation] Skipping task %@ — no projectId (old-format)", taskId)
                        continue
                    }

                    if let projectId = result.taskInfo.projectId,
                       let slugPrefix = projectSlugPrefixes[projectId] {
                        if projectTaskIds[projectId] == nil { projectTaskIds[projectId] = [] }
                        if !(projectTaskIds[projectId]!.contains(taskId)) {
                            projectTaskIds[projectId]!.append(taskId)
                        }
                        let allIds = projectTaskIds[projectId]!
                        if let slug = await crdtManager.computeTaskSlug(taskId: taskId, projectSlugPrefix: slugPrefix, allProjectTaskIds: allIds) {
                            task.slugShort = slug.short
                            task.slugFull = slug.full
                        }
                    }

                    try dbManager.saveTask(task, contentText: result.contentText)
                    syncedCount += 1
                } catch {
                    NSLog("[Reconciliation] Error syncing task %@: %@", taskId, error.localizedDescription)
                }

                if (index + 1) % 5 == 0 {
                    await Task.yield()
                }
            }
        }

        // Phantom cleanup: remove items in DB but not on disk
        let phantomsRemoved = await cleanupPhantomItems(
            phantomNoteIds: phantomNoteIds,
            phantomTaskIds: phantomTaskIds,
            dbManager: dbManager,
            diskChecker: DefaultPhantomDiskChecker(),
            sdURL: sdURL
        )

        reconciliationState = .completed(synced: syncedCount)

        #if DEBUG
        let totalMs = (CFAbsoluteTimeGetCurrent() - tStart) * 1000
        NSLog("[Reconciliation] Completed: synced %d/%d missing, removed %d phantoms in %.1fms",
              syncedCount, totalMissing, phantomsRemoved, totalMs)
        #endif

        // Auto-dismiss after 3 seconds
        try? await Task.sleep(nanoseconds: 3_000_000_000)
        reconciliationState = .idle
    }

    // MARK: - Deletion Discovery

    /// Discover permanent deletions made by other instances and apply them locally.
    /// Reads deletion logs from all instances and removes items from DB that:
    /// 1. Are in the deletion log (as 'note' or 'task' type)
    /// 2. No longer exist on disk (verified)
    /// 3. Still exist in the local database
    ///
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - sdURL: The storage directory URL
    /// - Returns: Count of items removed from the database
    @discardableResult
    func discoverAndApplyDeletions(sdId: String, sdURL: URL) async -> Int {
        NSLog("[DeletionDiscovery] Starting for SD: %@", sdId)

        // Read all deletion log entries from all instances
        let deletionEntries = DeletionLogger.readAllDeletions(sdURL: sdURL)

        // Filter for note and task item types
        let relevantEntries = deletionEntries.filter { $0.itemType == "note" || $0.itemType == "task" }

        if relevantEntries.isEmpty {
            NSLog("[DeletionDiscovery] No relevant deletion entries found")
            return 0
        }

        NSLog("[DeletionDiscovery] Found %d deletion entries (notes/tasks)", relevantEntries.count)

        var removedCount = 0
        var skippedStillExists = 0
        var skippedNotInDb = 0

        for entry in relevantEntries {
            let itemId = entry.itemId
            let itemType = entry.itemType

            // Check if item still exists on disk
            let existsOnDisk: Bool
            if itemType == "note" {
                // Notes use sharded path: {SD}/notes/{first}/{second}/{noteId}/
                let noteDir = await crdtManager.getNoteDirectory(noteId: itemId, sdURL: sdURL)
                existsOnDisk = FileManager.default.fileExists(atPath: noteDir.path)
            } else {
                // Tasks use sharded path: {SD}/tasks/{first}/{second}/{taskId}/
                let taskDir = await crdtManager.getTaskDirectory(taskId: itemId, sdURL: sdURL)
                existsOnDisk = FileManager.default.fileExists(atPath: taskDir.path)
            }

            // If files still exist, skip (unusual state - log for visibility)
            if existsOnDisk {
                skippedStillExists += 1
                NSLog("[DeletionDiscovery] Skipping %@ %@ - files still exist on disk", itemType, itemId)
                continue
            }

            // Check if item exists in DB
            let existsInDb: Bool
            do {
                if itemType == "note" {
                    existsInDb = try dbManager.getNote(id: itemId) != nil
                } else {
                    existsInDb = try dbManager.getTask(id: itemId) != nil
                }
            } catch {
                NSLog("[DeletionDiscovery] Error checking DB for %@ %@: %@", itemType, itemId, error.localizedDescription)
                continue
            }

            if !existsInDb {
                skippedNotInDb += 1
                continue
            }

            // Both conditions met: item is in deletion log, files are gone, but still in DB
            // Hard delete from database
            do {
                if itemType == "note" {
                    try dbManager.hardDeleteNote(id: itemId)
                } else {
                    try dbManager.hardDeleteTask(id: itemId)
                }
                removedCount += 1
                NSLog("[DeletionDiscovery] Removed %@ %@ from database", itemType, itemId)
            } catch {
                NSLog("[DeletionDiscovery] Error removing %@ %@ from DB: %@", itemType, itemId, error.localizedDescription)
            }
        }

        NSLog("[DeletionDiscovery] Completed: removed=%d, skippedStillOnDisk=%d, skippedNotInDb=%d",
              removedCount, skippedStillExists, skippedNotInDb)

        return removedCount
    }

    // MARK: - User-triggered Re-sync

    /// Re-sync all notes from disk. Resets activity watermarks so incremental sync
    /// starts fresh afterward. Called from Settings > Re-sync All Notes.
    func resync() async throws {
        NSLog("[Resync] User-triggered full re-sync starting")

        // Clear database cache first to ensure fresh data
        NSLog("[Resync] Clearing database cache...")
        try DatabaseManager.shared.clearCache()
        NSLog("[Resync] Database cache cleared")

        // Reset activity watermarks so next incremental sync starts fresh
        if let activeDir = storageManager.activeDirectory,
           let sdURL = activeDir.url {
            let activityDir = sdURL.appendingPathComponent("activity")
            let activitySync = ActivitySync(
                activityDir: activityDir,
                ownInstanceId: InstanceID.shared.id,
                ownProfileId: ProfileID.shared.id
            )
            await activitySync.resetWatermarks()
            NSLog("[Resync] Activity watermarks reset")
        }

        // Run full sync (updates syncState with progress)
        let synced = try await fullSync()
        NSLog("[Resync] Full re-sync complete: %d notes synced", synced)
    }

    /// Reset sync state (e.g., when switching storage directories)
    func reset() {
        syncState = .notStarted
        reconciliationState = .idle
        pendingNotes.removeAll()
        failedNotes.removeAll()
        recentlySyncedFromOther.removeAll()
        lastError = nil
        stopPollingGroupTimer()
        stopFullRepollTimer()
        crdtManager.getBridge()?.invokeMethod("pollingGroupClear", withArguments: [])
    }
}

// MARK: - Vector Clock Skip Optimization

extension BackgroundSyncService {

    /// Pre-load all vector clocks from DB for an SD, returning a flattened map of
    /// itemId → instanceId → sequence. Used to skip CRDT loads in incrementalSync
    /// when the DB already has the data at or above the expected sequence.
    ///
    /// Mirrors the pattern in verifyActivityLogsOnStartup (Layer 1.5).
    static func preloadVectorClocks(sdId: String) -> [String: [String: Int]] {
        var result: [String: [String: Int]] = [:]

        guard let noteSyncStates = try? DatabaseManager.shared.fetchAllNoteSyncStates(sdId: sdId) else {
            return result
        }

        for record in noteSyncStates {
            if let clockData = record.vectorClock.data(using: .utf8),
               let clock = try? JSONSerialization.jsonObject(with: clockData) as? [String: [String: Any]] {
                var instanceSeqs: [String: Int] = [:]
                for (instanceId, entry) in clock {
                    if let seq = entry["sequence"] as? Int {
                        instanceSeqs[instanceId] = seq
                    }
                }
                if !instanceSeqs.isEmpty {
                    result[record.noteId] = instanceSeqs
                }
            }
        }

        return result
    }

    /// Determine whether an activity entry can be skipped because the DB already
    /// has data at or above the expected sequence for that instance.
    ///
    /// - Parameters:
    ///   - itemId: The note or task ID
    ///   - instanceId: The source instance that wrote the activity entry
    ///   - sequence: The sequence number from the activity entry
    ///   - preloadedVectorClocks: Map of itemId → instanceId → sequence from DB
    /// - Returns: true if the DB already has this data and the CRDT load can be skipped
    static func shouldSkipActivityEntry(
        itemId: String,
        instanceId: String,
        sequence: Int,
        preloadedVectorClocks: [String: [String: Int]]
    ) -> Bool {
        let knownSeq = preloadedVectorClocks[itemId]?[instanceId] ?? 0
        return knownSeq >= sequence
    }

    // MARK: - Multi-SD Sync

    /// Sync projects for ALL registered SDs, not just the active one.
    /// Projects are low-cardinality singletons, so this is cheap.
    /// This ensures ProjectListView (which queries all SDs) shows
    /// projects from every registered SD.
    func syncProjectsForAllRegisteredSDs() async {
        let directories = storageManager.registeredDirectories

        for dir in directories {
            do {
                try await projectsSyncManager.syncProjects(sdId: dir.id)
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Error syncing projects for SD %@: %@",
                      dir.id, error.localizedDescription)
            }
        }
    }

    /// Sync folders, smart folders, notes, and tasks for ALL registered SDs
    /// that are NOT the active directory. The active SD is handled by the
    /// normal fullSync/incrementalSync flow; this fills in data for non-active
    /// SDs so that views querying across all SDs (e.g., ProjectListView,
    /// TaskListView) see the full picture.
    func syncItemsForNonActiveSDs() async {
        let activeId = storageManager.activeDirectory?.id
        let directories = storageManager.registeredDirectories.filter { $0.id != activeId }

        guard !directories.isEmpty else { return }

        NSLog("🔄 [BackgroundSyncService] syncItemsForNonActiveSDs: syncing %d non-active SDs", directories.count)

        for dir in directories {
            guard let sdURL = dir.url else {
                NSLog("⚠️ [BackgroundSyncService] Non-active SD %@ has no URL, skipping", dir.id)
                continue
            }

            let sdId = dir.id
            NSLog("🔄 [BackgroundSyncService] Syncing non-active SD: %@ at %@", sdId, sdURL.path)

            // 1. Projects (singleton, cheap — must come before tasks due to FK constraint)
            do {
                try await projectsSyncManager.syncProjects(sdId: sdId)
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Error syncing projects for non-active SD %@: %@",
                      sdId, error.localizedDescription)
            }

            // 2. Folders (singleton, cheap)
            do {
                try await syncFolders(sdId: sdId)
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Error syncing folders for non-active SD %@: %@",
                      sdId, error.localizedDescription)
            }

            // 3. Smart folders (singleton, cheap)
            do {
                try await smartFoldersSyncManager.syncSmartFolders(sdId: sdId)
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Error syncing smart folders for non-active SD %@: %@",
                      sdId, error.localizedDescription)
            }

            // 4. Notes — compare disk vs DB, sync any missing
            do {
                let diskNoteIds = Set(try listNoteIds(in: sdURL))
                let dbNoteIds = try dbManager.getNoteIds(sdId: sdId)
                let missingNoteIds = diskNoteIds.subtracting(dbNoteIds)

                if !missingNoteIds.isEmpty {
                    NSLog("📝 [BackgroundSyncService] Non-active SD %@: %d notes on disk, %d in DB, %d missing",
                          sdId, diskNoteIds.count, dbNoteIds.count, missingNoteIds.count)
                }

                for noteId in missingNoteIds {
                    do {
                        _ = try await syncNote(noteId: noteId, sdId: sdId, sdURL: sdURL)
                    } catch {
                        NSLog("⚠️ [BackgroundSyncService] Error syncing note %@ for non-active SD %@: %@",
                              noteId, sdId, error.localizedDescription)
                    }
                }
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Error listing/syncing notes for non-active SD %@: %@",
                      sdId, error.localizedDescription)
            }

            // 5. Tasks — compare disk vs DB, sync any missing
            do {
                let diskTaskIds = Set(try await crdtManager.listTaskIds(sdURL: sdURL))
                let dbTaskIds = try dbManager.getTaskIds(sdId: sdId)
                let missingTaskIds = diskTaskIds.subtracting(dbTaskIds)

                if !missingTaskIds.isEmpty {
                    NSLog("📝 [BackgroundSyncService] Non-active SD %@: %d tasks on disk, %d in DB, %d missing",
                          sdId, diskTaskIds.count, dbTaskIds.count, missingTaskIds.count)
                }

                // Sync missing tasks using the URL-parameterized variant
                try await syncTaskMetadataForSD(sdId: sdId, sdURL: sdURL, taskIds: Array(missingTaskIds))
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Error listing/syncing tasks for non-active SD %@: %@",
                      sdId, error.localizedDescription)
            }

            NSLog("✅ [BackgroundSyncService] Finished syncing non-active SD: %@", sdId)
        }
    }

    /// Sync task metadata for a specific SD using an explicit URL.
    /// Used by syncItemsForNonActiveSDs for non-active SD task sync.
    private func syncTaskMetadataForSD(sdId: String, sdURL: URL, taskIds: [String]) async throws {
        guard !taskIds.isEmpty else { return }

        NSLog("🔄 [BackgroundSyncService] syncTaskMetadataForSD: syncing %d tasks for SD %@", taskIds.count, sdId)

        // Load projects for slug computation
        let projectRecords = try dbManager.getProjects(sdId: sdId)
        var projectSlugPrefixes: [String: String] = [:]
        var projectTaskIds: [String: [String]] = [:]
        for project in projectRecords {
            projectSlugPrefixes[project.id] = project.slugPrefix
            projectTaskIds[project.id] = (try? dbManager.getTasks(projectId: project.id))?.map { $0.id } ?? []
        }

        var syncedCount = 0

        for taskId in taskIds {
            do {
                // Trigger iCloud downloads for pending files
                let taskDir = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: sdURL)
                let logsDir = taskDir.appendingPathComponent("logs")
                if FileManager.default.fileExists(atPath: logsDir.path) {
                    let pending = iCloudFileHelper.pendingDownloadCount(in: logsDir)
                    if pending > 0 {
                        iCloudFileHelper.startDownloadingDirectory(logsDir)
                    }
                }

                // Load task info using URL-parameterized variant
                let result = try await crdtManager.loadTaskInfo(taskId: taskId, sdURL: sdURL)

                var task = NCTask(from: result.taskInfo, sdId: sdId)

                // Compute slug if we have a project slug prefix
                if let projectId = result.taskInfo.projectId,
                   let slugPrefix = projectSlugPrefixes[projectId] {
                    if projectTaskIds[projectId] == nil { projectTaskIds[projectId] = [] }
                    if !(projectTaskIds[projectId]!.contains(taskId)) {
                        projectTaskIds[projectId]!.append(taskId)
                    }
                    let allIds = projectTaskIds[projectId]!
                    if let slug = await crdtManager.computeTaskSlug(taskId: taskId, projectSlugPrefix: slugPrefix, allProjectTaskIds: allIds) {
                        task.slugShort = slug.short
                        task.slugFull = slug.full
                    }
                }

                try dbManager.saveTask(task)
                try dbManager.syncTaskRelationships(taskId: taskId, blockerIds: result.blockerIds, discoveredFromIds: result.discoveredFromIds)

                syncedCount += 1
            } catch {
                NSLog("⚠️ [BackgroundSyncService] Failed to sync task %@ for non-active SD %@: %@",
                      taskId, sdId, error.localizedDescription)
            }
        }

        NSLog("✅ [BackgroundSyncService] Synced %d/%d tasks for non-active SD %@", syncedCount, taskIds.count, sdId)
    }
} // swiftlint:enable type_body_length

import Foundation

/**
 * Projects Sync Manager
 *
 * Manages syncing of projects and tasks from CRDT to database cache.
 * This is a simplified sync manager focused on projects/tasks only.
 *
 * Sync strategy:
 * - Projects: Load entire ProjectsDoc and update database
 * - Tasks: Individual task sync on-demand or batch sync
 * - Track last synced sequence to avoid redundant work
 */

@MainActor
final class ProjectsSyncManager: ObservableObject {
    static let shared = ProjectsSyncManager()

    private let crdtManager = CRDTManager.shared
    private let dbManager = DatabaseManager.shared
    private let storageManager = StorageDirectoryManager.shared

    /// Last error from sync operation
    @Published private(set) var lastError: Error?

    private init() {}

    // MARK: - Project Sync

    /// Sync all projects from CRDT to database for a storage directory
    /// - Parameter sdId: The storage directory ID
    /// - Throws: CRDTError or database errors
    @discardableResult
    func syncProjects(sdId: String) async throws -> BackgroundSyncService.SingletonSyncResult {
        let logFile = URL(fileURLWithPath: "/tmp/projects-sync.log")
        func log(_ message: String) {
            let timestamped = "\(Date()): \(message)\n"
            if FileManager.default.fileExists(atPath: logFile.path) {
                if let handle = try? FileHandle(forWritingTo: logFile) {
                    handle.seekToEndOfFile()
                    if let data = timestamped.data(using: .utf8) {
                        handle.write(data)
                    }
                    handle.closeFile()
                }
            } else {
                try? timestamped.write(to: logFile, atomically: true, encoding: .utf8)
            }
            NSLog("[ProjectsSyncManager] \(message)")
        }

        log("🔄 Syncing projects for SD: \(sdId)")

        do {
            // 1. Load projects from CRDT
            log("Calling crdtManager.loadProjectsInfo...")
            let projectsInfo = try await crdtManager.loadProjectsInfo(sdId: sdId)
            log("📦 Loaded \(projectsInfo.projects.count) projects from CRDT")

            for proj in projectsInfo.projects {
                log("  - Project from CRDT: '\(proj.name)' (id: \(proj.id))")
            }

            // 2. Update database
            for projectInfo in projectsInfo.projects {
                if projectInfo.purged {
                    log("🗑 Discovered purged project '\(projectInfo.name)' (id: \(projectInfo.id)), cleaning up locally")
                    do {
                        let taskIds = try dbManager.getTaskIdsForProject(projectId: projectInfo.id)
                        if !taskIds.isEmpty {
                            log("  Permanently deleting \(taskIds.count) tasks for purged project")
                            for taskId in taskIds {
                                do {
                                    try await crdtManager.permanentlyDeleteTask(taskId: taskId, sdId: sdId)
                                } catch {
                                    log("  ⚠️ Failed to permanently delete task \(taskId): \(error)")
                                }
                            }
                        }
                        try dbManager.hardDeleteProject(id: projectInfo.id)
                        log("✅ Cleaned up purged project \(projectInfo.id)")
                    } catch {
                        log("❌ Error cleaning up purged project \(projectInfo.id): \(error)")
                    }
                    continue
                }

                let project = Project(from: projectInfo, sdId: sdId)
                log("Saving project '\(project.name)' (id: \(project.id)) to database...")
                do {
                    try dbManager.saveProject(project)
                    log("✅ Saved project: \(project.name)")
                } catch {
                    let errorMsg = "\(error)"
                    if errorMsg.contains("UNIQUE constraint failed") && errorMsg.contains("slug_prefix") {
                        // Duplicate slug_prefix in same SD (e.g., multiple "Test Blocking" projects
                        // from testing). Replace the existing project with this one so the DB has
                        // the latest project ID. Reassign any tasks from the old ID to the new one.
                        // This ensures that when task sync runs (using CRDT project IDs), the
                        // project referenced by tasks actually exists in the DB.
                        if let existingProject = try? dbManager.getProjectBySlugPrefix(
                            sdId: sdId, slugPrefix: project.slugPrefix
                        ) {
                            let oldId = existingProject.id
                            log("⚠️ Duplicate slug_prefix '\(project.slugPrefix)' — replacing project \(oldId) with \(project.id)")
                            do {
                                try dbManager.reassignTasks(fromProjectId: oldId, toProjectId: project.id)
                                try dbManager.hardDeleteProject(id: oldId)
                                try dbManager.saveProject(project)
                                log("✅ Replaced duplicate project: \(project.name)")
                            } catch {
                                log("❌ Error replacing duplicate project: \(error)")
                            }
                        } else {
                            log("⚠️ Duplicate slug_prefix '\(project.slugPrefix)' but couldn't find existing project")
                        }
                    } else {
                        log("❌ Error saving project '\(project.name)' (id: \(project.id)): \(error)")
                    }
                }
            }

            // Persist projects vector clock and document state
            let vectorClockJson = await crdtManager.getProjectsVectorClock(sdId: sdId)
            if let vectorClockJson = vectorClockJson {
                let documentStateBase64 = await crdtManager.getProjectsStateBase64(sdId: sdId) ?? ""
                let documentState = Data(base64Encoded: documentStateBase64) ?? Data()
                let record = ProjectsSyncStateRecord(
                    sdId: sdId,
                    vectorClock: vectorClockJson,
                    documentState: documentState,
                    updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
                )
                try dbManager.upsertProjectsSyncState(record)
                log("Persisted projects vector clock for SD \(sdId)")
            }

            log("✅ Projects sync complete")

            lastError = nil
            let vectorClock = BackgroundSyncService.parseVectorClock(vectorClockJson)

            // Clean up peer_pending_updates rows now covered by the delivered SD file
            let localInstanceId = InstanceID.shared.id
            for (instanceId, entry) in vectorClock {
                guard instanceId != localInstanceId else { continue }
                guard let seqAny = entry["sequence"], let seqInt = seqAny as? Int else { continue }
                do {
                    try dbManager.deletePeerPendingUpdates(
                        itemId: sdId,
                        itemType: "project",
                        senderInstanceId: instanceId,
                        senderSequence: Int64(seqInt)
                    )
                } catch {
                    log("⚠️ Failed to clean peer_pending_updates for project/\(sdId)/\(instanceId): \(error)")
                }
            }

            return BackgroundSyncService.SingletonSyncResult(synced: true, vectorClock: vectorClock)
        } catch {
            log("❌ Error syncing projects: \(error)")
            lastError = error
            throw error
        }
    }

    /// Sync all projects for the active storage directory
    /// Convenience method that uses the currently active SD
    @discardableResult
    func syncProjects() async throws -> BackgroundSyncService.SingletonSyncResult {
        guard let activeDir = storageManager.activeDirectory else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        return try await syncProjects(sdId: activeDir.id)
    }

    // MARK: - Task Sync

    /// Sync a single task's metadata from CRDT to database
    /// - Parameters:
    ///   - taskId: The task ID
    ///   - sdId: The storage directory ID
    /// - Throws: CRDTError or database errors
    func syncTask(taskId: String, sdId: String) async throws {
        NSLog("🔄 [ProjectsSyncManager] Syncing task: \(taskId)")

        do {
            let result = try await crdtManager.loadTaskInfo(taskId: taskId)
            var task = NCTask(from: result.taskInfo, sdId: sdId)

            // Always compute slug from DB project data + all sibling task IDs so N is correct.
            // This takes precedence over whatever extractTaskInfo returned (which may be "unknown-"
            // if openProjectsDocs wasn't populated yet).
            if let projectId = result.taskInfo.projectId,
               let project = try? dbManager.getProject(id: projectId) {
                var existingIds = (try? dbManager.getTasks(projectId: projectId))?.map { $0.id } ?? []
                if !existingIds.contains(taskId) { existingIds.append(taskId) }
                if let slug = await crdtManager.computeTaskSlug(taskId: taskId, projectSlugPrefix: project.slugPrefix, allProjectTaskIds: existingIds) {
                    task.slugShort = slug.short
                    task.slugFull = slug.full
                    NSLog("[ProjectsSyncManager] Computed slug: \(task.slugShort)")
                }
            }

            try dbManager.saveTask(task, contentText: result.contentText)
            NSLog("✅ [ProjectsSyncManager] Saved task: \(task.title)")

            lastError = nil
        } catch {
            NSLog("❌ [ProjectsSyncManager] Error syncing task \(taskId): \(error)")
            lastError = error
            throw error
        }
    }

    /// Sync multiple tasks in batch
    /// - Parameters:
    ///   - taskIds: Array of task IDs to sync
    ///   - sdId: The storage directory ID
    /// - Returns: Number of tasks successfully synced
    func syncTasks(taskIds: [String], sdId: String) async throws -> Int {
        NSLog("🔄 [ProjectsSyncManager] Batch syncing \(taskIds.count) tasks")

        var syncedCount = 0
        var errors: [Error] = []

        for taskId in taskIds {
            do {
                try await syncTask(taskId: taskId, sdId: sdId)
                syncedCount += 1
            } catch {
                errors.append(error)
                NSLog("⚠️ [ProjectsSyncManager] Failed to sync task \(taskId): \(error)")
            }
        }

        if !errors.isEmpty {
            NSLog("⚠️ [ProjectsSyncManager] \(errors.count) tasks failed to sync")
            // Store last error but don't throw - partial success is OK
            lastError = errors.first
        } else {
            lastError = nil
        }

        NSLog("✅ [ProjectsSyncManager] Batch sync complete: \(syncedCount)/\(taskIds.count) tasks synced")
        return syncedCount
    }

    // MARK: - Full Sync

    /// Perform a full sync of both projects and tasks
    /// This is called on app startup or when registering a new SD
    /// - Parameter sdId: The storage directory ID
    func fullSync(sdId: String) async throws {
        NSLog("🔄 [ProjectsSyncManager] Starting full sync for SD: \(sdId)")

        // First sync projects (which includes states, types, boards)
        try await syncProjects(sdId: sdId)

        // Note: Task sync happens on-demand when viewing tasks
        // We don't batch-sync all tasks upfront to avoid long startup times

        NSLog("✅ [ProjectsSyncManager] Full sync complete for SD: \(sdId)")
    }

    /// Perform a full sync for the active storage directory
    func fullSync() async throws {
        guard let activeDir = storageManager.activeDirectory else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        try await fullSync(sdId: activeDir.id)
    }

    // MARK: - Incremental Sync

    /// Check if projects need syncing and sync if necessary
    /// This can be called periodically or on app foreground
    func syncIfNeeded(sdId: String) async throws {
        NSLog("🔍 [ProjectsSyncManager] Checking if sync needed for SD: \(sdId)")

        // Resolve SD URL from the provided sdId — sync never depends on active SD
        guard let sdInfo = storageManager.getConcurrentDirectory(id: sdId),
              let sdURL = sdInfo.url else {
            NSLog("⚠️ [ProjectsSyncManager] syncIfNeeded: cannot resolve URL for SD \(sdId)")
            return
        }

        let projectsDir = await crdtManager.getProjectsDirectory(sdURL: sdURL)
        let projectsExist = FileManager.default.fileExists(atPath: projectsDir.path)

        if projectsExist {
            let dbProjects = try dbManager.getProjects(sdId: sdId)
            if dbProjects.isEmpty {
                NSLog("📊 [ProjectsSyncManager] Projects found in CRDT but not in DB, syncing...")
                try await syncProjects(sdId: sdId)
            } else {
                NSLog("✅ [ProjectsSyncManager] Projects already synced")
            }
        } else {
            NSLog("ℹ️ [ProjectsSyncManager] No projects directory found")
        }
    }
}

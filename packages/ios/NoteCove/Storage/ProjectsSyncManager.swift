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
    func syncProjects(sdId: String) async throws {
        NSLog("🔄 [ProjectsSyncManager] Syncing projects for SD: \(sdId)")

        do {
            // 1. Get current sync state from DB
            let lastSequence = try dbManager.getProjectsSyncState(sdId: sdId)
            NSLog("📊 [ProjectsSyncManager] Last synced sequence: \(lastSequence)")

            // 2. Load projects from CRDT
            let projectsInfo = try crdtManager.loadProjectsInfo(sdId: sdId)
            NSLog("📦 [ProjectsSyncManager] Loaded \(projectsInfo.projects.count) projects from CRDT")

            // 3. Update database
            for projectInfo in projectsInfo.projects {
                let project = Project(from: projectInfo, sdId: sdId)
                try dbManager.saveProject(project)
                NSLog("✅ [ProjectsSyncManager] Saved project: \(project.name)")
            }

            // 4. Update sync state
            let newSequence = lastSequence + 1
            try dbManager.updateProjectsSyncState(sdId: sdId, sequence: newSequence)
            NSLog("✅ [ProjectsSyncManager] Projects sync complete, sequence: \(newSequence)")

            lastError = nil
        } catch {
            NSLog("❌ [ProjectsSyncManager] Error syncing projects: \(error)")
            lastError = error
            throw error
        }
    }

    /// Sync all projects for the active storage directory
    /// Convenience method that uses the currently active SD
    func syncProjects() async throws {
        guard let activeDir = storageManager.activeDirectory else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        try await syncProjects(sdId: activeDir.id)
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
            let taskInfo = try crdtManager.loadTaskInfo(taskId: taskId)
            let task = Task(from: taskInfo, sdId: sdId)
            try dbManager.saveTask(task)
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

        // For Phase 7 (read-only), we do a simple check:
        // If projects directory exists but database is empty, sync
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            return
        }

        let projectsDir = crdtManager.getProjectsDirectory(sdURL: sdURL)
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

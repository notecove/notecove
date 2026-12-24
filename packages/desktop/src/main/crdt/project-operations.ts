/**
 * Project Operations
 *
 * Manages project CRDT documents for storage directories.
 * Extracted from CRDTManagerImpl for modularity.
 */

import * as Y from 'yjs';
import { ProjectsDoc, type UpdateOrigin } from '@shared/crdt';
import { getShardedPath } from '@notecove/shared';
import type { AppendLogManager, ActivityLogger } from '@shared/storage';
import type { DeletionLogger } from '@notecove/shared';
import type { SqliteDatabase } from '../database/database';
import type { ProjectRepository } from '../database/project-repository';
import type { PeerPendingUpdatesRepository } from '../database/peer-pending-updates-repository';

export class ProjectsManager {
  private projectsDocs = new Map<string, ProjectsDoc>();
  private getDeletionLogger?: (sdId: string) => DeletionLogger | undefined;
  private peerPendingUpdatesRepo?: PeerPendingUpdatesRepository;
  // Tracks the in-flight fire-and-forget disk write triggered by the doc's
  // 'update' listener, per SD, so callers can await it via flushPendingWrite().
  private pendingWrites = new Map<string, Promise<void>>();

  constructor(
    private storageManager: AppendLogManager,
    private database: SqliteDatabase | undefined,
    private getActivityLogger: (sdId: string) => ActivityLogger | undefined,
    private onIntegrityViolation?: (sdId: string, details: string) => void
  ) {}

  /**
   * Set the deletion logger callback for cross-instance purge discovery.
   * When syncProjectsToDb encounters a purged project, it needs to record
   * tombstones for its tasks before deleting them.
   */
  setDeletionLoggerCallback(callback: (sdId: string) => DeletionLogger | undefined): void {
    this.getDeletionLogger = callback;
  }

  setPeerPendingUpdatesRepository(repo: PeerPendingUpdatesRepository): void {
    this.peerPendingUpdatesRepo = repo;
  }

  /**
   * Load projects doc for an SD (async - waits for data to load from disk)
   * @see plans/task-tracking-system/PLAN-PHASE-4-BIS.md
   */
  async loadProjectsDoc(sdId: string): Promise<ProjectsDoc> {
    const existing = this.projectsDocs.get(sdId);
    if (existing) {
      return existing;
    }

    // Create new ProjectsDoc
    const projectsDoc = new ProjectsDoc(sdId);

    // Set up update listener to write changes to disk. This is fire-and-forget
    // from Yjs's perspective, but we capture the promise so callers that need the
    // write to actually land on disk before resolving (e.g. IPC handlers) can
    // await it via flushPendingWrite().
    projectsDoc.doc.on('update', (update: Uint8Array, origin: UpdateOrigin) => {
      const writeComplete = this.handleProjectsUpdate(sdId, update, origin).catch(
        (error: Error) => {
          console.error(`Failed to handle projects update for ${sdId}:`, error);
        }
      );
      this.pendingWrites.set(sdId, writeComplete);
    });

    this.projectsDocs.set(sdId, projectsDoc);

    // Load updates from disk and wait for completion before returning
    await this.loadProjectsDocUpdates(sdId, projectsDoc);

    // Run migration for existing SQLite-only projects (Phase 4-bis)
    await this.migrateProjectsToCRDT(sdId, projectsDoc);

    return projectsDoc;
  }

  /**
   * Load projects doc updates from disk
   */
  private async loadProjectsDocUpdates(sdId: string, projectsDoc: ProjectsDoc): Promise<void> {
    try {
      // Load from storage (handles snapshots, logs, DB cache automatically)
      const loadResult = await this.storageManager.loadProjects(sdId);

      // Apply loaded state with 'load' origin to prevent triggering persistence
      Y.applyUpdate(projectsDoc.doc, Y.encodeStateAsUpdate(loadResult.doc), 'load');
      loadResult.doc.destroy();

      // Establish invariant baseline after initial load
      projectsDoc.captureInvariantSnapshot();

      // Sync to SQLite cache
      await this.syncProjectsToDb(sdId);
    } catch (error) {
      console.error(`Failed to load projects doc updates for ${sdId}:`, error);
      // On error, just log it - the doc will be empty
    }
  }

  /**
   * Reload projects from disk (for cross-instance sync)
   * Re-reads all updates from disk and applies them to the in-memory document
   */
  async reloadProjects(sdId: string): Promise<void> {
    console.log(`[ProjectsManager] reloadProjects called for SD ${sdId}`);

    const projectsDoc = this.projectsDocs.get(sdId);
    if (!projectsDoc) {
      // Doc not in memory — load it from scratch (reads all CRDT logs and syncs to DB).
      // This happens when the activity-sync fires before the initial project load has run
      // (e.g. startup race). Silently returning here would leave project_states empty,
      // causing task-state validation failures that can never self-heal.
      console.log(
        `[ProjectsManager] Projects doc for SD ${sdId} not in memory — loading from disk`
      );
      await this.loadProjectsDoc(sdId);
      return;
    }

    try {
      // Capture snapshot BEFORE applying reload update
      projectsDoc.captureInvariantSnapshot();

      // Load full state from storage
      const loadResult = await this.storageManager.loadProjects(sdId);

      // Replace the entire Y.Doc atomically
      const encodedState = Y.encodeStateAsUpdate(loadResult.doc);
      Y.applyUpdate(projectsDoc.doc, encodedState, 'reload');
      const { vectorClock } = loadResult;
      loadResult.doc.destroy();

      // Check invariants AFTER applying reload
      const violations = projectsDoc.checkInvariantViolations();
      if (violations.length > 0) {
        for (const violation of violations) {
          console.error(
            `[CRDT-INTEGRITY] ProjectsManager (SD: ${sdId}): ${violation.type} — ${violation.details}`
          );
        }
        const summary = violations.map((v) => `${v.type}: ${v.details}`).join('; ');
        this.onIntegrityViolation?.(sdId, summary);
      }

      console.log(`[ProjectsManager] Reloaded projects for SD ${sdId}`);

      // Sync to SQLite cache
      await this.syncProjectsToDb(sdId);

      // Clean up peer_pending_updates rows now covered by the delivered SD file
      if (this.peerPendingUpdatesRepo) {
        const myInstanceId = this.storageManager.getInstanceId();
        for (const [instanceId, entry] of Object.entries(vectorClock)) {
          if (instanceId !== myInstanceId) {
            await this.peerPendingUpdatesRepo
              .deleteUpToSequence(sdId, 'project', instanceId, entry.sequence)
              .catch((err: Error) => {
                console.warn(
                  `[ProjectsManager] Failed to clean peer_pending_updates for ${sdId}/${instanceId}:`,
                  String(err)
                );
              });
          }
        }
      }
    } catch (error) {
      console.error(`[ProjectsManager] Failed to reload projects for SD ${sdId}:`, error);
      throw error;
    }
  }

  /**
   * Handle projects doc update by writing to disk and syncing to DB
   */
  private async handleProjectsUpdate(
    sdId: string,
    update: Uint8Array,
    origin: UpdateOrigin
  ): Promise<void> {
    // Don't persist updates that originated from loading, reloading, or peer MPC transport
    // (would create duplicate files; 'reload' full-state snapshots are especially
    // dangerous as they can overwrite projects from other instances)
    if (origin === 'load' || origin === 'reload' || origin === 'peer') {
      return;
    }

    // Write-ahead validation: refuse to persist if entry count has dropped
    const projectsDoc = this.projectsDocs.get(sdId);
    if (projectsDoc?.hasEntryCountViolation()) {
      const details =
        `Projects entry count ${projectsDoc.getEntryCount()} is below high-water mark ` +
        `${projectsDoc.getEntryCountHighWaterMark()}. Refusing to persist to prevent data loss.`;
      console.error(`[CRDT-INTEGRITY] ProjectsManager (SD: ${sdId}): ${details}`);
      this.onIntegrityViolation?.(sdId, details);
      return;
    }

    // Extended invariant checks: ID presence and modified timestamp regression
    if (projectsDoc) {
      const violations = projectsDoc.checkInvariantViolations();
      if (violations.length > 0) {
        for (const violation of violations) {
          console.error(
            `[CRDT-INTEGRITY] ProjectsManager (SD: ${sdId}): ${violation.type} — ${violation.details}`
          );
        }
        const summary = violations.map((v) => `${v.type}: ${v.details}`).join('; ');
        this.onIntegrityViolation?.(sdId, summary);
        return;
      }
    }

    // Write update to disk
    const sequence = await this.storageManager.writeProjectsUpdate(sdId, update);

    // Record activity for cross-instance sync (Phase 4: activity log format)
    // Projects use '0' as itemId since there's only one projects doc per SD
    const activityLogger = this.getActivityLogger(sdId);
    if (activityLogger) {
      try {
        console.log(
          `[ProjectsManager] Recording activity for projects in SD ${sdId} (sequence: ${sequence})`
        );
        await activityLogger.recordActivity('project', '0', sequence);
      } catch (error) {
        // Don't let activity logging errors break the update
        console.error(
          `[ProjectsManager] Failed to record activity for projects in SD ${sdId}:`,
          error
        );
      }
    }

    // Sync to SQLite cache
    await this.syncProjectsToDb(sdId);
  }

  /**
   * Sync projects CRDT to SQLite cache
   * Extracts all projects from the CRDT and updates the database
   */
  private async syncProjectsToDb(sdId: string): Promise<void> {
    const projectsDoc = this.projectsDocs.get(sdId);
    if (!projectsDoc || !this.database) {
      return;
    }

    const projects = projectsDoc.extractAllProjects();
    const projectRepo = this.database.getProjectRepository();
    const boardRepo = this.database.getBoardRepository();

    for (const project of projects) {
      // Purged projects should not exist in SQLite — permanently delete tasks and hard-delete project
      if (project.purged) {
        await this.handlePurgedProjectDiscovery(sdId, project.id, projectRepo);
        continue;
      }

      // Upsert project directly via SQL (bypass validation since CRDT is source of truth).
      // Use `sdId` (the current local SD ID) rather than `project.sdId` (the original SD ID
      // from the CRDT) because in a new-profile-pointing-at-existing-SD scenario, the original
      // SD ID doesn't exist in storage_dirs, which would cause a FK violation that gets
      // silently swallowed and leaves the project out of the DB entirely.
      // sd_id is also re-homed on conflict: a converted (encrypted/decrypted) copy of an SD keeps
      // its project IDs, and the old SD's row would otherwise be deleted along with the old SD.
      const db = this.database.getAdapter();
      try {
        await db.exec(
          `INSERT INTO projects (id, sd_id, name, slug_prefix, description, default_folder_id, deleted, purged, created, modified, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             sd_id = excluded.sd_id,
             name = excluded.name,
             slug_prefix = excluded.slug_prefix,
             description = excluded.description,
             default_folder_id = excluded.default_folder_id,
             deleted = excluded.deleted,
             purged = excluded.purged,
             modified = excluded.modified,
             sort_order = excluded.sort_order`,
          [
            project.id,
            sdId,
            project.name,
            project.slugPrefix,
            project.description ?? null,
            project.defaultFolderId ?? null,
            project.deleted ? 1 : 0,
            project.purged ? 1 : 0,
            project.created,
            project.modified,
            project.order,
          ]
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('UNIQUE') && msg.includes('slug_prefix')) {
          // A different project in SQLite already holds this slug. Log prominently —
          // this is a data-integrity issue (CRDT and SQLite are out of sync for this SD).
          console.error(
            `[ProjectsManager] CRDT/SQLite slug conflict for project ${project.id}` +
              ` (${project.sdId}/${project.slugPrefix}): another row has this slug.` +
              ` Skipping this project in cache sync. Investigate DB state.`
          );
          continue;
        }
        throw err;
      }

      // Sync states, types, boards, and field visibility from CRDT
      const states = projectsDoc.extractStates(project.id);
      const types = projectsDoc.extractTypes(project.id);
      const boards = projectsDoc.extractBoards(project.id);
      const fieldVisibility = projectsDoc.extractFieldVisibility(project.id);

      await projectRepo.syncStatesFromCrdt(project.id, states);
      await projectRepo.syncTypesFromCrdt(project.id, types);
      await boardRepo.syncBoardsFromCrdt(project.id, boards);
      await db.exec('UPDATE projects SET field_visibility = ? WHERE id = ?', [
        JSON.stringify(fieldVisibility),
        project.id,
      ]);
    }
  }

  /**
   * Handle discovery of a purged project during CRDT-to-DB sync.
   * Permanently deletes all local tasks (tombstone + file + DB) and hard-deletes the project.
   * This is the cross-instance discovery path — another instance purged the project,
   * and we see the purged flag when syncing the ProjectsDoc CRDT.
   */
  private async handlePurgedProjectDiscovery(
    sdId: string,
    projectId: string,
    projectRepo: ProjectRepository
  ): Promise<void> {
    console.log(
      `[ProjectsManager] Discovered purged project ${projectId} in SD ${sdId}, cleaning up locally`
    );

    try {
      // Get all task IDs for this project from the local DB
      const taskIds = await projectRepo.getTaskIdsForProject(projectId);

      if (taskIds.length > 0) {
        console.log(
          `[ProjectsManager] Permanently deleting ${taskIds.length} tasks for purged project ${projectId}`
        );

        const deletionLogger = this.getDeletionLogger?.(sdId);

        for (const taskId of taskIds) {
          try {
            // Record tombstone in deletion log (empty vector clock — originating instance
            // already wrote proper tombstones, this is a belt-and-suspenders measure)
            if (deletionLogger) {
              await deletionLogger.recordDeletionWithVectorClock('task', taskId, Date.now(), {});
            }

            // Delete CRDT files from disk
            const sd = await this.database!.getStorageDir(sdId);
            if (sd) {
              const path = await import('path');
              const fs = await import('fs/promises');
              const shardedRelativePath = getShardedPath('tasks', taskId);
              const taskDir = path.join(sd.path, shardedRelativePath.slice(0, -1));
              try {
                await fs.rm(taskDir, { recursive: true, force: true });
              } catch {
                // File may already be deleted — that's fine
              }
            }

            // Hard-delete from database
            const taskRepo = this.database!.getTaskRepository();
            await taskRepo.hardDeleteTask(taskId);
          } catch (err) {
            console.error(
              `[ProjectsManager] Failed to permanently delete task ${taskId} during purge discovery:`,
              err
            );
            // Continue with other tasks
          }
        }

        console.log(
          `[ProjectsManager] Permanently deleted ${taskIds.length} tasks for purged project ${projectId}`
        );
      }

      // Hard-delete the project from SQLite
      await projectRepo.hardDeleteProject(projectId);
      console.log(`[ProjectsManager] Hard-deleted purged project ${projectId} from local database`);
    } catch (error) {
      console.error(
        `[ProjectsManager] Failed to handle purged project discovery for ${projectId}:`,
        error
      );
    }
  }

  /**
   * Get loaded projects doc
   */
  getProjectsDoc(sdId: string): ProjectsDoc | undefined {
    return this.projectsDocs.get(sdId);
  }

  /**
   * Force sync of projects CRDT to SQLite cache
   * Use this when you need to ensure cache is up-to-date before reading.
   * Also flushes the pending disk write first, so callers that await this
   * after a mutation are guaranteed the CRDT log write has landed too.
   */
  async syncProjectsToCache(sdId: string): Promise<void> {
    await this.flushPendingWrite(sdId);
    return this.syncProjectsToDb(sdId);
  }

  /**
   * Wait for the most recently triggered disk write for this SD to finish.
   * The doc's 'update' listener persists fire-and-forget; callers that mutate
   * projects and need the write to survive a crash/restart before resolving
   * (e.g. IPC handlers) must await this afterward.
   */
  async flushPendingWrite(sdId: string): Promise<void> {
    await this.pendingWrites.get(sdId);
  }

  /** Flush the incremental update produced since stateVectorBefore to disk. */
  async persistProjectsToDisk(sdId: string, stateVectorBefore: Uint8Array): Promise<void> {
    const projectsDoc = this.projectsDocs.get(sdId);
    if (!projectsDoc) return;
    const update = Y.encodeStateAsUpdate(projectsDoc.doc, stateVectorBefore);
    await this.storageManager.writeProjectsUpdate(sdId, update);
  }

  /**
   * Migrate existing SQLite-only projects to CRDT system (Phase 4-bis).
   * This runs automatically when a ProjectsDoc is first loaded.
   *
   * Migration logic:
   * - If ProjectsDoc is empty AND SQLite has projects -> migrate them
   * - Otherwise, assume migration already done or no projects exist
   */
  private async migrateProjectsToCRDT(sdId: string, projectsDoc: ProjectsDoc): Promise<void> {
    if (!this.database) {
      return;
    }

    try {
      // Check if CRDT already has projects
      const existingProjects = projectsDoc.extractAllProjects();
      if (existingProjects.length > 0) {
        // CRDT already has projects, no migration needed
        return;
      }

      // Check if SQLite has projects for this SD
      const sqliteProjects = await this.database.getProjectRepository().listProjects(sdId, false);
      if (sqliteProjects.length === 0) {
        // No projects to migrate
        return;
      }

      console.log(
        `[ProjectsManager] Migrating ${sqliteProjects.length} projects to CRDT for SD ${sdId}`
      );

      // Migrate each project to CRDT
      for (const project of sqliteProjects) {
        try {
          // Get project configuration from SQLite
          const states = await this.database.getProjectRepository().getStates(project.id);
          const types = await this.database.getProjectRepository().getTypes(project.id);
          const boards = await this.database.getBoardRepository().getBoards(project.id);

          // Create project in CRDT with all its data (preserving IDs and timestamps)
          projectsDoc.createProjectFromData({
            id: project.id,
            name: project.name,
            slugPrefix: project.slugPrefix,
            sdId: project.sdId,
            description: project.description,
            defaultFolderId: project.defaultFolderId,
            created: project.created,
            modified: project.modified,
            deleted: project.deleted,
            purged: project.purged,
            order: project.order,
            states,
            types,
            boards,
          });

          console.log(`[ProjectsManager] Migrated project: ${project.name} (${project.id})`);
        } catch (error) {
          console.error(`[ProjectsManager] Failed to migrate project ${project.id}:`, error);
          // Continue with other projects even if one fails
        }
      }

      // CRDT update listener will automatically:
      // - Write the updates to disk
      // - Sync back to SQLite cache
      // No manual sync needed here

      console.log(
        `[ProjectsManager] Migration complete for SD ${sdId}: ${sqliteProjects.length} projects migrated`
      );
    } catch (error) {
      console.error(`[ProjectsManager] Failed to migrate projects for SD ${sdId}:`, error);
      // Don't throw - migration failure shouldn't block app startup
    }
  }

  /**
   * Remove a specific SD's projects doc from the in-memory cache.
   * Called when an SD is deleted to prevent in-flight loads from writing back.
   */
  removeProjectsDoc(sdId: string): void {
    const projectsDoc = this.projectsDocs.get(sdId);
    if (projectsDoc) {
      projectsDoc.destroy();
      this.projectsDocs.delete(sdId);
      this.pendingWrites.delete(sdId);
      console.log(`[ProjectsManager] Removed projects doc for SD: ${sdId}`);
    }
  }

  /**
   * Destroy all projects docs and clean up resources
   */
  destroy(): void {
    for (const projectsDoc of this.projectsDocs.values()) {
      projectsDoc.destroy();
    }
    this.projectsDocs.clear();
    this.pendingWrites.clear();
  }
}

import Foundation
import GRDB

// MARK: - Task Operations

extension DatabaseManager { // swiftlint:disable:this type_body_length
    /// Fetch all tasks (for polling group full repoll)
    nonisolated func getAllTasks() throws -> [TaskRecord] {
        try poolForCRUD.read { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0
                ORDER BY t.modified DESC
            """)
        }
    }

    /// Fetch tasks for a project
    nonisolated func getTasks(projectId: String) throws -> [TaskRecord] {
        try poolForCRUD.read { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE t.project_id = ?
                AND n.deleted = 0
                ORDER BY t.modified DESC
            """, arguments: [projectId])
        }
    }

    /// Fetch tasks by state
    nonisolated func getTasks(projectId: String, stateId: String) throws -> [TaskRecord] {
        try poolForCRUD.read { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE t.project_id = ? AND t.state_id = ?
                AND n.deleted = 0
                ORDER BY t.modified DESC
            """, arguments: [projectId, stateId])
        }
    }

    /// Fetch a single task by ID
    nonisolated func getTask(id: String) throws -> TaskRecord? {
        try poolForCRUD.read { db in
            try TaskRecord.fetchOne(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE t.note_id = ?
            """, arguments: [id])
        }
    }

    /// Save or update a task
    nonisolated func saveTask(_ task: NCTask, contentText: String = "") throws {
        let created = Int64(task.createdAt.timeIntervalSince1970 * 1000)
        let modified = Int64(task.modifiedAt.timeIntervalSince1970 * 1000)
        NSLog("💾 [DatabaseManager] saveTask: id=%@, projectId=%@, sdId=%@, deleted=%@, title=%@",
              task.id, task.projectId, task.sdId, task.deleted ? "true" : "false", task.title)
        let preview = String(contentText.prefix(200))
        try poolForCRUD.write { db in
            // First ensure the note exists
            let noteExists = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM notes WHERE id = ?", arguments: [task.id]) ?? 0
            if noteExists == 0 {
                // Insert note record with content
                try db.execute(sql: """
                    INSERT INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
                """, arguments: [
                    task.id,
                    task.sdId,
                    task.title,
                    task.folderId,
                    created,
                    modified,
                    task.deleted ? 1 : 0,
                    preview,
                    contentText
                ])
            } else {
                // saveTask is only called from sync paths where all CRDT log files have already
                // been merged. The result is the authoritative CRDT state — no timestamp guard.
                // Wall-clock timestamps are not comparable across devices; ordering must use
                // vector clocks, which the CRDT merge layer has already applied.
                try db.execute(sql: """
                    UPDATE notes
                    SET title = ?, folder_id = ?, modified = ?, deleted = ?,
                        content_text = ?, content_preview = ?
                    WHERE id = ?
                """, arguments: [
                    task.title,
                    task.folderId,
                    modified,
                    task.deleted ? 1 : 0,
                    contentText,
                    preview,
                    task.id
                ])
            }

            // Sync note tags from content
            if !contentText.isEmpty {
                let tagNames = TagExtractor.extractTags(from: task.title + " " + contentText)
                try syncNoteTags(db: db, noteId: task.id, tagNames: tagNames)
            }

            // Upsert task record — only update task-metadata fields if the incoming modified
            // timestamp is at least as new as what's already in the DB. This prevents a stale
            // CRDT load (e.g. from applyAllPeerPendingUpdates with incomplete pending updates)
            // from overwriting fresher data written by the catalog exchange or performTaskUpdate.

            // Compute type_ids_json: only store for multi-type tasks; nil for single-type (uses type_id)
            let typeIdsJson: String? = task.typeIds.count > 1
                ? (try? String(data: JSONEncoder().encode(task.typeIds), encoding: .utf8)) ?? nil
                : nil

            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, type_id, type_ids_json, priority, parent_task_id,
                                   assignee_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count, total_blocker_count,
                                   discovered_from_count)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(note_id) DO UPDATE SET
                    project_id         = CASE WHEN excluded.modified >= tasks.modified THEN excluded.project_id         ELSE tasks.project_id         END,
                    state_id           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.state_id           ELSE tasks.state_id           END,
                    type_id            = CASE WHEN excluded.modified >= tasks.modified THEN excluded.type_id            ELSE tasks.type_id            END,
                    type_ids_json      = CASE WHEN excluded.modified >= tasks.modified THEN excluded.type_ids_json      ELSE tasks.type_ids_json      END,
                    priority           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.priority           ELSE tasks.priority           END,
                    parent_task_id     = CASE WHEN excluded.modified >= tasks.modified THEN excluded.parent_task_id     ELSE tasks.parent_task_id     END,
                    assignee_id        = CASE WHEN excluded.modified >= tasks.modified THEN excluded.assignee_id        ELSE tasks.assignee_id        END,
                    modified           = CASE WHEN excluded.modified >= tasks.modified THEN excluded.modified           ELSE tasks.modified           END,
                    slug_short = excluded.slug_short,
                    slug_full = excluded.slug_full,
                    child_count = excluded.child_count,
                    blocker_count = excluded.blocker_count,
                    total_blocker_count = excluded.total_blocker_count,
                    discovered_from_count = excluded.discovered_from_count
            """, arguments: [
                task.id,
                task.projectId,
                task.stateId,
                task.typeId,
                typeIdsJson,
                task.priority?.rawValue,
                task.parentTaskId,
                task.assigneeId,
                created,
                modified,
                task.slugShort,
                task.slugFull,
                task.childCount,
                task.blockerCount,
                task.totalBlockerCount,
                task.discoveredFromCount
            ])
        }
    }

    /// Update a task's state in the database cache
    /// Called after CRDT update to keep UI in sync
    nonisolated func updateTaskState(id: String, stateId: String) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET state_id = ?, modified = ?
                WHERE note_id = ?
            """, arguments: [stateId, now, id])

            // Also update the modified timestamp on the note
            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [now, id])

            // Recompute uncompleted blocker_count for all tasks blocked by this task.
            // When a task transitions to a terminal state it no longer blocks others.
            // total_blocker_count is unaffected by terminal state, but recompute for consistency.
            try db.execute(sql: """
                UPDATE tasks
                SET blocker_count = (
                    SELECT COUNT(*) FROM task_relationships tr
                    JOIN tasks bt ON tr.related_task_id = bt.note_id
                    JOIN project_states ps ON bt.state_id = ps.id AND bt.project_id = ps.project_id
                    WHERE tr.task_id = tasks.note_id
                      AND tr.relationship_type = 'blocks'
                      AND ps.is_terminal = 0
                ),
                total_blocker_count = (
                    SELECT COUNT(*) FROM task_relationships tr
                    WHERE tr.task_id = tasks.note_id
                      AND tr.relationship_type = 'blocks'
                )
                WHERE note_id IN (
                    SELECT task_id FROM task_relationships
                    WHERE related_task_id = ? AND relationship_type = 'blocks'
                )
            """, arguments: [id])
        }
    }

    /// Update a task's priority in the database cache
    nonisolated func updateTaskPriority(id: String, priority: Int?) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET priority = ?, modified = ?
                WHERE note_id = ?
            """, arguments: [priority, now, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [now, id])
        }
    }

    /// Update a task's type in the database cache
    nonisolated func updateTaskType(id: String, typeId: String?) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET type_id = ?, modified = ?
                WHERE note_id = ?
            """, arguments: [typeId, now, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [now, id])
        }
    }

    /// Update a task's types in the database cache (multi-type support)
    nonisolated func updateTaskTypes(id: String, typeIds: [String]) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let primaryTypeId = typeIds.first
        let typeIdsJson: String? = typeIds.count > 1
            ? (try? String(data: JSONEncoder().encode(typeIds), encoding: .utf8)) ?? nil
            : nil
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET type_id = ?, type_ids_json = ?, modified = ?
                WHERE note_id = ?
            """, arguments: [primaryTypeId, typeIdsJson, now, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [now, id])
        }
    }

    /// Update a task's title in the database cache
    nonisolated func updateTaskTitle(id: String, title: String) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE notes
                SET title = ?, modified = ?
                WHERE id = ?
            """, arguments: [title, now, id])

            try db.execute(sql: """
                UPDATE tasks
                SET modified = ?
                WHERE note_id = ?
            """, arguments: [now, id])
        }
    }

    /// Update a task's parent in the database cache
    nonisolated func updateTaskParent(id: String, parentTaskId: String?) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET parent_task_id = ?, modified = ?
                WHERE note_id = ?
            """, arguments: [parentTaskId, now, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [now, id])
        }
    }

    /// Move a task to a different project, updating all project-related fields
    nonisolated func moveTaskToProject(id: String, projectId: String, stateId: String, typeId: String?, folderId: String?) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET project_id = ?, state_id = ?, type_id = ?, parent_task_id = NULL, modified = ?
                WHERE note_id = ?
            """, arguments: [projectId, stateId, typeId, now, id])

            try db.execute(sql: """
                UPDATE notes
                SET folder_id = ?, modified = ?
                WHERE id = ?
            """, arguments: [folderId, now, id])
        }
    }

    /// Delete a task (soft delete the underlying note)
    nonisolated func deleteTask(id: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE notes
                SET deleted = 1, modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Permanently delete a task from the database (hard delete)
    /// Removes from both tasks table and notes table, plus cleans up sync state
    nonisolated func hardDeleteTask(id: String) throws {
        try poolForCRUD.write { db in
            // Delete from tasks table first (foreign key constraint)
            try db.execute(sql: "DELETE FROM tasks WHERE note_id = ?", arguments: [id])
            // Delete from notes table
            try db.execute(sql: "DELETE FROM notes WHERE id = ?", arguments: [id])
            // Clean up note sync state
            try db.execute(sql: "DELETE FROM note_sync_state WHERE note_id = ?", arguments: [id])
        }
    }

    /// Permanently delete a note from the database (hard delete)
    /// Alias for deleteNote, kept for consistency with hardDeleteTask naming
    nonisolated func hardDeleteNote(id: String) throws {
        try poolForCRUD.write { db in
            // Delete from notes table (cascades to tasks via foreign key)
            try db.execute(sql: "DELETE FROM notes WHERE id = ?", arguments: [id])
            // Clean up note sync state
            try db.execute(sql: "DELETE FROM note_sync_state WHERE note_id = ?", arguments: [id])
        }
    }
}

// MARK: - Task Observation

extension DatabaseManager {
    /// Observe tasks for a project
    nonisolated func observeTasks(projectId: String) -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE t.project_id = ?
                AND n.deleted = 0
                ORDER BY t.modified DESC
            """, arguments: [projectId])
        }
    }

    /// Observe tasks by state
    nonisolated func observeTasksByState(projectId: String, stateId: String) -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE t.project_id = ? AND t.state_id = ?
                AND n.deleted = 0
                ORDER BY t.modified DESC
            """, arguments: [projectId, stateId])
        }
    }

    /// Observe deleted tasks (Recently Deleted folder)
    nonisolated func observeDeletedTasks() -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 1
                ORDER BY t.modified DESC
            """)
        }
    }
}

// MARK: - Task Relationships

extension DatabaseManager {
    /// Get child tasks (tasks that have this task as parent)
    nonisolated func getChildTasks(parentId: String) throws -> [TaskRecord] {
        try poolForCRUD.read { db in
            return try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE t.parent_task_id = ? AND n.deleted = 0
                ORDER BY t.created ASC
            """, arguments: [parentId])
        }
    }

    /// Get blocker task IDs from task_relationships table
    nonisolated func getBlockerTaskIds(taskId: String) throws -> [String] {
        try poolForCRUD.read { db in
            try String.fetchAll(db, sql: """
                SELECT related_task_id FROM task_relationships
                WHERE task_id = ? AND relationship_type = 'blocks'
            """, arguments: [taskId])
        }
    }

    /// Get discovered-from task IDs from task_relationships table
    nonisolated func getDiscoveredFromTaskIds(taskId: String) throws -> [String] {
        try poolForCRUD.read { db in
            try String.fetchAll(db, sql: """
                SELECT related_task_id FROM task_relationships
                WHERE task_id = ? AND relationship_type = 'discovered_from'
            """, arguments: [taskId])
        }
    }

    /// Get both blocker and discovered-from task IDs
    nonisolated func getTaskRelationships(taskId: String) throws -> (blockerIds: [String], discoveredFromIds: [String]) {
        let blockers = try getBlockerTaskIds(taskId: taskId)
        let discoveredFrom = try getDiscoveredFromTaskIds(taskId: taskId)
        return (blockerIds: blockers, discoveredFromIds: discoveredFrom)
    }

    /// Sync task relationships from CRDT — clear and reinsert
    nonisolated func syncTaskRelationships(taskId: String, blockerIds: [String], discoveredFromIds: [String]) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try poolForCRUD.write { db in
            try db.execute(sql: "DELETE FROM task_relationships WHERE task_id = ?", arguments: [taskId])
            for blockerId in blockerIds {
                try db.execute(sql: """
                    INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
                    VALUES (?, ?, 'blocks', ?)
                """, arguments: [taskId, blockerId, now])
            }
            for discoveredId in discoveredFromIds {
                try db.execute(sql: """
                    INSERT OR IGNORE INTO task_relationships (task_id, related_task_id, relationship_type, created)
                    VALUES (?, ?, 'discovered_from', ?)
                """, arguments: [taskId, discoveredId, now])
            }

            // Recompute blocker_count (uncompleted only) and total_blocker_count for this task
            // now that relationships are up-to-date. The CRDT-supplied blockerCount is a raw
            // total; we recompute both counts from the DB for accuracy.
            try db.execute(sql: """
                UPDATE tasks
                SET blocker_count = (
                    SELECT COUNT(*) FROM task_relationships tr
                    JOIN tasks bt ON tr.related_task_id = bt.note_id
                    JOIN project_states ps ON bt.state_id = ps.id AND bt.project_id = ps.project_id
                    WHERE tr.task_id = ?
                      AND tr.relationship_type = 'blocks'
                      AND ps.is_terminal = 0
                ),
                total_blocker_count = (
                    SELECT COUNT(*) FROM task_relationships tr
                    WHERE tr.task_id = ?
                      AND tr.relationship_type = 'blocks'
                )
                WHERE note_id = ?
            """, arguments: [taskId, taskId, taskId])
        }
    }
}

// MARK: - Tasks by Folder/SD (for folder view interleaving)

extension DatabaseManager {
    /// Fetch non-deleted tasks in a specific folder (synchronous)
    nonisolated func getTasksByFolder(folderId: String) throws -> [TaskRecord] {
        try poolForCRUD.read { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0 AND n.folder_id = ?
                ORDER BY n.modified DESC
            """, arguments: [folderId])
        }
    }

    /// Fetch non-deleted tasks in a storage directory (synchronous)
    nonisolated func getTasksBySd(sdId: String) throws -> [TaskRecord] {
        try poolForCRUD.read { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0 AND n.sd_id = ?
                ORDER BY n.modified DESC
            """, arguments: [sdId])
        }
    }

    /// Observe non-deleted tasks in a specific folder
    nonisolated func observeTasksByFolder(folderId: String) -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0 AND n.folder_id = ?
                ORDER BY n.modified DESC
            """, arguments: [folderId])
        }
    }

    /// Observe non-deleted tasks across all storage directories.
    nonisolated func observeAllTasks() -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0
                ORDER BY n.modified DESC
            """)
        }
    }

    /// Observe non-deleted tasks in a storage directory
    nonisolated func observeTasksBySd(sdId: String) -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0 AND n.sd_id = ?
                ORDER BY n.modified DESC
            """, arguments: [sdId])
        }
    }

    /// Full-text search across tasks using the tasks_fts FTS5 table.
    nonisolated func searchTasksFullRecords(
        query: String,
        projectId: String? = nil,
        folderId: String? = nil,
        limit: Int = 50
    ) throws -> [TaskRecord] {
        try poolForCRUD.read { db in
            let escapedQuery = query.replacingOccurrences(of: "\"", with: "\"\"")

            var sql = """
                SELECT t.note_id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.type_ids_json, t.priority,
                       t.parent_task_id, t.assignee_id, t.position, t.list_position,
                       t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.total_blocker_count, t.discovered_from_count,
                       t.created, t.modified,
                       CASE WHEN (n.content_preview IS NOT NULL AND TRIM(n.content_preview) != '') OR (n.content_text IS NOT NULL AND TRIM(n.content_text) != '') THEN 1 ELSE 0 END AS has_description
                FROM tasks_fts
                JOIN tasks t ON t.note_id = tasks_fts.note_id
                JOIN notes n ON n.id = t.note_id
                WHERE tasks_fts MATCH ?
                  AND n.deleted = 0
            """

            var arguments: [any DatabaseValueConvertible] = ["\"\(escapedQuery)\"*"]

            if let projectId {
                sql += " AND t.project_id = ?"
                arguments.append(projectId)
            }

            if let folderId {
                sql += " AND n.folder_id = ?"
                arguments.append(folderId)
            }

            sql += " ORDER BY bm25(tasks_fts) LIMIT ?"
            arguments.append(limit)

            return try TaskRecord.fetchAll(db, sql: sql, arguments: StatementArguments(arguments))
        }
    }
}

import Foundation
import GRDB

// MARK: - Task Operations

extension DatabaseManager { // swiftlint:disable:this type_body_length
    /// Fetch all tasks (for polling group full repoll)
    func getAllTasks() throws -> [TaskRecord] {
        try pool.read { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified, t.color
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE n.deleted = 0
                ORDER BY n.modified DESC
            """)
        }
    }

    /// Fetch tasks for a project
    func getTasks(projectId: String) throws -> [TaskRecord] {
        try pool.read { db in
            try db.execute(sql: """
                SELECT t.*, n.sd_id, n.title, n.folder_id, n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE t.project_id = ?
                AND n.deleted = 0
                ORDER BY n.modified DESC
            """, arguments: [projectId])
            // Need to fetch as TaskRecord
            return try TaskRecord.fetchAll(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE t.project_id = ?
                AND n.deleted = 0
                ORDER BY n.modified DESC
            """, arguments: [projectId])
        }
    }

    /// Fetch tasks by state
    func getTasks(projectId: String, stateId: String) throws -> [TaskRecord] {
        try pool.read { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE t.project_id = ? AND t.state_id = ?
                AND n.deleted = 0
                ORDER BY n.modified DESC
            """, arguments: [projectId, stateId])
        }
    }

    /// Fetch a single task by ID
    func getTask(id: String) throws -> TaskRecord? {
        try pool.read { db in
            try TaskRecord.fetchOne(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE t.id = ?
            """, arguments: [id])
        }
    }

    /// Save or update a task
    func saveTask(_ task: NCTask) throws {
        try pool.write { db in
            // First ensure the note exists
            let noteExists = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM notes WHERE id = ?", arguments: [task.id]) ?? 0
            if noteExists == 0 {
                // Insert note record
                try db.execute(sql: """
                    INSERT INTO notes (id, sd_id, title, folder_id, created, modified, deleted, pinned, content_preview, content_text)
                    VALUES (?, ?, ?, ?, ?, ?, ?, 0, '', '')
                """, arguments: [
                    task.id,
                    task.sdId,
                    task.title,
                    task.folderId,
                    Int64(task.createdAt.timeIntervalSince1970 * 1000),
                    Int64(task.modifiedAt.timeIntervalSince1970 * 1000),
                    task.deleted ? 1 : 0
                ])
            } else {
                // Update note record including deleted status
                try db.execute(sql: """
                    UPDATE notes
                    SET title = ?, folder_id = ?, modified = ?, deleted = ?
                    WHERE id = ?
                """, arguments: [
                    task.title,
                    task.folderId,
                    Int64(task.modifiedAt.timeIntervalSince1970 * 1000),
                    task.deleted ? 1 : 0,
                    task.id
                ])
            }

            // Upsert task record
            try db.execute(sql: """
                INSERT INTO tasks (id, project_id, state_id, type_id, priority, parent_task_id,
                                   slug_short, slug_full, child_count, blocker_count, discovered_from_count)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    project_id = excluded.project_id,
                    state_id = excluded.state_id,
                    type_id = excluded.type_id,
                    priority = excluded.priority,
                    parent_task_id = excluded.parent_task_id,
                    slug_short = excluded.slug_short,
                    slug_full = excluded.slug_full,
                    child_count = excluded.child_count,
                    blocker_count = excluded.blocker_count,
                    discovered_from_count = excluded.discovered_from_count
            """, arguments: [
                task.id,
                task.projectId,
                task.stateId,
                task.typeId,
                task.priority?.rawValue,
                task.parentTaskId,
                task.slugShort,
                task.slugFull,
                task.childCount,
                task.blockerCount,
                task.discoveredFromCount
            ])
        }
    }

    /// Update a task's state in the database cache
    /// Called after CRDT update to keep UI in sync
    func updateTaskState(id: String, stateId: String) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET state_id = ?
                WHERE id = ?
            """, arguments: [stateId, id])

            // Also update the modified timestamp on the note
            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Update a task's priority in the database cache
    func updateTaskPriority(id: String, priority: Int?) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET priority = ?
                WHERE id = ?
            """, arguments: [priority, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Update a task's type in the database cache
    func updateTaskType(id: String, typeId: String?) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET type_id = ?
                WHERE id = ?
            """, arguments: [typeId, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Update a task's color in the database cache
    func updateTaskColor(id: String, color: String?) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET color = ?
                WHERE id = ?
            """, arguments: [color, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Update a task's title in the database cache
    func updateTaskTitle(id: String, title: String) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE notes
                SET title = ?, modified = ?
                WHERE id = ?
            """, arguments: [title, Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Update a task's parent in the database cache
    func updateTaskParent(id: String, parentTaskId: String?) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET parent_task_id = ?
                WHERE id = ?
            """, arguments: [parentTaskId, id])

            try db.execute(sql: """
                UPDATE notes
                SET modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Move a task to a different project, updating all project-related fields
    func moveTaskToProject(id: String, projectId: String, stateId: String, typeId: String?, folderId: String?) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try pool.write { db in
            try db.execute(sql: """
                UPDATE tasks
                SET project_id = ?, state_id = ?, type_id = ?, parent_task_id = NULL
                WHERE id = ?
            """, arguments: [projectId, stateId, typeId, id])

            try db.execute(sql: """
                UPDATE notes
                SET folder_id = ?, modified = ?
                WHERE id = ?
            """, arguments: [folderId, now, id])
        }
    }

    /// Delete a task (soft delete the underlying note)
    func deleteTask(id: String) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE notes
                SET deleted = 1, modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Permanently delete a task from the database (hard delete)
    /// Removes from both tasks table and notes table, plus cleans up sync state
    func hardDeleteTask(id: String) throws {
        try pool.write { db in
            // Delete from tasks table first (foreign key constraint)
            try db.execute(sql: "DELETE FROM tasks WHERE id = ?", arguments: [id])
            // Delete from notes table
            try db.execute(sql: "DELETE FROM notes WHERE id = ?", arguments: [id])
            // Clean up note sync state
            try db.execute(sql: "DELETE FROM note_sync_state WHERE note_id = ?", arguments: [id])
        }
    }

    /// Permanently delete a note from the database (hard delete)
    /// Alias for deleteNote, kept for consistency with hardDeleteTask naming
    func hardDeleteNote(id: String) throws {
        try pool.write { db in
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
    func observeTasks(projectId: String) -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE t.project_id = ?
                AND n.deleted = 0
                ORDER BY n.modified DESC
            """, arguments: [projectId])
        }
    }

    /// Observe tasks by state
    func observeTasksByState(projectId: String, stateId: String) -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE t.project_id = ? AND t.state_id = ?
                AND n.deleted = 0
                ORDER BY n.modified DESC
            """, arguments: [projectId, stateId])
        }
    }

    /// Observe deleted tasks (Recently Deleted folder)
    func observeDeletedTasks() -> ValueObservation<ValueReducers.Fetch<[TaskRecord]>> {
        ValueObservation.tracking { db in
            try TaskRecord.fetchAll(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE n.deleted = 1
                ORDER BY n.modified DESC
            """)
        }
    }
}

// MARK: - Task Relationships

extension DatabaseManager {
    /// Get child tasks (tasks that have this task as parent)
    func getChildTasks(parentId: String) throws -> [TaskRecord] {
        try pool.read { db in
            return try TaskRecord.fetchAll(db, sql: """
                SELECT t.id, n.sd_id, n.title, n.folder_id,
                       t.project_id, t.state_id, t.type_id, t.priority,
                       t.parent_task_id, t.slug_short, t.slug_full,
                       t.child_count, t.blocker_count, t.discovered_from_count,
                       n.created, n.modified
                FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE t.parent_task_id = ? AND n.deleted = 0
                ORDER BY n.created ASC
            """, arguments: [parentId])
        }
    }

    /// Get blocker task IDs from task_relationships table
    func getBlockerTaskIds(taskId: String) throws -> [String] {
        try pool.read { db in
            try String.fetchAll(db, sql: """
                SELECT related_task_id FROM task_relationships
                WHERE task_id = ? AND relationship_type = 'blocks'
            """, arguments: [taskId])
        }
    }

    /// Get discovered-from task IDs from task_relationships table
    func getDiscoveredFromTaskIds(taskId: String) throws -> [String] {
        try pool.read { db in
            try String.fetchAll(db, sql: """
                SELECT related_task_id FROM task_relationships
                WHERE task_id = ? AND relationship_type = 'discovered_from'
            """, arguments: [taskId])
        }
    }

    /// Get both blocker and discovered-from task IDs
    func getTaskRelationships(taskId: String) throws -> (blockerIds: [String], discoveredFromIds: [String]) {
        let blockers = try getBlockerTaskIds(taskId: taskId)
        let discoveredFrom = try getDiscoveredFromTaskIds(taskId: taskId)
        return (blockerIds: blockers, discoveredFromIds: discoveredFrom)
    }

    /// Sync task relationships from CRDT — clear and reinsert
    func syncTaskRelationships(taskId: String, blockerIds: [String], discoveredFromIds: [String]) throws {
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try pool.write { db in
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
        }
    }
}

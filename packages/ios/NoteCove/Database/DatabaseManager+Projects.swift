import Foundation
import GRDB

// MARK: - Project Operations

extension DatabaseManager { // swiftlint:disable:this type_body_length
    /// Fetch all projects for a storage directory
    nonisolated func getProjects(sdId: String) throws -> [ProjectRecord] {
        try poolForCRUD.read { db in
            try ProjectRecord
                .filter(ProjectRecord.Columns.deleted == false)
                .filter(ProjectRecord.Columns.purged == false)
                .filter(ProjectRecord.Columns.sdId == sdId)
                .order(ProjectRecord.Columns.sortOrder.asc, ProjectRecord.Columns.modified.desc)
                .fetchAll(db)
        }
    }

    /// Fetch a single project by ID
    nonisolated func getProject(id: String) throws -> ProjectRecord? {
        try poolForCRUD.read { db in
            try ProjectRecord
                .filter(ProjectRecord.Columns.id == id)
                .fetchOne(db)
        }
    }

    /// Fetch a fully populated Project (with states, types, and boards) by ID
    nonisolated func getFullProject(id: String) throws -> Project? {
        guard let record = try getProject(id: id) else { return nil }
        var project = Project(from: record)
        project.states = (try? getProjectStates(projectId: id)) ?? []
        project.types = (try? getProjectTypes(projectId: id)) ?? []
        project.boards = (try? getProjectBoards(projectId: id)) ?? []
        return project
    }

    /// Save or update a project
    nonisolated func saveProject(_ project: Project) throws {
        NSLog("💾 [DatabaseManager] Saving project: '\(project.name)' (id: \(project.id), sdId: \(project.sdId))")
        try poolForCRUD.write { db in
            let record = ProjectRecord(
                id: project.id,
                sdId: project.sdId,
                name: project.name,
                slugPrefix: project.slugPrefix,
                description: project.description,
                defaultFolderId: project.defaultFolderId,
                deleted: project.deleted,
                purged: project.purged,
                created: Int64(project.createdAt.timeIntervalSince1970 * 1000),
                modified: Int64(project.modifiedAt.timeIntervalSince1970 * 1000),
                sortOrder: project.order
            )
            try record.save(db)
            NSLog("✅ [DatabaseManager] Project record saved to database")

            // Save states (delete existing and re-insert)
            try db.execute(sql: "DELETE FROM project_states WHERE project_id = ?", arguments: [project.id])
            for state in project.states {
                let stateRecord = ProjectStateRecord(
                    id: state.id,
                    projectId: project.id,
                    name: state.name,
                    color: state.color,
                    isTerminal: state.isTerminal,
                    sortOrder: state.sortOrder
                )
                try stateRecord.insert(db)
            }

            // Save types (delete existing and re-insert)
            try db.execute(sql: "DELETE FROM project_types WHERE project_id = ?", arguments: [project.id])
            for type in project.types {
                let typeRecord = ProjectTypeRecord(
                    id: type.id,
                    projectId: project.id,
                    name: type.name,
                    icon: type.icon,
                    sortOrder: type.sortOrder
                )
                try typeRecord.insert(db)
            }

            // Save boards (delete existing and re-insert)
            try db.execute(sql: "DELETE FROM kanban_columns WHERE project_id = ?", arguments: [project.id])
            try db.execute(sql: "DELETE FROM kanban_boards WHERE project_id = ?", arguments: [project.id])
            for (index, board) in project.boards.enumerated() {
                let boardRecord = ProjectBoardRecord(
                    id: board.id,
                    projectId: project.id,
                    name: board.name,
                    boardType: board.boardType,
                    sortOrder: index
                )
                try boardRecord.insert(db)

                for column in board.columns {
                    let colRecord = ProjectBoardColumnRecord(
                        id: column.id,
                        boardId: board.id,
                        projectId: project.id,
                        name: column.name,
                        sortOrder: column.sortOrder,
                        color: column.color,
                        stateId: column.stateId,
                        filterJson: column.filter,
                        sortJson: column.sort
                    )
                    try colRecord.insert(db)
                }
            }

            NSLog("✅ [DatabaseManager] Saved \(project.states.count) states, \(project.types.count) types, \(project.boards.count) boards for project '\(project.name)'")
        }
    }

    /// Get all task IDs for a project (including soft-deleted tasks)
    nonisolated func getTaskIdsForProject(projectId: String) throws -> [String] {
        try poolForCRUD.read { db in
            try String.fetchAll(db, sql: """
                SELECT t.note_id FROM tasks t WHERE t.project_id = ?
            """, arguments: [projectId])
        }
    }

    /// Hard-delete a project and all related data (CASCADE handles states, types, boards)
    nonisolated func hardDeleteProject(id: String) throws {
        try poolForCRUD.write { db in
            // Delete board positions first (no CASCADE from projects)
            try db.execute(sql: """
                DELETE FROM task_board_positions WHERE board_id IN (
                    SELECT id FROM kanban_boards WHERE project_id = ?
                )
            """, arguments: [id])
            // Delete tasks explicitly (project_id FK has no CASCADE)
            try db.execute(sql: "DELETE FROM tasks WHERE project_id = ?", arguments: [id])
            // CASCADE will handle: project_states, project_types, kanban_boards, kanban_columns
            try db.execute(sql: "DELETE FROM projects WHERE id = ?", arguments: [id])
        }
    }

    /// Soft delete a project
    nonisolated func deleteProject(id: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE projects
                SET deleted = 1, modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Batch-fetch states for multiple projects in a single query.
    /// Returns a dictionary keyed by project ID.
    nonisolated func getAllProjectStates(projectIds: [String]) throws -> [String: [StateConfig]] {
        guard !projectIds.isEmpty else { return [:] }
        return try poolForCRUD.read { db in
            let records = try ProjectStateRecord
                .filter(projectIds.contains(ProjectStateRecord.Columns.projectId))
                .order(ProjectStateRecord.Columns.projectId.asc, ProjectStateRecord.Columns.sortOrder.asc)
                .fetchAll(db)
            var result: [String: [StateConfig]] = [:]
            for record in records {
                let config = StateConfig(
                    id: record.id,
                    name: record.name,
                    color: record.color,
                    isTerminal: record.isTerminal,
                    sortOrder: record.sortOrder
                )
                result[record.projectId, default: []].append(config)
            }
            return result
        }
    }

    /// Batch-fetch types for multiple projects in a single query.
    /// Returns a dictionary keyed by project ID.
    nonisolated func getAllProjectTypes(projectIds: [String]) throws -> [String: [TypeConfig]] {
        guard !projectIds.isEmpty else { return [:] }
        return try poolForCRUD.read { db in
            let records = try ProjectTypeRecord
                .filter(projectIds.contains(ProjectTypeRecord.Columns.projectId))
                .order(ProjectTypeRecord.Columns.projectId.asc, ProjectTypeRecord.Columns.sortOrder.asc)
                .fetchAll(db)
            var result: [String: [TypeConfig]] = [:]
            for record in records {
                let config = TypeConfig(
                    id: record.id,
                    name: record.name,
                    icon: record.icon,
                    sortOrder: record.sortOrder
                )
                result[record.projectId, default: []].append(config)
            }
            return result
        }
    }

    /// Fetch states for a project
    nonisolated func getProjectStates(projectId: String) throws -> [StateConfig] {
        try poolForCRUD.read { db in
            let records = try ProjectStateRecord
                .filter(ProjectStateRecord.Columns.projectId == projectId)
                .order(ProjectStateRecord.Columns.sortOrder.asc)
                .fetchAll(db)
            return records.map { StateConfig(
                id: $0.id,
                name: $0.name,
                color: $0.color,
                isTerminal: $0.isTerminal,
                sortOrder: $0.sortOrder
            )}
        }
    }

    /// Fetch types for a project
    nonisolated func getProjectTypes(projectId: String) throws -> [TypeConfig] {
        try poolForCRUD.read { db in
            let records = try ProjectTypeRecord
                .filter(ProjectTypeRecord.Columns.projectId == projectId)
                .order(ProjectTypeRecord.Columns.sortOrder.asc)
                .fetchAll(db)
            return records.map { TypeConfig(
                id: $0.id,
                name: $0.name,
                icon: $0.icon,
                sortOrder: $0.sortOrder
            )}
        }
    }

    /// Fetch boards for a project
    nonisolated func getProjectBoards(projectId: String) throws -> [KanbanBoardConfig] {
        try poolForCRUD.read { db in
            let boardRecords = try ProjectBoardRecord
                .filter(ProjectBoardRecord.Columns.projectId == projectId)
                .order(ProjectBoardRecord.Columns.sortOrder.asc)
                .fetchAll(db)

            return try boardRecords.map { boardRecord in
                let columns = try ProjectBoardColumnRecord
                    .filter(ProjectBoardColumnRecord.Columns.boardId == boardRecord.id)
                    .filter(ProjectBoardColumnRecord.Columns.projectId == projectId)
                    .order(ProjectBoardColumnRecord.Columns.sortOrder.asc)
                    .fetchAll(db)

                return KanbanBoardConfig(
                    id: boardRecord.id,
                    name: boardRecord.name,
                    boardType: boardRecord.boardType,
                    columns: columns.map { col in
                        KanbanColumnConfig(
                            id: col.id,
                            name: col.name,
                            stateId: col.stateId,
                            filter: col.filterJson,
                            color: col.color,
                            sortOrder: col.sortOrder,
                            sort: col.sortJson
                        )
                    }
                )
            }
        }
    }

    /// Save a task board position
    nonisolated func saveTaskBoardPosition(_ position: TaskBoardPositionRecord) throws {
        try poolForCRUD.write { db in
            try position.save(db)
        }
    }

    /// Remove a task board position
    nonisolated func removeTaskBoardPosition(taskId: String, boardId: String) throws {
        try poolForCRUD.write { db in
            try db.execute(
                sql: "DELETE FROM task_board_positions WHERE task_id = ? AND board_id = ?",
                arguments: [taskId, boardId]
            )
        }
    }

    /// Get all task board positions for a board
    nonisolated func getTaskBoardPositions(projectId: String, boardId: String) throws -> [TaskBoardPositionRecord] {
        try poolForCRUD.read { db in
            try TaskBoardPositionRecord
                .filter(TaskBoardPositionRecord.Columns.projectId == projectId)
                .filter(TaskBoardPositionRecord.Columns.boardId == boardId)
                .order(TaskBoardPositionRecord.Columns.position.asc)
                .fetchAll(db)
        }
    }

    /// Observe projects for reactive updates
    nonisolated func observeProjects(sdId: String, includeDeleted: Bool = false) -> ValueObservation<ValueReducers.Fetch<[ProjectRecord]>> {
        ValueObservation.tracking { db in
            var request = ProjectRecord
                .filter(ProjectRecord.Columns.sdId == sdId)
                .filter(ProjectRecord.Columns.purged == false)
            if !includeDeleted {
                request = request.filter(ProjectRecord.Columns.deleted == false)
            }
            return try request
                .order(ProjectRecord.Columns.sortOrder.asc, ProjectRecord.Columns.modified.desc)
                .fetchAll(db)
        }
    }

    nonisolated func observeAllProjects(includeDeleted: Bool = false) -> ValueObservation<ValueReducers.Fetch<[ProjectRecord]>> {
        ValueObservation.tracking { db in
            var request = ProjectRecord
                .filter(ProjectRecord.Columns.purged == false)
            if !includeDeleted {
                request = request.filter(ProjectRecord.Columns.deleted == false)
            }
            return try request
                .order(ProjectRecord.Columns.sortOrder.asc, ProjectRecord.Columns.modified.desc)
                .fetchAll(db)
        }
    }
}

// MARK: - Projects Sync State

extension DatabaseManager {
    /// Fetch projects sync state for an SD
    nonisolated func fetchProjectsSyncState(sdId: String) throws -> ProjectsSyncStateRecord? {
        try poolForCRUD.read { db in
            try ProjectsSyncStateRecord
                .filter(ProjectsSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Upsert projects sync state (insert or update)
    nonisolated func upsertProjectsSyncState(_ record: ProjectsSyncStateRecord) throws {
        try poolForCRUD.write { db in
            try record.save(db)
        }
    }

    /// Find a project by (sd_id, slug_prefix) — used to resolve UNIQUE constraint conflicts
    nonisolated func getProjectBySlugPrefix(sdId: String, slugPrefix: String) throws -> ProjectRecord? {
        try poolForCRUD.read { db in
            try ProjectRecord.fetchOne(db, sql: """
                SELECT * FROM projects WHERE sd_id = ? AND slug_prefix = ?
            """, arguments: [sdId, slugPrefix])
        }
    }

    /// Reassign all tasks from one project ID to another (for duplicate project resolution)
    nonisolated func reassignTasks(fromProjectId: String, toProjectId: String) throws {
        try poolForCRUD.write { db in
            try db.execute(sql: """
                UPDATE tasks SET project_id = ? WHERE project_id = ?
            """, arguments: [toProjectId, fromProjectId])
            let changes = db.changesCount
            NSLog("🔄 [DatabaseManager] Reassigned tasks from project %@ to %@ (%d rows)",
                  fromProjectId, toProjectId, changes)
        }
    }
}

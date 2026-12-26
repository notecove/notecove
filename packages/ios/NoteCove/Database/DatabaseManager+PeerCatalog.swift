import Foundation
import GRDB

// MARK: - Peer Catalog Operations (Step 4.5 of Nearby Sync)

extension DatabaseManager {

    // MARK: getCatalogRecords

    /// Fetch the full DB catalog for all items in the given SD keys.
    /// Returns notes (non-tasks), tasks, folders, and projects with embedded states/types.
    nonisolated func getCatalogRecords(sdKeys: [String]) async throws -> [CatalogRecord] {
        guard !sdKeys.isEmpty else { return [] }
        let placeholders = sdKeys.map { _ in "?" }.joined(separator: ", ")

        return try await poolForCRUD.read { db -> [CatalogRecord] in
            var records: [CatalogRecord] = []

            // Notes (not tasks)
            let noteRows = try Row.fetchAll(db, sql: """
                SELECT n.id, n.sd_id, n.title, n.folder_id, n.created, n.modified,
                       n.deleted, n.pinned, n.content_preview, n.content_text,
                       n.list_position, n.folder_list_position, n.headings_json
                FROM notes n
                LEFT JOIN tasks t ON t.note_id = n.id
                WHERE n.sd_id IN (\(placeholders))
                  AND t.note_id IS NULL
            """, arguments: StatementArguments(sdKeys))

            for row in noteRows {
                records.append(.note(CatalogRecord.NotePayload(
                    id: row["id"],
                    sdKey: row["sd_id"],
                    title: row["title"],
                    folderId: row["folder_id"],
                    created: row["created"],
                    modified: row["modified"],
                    deleted: (row["deleted"] as Int64?) != 0,
                    pinned: (row["pinned"] as Int64?) != 0,
                    contentPreview: row["content_preview"],
                    contentText: row["content_text"],
                    listPosition: row["list_position"],
                    folderListPosition: row["folder_list_position"],
                    headingsJson: row["headings_json"]
                )))
            }

            // Tasks (join notes + tasks)
            let taskRows = try Row.fetchAll(db, sql: """
                SELECT n.id, n.sd_id, n.title, n.folder_id, n.created, n.modified,
                       n.deleted, n.pinned, n.content_preview, n.content_text,
                       n.list_position, n.folder_list_position, n.headings_json,
                       t.project_id, t.state_id, t.priority, t.type_id, t.type_ids_json,
                       t.parent_task_id, t.position,
                       t.list_position AS task_list_position,
                       t.folder_list_position AS task_folder_list_position,
                       t.assignee_id, t.created AS task_created, t.modified AS task_modified
                FROM notes n
                JOIN tasks t ON t.note_id = n.id
                WHERE n.sd_id IN (\(placeholders))
            """, arguments: StatementArguments(sdKeys))

            for row in taskRows {
                records.append(.task(CatalogRecord.TaskPayload(
                    id: row["id"],
                    sdKey: row["sd_id"],
                    title: row["title"],
                    folderId: row["folder_id"],
                    created: row["created"],
                    modified: row["modified"],
                    deleted: (row["deleted"] as Int64?) != 0,
                    pinned: (row["pinned"] as Int64?) != 0,
                    contentPreview: row["content_preview"],
                    contentText: row["content_text"],
                    listPosition: row["list_position"],
                    folderListPosition: row["folder_list_position"],
                    headingsJson: row["headings_json"],
                    projectId: row["project_id"],
                    stateId: row["state_id"],
                    priority: Int(row["priority"] as Int64? ?? 3),
                    typeId: row["type_id"],
                    typeIdsJson: row["type_ids_json"],
                    parentTaskId: row["parent_task_id"],
                    position: row["position"],
                    taskListPosition: row["task_list_position"],
                    taskFolderListPosition: row["task_folder_list_position"],
                    assigneeId: row["assignee_id"],
                    taskCreated: row["task_created"],
                    taskModified: row["task_modified"]
                )))
            }

            // Folders
            let folderRows = try Row.fetchAll(db, sql: """
                SELECT id, sd_id, name, parent_id, "order", deleted
                FROM folders WHERE sd_id IN (\(placeholders))
            """, arguments: StatementArguments(sdKeys))

            for row in folderRows {
                records.append(.folder(CatalogRecord.FolderPayload(
                    id: row["id"],
                    sdKey: row["sd_id"],
                    name: row["name"],
                    parentId: row["parent_id"],
                    order: Int(row["order"] as Int64? ?? 0),
                    deleted: (row["deleted"] as Int64?) != 0
                )))
            }

            // Projects
            let projectRows = try Row.fetchAll(db, sql: """
                SELECT id, sd_id, name, slug_prefix, description, default_folder_id,
                       deleted, purged, created, modified, sort_order
                FROM projects WHERE sd_id IN (\(placeholders))
            """, arguments: StatementArguments(sdKeys))

            for projRow in projectRows {
                let projectId: String = projRow["id"]

                let stateRows = try Row.fetchAll(db, sql: """
                    SELECT id, name, color, is_terminal, sort_order
                    FROM project_states WHERE project_id = ?
                """, arguments: [projectId])

                let typeRows = try Row.fetchAll(db, sql: """
                    SELECT id, name, icon, sort_order
                    FROM project_types WHERE project_id = ?
                """, arguments: [projectId])

                let states = stateRows.map { s in
                    CatalogProjectState(
                        id: s["id"],
                        name: s["name"],
                        color: s["color"],
                        isTerminal: (s["is_terminal"] as Int64?) != 0,
                        sortOrder: Int(s["sort_order"] as Int64? ?? 0)
                    )
                }
                let types = typeRows.map { t in
                    CatalogProjectType(
                        id: t["id"],
                        name: t["name"],
                        icon: t["icon"],
                        sortOrder: Int(t["sort_order"] as Int64? ?? 0)
                    )
                }

                records.append(.project(CatalogRecord.ProjectPayload(
                    id: projectId,
                    sdKey: projRow["sd_id"],
                    name: projRow["name"],
                    slugPrefix: projRow["slug_prefix"],
                    description: projRow["description"],
                    defaultFolderId: projRow["default_folder_id"],
                    deleted: (projRow["deleted"] as Int64?) != 0,
                    purged: (projRow["purged"] as Int64?) != 0,
                    created: projRow["created"],
                    modified: projRow["modified"],
                    sortOrder: Int(projRow["sort_order"] as Int64? ?? 0),
                    states: states,
                    types: types
                )))
            }

            return records
        }
    }

    // MARK: upsertRecord

    /// Upsert a catalog record received from a peer.
    /// Upsert order: projects → folders → notes → tasks (respects FK dependencies).
    /// Tie-breaking: accept peer version only if it doesn't exist locally or peer.modified > local.modified.
    /// Folders have no modified timestamp — always overwrite.
    nonisolated func upsertPeerCatalogRecord(_ record: CatalogRecord) async throws {
        switch record {
        case .note(let p):    try await upsertPeerNoteRecord(p)
        case .task(let p):    try await upsertPeerTaskRecord(p)
        case .folder(let p):  try await upsertPeerFolderRecord(p)
        case .project(let p): try await upsertPeerProjectRecord(p)
        }
    }

    nonisolated private func upsertPeerNoteRecord(_ p: CatalogRecord.NotePayload) async throws {
        try await poolForCRUD.write { db in
            try db.execute(sql: """
                INSERT INTO notes (id, title, sd_id, folder_id, created, modified, deleted, pinned,
                                   content_preview, content_text, list_position, folder_list_position, headings_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  title              = CASE WHEN excluded.modified > notes.modified THEN excluded.title              ELSE notes.title              END,
                  sd_id              = CASE WHEN excluded.modified > notes.modified THEN excluded.sd_id              ELSE notes.sd_id              END,
                  folder_id          = CASE WHEN excluded.modified > notes.modified THEN excluded.folder_id          ELSE notes.folder_id          END,
                  created            = CASE WHEN excluded.modified > notes.modified THEN excluded.created            ELSE notes.created            END,
                  modified           = CASE WHEN excluded.modified > notes.modified THEN excluded.modified           ELSE notes.modified           END,
                  deleted            = CASE WHEN excluded.modified > notes.modified THEN excluded.deleted            ELSE notes.deleted            END,
                  pinned             = CASE WHEN excluded.modified > notes.modified THEN excluded.pinned             ELSE notes.pinned             END,
                  content_preview    = CASE WHEN excluded.modified > notes.modified THEN excluded.content_preview    ELSE notes.content_preview    END,
                  content_text       = CASE WHEN excluded.modified > notes.modified THEN excluded.content_text       ELSE notes.content_text       END,
                  list_position      = CASE WHEN excluded.modified > notes.modified THEN excluded.list_position      ELSE notes.list_position      END,
                  folder_list_position = CASE WHEN excluded.modified > notes.modified THEN excluded.folder_list_position ELSE notes.folder_list_position END,
                  headings_json      = CASE WHEN excluded.modified > notes.modified THEN excluded.headings_json      ELSE notes.headings_json      END
            """, arguments: [
                p.id, p.title, p.sdKey, p.folderId, p.created, p.modified,
                p.deleted ? 1 : 0, p.pinned ? 1 : 0,
                p.contentPreview ?? "", p.contentText ?? "",
                p.listPosition, p.folderListPosition, p.headingsJson
            ])
        }
    }

    nonisolated private func upsertPeerTaskRecord(_ p: CatalogRecord.TaskPayload) async throws {
        // Upsert the note row first (tie-break by note.modified)
        let notePayload = CatalogRecord.NotePayload(
            id: p.id, sdKey: p.sdKey, title: p.title, folderId: p.folderId,
            created: p.created, modified: p.modified, deleted: p.deleted, pinned: p.pinned,
            contentPreview: p.contentPreview, contentText: p.contentText,
            listPosition: p.listPosition, folderListPosition: p.folderListPosition,
            headingsJson: p.headingsJson
        )
        try await upsertPeerNoteRecord(notePayload)

        // Upsert the task row (tie-break by task.modified)
        try await poolForCRUD.write { db in
            try db.execute(sql: """
                INSERT INTO tasks (note_id, project_id, state_id, priority, type_id, type_ids_json,
                                   parent_task_id, position, list_position, folder_list_position,
                                   assignee_id, created, modified)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(note_id) DO UPDATE SET
                  project_id         = CASE WHEN excluded.modified > tasks.modified THEN excluded.project_id         ELSE tasks.project_id         END,
                  state_id           = CASE WHEN excluded.modified > tasks.modified THEN excluded.state_id           ELSE tasks.state_id           END,
                  priority           = CASE WHEN excluded.modified > tasks.modified THEN excluded.priority           ELSE tasks.priority           END,
                  type_id            = CASE WHEN excluded.modified > tasks.modified THEN excluded.type_id            ELSE tasks.type_id            END,
                  type_ids_json      = CASE WHEN excluded.modified > tasks.modified THEN excluded.type_ids_json      ELSE tasks.type_ids_json      END,
                  parent_task_id     = CASE WHEN excluded.modified > tasks.modified THEN excluded.parent_task_id     ELSE tasks.parent_task_id     END,
                  position           = CASE WHEN excluded.modified > tasks.modified THEN excluded.position           ELSE tasks.position           END,
                  list_position      = CASE WHEN excluded.modified > tasks.modified THEN excluded.list_position      ELSE tasks.list_position      END,
                  folder_list_position = CASE WHEN excluded.modified > tasks.modified THEN excluded.folder_list_position ELSE tasks.folder_list_position END,
                  assignee_id        = CASE WHEN excluded.modified > tasks.modified THEN excluded.assignee_id        ELSE tasks.assignee_id        END,
                  created            = CASE WHEN excluded.modified > tasks.modified THEN excluded.created            ELSE tasks.created            END,
                  modified           = CASE WHEN excluded.modified > tasks.modified THEN excluded.modified           ELSE tasks.modified           END
            """, arguments: [
                p.id, p.projectId, p.stateId, p.priority,
                p.typeId, p.typeIdsJson, p.parentTaskId, p.position,
                p.taskListPosition, p.taskFolderListPosition, p.assigneeId,
                p.taskCreated, p.taskModified
            ])
        }
    }

    nonisolated private func upsertPeerFolderRecord(_ p: CatalogRecord.FolderPayload) async throws {
        try await poolForCRUD.write { db in
            try db.execute(sql: """
                INSERT INTO folders (id, name, sd_id, parent_id, "order", deleted)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  name      = excluded.name,
                  sd_id     = excluded.sd_id,
                  parent_id = excluded.parent_id,
                  "order"   = excluded."order",
                  deleted   = excluded.deleted
            """, arguments: [p.id, p.name, p.sdKey, p.parentId, p.order, p.deleted ? 1 : 0])
        }
    }

    nonisolated private func upsertPeerProjectRecord(_ p: CatalogRecord.ProjectPayload) async throws {
        // Tie-break on project.modified
        let existing = try await poolForCRUD.read { db in
            try Int64.fetchOne(db, sql: "SELECT modified FROM projects WHERE id = ?", arguments: [p.id])
        }
        if let existingModified = existing, existingModified >= p.modified { return }

        try await poolForCRUD.write { db in
            try db.execute(sql: """
                INSERT INTO projects (id, sd_id, name, slug_prefix, description, default_folder_id,
                                      deleted, purged, created, modified, sort_order)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                  name              = excluded.name,
                  sd_id             = excluded.sd_id,
                  slug_prefix       = excluded.slug_prefix,
                  description       = excluded.description,
                  default_folder_id = excluded.default_folder_id,
                  deleted           = excluded.deleted,
                  purged            = excluded.purged,
                  created           = excluded.created,
                  modified          = excluded.modified,
                  sort_order        = excluded.sort_order
            """, arguments: [
                p.id, p.sdKey, p.name, p.slugPrefix, p.description, p.defaultFolderId,
                p.deleted ? 1 : 0, p.purged ? 1 : 0, p.created, p.modified, p.sortOrder
            ])

            // Atomically replace states and types
            try db.execute(sql: "DELETE FROM project_states WHERE project_id = ?", arguments: [p.id])
            for s in p.states {
                try db.execute(sql: """
                    INSERT INTO project_states (id, project_id, name, color, is_terminal, sort_order)
                    VALUES (?, ?, ?, ?, ?, ?)
                """, arguments: [s.id, p.id, s.name, s.color, s.isTerminal ? 1 : 0, s.sortOrder])
            }

            try db.execute(sql: "DELETE FROM project_types WHERE project_id = ?", arguments: [p.id])
            for t in p.types {
                try db.execute(sql: """
                    INSERT INTO project_types (id, project_id, name, icon, sort_order)
                    VALUES (?, ?, ?, ?, ?)
                """, arguments: [t.id, p.id, t.name, t.icon, t.sortOrder])
            }
        }
    }
}

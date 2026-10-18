import Foundation
import GRDB

// MARK: - Database Migrations

extension DatabaseManager {
    /// Run all database migrations
    func runMigrations() throws {
        guard let pool = dbPoolForMigrations else { return }

        var migrator = DatabaseMigrator()

        // Migration 1: Initial schema
        migrator.registerMigration("v1_initial") { db in
            try self.createInitialSchema(in: db)
        }

        // Migration 2: FTS5 for full-text search
        migrator.registerMigration("v2_fts5") { db in
            try self.createFTS5Tables(in: db)
        }

        // Migration 3: Remove UNIQUE constraint from storage_dirs.name
        migrator.registerMigration("v3_storage_dirs_name_not_unique") { db in
            try self.removeStorageDirsNameUnique(in: db)
        }

        // Migration 4: Add task tracking tables (Phase 7)
        migrator.registerMigration("v4_task_tracking") { db in
            try self.createTaskTrackingTables(in: db)
        }

        // Migration 5: Update task slug columns from prefix/number to short/full strings
        migrator.registerMigration("v5_task_slug_strings") { db in
            try self.updateTaskSlugColumns(in: db)
        }

        // Migration 6: Add oEmbed cache tables
        migrator.registerMigration("v6_oembed_cache") { db in
            try self.createOEmbedCacheTables(in: db)
        }

        // Migration 7: Add profile_presence_cache table
        migrator.registerMigration("v7_profile_presence_cache") { db in
            try self.createProfilePresenceCacheTable(in: db)
        }

        // Migration 8: Fix project_states and project_types primary keys to be composite
        migrator.registerMigration("v8_fix_project_composite_keys") { db in
            try self.fixProjectCompositeKeys(in: db)
        }

        // Migration 9: Migrate projects_sync_state to match desktop schema (vector_clock + document_state)
        migrator.registerMigration("v9_projects_sync_state_vector_clock") { db in
            try self.migrateProjectsSyncStateToVectorClock(in: db)
        }

        // Migration 10: Add Kanban board tables (project_boards, project_board_columns, task_board_positions)
        migrator.registerMigration("v10_kanban_boards") { db in
            try self.createKanbanBoardTables(in: db)
        }

        // Migration 11: Add purged column to projects table
        migrator.registerMigration("v11_project_purged") { db in
            try self.addProjectPurgedColumn(in: db)
        }

        // Migration 12: Add description column to projects (missing from some v4 DBs)
        migrator.registerMigration("v12_project_description") { db in
            let cols = try db.columns(in: "projects")
            guard !cols.contains(where: { $0.name == "description" }) else { return }
            try db.execute(sql: "ALTER TABLE projects ADD COLUMN description TEXT")
        }

        // Migration 13: Data flow ADR compliance — cache headings, comments, and task relationships in DB
        migrator.registerMigration("v13_data_flow_caching") { db in
            try self.createDataFlowCacheTables(in: db)
        }

        // Migration 14: Add smart folder tables
        migrator.registerMigration("v14_smart_folders") { db in
            try self.createSmartFolderTables(in: db)
        }

        // Migration 15: Add missing feature/sync tables to match desktop schema (v15-v22 equivalent)
        migrator.registerMigration("v15_missing_tables") { db in
            try self.createMissingFeatureTables(in: db)
        }

        // Migration 16: Rename project_boards → kanban_boards, project_board_columns → kanban_columns
        migrator.registerMigration("v16_rename_kanban_tables") { db in
            try self.renameKanbanTables(in: db)
        }

        // Migration 17: Rename "order" → sort_order in project_states and project_types
        migrator.registerMigration("v17_rename_order_columns") { db in
            try self.renameOrderColumns(in: db)
        }

        // Migration 18: Reconstruct tasks table (id → note_id, add position/list_position/created/modified)
        migrator.registerMigration("v18_tasks_alignment") { db in
            try self.reconstructTasksTable(in: db)
        }

        // Migration 19: Add UNIQUE(sd_id, slug_prefix) constraint to projects
        migrator.registerMigration("v19_projects_unique_constraint") { db in
            try self.addProjectsUniqueConstraint(in: db)
        }

        // Migration 20: Remove color column from tasks table
        migrator.registerMigration("v20_remove_task_color") { db in
            try self.removeTaskColorColumn(in: db)
        }

        // Migration 21: Add sort_order to projects and smart_folders
        migrator.registerMigration("v21_sort_order") { db in
            try self.addSortOrderColumns(in: db)
        }

        // Migration 22: Add assignee_id column to tasks
        migrator.registerMigration("v22_task_assignee_id") { db in
            try self.addTaskAssigneeIdColumn(in: db)
        }

        // Migration 23: Repair missing sort_order on projects (defense against v19 reconstruction bug)
        migrator.registerMigration("v23_repair_project_sort_order") { db in
            try self.repairMissingProjectSortOrder(in: db)
        }

        // Migration 24: Remove activity_log_state table (watermarks are now in-memory only)
        migrator.registerMigration("v24_remove_activity_log_state") { db in
            try db.drop(table: "activity_log_state")
        }

        // Migration 25: Add note_folder_links table for [[F:folderId|path]] link tracking
        migrator.registerMigration("v25_note_folder_links") { db in
            try self.addNoteFolderLinksTable(in: db)
        }

        // Migration 26: Add keep_downloaded column to storage_dirs
        migrator.registerMigration("v26_storage_dirs_keep_downloaded") { db in
            try db.alter(table: "storage_dirs") { t in
                t.add(column: "keep_downloaded", .boolean).notNull().defaults(to: false)
            }
        }

        // Migration 27: Backfill note_tags from existing note content hashtags
        migrator.registerMigration("v27_backfill_note_tags") { db in
            try self.backfillNoteTagsFromContent(in: db)
        }

        // Migration 28: Re-backfill note_tags including title field (fixes tasks missing hashtags from title)
        migrator.registerMigration("v28_backfill_note_tags_with_title") { db in
            try self.backfillNoteTagsFromContent(in: db)
        }

        // Migration 29: Add total_blocker_count to tasks for kanban blocker filter granularity.
        // Distinguishes between "no blockers" (total=0) and "all completed" (total>0, uncompleted=0).
        // The existing blocker_count column stores uncompleted blockers only.
        migrator.registerMigration("v29_total_blocker_count") { db in
            try db.execute(sql: """
                ALTER TABLE tasks ADD COLUMN total_blocker_count INTEGER NOT NULL DEFAULT 0
            """)
            // Backfill: total_blocker_count = all blocker relationships regardless of terminal state
            try db.execute(sql: """
                UPDATE tasks
                SET total_blocker_count = (
                    SELECT COUNT(*) FROM task_relationships tr
                    WHERE tr.task_id = tasks.note_id
                      AND tr.relationship_type = 'blocks'
                )
            """)
        }

        // Migration 30: Add type_ids_json column to tasks for multi-type support
        migrator.registerMigration("v30_task_type_ids_json") { db in
            try db.execute(sql: """
                ALTER TABLE tasks ADD COLUMN type_ids_json TEXT
            """)
        }

        // Migration 31: Note section embeddings for semantic search
        migrator.registerMigration("v31_note_section_embeddings") { db in
            try db.execute(sql: """
                CREATE TABLE IF NOT EXISTS note_section_embeddings (
                    id TEXT PRIMARY KEY,
                    note_id TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
                    sd_id TEXT NOT NULL,
                    heading TEXT,
                    heading_id TEXT,
                    section_index INTEGER NOT NULL,
                    content_hash TEXT NOT NULL,
                    model_version TEXT NOT NULL,
                    embedding BLOB NOT NULL,
                    embedded_at INTEGER NOT NULL
                )
            """)
            try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_nse_note_id ON note_section_embeddings(note_id)")
            try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_nse_sd_id ON note_section_embeddings(sd_id)")
            try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_nse_content_hash ON note_section_embeddings(content_hash)")
            try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_nse_model_version ON note_section_embeddings(model_version)")
        }

        migrator.registerMigration("v33_peer_pending_updates") { db in
            try db.execute(sql: """
                CREATE TABLE IF NOT EXISTS peer_pending_updates (
                    id                 TEXT     PRIMARY KEY,
                    item_id            TEXT     NOT NULL,
                    item_type          TEXT     NOT NULL,
                    sender_instance_id TEXT     NOT NULL,
                    sender_sequence    INTEGER  NOT NULL,
                    update_data        BLOB     NOT NULL,
                    received_at        INTEGER  NOT NULL
                )
            """)
            try db.execute(sql: """
                CREATE INDEX IF NOT EXISTS peer_pending_updates_by_item
                    ON peer_pending_updates(item_id, item_type)
            """)
            try db.execute(sql: """
                CREATE INDEX IF NOT EXISTS peer_pending_updates_by_sender
                    ON peer_pending_updates(sender_instance_id, item_id, sender_sequence)
            """)
        }

        migrator.registerMigration("v34_trusted_peers") { db in
            try db.execute(sql: """
                CREATE TABLE IF NOT EXISTS trusted_peers (
                    instance_id     TEXT     PRIMARY KEY,
                    device_name     TEXT     NOT NULL,
                    shared_sd_keys  TEXT     NOT NULL,
                    approved_at     INTEGER  NOT NULL
                )
            """)
        }

        migrator.registerMigration("v35_folder_list_position") { db in
            let noteCols = try db.columns(in: "notes").map(\.name)
            if !noteCols.contains("folder_list_position") {
                try db.execute(sql: "ALTER TABLE notes ADD COLUMN folder_list_position TEXT")
            }
            let taskCols = try db.columns(in: "tasks").map(\.name)
            if !taskCols.contains("folder_list_position") {
                try db.execute(sql: "ALTER TABLE tasks ADD COLUMN folder_list_position TEXT")
            }
        }

        // Aligns with desktop schema v52: storage_dirs.encrypted / key_id (column only;
        // iOS shows "not yet supported" for encrypted SDs)
        migrator.registerMigration("v36_storage_dirs_encryption") { db in
            try db.alter(table: "storage_dirs") { t in
                t.add(column: "encrypted", .boolean).notNull().defaults(to: false)
                t.add(column: "key_id", .text)
            }
        }

        // Aligns with desktop schema v53: kanban_columns.sort_json (GH #54)
        migrator.registerMigration("v37_kanban_column_sort_json") { db in
            try self.addKanbanColumnSortJson(in: db)
        }

        // Aligns with desktop schema v54: comment_threads/comment_replies.content_json
        // (ProseMirror JSON for rich-text comments; NULL for legacy plain-text comments)
        migrator.registerMigration("v38_comment_content_json") { db in
            for table in ["comment_threads", "comment_replies"] {
                let cols = try db.columns(in: table).map(\.name)
                if !cols.contains("content_json") {
                    try db.execute(sql: "ALTER TABLE \(table) ADD COLUMN content_json TEXT")
                }
            }
        }

        migrator.registerMigration("v32_tasks_fts_triggers") { db in
            // Backfill tasks_fts from existing task records (tasks are notes with isTask=true
            // in the CRDT, but the SQL join is: tasks.note_id = notes.id)
            try db.execute(sql: """
                INSERT OR IGNORE INTO tasks_fts (note_id, title, content)
                SELECT t.note_id, COALESCE(n.title, ''), COALESCE(n.content_text, '')
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE n.deleted = 0
            """)

            // INSERT trigger: fires when a task row is saved
            try db.execute(sql: """
                CREATE TRIGGER IF NOT EXISTS tasks_fts_after_insert
                AFTER INSERT ON tasks
                BEGIN
                    INSERT OR REPLACE INTO tasks_fts (note_id, title, content)
                    SELECT NEW.note_id, COALESCE(n.title, ''), COALESCE(n.content_text, '')
                    FROM notes n
                    WHERE n.id = NEW.note_id;
                END
            """)

            // UPDATE trigger: fires when notes title/content changes for a task row
            try db.execute(sql: """
                CREATE TRIGGER IF NOT EXISTS tasks_fts_after_note_update
                AFTER UPDATE OF title, content_text ON notes
                WHEN EXISTS (SELECT 1 FROM tasks WHERE note_id = NEW.id)
                BEGIN
                    INSERT OR REPLACE INTO tasks_fts (note_id, title, content)
                    VALUES (NEW.id, COALESCE(NEW.title, ''), COALESCE(NEW.content_text, ''));
                END
            """)

            // DELETE trigger: fires when a task row is removed
            try db.execute(sql: """
                CREATE TRIGGER IF NOT EXISTS tasks_fts_after_delete
                AFTER DELETE ON tasks
                BEGIN
                    DELETE FROM tasks_fts WHERE note_id = OLD.note_id;
                END
            """)
        }

        try migrator.migrate(pool)
    }

    /// Create initial schema for v1 migration
    nonisolated private func createInitialSchema(in db: Database) throws {
        // Notes table
        try db.create(table: "notes", ifNotExists: true) { t in
            t.column("id", .text).primaryKey()
            t.column("title", .text).notNull()
            t.column("sd_id", .text).notNull()
            t.column("folder_id", .text)
            t.column("created", .integer).notNull()
            t.column("modified", .integer).notNull()
            t.column("deleted", .integer).notNull().defaults(to: 0)
            t.column("pinned", .integer).notNull().defaults(to: 0)
            t.column("content_preview", .text).notNull()
            t.column("content_text", .text).notNull()
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_notes_sd_id ON notes(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_notes_folder_id ON notes(folder_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_notes_deleted ON notes(deleted)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_notes_modified ON notes(modified)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_notes_pinned ON notes(pinned)")

        // Folders table
        try db.create(table: "folders", ifNotExists: true) { t in
            t.column("id", .text).primaryKey()
            t.column("name", .text).notNull()
            t.column("parent_id", .text)
            t.column("sd_id", .text).notNull()
            t.column("order", .integer).notNull()
            t.column("deleted", .integer).notNull().defaults(to: 0)
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_folders_sd_id ON folders(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_folders_parent_id ON folders(parent_id)")

        // Storage directories table
        try db.create(table: "storage_dirs", ifNotExists: true) { t in
            t.column("id", .text).primaryKey()
            t.column("name", .text).notNull().unique()
            t.column("path", .text).notNull().unique()
            t.column("uuid", .text)
            t.column("created", .integer).notNull()
            t.column("is_active", .integer).notNull().defaults(to: 0)
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_storage_dirs_is_active ON storage_dirs(is_active)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_storage_dirs_uuid ON storage_dirs(uuid)")

        // Tags table
        try db.create(table: "tags", ifNotExists: true) { t in
            t.column("id", .text).primaryKey()
            t.column("name", .text).notNull().unique().collate(.nocase)
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tags_name ON tags(name)")

        // Note-Tags association table
        try db.create(table: "note_tags", ifNotExists: true) { t in
            t.column("note_id", .text).notNull()
            t.column("tag_id", .text).notNull()
            t.primaryKey(["note_id", "tag_id"])
            t.foreignKey(["note_id"], references: "notes", columns: ["id"], onDelete: .cascade)
            t.foreignKey(["tag_id"], references: "tags", columns: ["id"], onDelete: .cascade)
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_tags_note_id ON note_tags(note_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_tags_tag_id ON note_tags(tag_id)")

        // App state table
        try db.create(table: "app_state", ifNotExists: true) { t in
            t.column("key", .text).primaryKey()
            t.column("value", .text).notNull()
        }

        // Schema version table
        try db.create(table: "schema_version", ifNotExists: true) { t in
            t.column("version", .integer).primaryKey()
            t.column("applied_at", .integer).notNull()
            t.column("description", .text).notNull()
        }

        // Note sync state table
        try db.create(table: "note_sync_state", ifNotExists: true) { t in
            t.column("note_id", .text).notNull()
            t.column("sd_id", .text).notNull()
            t.column("vector_clock", .text).notNull()
            t.column("document_state", .blob).notNull()
            t.column("updated_at", .integer).notNull()
            t.primaryKey(["note_id", "sd_id"])
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_sync_state_sd_id ON note_sync_state(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_sync_state_updated_at ON note_sync_state(updated_at)")

        // Folder sync state table
        try db.create(table: "folder_sync_state", ifNotExists: true) { t in
            t.column("sd_id", .text).primaryKey()
            t.column("vector_clock", .text).notNull()
            t.column("document_state", .blob).notNull()
            t.column("updated_at", .integer).notNull()
        }

        // Activity log state table
        try db.create(table: "activity_log_state", ifNotExists: true) { t in
            t.column("sd_id", .text).notNull()
            t.column("instance_id", .text).notNull()
            t.column("last_offset", .integer).notNull()
            t.column("log_file", .text).notNull()
            t.primaryKey(["sd_id", "instance_id"])
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_activity_log_state_sd_id ON activity_log_state(sd_id)")

        // Images table
        try db.create(table: "images", ifNotExists: true) { t in
            t.column("id", .text).primaryKey()
            t.column("sd_id", .text).notNull()
            t.column("filename", .text).notNull()
            t.column("mime_type", .text).notNull()
            t.column("width", .integer)
            t.column("height", .integer)
            t.column("size", .integer).notNull()
            t.column("created", .integer).notNull()
            t.foreignKey(["sd_id"], references: "storage_dirs", columns: ["id"], onDelete: .cascade)
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_images_sd_id ON images(sd_id)")
    }

    /// Create FTS5 tables for v2 migration
    nonisolated private func createFTS5Tables(in db: Database) throws {
        // Create standalone FTS5 virtual table (not content-synced)
        // This is simpler than external content tables and avoids trigger complexity
        try db.execute(sql: """
            CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                note_id UNINDEXED,
                title,
                content
            )
        """)

        // Triggers to keep FTS index in sync with notes table
        try db.execute(sql: """
            CREATE TRIGGER IF NOT EXISTS notes_fts_insert AFTER INSERT ON notes BEGIN
                INSERT INTO notes_fts(note_id, title, content)
                VALUES (new.id, new.title, new.content_text);
            END
        """)

        try db.execute(sql: """
            CREATE TRIGGER IF NOT EXISTS notes_fts_delete AFTER DELETE ON notes BEGIN
                DELETE FROM notes_fts WHERE note_id = old.id;
            END
        """)

        try db.execute(sql: """
            CREATE TRIGGER IF NOT EXISTS notes_fts_update AFTER UPDATE ON notes BEGIN
                DELETE FROM notes_fts WHERE note_id = old.id;
                INSERT INTO notes_fts(note_id, title, content)
                VALUES (new.id, new.title, new.content_text);
            END
        """)
    }

    /// Remove UNIQUE constraint from storage_dirs.name for v3 migration
    nonisolated private func removeStorageDirsNameUnique(in db: Database) throws {
        // SQLite doesn't support DROP CONSTRAINT, so we recreate the table
        // Disable foreign key checks during table recreation
        try db.execute(sql: "PRAGMA foreign_keys = OFF")

        try db.execute(sql: """
            CREATE TABLE storage_dirs_new (
                id TEXT PRIMARY KEY NOT NULL,
                name TEXT NOT NULL,
                path TEXT NOT NULL UNIQUE,
                uuid TEXT,
                created INTEGER NOT NULL,
                is_active INTEGER NOT NULL DEFAULT 0
            )
        """)

        try db.execute(sql: """
            INSERT INTO storage_dirs_new (id, name, path, uuid, created, is_active)
            SELECT id, name, path, uuid, created, is_active FROM storage_dirs
        """)

        try db.execute(sql: "DROP TABLE storage_dirs")
        try db.execute(sql: "ALTER TABLE storage_dirs_new RENAME TO storage_dirs")

        // Recreate indexes
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_storage_dirs_is_active ON storage_dirs(is_active)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_storage_dirs_uuid ON storage_dirs(uuid)")

        // Re-enable foreign key checks
        try db.execute(sql: "PRAGMA foreign_keys = ON")
    }

    /// Create task tracking tables for v4 migration
    /// Extracted to separate function to keep runMigrations within SwiftLint limits
    nonisolated private func createTaskTrackingTables(in db: Database) throws {
        // Projects table
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY NOT NULL,
                sd_id TEXT NOT NULL,
                name TEXT NOT NULL,
                slug_prefix TEXT NOT NULL,
                description TEXT,
                default_folder_id TEXT,
                deleted INTEGER NOT NULL DEFAULT 0,
                created INTEGER NOT NULL,
                modified INTEGER NOT NULL
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_projects_sd_id ON projects(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_projects_slug_prefix ON projects(slug_prefix)")

        // Project states table
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS project_states (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                is_terminal INTEGER NOT NULL DEFAULT 0,
                "order" INTEGER NOT NULL,
                PRIMARY KEY (id, project_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_project_states_project_id ON project_states(project_id)")

        // Project types table
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS project_types (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                name TEXT NOT NULL,
                icon TEXT,
                "order" INTEGER NOT NULL,
                PRIMARY KEY (id, project_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_project_types_project_id ON project_types(project_id)")

        // Tasks table (references notes table)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS tasks (
                id TEXT PRIMARY KEY NOT NULL,
                project_id TEXT NOT NULL,
                state_id TEXT NOT NULL,
                type_id TEXT,
                priority INTEGER,
                parent_task_id TEXT,
                slug_short TEXT NOT NULL DEFAULT '',
                slug_full TEXT NOT NULL DEFAULT '',
                child_count INTEGER NOT NULL DEFAULT 0,
                blocker_count INTEGER NOT NULL DEFAULT 0,
                discovered_from_count INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (id) REFERENCES notes(id) ON DELETE CASCADE,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_state_id ON tasks(state_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_parent_task_id ON tasks(parent_task_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_project_state ON tasks(project_id, state_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_slug_short ON tasks(slug_short)")

        // Projects sync state table
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS projects_sync_state (
                sd_id TEXT PRIMARY KEY NOT NULL,
                last_synced_sequence INTEGER NOT NULL DEFAULT 0,
                last_sync_time INTEGER
            )
        """)
    }

    /// Update task slug columns from prefix/number to short/full strings for v5 migration
    nonisolated private func updateTaskSlugColumns(in db: Database) throws {
        // SQLite doesn't support DROP COLUMN easily, so we recreate the table
        // Disable foreign keys temporarily
        try db.execute(sql: "PRAGMA foreign_keys = OFF")

        // Create new tasks table with updated slug columns
        try db.execute(sql: """
            CREATE TABLE tasks_new (
                id TEXT PRIMARY KEY NOT NULL,
                project_id TEXT NOT NULL,
                state_id TEXT NOT NULL,
                type_id TEXT,
                priority INTEGER,
                color TEXT,
                parent_task_id TEXT,
                slug_short TEXT NOT NULL DEFAULT '',
                slug_full TEXT NOT NULL DEFAULT '',
                child_count INTEGER NOT NULL DEFAULT 0,
                blocker_count INTEGER NOT NULL DEFAULT 0,
                discovered_from_count INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (id) REFERENCES notes(id) ON DELETE CASCADE,
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )
        """)

        // Copy data from old table to new table (slug and color fields will be empty/null, will be repopulated on sync)
        try db.execute(sql: """
            INSERT INTO tasks_new (id, project_id, state_id, type_id, priority, color, parent_task_id,
                                   slug_short, slug_full, child_count, blocker_count, discovered_from_count)
            SELECT id, project_id, state_id, type_id, priority, NULL, parent_task_id,
                   '', '', child_count, blocker_count, discovered_from_count
            FROM tasks
        """)

        // Drop old table
        try db.execute(sql: "DROP TABLE tasks")

        // Rename new table
        try db.execute(sql: "ALTER TABLE tasks_new RENAME TO tasks")

        // Recreate indexes
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_state_id ON tasks(state_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_parent_task_id ON tasks(parent_task_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_project_state ON tasks(project_id, state_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_slug_short ON tasks(slug_short)")

        // Re-enable foreign keys
        try db.execute(sql: "PRAGMA foreign_keys = ON")
    }

    /// Create oEmbed cache tables for v6 migration
    /// Matches desktop schema for cache interoperability
    nonisolated private func createOEmbedCacheTables(in db: Database) throws {
        // Favicon cache - stores favicons as base64 data URLs
        try db.create(table: "favicon_cache", ifNotExists: true) { t in
            t.column("domain", .text).primaryKey()  // e.g., "youtube.com"
            t.column("data_url", .text).notNull()   // Base64 data URL
            t.column("fetched_at", .integer).notNull()  // Timestamp
        }

        // Thumbnail cache - stores preview images as base64 data URLs
        try db.create(table: "thumbnail_cache", ifNotExists: true) { t in
            t.column("url", .text).primaryKey()     // Original thumbnail URL
            t.column("data_url", .text).notNull()   // Base64 data URL
            t.column("size_bytes", .integer).notNull()  // For cache management
            t.column("fetched_at", .integer).notNull()  // Timestamp
        }
        // Index for cache cleanup queries (find old entries)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_thumbnail_cache_fetched_at ON thumbnail_cache(fetched_at)")

        // oEmbed fetch cache - stores raw JSON responses for deduplication
        try db.create(table: "oembed_fetch_cache", ifNotExists: true) { t in
            t.column("url", .text).primaryKey()     // URL being unfurled
            t.column("raw_json", .text).notNull()   // Complete JSON response
            t.column("fetched_at", .integer).notNull()  // Timestamp
        }
        // Index for cache expiry queries
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_oembed_fetch_cache_fetched_at ON oembed_fetch_cache(fetched_at)")
    }

    /// Create profile_presence_cache table for v7 migration
    nonisolated private func createProfilePresenceCacheTable(in db: Database) throws {
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS profile_presence_cache (
                profile_id TEXT NOT NULL,
                sd_id TEXT NOT NULL,
                profile_name TEXT,
                user TEXT,
                username TEXT,
                hostname TEXT,
                platform TEXT,
                app_version TEXT,
                last_updated INTEGER,
                cached_at INTEGER NOT NULL,
                instance_id TEXT,
                PRIMARY KEY (profile_id, sd_id)
            )
        """)

        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_profile_presence_cache_sd_id ON profile_presence_cache(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_profile_presence_cache_instance_id ON profile_presence_cache(instance_id, sd_id)")
    }

    /// Fix project_states and project_types to use composite primary keys for v8 migration
    nonisolated private func fixProjectCompositeKeys(in db: Database) throws {
        // Recreate project_states with composite primary key
        try db.execute(sql: "DROP TABLE IF EXISTS project_states")
        try db.execute(sql: """
            CREATE TABLE project_states (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                is_terminal INTEGER NOT NULL DEFAULT 0,
                "order" INTEGER NOT NULL,
                PRIMARY KEY (id, project_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_project_states_project_id ON project_states(project_id)")

        // Recreate project_types with composite primary key
        try db.execute(sql: "DROP TABLE IF EXISTS project_types")
        try db.execute(sql: """
            CREATE TABLE project_types (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                name TEXT NOT NULL,
                icon TEXT,
                "order" INTEGER NOT NULL,
                PRIMARY KEY (id, project_id),
                FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_project_types_project_id ON project_types(project_id)")

        NSLog("🔄 [DatabaseManager] Migration v8: Fixed project_states and project_types composite primary keys")
        NSLog("⚠️ [DatabaseManager] Note: Existing project states/types data was cleared - will be repopulated on next sync")
    }

    /// Migration v9: Migrate projects_sync_state to match desktop schema
    /// Replaces last_synced_sequence/last_sync_time with vector_clock/document_state/updated_at
    nonisolated private func migrateProjectsSyncStateToVectorClock(in db: Database) throws {
        try db.execute(sql: "DROP TABLE IF EXISTS projects_sync_state")
        try db.execute(sql: """
            CREATE TABLE projects_sync_state (
                sd_id TEXT PRIMARY KEY NOT NULL,
                vector_clock TEXT NOT NULL,
                document_state BLOB NOT NULL,
                updated_at INTEGER NOT NULL
            )
        """)
        NSLog("🔄 [DatabaseManager] Migration v9: Migrated projects_sync_state to vector_clock schema")
    }

    /// Create Kanban board tables for v10 migration
    nonisolated private func createKanbanBoardTables(in db: Database) throws {
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS project_boards (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                name TEXT NOT NULL,
                board_type TEXT NOT NULL DEFAULT 'state-based',
                sort_order INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (project_id, id)
            )
        """)

        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS project_board_columns (
                id TEXT NOT NULL,
                board_id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                name TEXT NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                color TEXT,
                state_id TEXT,
                filter_json TEXT,
                PRIMARY KEY (project_id, board_id, id)
            )
        """)

        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS task_board_positions (
                task_id TEXT NOT NULL,
                board_id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                column_id TEXT NOT NULL,
                position REAL NOT NULL DEFAULT 0,
                PRIMARY KEY (task_id, board_id)
            )
        """)

        NSLog("🔄 [DatabaseManager] Migration v10: Created Kanban board tables")
    }

    /// Migration v11: Add purged column to projects table
    nonisolated private func addProjectPurgedColumn(in db: Database) throws {
        try db.execute(sql: """
            ALTER TABLE projects ADD COLUMN purged INTEGER NOT NULL DEFAULT 0
        """)
        NSLog("🔄 [DatabaseManager] Migration v11: Added purged column to projects table")
    }

    /// Migration v13: Data flow ADR compliance
    /// Adds headings_json to notes, full comment tables, and task_relationships table
    /// See ADR/architecture/data-flow.md
    nonisolated private func createDataFlowCacheTables(in db: Database) throws {
        // 1. Add headings_json column to notes
        try db.execute(sql: "ALTER TABLE notes ADD COLUMN headings_json TEXT")

        // 2. Drop stub comment_threads table and recreate with full schema matching desktop
        try db.execute(sql: "DROP TABLE IF EXISTS comment_threads")
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS comment_threads (
                id TEXT PRIMARY KEY,
                note_id TEXT NOT NULL,
                anchor_start BLOB NOT NULL,
                anchor_end BLOB NOT NULL,
                original_text TEXT NOT NULL,
                author_id TEXT NOT NULL,
                author_name TEXT NOT NULL,
                author_handle TEXT NOT NULL,
                content TEXT NOT NULL,
                created INTEGER NOT NULL,
                modified INTEGER NOT NULL,
                resolved INTEGER NOT NULL DEFAULT 0,
                resolved_by TEXT,
                resolved_at INTEGER,
                FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_comment_threads_note_id ON comment_threads(note_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_comment_threads_resolved ON comment_threads(resolved)")

        // 3. Create comment_replies table matching desktop
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS comment_replies (
                id TEXT PRIMARY KEY,
                thread_id TEXT NOT NULL,
                author_id TEXT NOT NULL,
                author_name TEXT NOT NULL,
                author_handle TEXT NOT NULL,
                content TEXT NOT NULL,
                created INTEGER NOT NULL,
                modified INTEGER NOT NULL,
                FOREIGN KEY (thread_id) REFERENCES comment_threads(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_comment_replies_thread_id ON comment_replies(thread_id)")

        // 4. Create task_relationships table matching desktop
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS task_relationships (
                task_id TEXT NOT NULL,
                related_task_id TEXT NOT NULL,
                relationship_type TEXT NOT NULL CHECK (relationship_type IN ('blocks', 'discovered_from')),
                created INTEGER NOT NULL,
                PRIMARY KEY (task_id, related_task_id, relationship_type)
            )
        """)
        try db.execute(sql: """
            CREATE INDEX IF NOT EXISTS idx_task_relationships_related_task_id ON task_relationships(related_task_id)
        """)
        try db.execute(sql: """
            CREATE INDEX IF NOT EXISTS idx_task_relationships_type ON task_relationships(relationship_type)
        """)

        NSLog("🔄 [DatabaseManager] Migration v13: Added headings_json, comment tables, task_relationships")
    }

    // MARK: - v15: Add missing feature tables

    /// Migration v15: Add tables that exist on desktop but are missing from iOS
    /// Creates: note_links, checkboxes, users, note_moves, sequence_state,
    /// comment_reactions, task_sync_state, tasks_fts, attachments, smart_folder_item_positions
    /// Also adds notes.list_position column
    nonisolated private func createMissingFeatureTables(in db: Database) throws {
        // note_links (inter-note links)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS note_links (
                source_note_id TEXT NOT NULL,
                target_note_id TEXT NOT NULL,
                PRIMARY KEY (source_note_id, target_note_id),
                FOREIGN KEY (source_note_id) REFERENCES notes(id) ON DELETE CASCADE,
                FOREIGN KEY (target_note_id) REFERENCES notes(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_links_source ON note_links(source_note_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_links_target ON note_links(target_note_id)")

        // checkboxes (tri-state checkbox tracking)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS checkboxes (
                id TEXT PRIMARY KEY,
                note_id TEXT NOT NULL,
                state TEXT NOT NULL CHECK(state IN ('unchecked', 'checked', 'nope')),
                text TEXT NOT NULL,
                position INTEGER NOT NULL,
                created INTEGER NOT NULL,
                modified INTEGER NOT NULL,
                FOREIGN KEY (note_id) REFERENCES notes(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_checkboxes_note_id ON checkboxes(note_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_checkboxes_state ON checkboxes(state)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_checkboxes_modified ON checkboxes(modified)")

        // users
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                last_seen INTEGER NOT NULL
            )
        """)

        // note_moves (cross-SD move operations)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS note_moves (
                id TEXT PRIMARY KEY,
                note_id TEXT NOT NULL,
                source_sd_uuid TEXT NOT NULL,
                target_sd_uuid TEXT NOT NULL,
                target_folder_id TEXT,
                state TEXT NOT NULL,
                initiated_by TEXT NOT NULL,
                initiated_at INTEGER NOT NULL,
                last_modified INTEGER NOT NULL,
                source_sd_path TEXT,
                target_sd_path TEXT,
                error TEXT
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_moves_state ON note_moves(state)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_moves_note_id ON note_moves(note_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_moves_last_modified ON note_moves(last_modified)")

        // sequence_state (write position tracking)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS sequence_state (
                sd_id TEXT NOT NULL,
                document_id TEXT NOT NULL,
                current_sequence INTEGER NOT NULL,
                current_file TEXT NOT NULL,
                current_offset INTEGER NOT NULL,
                PRIMARY KEY (sd_id, document_id)
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_sequence_state_sd_id ON sequence_state(sd_id)")

        // comment_reactions
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS comment_reactions (
                id TEXT PRIMARY KEY,
                target_type TEXT NOT NULL CHECK(target_type IN ('thread', 'reply')),
                target_id TEXT NOT NULL,
                emoji TEXT NOT NULL,
                author_id TEXT NOT NULL,
                author_name TEXT NOT NULL,
                created INTEGER NOT NULL
            )
        """)
        try db.execute(sql: """
            CREATE INDEX IF NOT EXISTS idx_comment_reactions_target ON comment_reactions(target_type, target_id)
        """)

        // task_sync_state (CRDT sync for tasks)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS task_sync_state (
                task_id TEXT NOT NULL,
                sd_id TEXT NOT NULL,
                vector_clock TEXT NOT NULL,
                document_state BLOB NOT NULL,
                updated_at INTEGER NOT NULL,
                PRIMARY KEY (task_id, sd_id)
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_task_sync_state_sd_id ON task_sync_state(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_task_sync_state_updated_at ON task_sync_state(updated_at)")

        // tasks_fts (full-text search for tasks)
        try db.execute(sql: """
            CREATE VIRTUAL TABLE IF NOT EXISTS tasks_fts USING fts5(
                note_id UNINDEXED,
                title,
                content
            )
        """)

        // attachments (replaces images in v22+)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS attachments (
                id TEXT PRIMARY KEY,
                sd_id TEXT NOT NULL,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                type TEXT NOT NULL,
                size INTEGER NOT NULL,
                created INTEGER NOT NULL,
                deleted_at INTEGER,
                width INTEGER,
                height INTEGER,
                page_count INTEGER,
                pdf_title TEXT,
                pdf_author TEXT,
                duration REAL,
                codec TEXT,
                FOREIGN KEY (sd_id) REFERENCES storage_dirs(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_attachments_sd_id ON attachments(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_attachments_type ON attachments(type)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_attachments_mime_type ON attachments(mime_type)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_attachments_deleted_at ON attachments(deleted_at)")

        // smart_folder_item_positions
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS smart_folder_item_positions (
                smart_folder_id TEXT NOT NULL,
                item_id TEXT NOT NULL,
                item_type TEXT NOT NULL,
                position TEXT NOT NULL,
                PRIMARY KEY (smart_folder_id, item_id)
            )
        """)
        try db.execute(sql: """
            CREATE INDEX IF NOT EXISTS idx_smart_folder_item_positions_folder ON smart_folder_item_positions(smart_folder_id)
        """)

        // Add list_position column to notes
        try db.execute(sql: "ALTER TABLE notes ADD COLUMN list_position TEXT")

        NSLog("🔄 [DatabaseManager] Migration v15: Added 11 missing feature tables + notes.list_position")
    }

    // MARK: - v16: Rename kanban tables

    /// Migration v16: Rename project_boards → kanban_boards, project_board_columns → kanban_columns
    nonisolated private func renameKanbanTables(in db: Database) throws {
        try db.execute(sql: "PRAGMA foreign_keys = OFF")

        // Rename project_boards → kanban_boards
        try db.execute(sql: """
            CREATE TABLE kanban_boards (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                board_type TEXT NOT NULL CHECK (board_type IN ('state-based', 'custom')),
                sort_order INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (project_id, id)
            )
        """)
        try db.execute(sql: """
            INSERT INTO kanban_boards (id, project_id, name, board_type, sort_order)
            SELECT id, project_id, name, board_type, sort_order FROM project_boards
        """)
        try db.execute(sql: "DROP TABLE project_boards")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_kanban_boards_project_id ON kanban_boards(project_id)")

        // Rename project_board_columns → kanban_columns
        try db.execute(sql: """
            CREATE TABLE kanban_columns (
                id TEXT NOT NULL,
                board_id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                name TEXT NOT NULL,
                sort_order INTEGER NOT NULL,
                color TEXT,
                state_id TEXT,
                filter_json TEXT,
                PRIMARY KEY (project_id, board_id, id),
                FOREIGN KEY (project_id, board_id) REFERENCES kanban_boards(project_id, id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: """
            INSERT INTO kanban_columns (id, board_id, project_id, name, sort_order, color, state_id, filter_json)
            SELECT id, board_id, project_id, name, sort_order, color, state_id, filter_json FROM project_board_columns
        """)
        try db.execute(sql: "DROP TABLE project_board_columns")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_kanban_columns_board_id ON kanban_columns(project_id, board_id)")

        // Update task_board_positions FK references
        try db.execute(sql: """
            CREATE TABLE task_board_positions_new (
                task_id TEXT NOT NULL,
                board_id TEXT NOT NULL,
                project_id TEXT NOT NULL,
                column_id TEXT,
                position REAL NOT NULL,
                PRIMARY KEY (task_id, board_id),
                FOREIGN KEY (project_id, board_id) REFERENCES kanban_boards(project_id, id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: """
            INSERT INTO task_board_positions_new (task_id, board_id, project_id, column_id, position)
            SELECT task_id, board_id, project_id, column_id, position FROM task_board_positions
        """)
        try db.execute(sql: "DROP TABLE task_board_positions")
        try db.execute(sql: "ALTER TABLE task_board_positions_new RENAME TO task_board_positions")
        try db.execute(sql: """
            CREATE INDEX IF NOT EXISTS idx_task_board_positions_board ON task_board_positions(project_id, board_id)
        """)
        try db.execute(sql: """
            CREATE INDEX IF NOT EXISTS idx_task_board_positions_column ON task_board_positions(project_id, board_id, column_id)
        """)

        try db.execute(sql: "PRAGMA foreign_keys = ON")
        NSLog("🔄 [DatabaseManager] Migration v16: Renamed kanban tables (project_boards → kanban_boards, project_board_columns → kanban_columns)")
    }

    // MARK: - v17: Rename order columns

    /// Migration v17: Rename "order" → sort_order in project_states and project_types
    nonisolated private func renameOrderColumns(in db: Database) throws {
        try db.execute(sql: "PRAGMA foreign_keys = OFF")

        // Reconstruct project_states with sort_order
        try db.execute(sql: """
            CREATE TABLE project_states_new (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                color TEXT NOT NULL,
                is_terminal INTEGER NOT NULL DEFAULT 0,
                sort_order INTEGER NOT NULL,
                PRIMARY KEY (project_id, id)
            )
        """)
        try db.execute(sql: """
            INSERT INTO project_states_new (id, project_id, name, color, is_terminal, sort_order)
            SELECT id, project_id, name, color, is_terminal, "order" FROM project_states
        """)
        try db.execute(sql: "DROP TABLE project_states")
        try db.execute(sql: "ALTER TABLE project_states_new RENAME TO project_states")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_project_states_project_id ON project_states(project_id)")

        // Reconstruct project_types with sort_order
        try db.execute(sql: """
            CREATE TABLE project_types_new (
                id TEXT NOT NULL,
                project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                icon TEXT,
                sort_order INTEGER NOT NULL,
                PRIMARY KEY (project_id, id)
            )
        """)
        try db.execute(sql: """
            INSERT INTO project_types_new (id, project_id, name, icon, sort_order)
            SELECT id, project_id, name, icon, "order" FROM project_types
        """)
        try db.execute(sql: "DROP TABLE project_types")
        try db.execute(sql: "ALTER TABLE project_types_new RENAME TO project_types")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_project_types_project_id ON project_types(project_id)")

        try db.execute(sql: "PRAGMA foreign_keys = ON")
        NSLog("🔄 [DatabaseManager] Migration v17: Renamed order → sort_order in project_states and project_types")
    }

    // MARK: - v18: Reconstruct tasks table

    /// Migration v18: Reconstruct tasks table to match desktop schema
    /// Changes: PK id → note_id, adds position/list_position/created/modified columns
    /// Keeps iOS-specific columns: slug_short, slug_full, child_count, blocker_count, discovered_from_count
    nonisolated private func reconstructTasksTable(in db: Database) throws {
        try db.execute(sql: "PRAGMA foreign_keys = OFF")

        try db.execute(sql: """
            CREATE TABLE tasks_new (
                note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
                project_id TEXT NOT NULL REFERENCES projects(id),
                state_id TEXT NOT NULL,
                priority INTEGER,
                type_id TEXT,
                color TEXT,
                parent_task_id TEXT,
                position TEXT,
                list_position TEXT,
                created INTEGER NOT NULL,
                modified INTEGER NOT NULL,
                slug_short TEXT NOT NULL DEFAULT '',
                slug_full TEXT NOT NULL DEFAULT '',
                child_count INTEGER NOT NULL DEFAULT 0,
                blocker_count INTEGER NOT NULL DEFAULT 0,
                discovered_from_count INTEGER NOT NULL DEFAULT 0
            )
        """)

        // Copy data, populating created/modified from notes table
        try db.execute(sql: """
            INSERT INTO tasks_new (note_id, project_id, state_id, priority, type_id, color,
                                   parent_task_id, created, modified,
                                   slug_short, slug_full, child_count, blocker_count, discovered_from_count)
            SELECT t.id, t.project_id, t.state_id, t.priority, t.type_id, t.color,
                   t.parent_task_id,
                   COALESCE(n.created, CAST(strftime('%s', 'now') * 1000 AS INTEGER)),
                   COALESCE(n.modified, CAST(strftime('%s', 'now') * 1000 AS INTEGER)),
                   t.slug_short, t.slug_full, t.child_count, t.blocker_count, t.discovered_from_count
            FROM tasks t
            LEFT JOIN notes n ON t.id = n.id
        """)

        try db.execute(sql: "DROP TABLE tasks")
        try db.execute(sql: "ALTER TABLE tasks_new RENAME TO tasks")

        // Recreate indexes
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_state_id ON tasks(state_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_parent_task_id ON tasks(parent_task_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_modified ON tasks(modified)")

        // Create note_task_links table (depends on tasks.note_id PK)
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS note_task_links (
                source_note_id TEXT NOT NULL,
                target_task_id TEXT NOT NULL,
                PRIMARY KEY (source_note_id, target_task_id),
                FOREIGN KEY (source_note_id) REFERENCES notes(id) ON DELETE CASCADE,
                FOREIGN KEY (target_task_id) REFERENCES tasks(note_id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_task_links_source ON note_task_links(source_note_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_task_links_target ON note_task_links(target_task_id)")

        try db.execute(sql: "PRAGMA foreign_keys = ON")
        NSLog("🔄 [DatabaseManager] Migration v18: Reconstructed tasks table (id → note_id, added position/list_position/created/modified)")
    }

    // MARK: - v19: Projects unique constraint

    /// Migration v19: Add UNIQUE(sd_id, slug_prefix) constraint to projects
    ///
    /// Always includes sort_order in the reconstructed table (with DEFAULT 0).
    /// If the source table already has sort_order (e.g. from a retroactively applied v21),
    /// its values are copied; otherwise the column defaults to 0.
    nonisolated func addProjectsUniqueConstraint(in db: Database) throws {
        try db.execute(sql: "PRAGMA foreign_keys = OFF")

        let existingColumns = try db.columns(in: "projects").map(\.name)
        let hasSortOrder = existingColumns.contains("sort_order")

        try db.execute(sql: """
            CREATE TABLE projects_new (
                id TEXT PRIMARY KEY NOT NULL,
                sd_id TEXT NOT NULL,
                name TEXT NOT NULL,
                slug_prefix TEXT NOT NULL,
                description TEXT,
                default_folder_id TEXT,
                deleted INTEGER NOT NULL DEFAULT 0,
                purged INTEGER NOT NULL DEFAULT 0,
                created INTEGER NOT NULL,
                modified INTEGER NOT NULL,
                sort_order INTEGER NOT NULL DEFAULT 0,
                UNIQUE(sd_id, slug_prefix)
            )
        """)

        if hasSortOrder {
            try db.execute(sql: """
                INSERT INTO projects_new (id, sd_id, name, slug_prefix, description, default_folder_id,
                                          deleted, purged, created, modified, sort_order)
                SELECT id, sd_id, name, slug_prefix, description, default_folder_id,
                       deleted, purged, created, modified, sort_order
                FROM projects
            """)
        } else {
            try db.execute(sql: """
                INSERT INTO projects_new (id, sd_id, name, slug_prefix, description, default_folder_id,
                                          deleted, purged, created, modified)
                SELECT id, sd_id, name, slug_prefix, description, default_folder_id,
                       deleted, purged, created, modified
                FROM projects
            """)
        }

        try db.execute(sql: "DROP TABLE projects")
        try db.execute(sql: "ALTER TABLE projects_new RENAME TO projects")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_projects_sd_id ON projects(sd_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_projects_slug_prefix ON projects(slug_prefix)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_projects_deleted ON projects(deleted)")

        try db.execute(sql: "PRAGMA foreign_keys = ON")
        NSLog("🔄 [DatabaseManager] Migration v19: Added UNIQUE(sd_id, slug_prefix) constraint to projects")
    }

    // MARK: - v23: Repair missing sort_order on projects

    /// Migration v23: Re-add sort_order to projects if missing (repair for v19 reconstruction bug)
    nonisolated func repairMissingProjectSortOrder(in db: Database) throws {
        let columns = try db.columns(in: "projects").map(\.name)
        if !columns.contains("sort_order") {
            try db.execute(sql: "ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0")
        }
        NSLog("🔄 [DatabaseManager] Migration v23: Repaired missing sort_order on projects")
    }

    nonisolated private func createSmartFolderTables(in db: Database) throws {
        // Smart folders table
        try db.create(table: "smart_folders", ifNotExists: true) { t in
            t.column("id", .text).primaryKey()
            t.column("sd_id", .text).notNull()
            t.column("name", .text).notNull()
            t.column("icon", .text).notNull()
            t.column("filter_json", .text).notNull()
            t.column("sort_json", .text).notNull()
            t.column("created", .integer).notNull()
            t.column("modified", .integer).notNull()
            t.column("deleted", .integer).notNull().defaults(to: 0)
        }
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_smart_folders_sd_id ON smart_folders(sd_id)")

        // Smart folder sync state table
        try db.create(table: "smart_folder_sync_state", ifNotExists: true) { t in
            t.column("sd_id", .text).primaryKey()
            t.column("vector_clock", .text).notNull()
            t.column("document_state", .blob).notNull()
            t.column("updated_at", .integer).notNull()
        }

        NSLog("🔄 [DatabaseManager] Migration v14: Created smart folder tables")
    }

    // MARK: - v20: Remove task color column

    /// Migration v20: Remove color column from tasks table
    /// Uses table reconstruction (SQLite doesn't reliably support DROP COLUMN on older iOS)
    nonisolated private func removeTaskColorColumn(in db: Database) throws {
        try db.execute(sql: "PRAGMA foreign_keys = OFF")

        try db.execute(sql: """
            CREATE TABLE tasks_new (
                note_id TEXT PRIMARY KEY REFERENCES notes(id) ON DELETE CASCADE,
                project_id TEXT NOT NULL REFERENCES projects(id),
                state_id TEXT NOT NULL,
                priority INTEGER,
                type_id TEXT,
                parent_task_id TEXT,
                position TEXT,
                list_position TEXT,
                created INTEGER NOT NULL,
                modified INTEGER NOT NULL,
                slug_short TEXT NOT NULL DEFAULT '',
                slug_full TEXT NOT NULL DEFAULT '',
                child_count INTEGER NOT NULL DEFAULT 0,
                blocker_count INTEGER NOT NULL DEFAULT 0,
                discovered_from_count INTEGER NOT NULL DEFAULT 0
            )
        """)

        try db.execute(sql: """
            INSERT INTO tasks_new (note_id, project_id, state_id, priority, type_id,
                                   parent_task_id, position, list_position, created, modified,
                                   slug_short, slug_full, child_count, blocker_count, discovered_from_count)
            SELECT note_id, project_id, state_id, priority, type_id,
                   parent_task_id, position, list_position, created, modified,
                   slug_short, slug_full, child_count, blocker_count, discovered_from_count
            FROM tasks
        """)

        try db.execute(sql: "DROP TABLE tasks")
        try db.execute(sql: "ALTER TABLE tasks_new RENAME TO tasks")

        // Recreate indexes
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_project_id ON tasks(project_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_state_id ON tasks(state_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_parent_task_id ON tasks(parent_task_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_tasks_modified ON tasks(modified)")

        try db.execute(sql: "PRAGMA foreign_keys = ON")
        NSLog("🔄 [DatabaseManager] Migration v20: Removed color column from tasks table")
    }

    /// Migration v22: Add assignee_id column to tasks
    nonisolated private func addTaskAssigneeIdColumn(in db: Database) throws {
        let columns = try db.columns(in: "tasks").map(\.name)
        if !columns.contains("assignee_id") {
            try db.execute(sql: "ALTER TABLE tasks ADD COLUMN assignee_id TEXT")
        }
        NSLog("🔄 [DatabaseManager] Migration v22: Added assignee_id to tasks")
    }

    /// Migration v21: Add sort_order column to projects and smart_folders for user-defined ordering
    nonisolated private func addSortOrderColumns(in db: Database) throws {
        // Add sort_order to projects if it doesn't exist
        let projectColumns = try db.columns(in: "projects").map(\.name)
        if !projectColumns.contains("sort_order") {
            try db.execute(sql: "ALTER TABLE projects ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0")
        }

        // Add sort_order to smart_folders if it doesn't exist
        let sfColumns = try db.columns(in: "smart_folders").map(\.name)
        if !sfColumns.contains("sort_order") {
            try db.execute(sql: "ALTER TABLE smart_folders ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0")
        }

        NSLog("🔄 [DatabaseManager] Migration v21: Added sort_order to projects and smart_folders")
    }

    /// Migration v37: Add kanban_columns.sort_json (nil = unsorted). Idempotent.
    nonisolated func addKanbanColumnSortJson(in db: Database) throws {
        let columns = try db.columns(in: "kanban_columns").map(\.name)
        if !columns.contains("sort_json") {
            try db.execute(sql: "ALTER TABLE kanban_columns ADD COLUMN sort_json TEXT")
        }
    }

    /// Migration v25: Add note_folder_links table for [[F:folderId|path]] folder link tracking
    nonisolated func addNoteFolderLinksTable(in db: Database) throws {
        try db.execute(sql: """
            CREATE TABLE IF NOT EXISTS note_folder_links (
                source_note_id TEXT NOT NULL,
                target_folder_id TEXT NOT NULL,
                PRIMARY KEY (source_note_id, target_folder_id),
                FOREIGN KEY (source_note_id) REFERENCES notes(id) ON DELETE CASCADE,
                FOREIGN KEY (target_folder_id) REFERENCES folders(id) ON DELETE CASCADE
            )
        """)
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_folder_links_source ON note_folder_links(source_note_id)")
        try db.execute(sql: "CREATE INDEX IF NOT EXISTS idx_note_folder_links_target ON note_folder_links(target_folder_id)")
        NSLog("🔄 [DatabaseManager] Migration v25: Added note_folder_links table for folder link tracking")
    }

    /// Migration v27: Backfill note_tags from inline content hashtags for all existing notes.
    nonisolated private func backfillNoteTagsFromContent(in db: Database) throws {
        // Tag name → tag ID cache for this migration
        var tagIdByName: [String: String] = [:]

        // Load existing tags to avoid duplicates
        let existingTags = try Row.fetchAll(db, sql: "SELECT id, name FROM tags")
        for row in existingTags {
            tagIdByName[row["name"]] = row["id"]
        }

        let notes = try Row.fetchAll(db, sql: "SELECT id, title, content_text FROM notes WHERE deleted = 0")
        var noteCount = 0

        for note in notes {
            let noteId: String = note["id"]
            let title: String = note["title"] ?? ""
            let contentText: String = note["content_text"] ?? ""
            let tagNames = TagExtractor.extractTags(from: title + " " + contentText)
            guard !tagNames.isEmpty else { continue }

            // Delete existing auto-extracted tags for this note (from prior partial runs)
            try db.execute(sql: "DELETE FROM note_tags WHERE note_id = ?", arguments: [noteId])

            for name in tagNames {
                let tagId: String
                if let existing = tagIdByName[name] {
                    tagId = existing
                } else {
                    let newId = Base32IdGenerator.generate()
                    try db.execute(sql: "INSERT OR IGNORE INTO tags (id, name) VALUES (?, ?)", arguments: [newId, name])
                    tagIdByName[name] = newId
                    tagId = newId
                }
                try db.execute(
                    sql: "INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)",
                    arguments: [noteId, tagId]
                )
            }
            noteCount += 1
        }

        NSLog("🔄 [DatabaseManager] Backfilled note_tags for \(noteCount) notes (title+content)")
    }
}

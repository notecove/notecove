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
}

import Foundation
import GRDB

/// Errors that can occur during database operations
enum DatabaseError: Error, LocalizedError {
    case notInitialized

    var errorDescription: String? {
        switch self {
        case .notInitialized:
            return "Database not initialized"
        }
    }
}

/// Database manager for NoteCove
/// Wraps GRDB database operations and provides typed access to records
@MainActor
final class DatabaseManager: ObservableObject { // swiftlint:disable:this type_body_length
    /// Shared instance for the app
    static let shared = DatabaseManager()

    /// The database connection pool
    private var dbPool: DatabasePool?

    /// Database file URL
    private var databaseURL: URL?

    private init() {}

    // MARK: - Database Setup

    /// Initialize the database at the specified URL
    /// - Parameter url: URL for the database file
    func setupDatabase(at url: URL) throws {
        databaseURL = url

        // Configure the database
        var config = Configuration()
        config.prepareDatabase { db in
            // Enable foreign keys
            try db.execute(sql: "PRAGMA foreign_keys = ON")
        }

        // Create the database pool
        dbPool = try DatabasePool(path: url.path, configuration: config)

        // Run migrations
        try runMigrations()
    }

    /// Get the database pool (throws if not initialized)
    var pool: DatabasePool {
        guard let dbPool else {
            fatalError("Database not initialized. Call setupDatabase(at:) first.")
        }
        return dbPool
    }

    /// Check if database is initialized
    var isInitialized: Bool {
        dbPool != nil
    }

    /// Get the database file path
    var databasePath: String {
        databaseURL?.path ?? ""
    }

    // MARK: - Migrations

    private func runMigrations() throws {
        guard let dbPool else { return }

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

        try migrator.migrate(dbPool)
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

    // MARK: - Note Operations

    /// Fetch a single note by ID
    func getNote(id: String) throws -> NoteRecord? {
        try pool.read { db in
            try NoteRecord.fetchOne(db, key: id)
        }
    }

    /// Fetch notes by folder (for folder view)
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesByFolder(folderId)
    func getNotesByFolder(folderId: String?) throws -> [NoteRecord] {
        try pool.read { db in
            if let folderId {
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.id
                    WHERE n.deleted = 0 AND t.id IS NULL AND n.folder_id = ?
                    ORDER BY n.pinned DESC, n.modified DESC
                """, arguments: [folderId])
            } else {
                // folderId is nil means root level notes (no folder)
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.id
                    WHERE n.deleted = 0 AND t.id IS NULL AND n.folder_id IS NULL
                    ORDER BY n.pinned DESC, n.modified DESC
                """)
            }
        }
    }

    /// Fetch all notes in a storage directory (for "All Notes" view)
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesBySd(sdId)
    func getNotesBySd(sdId: String) throws -> [NoteRecord] {
        try pool.read { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.id
                WHERE n.deleted = 0 AND t.id IS NULL AND n.sd_id = ?
                ORDER BY n.pinned DESC, n.modified DESC
            """, arguments: [sdId])
        }
    }

    /// Fetch all notes across all SDs (for global "All Notes" view)
    /// Excludes notes that are actually tasks
    func getAllNotes() throws -> [NoteRecord] {
        try pool.read { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.id
                WHERE n.deleted = 0 AND t.id IS NULL
                ORDER BY n.pinned DESC, n.modified DESC
            """)
        }
    }

    /// Fetch all note IDs for a storage directory (lightweight, for reconciliation)
    func getNoteIds(sdId: String) throws -> Set<String> {
        try pool.read { db in
            let ids = try String.fetchAll(db, sql: """
                SELECT id FROM notes WHERE sd_id = ? AND deleted = 0
            """, arguments: [sdId])
            return Set(ids)
        }
    }

    /// Fetch all task IDs (lightweight, for reconciliation)
    func getTaskIds() throws -> Set<String> {
        try pool.read { db in
            let ids = try String.fetchAll(db, sql: """
                SELECT t.id FROM tasks t
                INNER JOIN notes n ON t.id = n.id
                WHERE n.deleted = 0
            """)
            return Set(ids)
        }
    }

    /// Legacy method - use getNotesByFolder, getNotesBySd, or getAllNotes instead
    func fetchNotes(folderId: String? = nil, sdId: String? = nil, includeDeleted: Bool = false) throws -> [NoteRecord] {
        try pool.read { db in
            var request = NoteRecord.all()
            if !includeDeleted {
                request = request.filter(NoteRecord.Columns.deleted == false)
            }
            if let folderId {
                request = request.filter(NoteRecord.Columns.folderId == folderId)
            }
            if let sdId {
                request = request.filter(NoteRecord.Columns.sdId == sdId)
            }
            return try request
                .order(NoteRecord.Columns.pinned.desc, NoteRecord.Columns.modified.desc)
                .fetchAll(db)
        }
    }

    /// Fetch a single note by ID
    func fetchNote(id: String) throws -> NoteRecord? {
        try pool.read { db in
            try NoteRecord.fetchOne(db, key: id)
        }
    }

    /// Insert or update a note
    func upsertNote(_ note: NoteRecord) throws {
        try pool.write { db in
            try note.save(db)
        }
    }

    /// Delete a note (soft delete)
    func softDeleteNote(id: String) throws {
        try pool.write { db in
            if var note = try NoteRecord.fetchOne(db, key: id) {
                note.deleted = true
                try note.update(db)
            }
        }
    }

    /// Permanently delete a note from the database (hard delete)
    func deleteNote(id: String) throws {
        try pool.write { db in
            try db.execute(sql: "DELETE FROM notes WHERE id = ?", arguments: [id])
        }
    }

    /// Update only the modified timestamp for a note
    /// This is a lightweight operation for local auto-saves that doesn't require
    /// loading the full CRDT state just to extract title
    func updateNoteModifiedTimestamp(id: String) throws {
        try pool.write { db in
            let modified = Int64(Date().timeIntervalSince1970 * 1000)
            try db.execute(
                sql: "UPDATE notes SET modified = ? WHERE id = ?",
                arguments: [modified, id]
            )
        }
    }

    // MARK: - Folder Operations

    /// Fetch all folders
    func fetchFolders(sdId: String? = nil, includeDeleted: Bool = false) throws -> [FolderRecord] {
        try pool.read { db in
            var request = FolderRecord.all()
            if !includeDeleted {
                request = request.filter(FolderRecord.Columns.deleted == false)
            }
            if let sdId {
                request = request.filter(FolderRecord.Columns.sdId == sdId)
            }
            return try request
                .order(FolderRecord.Columns.order.asc)
                .fetchAll(db)
        }
    }

    /// Fetch a single folder by ID
    func fetchFolder(id: String) throws -> FolderRecord? {
        try pool.read { db in
            try FolderRecord.fetchOne(db, key: id)
        }
    }

    /// Insert or update a folder
    func upsertFolder(_ folder: FolderRecord) throws {
        try pool.write { db in
            try folder.save(db)
        }
    }

    // MARK: - Storage Directory Operations

    /// Fetch all storage directories
    func fetchStorageDirs() throws -> [StorageDirRecord] {
        guard isInitialized else {
            return []
        }
        return try pool.read { db in
            try StorageDirRecord.fetchAll(db)
        }
    }

    /// Fetch the active storage directory
    func fetchActiveStorageDir() throws -> StorageDirRecord? {
        guard isInitialized else {
            return nil
        }
        return try pool.read { db in
            try StorageDirRecord
                .filter(StorageDirRecord.Columns.isActive == true)
                .fetchOne(db)
        }
    }

    /// Set a storage directory as active (deactivates others)
    func setActiveStorageDir(id: String) throws {
        try pool.write { db in
            // Deactivate all
            try db.execute(sql: "UPDATE storage_dirs SET is_active = 0")
            // Activate the specified one
            try db.execute(sql: "UPDATE storage_dirs SET is_active = 1 WHERE id = ?", arguments: [id])
        }
    }

    /// Insert or update a storage directory
    func upsertStorageDir(_ sd: StorageDirRecord) throws {
        NSLog("[DatabaseManager] upsertStorageDir called for: %@ (%@), isInitialized: %@",
              sd.id, sd.name, isInitialized ? "YES" : "NO")
        guard isInitialized else {
            NSLog("[DatabaseManager] ERROR: Cannot upsert storage dir - database not initialized!")
            throw DatabaseError.notInitialized
        }
        do {
            try pool.write { db in
                try sd.save(db)
            }
            NSLog("[DatabaseManager] Successfully saved storage dir: %@ (%@)", sd.id, sd.name)
        } catch {
            NSLog("[DatabaseManager] Failed to save storage dir %@: %@", sd.id, error.localizedDescription)
            throw error
        }
    }

    /// Fetch a single storage directory by ID
    func fetchStorageDir(id: String) throws -> StorageDirRecord? {
        guard isInitialized else {
            return nil
        }
        return try pool.read { db in
            try StorageDirRecord.fetchOne(db, key: id)
        }
    }

    /// Delete a storage directory record
    /// Note: This only removes the database record, not the actual files
    func deleteStorageDir(id: String) throws {
        guard isInitialized else {
            return
        }
        try pool.write { db in
            try db.execute(sql: "DELETE FROM storage_dirs WHERE id = ?", arguments: [id])
        }
    }

    // MARK: - App State Operations

    /// Get an app state value
    func getAppState(key: AppStateKey) throws -> String? {
        try pool.read { db in
            try AppStateRecord
                .filter(AppStateRecord.Columns.key == key.rawValue)
                .fetchOne(db)?
                .value
        }
    }

    /// Set an app state value
    func setAppState(key: AppStateKey, value: String) throws {
        try pool.write { db in
            let record = AppStateRecord(key: key.rawValue, value: value)
            try record.save(db)
        }
    }

    // MARK: - Profile Presence Cache Operations

    /// Upsert a profile presence cache entry
    func upsertProfilePresence(_ presence: CachedProfilePresence) throws {
        try pool.write { db in
            try db.execute(sql: """
                INSERT INTO profile_presence_cache (
                    profile_id, sd_id, profile_name, user, username, hostname,
                    platform, app_version, last_updated, cached_at, instance_id
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (profile_id, sd_id) DO UPDATE SET
                    profile_name = excluded.profile_name,
                    user = excluded.user,
                    username = excluded.username,
                    hostname = excluded.hostname,
                    platform = excluded.platform,
                    app_version = excluded.app_version,
                    last_updated = excluded.last_updated,
                    cached_at = excluded.cached_at,
                    instance_id = excluded.instance_id
            """, arguments: [
                presence.profileId,
                presence.sdId,
                presence.profileName,
                presence.user,
                presence.username,
                presence.hostname,
                presence.platform,
                presence.appVersion,
                presence.lastUpdated.map { Int64($0.timeIntervalSince1970 * 1000) },
                Int64(presence.cachedAt.timeIntervalSince1970 * 1000),
                presence.instanceId
            ])
        }
    }

    /// Get profile presence by profileId and sdId
    func getProfilePresence(profileId: String, sdId: String) throws -> CachedProfilePresence? {
        try pool.read { db in
            let row = try Row.fetchOne(db, sql: """
                SELECT * FROM profile_presence_cache
                WHERE profile_id = ? AND sd_id = ?
            """, arguments: [profileId, sdId])

            return row.map { row in
                var dict: [String: Any] = [:]
                for (column, _) in row {
                    dict[column] = row[column]
                }
                return CachedProfilePresence(row: dict)
            }
        }
    }

    /// Get all profile presences for a storage directory
    func getProfilePresencesBySd(sdId: String) throws -> [CachedProfilePresence] {
        try pool.read { db in
            let rows = try Row.fetchAll(db, sql: """
                SELECT * FROM profile_presence_cache
                WHERE sd_id = ?
            """, arguments: [sdId])

            return rows.map { row in
                var dict: [String: Any] = [:]
                for (column, _) in row {
                    dict[column] = row[column]
                }
                return CachedProfilePresence(row: dict)
            }
        }
    }

    /// Get all profile presences
    func getAllProfilePresences() throws -> [CachedProfilePresence] {
        try pool.read { db in
            let rows = try Row.fetchAll(db, sql: "SELECT * FROM profile_presence_cache")
            return rows.map { row in
                var dict: [String: Any] = [:]
                for (column, _) in row {
                    dict[column] = row[column]
                }
                return CachedProfilePresence(row: dict)
            }
        }
    }

    /// Clear profile presence cache for a storage directory (for testing)
    func clearProfilePresenceCache(sdId: String) throws {
        try pool.write { db in
            try db.execute(sql: "DELETE FROM profile_presence_cache WHERE sd_id = ?", arguments: [sdId])
        }
    }

    /// Clear all profile presence cache (for testing)
    func clearAllProfilePresenceCache() throws {
        try pool.write { db in
            try db.execute(sql: "DELETE FROM profile_presence_cache")
        }
    }

    // MARK: - Search Operations

    /// Search notes using FTS5
    func searchNotes(query: String, limit: Int = 50) throws -> [SearchResult] {
        try pool.read { db in
            // Escape FTS5 query for safety - wrap in quotes for phrase search
            let escapedQuery = query.replacingOccurrences(of: "\"", with: "\"\"")

            let sql = """
                SELECT
                    notes.id AS note_id,
                    notes.title,
                    snippet(notes_fts, -1, '<mark>', '</mark>', '...', 32) AS snippet,
                    bm25(notes_fts) AS rank
                FROM notes_fts
                JOIN notes ON notes.id = notes_fts.note_id
                WHERE notes_fts MATCH ?
                  AND notes.deleted = 0
                ORDER BY rank
                LIMIT ?
            """

            return try SearchResult.fetchAll(db, sql: sql, arguments: ["\"\(escapedQuery)\"*", limit])
        }
    }

    /// Search notes using FTS5 and return full note records with snippets
    /// Returns notes with searchSnippet and searchRank populated
    func searchNotesFullRecords(query: String, folderId: String? = nil, searchDeleted: Bool = false, limit: Int = 50) throws -> [NoteWithSearchInfo] {
        try pool.read { db in
            // Escape FTS5 query for safety - wrap in quotes for phrase search
            let escapedQuery = query.replacingOccurrences(of: "\"", with: "\"\"")

            var sql = """
                SELECT
                    notes.*,
                    snippet(notes_fts, -1, '<mark>', '</mark>', '...', 32) AS search_snippet,
                    bm25(notes_fts) AS search_rank
                FROM notes_fts
                JOIN notes ON notes.id = notes_fts.note_id
                WHERE notes_fts MATCH ?
                  AND notes.deleted = ?
            """

            var arguments: [any DatabaseValueConvertible] = ["\"\(escapedQuery)\"*", searchDeleted ? 1 : 0]

            // Optionally filter by folder
            if let folderId {
                sql += " AND notes.folder_id = ?"
                arguments.append(folderId)
            }

            sql += " ORDER BY search_rank LIMIT ?"
            arguments.append(limit)

            return try NoteWithSearchInfo.fetchAll(db, sql: sql, arguments: StatementArguments(arguments))
        }
    }

    // MARK: - Note Sync State Operations

    /// Fetch the cached sync state for a note
    func fetchNoteSyncState(noteId: String, sdId: String) throws -> NoteSyncStateRecord? {
        try pool.read { db in
            try NoteSyncStateRecord
                .filter(NoteSyncStateRecord.Columns.noteId == noteId)
                .filter(NoteSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Save or update the sync state for a note
    func saveNoteSyncState(_ record: NoteSyncStateRecord) throws {
        try pool.write { db in
            try record.save(db)
        }
    }

    /// Delete the sync state for a note (e.g., when note is deleted or cache is invalidated)
    func deleteNoteSyncState(noteId: String, sdId: String) throws {
        try pool.write { db in
            try db.execute(
                sql: "DELETE FROM note_sync_state WHERE note_id = ? AND sd_id = ?",
                arguments: [noteId, sdId]
            )
        }
    }

    // MARK: - Activity Log State

    /// Fetch all activity log watermarks for a storage directory
    func fetchActivityWatermarks(sdId: String) throws -> [ActivityLogStateRecord] {
        try pool.read { db in
            try ActivityLogStateRecord
                .filter(ActivityLogStateRecord.Columns.sdId == sdId)
                .fetchAll(db)
        }
    }

    /// Save or update an activity log watermark
    func saveActivityWatermark(sdId: String, instanceId: String, lineCount: Int64) throws {
        try pool.write { db in
            let record = ActivityLogStateRecord(
                sdId: sdId,
                instanceId: instanceId,
                lastOffset: lineCount,
                logFile: "" // We track by line count, not file offset
            )
            try record.save(db)
        }
    }

    /// Delete all activity watermarks for a storage directory (e.g., when SD is removed)
    func deleteActivityWatermarks(sdId: String) throws {
        try pool.write { db in
            try db.execute(
                sql: "DELETE FROM activity_log_state WHERE sd_id = ?",
                arguments: [sdId]
            )
        }
    }

    // MARK: - Bulk Operations

    /// Clear all cached data (for re-sync from CRDT)
    func clearCache() throws {
        try pool.write { db in
            // Delete tasks first (foreign key constraint)
            try db.execute(sql: "DELETE FROM tasks")
            try db.execute(sql: "DELETE FROM notes")
            try db.execute(sql: "DELETE FROM folders")
            // Clear projects and related tables
            try db.execute(sql: "DELETE FROM project_boards")
            try db.execute(sql: "DELETE FROM project_board_columns")
            try db.execute(sql: "DELETE FROM project_types")
            try db.execute(sql: "DELETE FROM project_states")
            try db.execute(sql: "DELETE FROM projects")
            // Clear sync state
            try db.execute(sql: "DELETE FROM note_sync_state")
            try db.execute(sql: "DELETE FROM folder_sync_state")
            try db.execute(sql: "DELETE FROM projects_sync_state")
        }
    }

    /// Get database statistics
    func getStats() throws -> DatabaseStats {
        try pool.read { db in
            let noteCount = try NoteRecord.filter(NoteRecord.Columns.deleted == false).fetchCount(db)
            let folderCount = try FolderRecord.filter(FolderRecord.Columns.deleted == false).fetchCount(db)
            let sdCount = try StorageDirRecord.fetchCount(db)
            return DatabaseStats(noteCount: noteCount, folderCount: folderCount, sdCount: sdCount)
        }
    }

    /// Get row count for a table (for debug purposes)
    func getRowCount(tableName: String) throws -> Int {
        try pool.read { db in
            // Sanitize table name to prevent SQL injection
            let validTables = ["notes", "notes_fts", "folders", "storage_dirs", "tags", "note_tags",
                               "app_state", "schema_version", "note_sync_state", "folder_sync_state",
                               "activity_log_state", "images"]
            guard validTables.contains(tableName) else {
                return 0
            }
            let count = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM \(tableName)")
            return count ?? 0
        }
    }

    // MARK: - Database Observation

    /// Observe notes in a specific folder
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesByFolder observation
    func observeNotesByFolder(folderId: String?) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            if let folderId {
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.id
                    WHERE n.deleted = 0 AND t.id IS NULL AND n.folder_id = ?
                    ORDER BY n.pinned DESC, n.modified DESC
                """, arguments: [folderId])
            } else {
                return try NoteRecord.fetchAll(db, sql: """
                    SELECT n.* FROM notes n
                    LEFT JOIN tasks t ON n.id = t.id
                    WHERE n.deleted = 0 AND t.id IS NULL AND n.folder_id IS NULL
                    ORDER BY n.pinned DESC, n.modified DESC
                """)
            }
        }
    }

    /// Observe all notes in a storage directory
    /// Excludes notes that are actually tasks
    /// Desktop equivalent: getNotesBySd observation
    func observeNotesBySd(sdId: String) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.id
                WHERE n.deleted = 0 AND t.id IS NULL AND n.sd_id = ?
                ORDER BY n.pinned DESC, n.modified DESC
            """, arguments: [sdId])
        }
    }

    /// Observe all notes across all SDs
    /// Excludes notes that are actually tasks
    func observeAllNotes() -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.id
                WHERE n.deleted = 0 AND t.id IS NULL
                ORDER BY n.pinned DESC, n.modified DESC
            """)
        }
    }

    /// Observe deleted notes (Recently Deleted folder)
    /// Excludes notes that are actually tasks (those with a corresponding tasks table entry)
    func observeDeletedNotes() -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            // Use SQL to exclude notes that have a task record
            // This prevents tasks from appearing in both the notes and tasks lists
            try NoteRecord.fetchAll(db, sql: """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.id
                WHERE n.deleted = 1 AND t.id IS NULL
                ORDER BY n.modified DESC
            """)
        }
    }

    /// Legacy observation method - use specific observe methods instead
    /// Excludes notes that are actually tasks (those with a corresponding tasks table entry)
    func observeNotes(folderId: String? = nil, sdId: String? = nil) -> ValueObservation<ValueReducers.Fetch<[NoteRecord]>> {
        ValueObservation.tracking { db in
            // Build SQL query to exclude notes that have a task record
            var conditions = ["n.deleted = 0", "t.id IS NULL"]
            var arguments: [DatabaseValueConvertible] = []

            if let folderId {
                conditions.append("n.folder_id = ?")
                arguments.append(folderId)
            }
            if let sdId {
                conditions.append("n.sd_id = ?")
                arguments.append(sdId)
            }

            let whereClause = conditions.joined(separator: " AND ")
            let sql = """
                SELECT n.* FROM notes n
                LEFT JOIN tasks t ON n.id = t.id
                WHERE \(whereClause)
                ORDER BY n.pinned DESC, n.modified DESC
            """

            return try NoteRecord.fetchAll(db, sql: sql, arguments: StatementArguments(arguments))
        }
    }

    /// Observe folders for reactive updates
    func observeFolders(sdId: String? = nil) -> ValueObservation<ValueReducers.Fetch<[FolderRecord]>> {
        ValueObservation.tracking { db in
            var request = FolderRecord.filter(FolderRecord.Columns.deleted == false)
            if let sdId {
                request = request.filter(FolderRecord.Columns.sdId == sdId)
            }
            return try request
                .order(FolderRecord.Columns.order.asc)
                .fetchAll(db)
        }
    }

    // MARK: - Project Operations

    /// Fetch all projects for a storage directory
    func getProjects(sdId: String) throws -> [ProjectRecord] {
        try pool.read { db in
            try ProjectRecord
                .filter(ProjectRecord.Columns.deleted == false)
                .filter(ProjectRecord.Columns.purged == false)
                .filter(ProjectRecord.Columns.sdId == sdId)
                .order(ProjectRecord.Columns.name.asc)
                .fetchAll(db)
        }
    }

    /// Fetch a single project by ID
    func getProject(id: String) throws -> ProjectRecord? {
        try pool.read { db in
            try ProjectRecord
                .filter(ProjectRecord.Columns.id == id)
                .fetchOne(db)
        }
    }

    /// Fetch a fully populated Project (with states, types, and boards) by ID
    func getFullProject(id: String) throws -> Project? {
        guard let record = try getProject(id: id) else { return nil }
        var project = Project(from: record)
        project.states = (try? getProjectStates(projectId: id)) ?? []
        project.types = (try? getProjectTypes(projectId: id)) ?? []
        project.boards = (try? getProjectBoards(projectId: id)) ?? []
        return project
    }

    /// Save or update a project
    func saveProject(_ project: Project) throws {
        NSLog("💾 [DatabaseManager] Saving project: '\(project.name)' (id: \(project.id), sdId: \(project.sdId))")
        try pool.write { db in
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
                modified: Int64(project.modifiedAt.timeIntervalSince1970 * 1000)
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
                    order: state.order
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
                    order: type.order
                )
                try typeRecord.insert(db)
            }

            // Save boards (delete existing and re-insert)
            try db.execute(sql: "DELETE FROM project_board_columns WHERE project_id = ?", arguments: [project.id])
            try db.execute(sql: "DELETE FROM project_boards WHERE project_id = ?", arguments: [project.id])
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
                        sortOrder: column.order,
                        color: column.color,
                        stateId: column.stateId,
                        filterJson: column.filter
                    )
                    try colRecord.insert(db)
                }
            }

            NSLog("✅ [DatabaseManager] Saved \(project.states.count) states, \(project.types.count) types, \(project.boards.count) boards for project '\(project.name)'")
        }
    }

    /// Get all task IDs for a project (including soft-deleted tasks)
    func getTaskIdsForProject(projectId: String) throws -> [String] {
        try pool.read { db in
            try String.fetchAll(db, sql: """
                SELECT t.id FROM tasks t WHERE t.project_id = ?
            """, arguments: [projectId])
        }
    }

    /// Hard-delete a project and all related data (CASCADE handles states, types, boards)
    func hardDeleteProject(id: String) throws {
        try pool.write { db in
            // Delete board positions first (no CASCADE from projects)
            try db.execute(sql: """
                DELETE FROM task_board_positions WHERE board_id IN (
                    SELECT id FROM project_boards WHERE project_id = ?
                )
            """, arguments: [id])
            // CASCADE will handle: project_states, project_types, project_boards, project_board_columns, tasks
            try db.execute(sql: "DELETE FROM projects WHERE id = ?", arguments: [id])
        }
    }

    /// Soft delete a project
    func deleteProject(id: String) throws {
        try pool.write { db in
            try db.execute(sql: """
                UPDATE projects
                SET deleted = 1, modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), id])
        }
    }

    /// Fetch states for a project
    func getProjectStates(projectId: String) throws -> [StateConfig] {
        try pool.read { db in
            let records = try ProjectStateRecord
                .filter(ProjectStateRecord.Columns.projectId == projectId)
                .order(ProjectStateRecord.Columns.order.asc)
                .fetchAll(db)
            return records.map { StateConfig(
                id: $0.id,
                name: $0.name,
                color: $0.color,
                isTerminal: $0.isTerminal,
                order: $0.order
            )}
        }
    }

    /// Fetch types for a project
    func getProjectTypes(projectId: String) throws -> [TypeConfig] {
        try pool.read { db in
            let records = try ProjectTypeRecord
                .filter(ProjectTypeRecord.Columns.projectId == projectId)
                .order(ProjectTypeRecord.Columns.order.asc)
                .fetchAll(db)
            return records.map { TypeConfig(
                id: $0.id,
                name: $0.name,
                icon: $0.icon,
                order: $0.order
            )}
        }
    }

    /// Fetch boards for a project
    func getProjectBoards(projectId: String) throws -> [KanbanBoardConfig] {
        try pool.read { db in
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
                            order: col.sortOrder
                        )
                    }
                )
            }
        }
    }

    /// Save a task board position
    func saveTaskBoardPosition(_ position: TaskBoardPositionRecord) throws {
        try pool.write { db in
            try position.save(db)
        }
    }

    /// Remove a task board position
    func removeTaskBoardPosition(taskId: String, boardId: String) throws {
        try pool.write { db in
            try db.execute(
                sql: "DELETE FROM task_board_positions WHERE task_id = ? AND board_id = ?",
                arguments: [taskId, boardId]
            )
        }
    }

    /// Get all task board positions for a board
    func getTaskBoardPositions(projectId: String, boardId: String) throws -> [TaskBoardPositionRecord] {
        try pool.read { db in
            try TaskBoardPositionRecord
                .filter(TaskBoardPositionRecord.Columns.projectId == projectId)
                .filter(TaskBoardPositionRecord.Columns.boardId == boardId)
                .order(TaskBoardPositionRecord.Columns.position.asc)
                .fetchAll(db)
        }
    }

    /// Observe projects for reactive updates
    func observeProjects(sdId: String, includeDeleted: Bool = false) -> ValueObservation<ValueReducers.Fetch<[ProjectRecord]>> {
        ValueObservation.tracking { db in
            var request = ProjectRecord
                .filter(ProjectRecord.Columns.sdId == sdId)
                .filter(ProjectRecord.Columns.purged == false)
            if !includeDeleted {
                request = request.filter(ProjectRecord.Columns.deleted == false)
            }
            return try request
                .order(ProjectRecord.Columns.name.asc)
                .fetchAll(db)
        }
    }

    // MARK: - Task Operations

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
    func saveTask(_ task: Task) throws {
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

    // MARK: - Task Relationships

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

    // MARK: - Comments

    /// Get comment threads for a note/task
    func getCommentThreads(noteId: String) throws -> [CommentThreadRecord] {
        try pool.read { db in
            try CommentThreadRecord
                .filter(CommentThreadRecord.Columns.noteId == noteId)
                .order(CommentThreadRecord.Columns.created.asc)
                .fetchAll(db)
        }
    }

    /// Get replies for a comment thread
    func getCommentReplies(threadId: String) throws -> [CommentReplyRecord] {
        try pool.read { db in
            try CommentReplyRecord
                .filter(CommentReplyRecord.Columns.threadId == threadId)
                .order(CommentReplyRecord.Columns.created.asc)
                .fetchAll(db)
        }
    }

    /// Get comment count for a note/task
    func getCommentCount(noteId: String) throws -> Int {
        try pool.read { db in
            try Int.fetchOne(db, sql: """
                SELECT COUNT(*) FROM comment_threads WHERE note_id = ?
            """, arguments: [noteId]) ?? 0
        }
    }

    /// Upsert a comment thread
    func upsertCommentThread(_ record: CommentThreadRecord) throws {
        try pool.write { db in
            try record.save(db)
        }
    }

    /// Delete a comment thread by ID (cascades to replies)
    func deleteCommentThread(id: String) throws {
        try pool.write { db in
            try db.execute(sql: "DELETE FROM comment_threads WHERE id = ?", arguments: [id])
        }
    }

    /// Delete all comment threads for a note (for sync refresh)
    func deleteCommentThreadsForNote(noteId: String) throws {
        try pool.write { db in
            try db.execute(sql: "DELETE FROM comment_threads WHERE note_id = ?", arguments: [noteId])
        }
    }

    /// Upsert a comment reply
    func upsertCommentReply(_ record: CommentReplyRecord) throws {
        try pool.write { db in
            try record.save(db)
        }
    }

    /// Delete all replies for a thread
    func deleteCommentRepliesForThread(threadId: String) throws {
        try pool.write { db in
            try db.execute(sql: "DELETE FROM comment_replies WHERE thread_id = ?", arguments: [threadId])
        }
    }

    // MARK: - Note Headings Cache

    /// Get headings for a note from the cached headings_json column
    func getHeadingsForNote(id: String) throws -> [HeadingInfo] {
        try pool.read { db in
            guard let jsonString = try String.fetchOne(db, sql: """
                SELECT headings_json FROM notes WHERE id = ?
            """, arguments: [id]) else {
                return []
            }
            guard let data = jsonString.data(using: .utf8),
                  let array = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
                return []
            }
            return array.compactMap { dict in
                guard let headingId = dict["id"] as? String,
                      let text = dict["text"] as? String,
                      let level = dict["level"] as? Int else {
                    return nil
                }
                return HeadingInfo(id: headingId, text: text, level: level)
            }
        }
    }

    /// Check whether headings_json has been populated (non-NULL) for a note.
    /// Returns true if the column has any value (including "[]"), false if NULL or note not found.
    func hasHeadingsJson(noteId: String) throws -> Bool {
        try pool.read { db in
            let count = try Int.fetchOne(db, sql: """
                SELECT COUNT(*) FROM notes WHERE id = ? AND headings_json IS NOT NULL
            """, arguments: [noteId]) ?? 0
            return count > 0
        }
    }

    /// Update just the headings_json for a note (lightweight, no full upsert needed)
    func upsertNoteHeadings(noteId: String, headingsJson: String?) throws {
        try pool.write { db in
            try db.execute(
                sql: "UPDATE notes SET headings_json = ? WHERE id = ?",
                arguments: [headingsJson, noteId]
            )
        }
    }

    // MARK: - Projects Sync State

    /// Fetch projects sync state for an SD
    func fetchProjectsSyncState(sdId: String) throws -> ProjectsSyncStateRecord? {
        try pool.read { db in
            try ProjectsSyncStateRecord
                .filter(ProjectsSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Upsert projects sync state (insert or update)
    func upsertProjectsSyncState(_ record: ProjectsSyncStateRecord) throws {
        try pool.write { db in
            try record.save(db)
        }
    }

    // MARK: - Folder Sync State

    /// Fetch folder sync state for an SD
    func fetchFolderSyncState(sdId: String) throws -> FolderSyncStateRecord? {
        try pool.read { db in
            try FolderSyncStateRecord
                .filter(FolderSyncStateRecord.Columns.sdId == sdId)
                .fetchOne(db)
        }
    }

    /// Upsert folder sync state (insert or update)
    func upsertFolderSyncState(_ record: FolderSyncStateRecord) throws {
        try pool.write { db in
            try record.save(db)
        }
    }

    // MARK: - Bulk Vector Clock Fetch

    /// Fetch all note sync states for an SD (covers both notes and tasks)
    func fetchAllNoteSyncStates(sdId: String) throws -> [NoteSyncStateRecord] {
        try pool.read { db in
            try NoteSyncStateRecord
                .filter(NoteSyncStateRecord.Columns.sdId == sdId)
                .fetchAll(db)
        }
    }

}

// MARK: - Database Stats

struct DatabaseStats {
    let noteCount: Int
    let folderCount: Int
    let sdCount: Int
}

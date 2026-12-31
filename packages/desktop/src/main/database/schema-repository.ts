/**
 * Schema Repository
 * Handles schema version tracking and migrations
 */

import { promises as fs } from 'fs';
import { join, basename, extname } from 'path';
import {
  SCHEMA_SQL,
  SCHEMA_VERSION,
  extractTags,
  extractLinks,
  generateBase32Id,
} from '@notecove/shared';
import type { DatabaseAdapter, SchemaVersionRecord } from '@notecove/shared';

export class SchemaRepository {
  constructor(private readonly adapter: DatabaseAdapter) {}

  async getCurrentVersion(): Promise<number | null> {
    const row = await this.adapter.get<{ version: number }>(
      'SELECT version FROM schema_version ORDER BY version DESC LIMIT 1'
    );

    return row?.version ?? null;
  }

  async getVersionHistory(): Promise<SchemaVersionRecord[]> {
    const rows = await this.adapter.all<{
      version: number;
      applied_at: number;
      description: string;
    }>('SELECT * FROM schema_version ORDER BY version DESC');

    return rows.map((row) => ({
      version: row.version,
      appliedAt: row.applied_at,
      description: row.description,
    }));
  }

  async recordVersion(version: number, description: string): Promise<void> {
    await this.adapter.exec(
      'INSERT OR IGNORE INTO schema_version (version, applied_at, description) VALUES (?, ?, ?)',
      [version, Date.now(), description]
    );
  }

  /**
   * Create database schema
   */
  async createSchema(): Promise<void> {
    // Create tables in order (respecting foreign keys)
    await this.adapter.exec(SCHEMA_SQL.version);
    await this.adapter.exec(SCHEMA_SQL.storageDirs);
    await this.adapter.exec(SCHEMA_SQL.noteMoves);
    await this.adapter.exec(SCHEMA_SQL.notes);

    // Create FTS5 table without external content for simplicity
    // This stores its own copy of the data
    await this.adapter.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
        note_id UNINDEXED,
        title,
        content
      );
    `);

    // Triggers to keep FTS index in sync
    // Use transform_hashtags() to convert #tag to __hashtag__tag for proper hashtag search
    await this.adapter.exec(`
      CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
        INSERT INTO notes_fts(note_id, title, content)
        VALUES (new.id, transform_hashtags(new.title), transform_hashtags(new.content_text));
      END;
    `);

    await this.adapter.exec(`
      CREATE TRIGGER IF NOT EXISTS notes_ad AFTER DELETE ON notes BEGIN
        DELETE FROM notes_fts WHERE note_id = old.id;
      END;
    `);

    await this.adapter.exec(`
      CREATE TRIGGER IF NOT EXISTS notes_au AFTER UPDATE ON notes BEGIN
        UPDATE notes_fts SET title = transform_hashtags(new.title), content = transform_hashtags(new.content_text)
        WHERE note_id = new.id;
      END;
    `);

    await this.adapter.exec(SCHEMA_SQL.folders);
    await this.adapter.exec(SCHEMA_SQL.tags);
    await this.adapter.exec(SCHEMA_SQL.noteTags);
    await this.adapter.exec(SCHEMA_SQL.noteLinks);
    await this.adapter.exec(SCHEMA_SQL.checkboxes);
    await this.adapter.exec(SCHEMA_SQL.users);
    await this.adapter.exec(SCHEMA_SQL.appState);

    // New tables for append-only log storage format (v6)
    await this.adapter.exec(SCHEMA_SQL.noteSyncState);
    await this.adapter.exec(SCHEMA_SQL.folderSyncState);
    await this.adapter.exec(SCHEMA_SQL.activityLogState);
    await this.adapter.exec(SCHEMA_SQL.sequenceState);

    // Profile presence cache for Stale Sync UI
    await this.adapter.exec(SCHEMA_SQL.profilePresenceCache);

    // Images table for image metadata (v8) - deprecated in v22
    await this.adapter.exec(SCHEMA_SQL.images);

    // Attachments table for all attachment types (v22) - replaces images
    await this.adapter.exec(SCHEMA_SQL.attachments);

    // Comment tables for note comments (v9)
    await this.adapter.exec(SCHEMA_SQL.commentThreads);
    await this.adapter.exec(SCHEMA_SQL.commentReplies);
    await this.adapter.exec(SCHEMA_SQL.commentReactions);

    // oEmbed tables (v11)
    await this.adapter.exec(SCHEMA_SQL.faviconCache);
    await this.adapter.exec(SCHEMA_SQL.thumbnailCache);
    await this.adapter.exec(SCHEMA_SQL.oembedFetchCache);

    // Task tracking tables (v12)
    await this.adapter.exec(SCHEMA_SQL.projects);
    await this.adapter.exec(SCHEMA_SQL.projectStates);
    await this.adapter.exec(SCHEMA_SQL.projectTypes);
    await this.adapter.exec(SCHEMA_SQL.tasks);
    await this.adapter.exec(SCHEMA_SQL.taskRelationships);
    await this.adapter.exec(SCHEMA_SQL.noteTaskLinks);
    await this.adapter.exec(SCHEMA_SQL.tasksFts);
    await this.adapter.exec(SCHEMA_SQL.projectSyncState);

    // Kanban board tables (v13)
    await this.adapter.exec(SCHEMA_SQL.kanbanBoards);
    await this.adapter.exec(SCHEMA_SQL.kanbanColumns);

    // Task board positions (v15)
    await this.adapter.exec(SCHEMA_SQL.taskBoardPositions);

    // Projects sync state (v16) - singleton per SD
    await this.adapter.exec(SCHEMA_SQL.projectsSyncState);

    // Smart folders (v25)
    await this.adapter.exec(SCHEMA_SQL.smartFolders);
    await this.adapter.exec(SCHEMA_SQL.smartFolderSyncState);
    await this.adapter.exec(SCHEMA_SQL.smartFolderItemPositions);

    // CLI authorizations (v31)
    await this.adapter.exec(SCHEMA_SQL.cliAuthorizations);

    // Note-folder links (v36)
    await this.adapter.exec(SCHEMA_SQL.noteFolderLinks);

    // Note section embeddings (v37)
    await this.adapter.exec(SCHEMA_SQL.noteSectionEmbeddings);

    // References (v38)
    await this.adapter.exec(SCHEMA_SQL.referenceSyncState);
    await this.adapter.exec(SCHEMA_SQL.references);

    // Pomodoro sessions (v41)
    await this.adapter.exec(SCHEMA_SQL.pomodoroSessions);

    // Event log (v43)
    await this.adapter.exec(SCHEMA_SQL.eventLog);

    // Activity sync watermark + pending catchup (v46)
    await this.adapter.exec(SCHEMA_SQL.activitySyncWatermark);
    await this.adapter.exec(SCHEMA_SQL.pendingItemSync);

    // Peer pending updates holding area (v48)
    await this.adapter.exec(SCHEMA_SQL.peerPendingUpdates);

    // Trusted peers for MPC sync (v49)
    await this.adapter.exec(SCHEMA_SQL.trustedPeers);

    // Attachments FTS (v51) - must come after the attachments table
    await this.adapter.exec(SCHEMA_SQL.attachmentsFts);

    // Pending SD deletions (v55)
    await this.adapter.exec(SCHEMA_SQL.pendingSdDeletions);

    // Notification rules (v56) - local-only, never synced
    await this.adapter.exec(SCHEMA_SQL.notificationRules);

    // Chat channels (v58) - gh#131
    await this.adapter.exec(SCHEMA_SQL.chatChannelSyncState);
    await this.adapter.exec(SCHEMA_SQL.chatChannels);
    await this.adapter.exec(SCHEMA_SQL.chatMessages);
    await this.adapter.exec(SCHEMA_SQL.chatMessageReplies);
    await this.adapter.exec(SCHEMA_SQL.chatMessageReactions);
  }

  /**
   * Ensure schema version is current
   */
  async ensureSchemaVersion(): Promise<void> {
    const currentVersion = await this.getCurrentVersion();

    if (currentVersion === null) {
      // First time setup - run all migrations to ensure indexes etc are created
      // Migrations are idempotent so this is safe
      await this.runMigrations(0);
      await this.recordVersion(SCHEMA_VERSION, 'Initial schema');
    } else if (currentVersion < SCHEMA_VERSION) {
      // Run migrations sequentially
      await this.runMigrations(currentVersion);
    }

    // Repair: ensure columns that may have been missed by migrations that
    // previously swallowed ALTER TABLE errors (see v25 migration fix)
    await this.addColumnIfNotExists('notes', 'list_position', 'TEXT');

    // Repair: a profile opened by another branch that reused version 52 for a different
    // migration is recorded at v52 without these columns, so migration v52 never runs
    await this.addColumnIfNotExists('storage_dirs', 'encrypted', 'INTEGER NOT NULL DEFAULT 0');
    await this.addColumnIfNotExists('storage_dirs', 'key_id', 'TEXT');
    await this.addColumnIfNotExists('comment_threads', 'content_json', 'TEXT');
    await this.addColumnIfNotExists('comment_replies', 'content_json', 'TEXT');
  }

  /**
   * Run migrations from currentVersion to SCHEMA_VERSION
   */
  async runMigrations(fromVersion: number): Promise<void> {
    console.log(`[Database] Running migrations from v${fromVersion} to v${SCHEMA_VERSION}`);

    // Migration v6 -> v7: Add instance_id column to profile_presence_cache
    if (fromVersion < 7) {
      await this.migrateToVersion7();
    }

    // Migration v7 -> v8: Add images table
    if (fromVersion < 8) {
      await this.migrateToVersion8();
    }

    // Migration v8 -> v9: Add comment tables
    if (fromVersion < 9) {
      await this.migrateToVersion9();
    }

    // Migration v9 -> v10: Clear contentText to force re-extraction with proper newlines
    if (fromVersion < 10) {
      await this.migrateToVersion10();
    }

    // Migration v10 -> v11: Add oEmbed tables (favicon_cache, thumbnail_cache, oembed_fetch_cache)
    if (fromVersion < 11) {
      await this.migrateToVersion11();
    }

    // Migration v11 -> v12: Add task tracking tables (projects, tasks, etc.)
    if (fromVersion < 12) {
      await this.migrateToVersion12();
    }

    // Migration v12 -> v13: Add Kanban board tables
    if (fromVersion < 13) {
      await this.migrateToVersion13();
    }

    // Migration v13 -> v14: Add position column to tasks for Kanban ordering
    if (fromVersion < 14) {
      await this.migrateToVersion14();
    }

    // Migration v14 -> v15: Add task_board_positions table for custom board positioning
    if (fromVersion < 15) {
      await this.migrateToVersion15();
    }

    // Migration v15 -> v16: Add projects_sync_state table (singleton per SD)
    if (fromVersion < 16) {
      await this.migrateToVersion16();
    }

    // Migration v16 -> v17: Add task_sync_state table for CRDT sync
    if (fromVersion < 17) {
      await this.migrateToVersion17();
    }

    // Migration v17 -> v18: Remove FTS triggers for application-controlled FTS with resolved links
    if (fromVersion < 18) {
      await this.migrateToVersion18();
    }

    // Migration v18 -> v19: Add emoji preference columns to users table
    if (fromVersion < 19) {
      await this.migrateToVersion19();
    }

    // Migration v19 -> v20: Add list_position column to tasks for list view ordering
    if (fromVersion < 20) {
      await this.migrateToVersion20();
    }

    // Migration v20 -> v21: Convert position columns to TEXT for fractional indexing
    if (fromVersion < 21) {
      await this.migrateToVersion21();
    }

    // Migration v21 -> v22: Rename images table to attachments and add new columns
    if (fromVersion < 22) {
      await this.migrateToVersion22();
    }

    // Migration v22 -> v23: Add description column to projects table
    if (fromVersion < 23) {
      await this.migrateToVersion23();
    }

    // Migration v23 -> v24: Add purged column to projects table
    if (fromVersion < 24) {
      await this.migrateToVersion24();
    }

    // Migration v24 -> v25: Add note_task_links table
    if (fromVersion < 25) {
      await this.migrateToVersion25();
    }

    // Migration v25 -> v26: Add smart folder tables and list_position to notes
    if (fromVersion < 26) {
      await this.migrateToVersion26();
    }

    // Migration v26 -> v27: Add folder_list_position column to notes and tasks
    if (fromVersion < 27) {
      await this.migrateToVersion27();
    }

    // Migration v27 -> v28: Backfill note_tags for tasks (fix missing tag indexing)
    if (fromVersion < 28) {
      await this.migrateToVersion28();
    }

    // Migration v28 -> v29: Remove stale tag IDs from smart folder filters
    if (fromVersion < 29) {
      await this.migrateToVersion29();
    }

    // Migration v29 -> v30: Remove color column from tasks table
    if (fromVersion < 30) {
      await this.migrateToVersion30();
    }

    // Migration v30 -> v31: Add cli_authorizations table
    if (fromVersion < 31) {
      await this.migrateToVersion31();
    }

    // Migration v31 -> v32: Add sort_order to projects and smart_folders
    if (fromVersion < 32) {
      await this.migrateToVersion32();
    }

    // Migration v32 -> v33: Add headings_json column to notes table
    if (fromVersion < 33) {
      await this.migrateToVersion33();
    }

    // Migration v33 -> v34: Add field_visibility column to projects table
    if (fromVersion < 34) {
      await this.migrateToVersion34();
    }

    // Migration v34 -> v35: Add assignee_id column to tasks table
    if (fromVersion < 35) {
      await this.migrateToVersion35();
    }

    // Migration v35 -> v36: Add note_folder_links table
    if (fromVersion < 36) {
      await this.migrateToVersion36();
    }

    // Migration v36 -> v37: Add note_section_embeddings table for semantic search
    if (fromVersion < 37) {
      await this.migrateToVersion37();
    }

    // Migration v37 -> v38: Add references table for bibliographic reference records
    if (fromVersion < 38) {
      await this.migrateToVersion38();
    }

    // Migration v38 -> v39: Add bibtex_path column to storage_dirs
    if (fromVersion < 39) {
      await this.migrateToVersion39();
    }

    // Migration v39 -> v40: Add citation_style column to storage_dirs
    if (fromVersion < 40) {
      await this.migrateToVersion40();
    }

    // Migration v40 -> v41: Add pomodoro_sessions table
    if (fromVersion < 41) {
      await this.migrateToVersion41();
    }

    // Migration v41 -> v42: Add type_ids_json column to tasks table
    if (fromVersion < 42) {
      await this.migrateToVersion42();
    }

    // Migration v42 -> v43: Add event_log table for the Activity Log
    if (fromVersion < 43) {
      await this.migrateToVersion43();
    }

    // Migration v43 -> v44: PDF OCR — extracted_text on attachments, attachment_text on notes, FTS rebuild
    if (fromVersion < 44) {
      await this.migrateToVersion44();
    }

    // Migration v44 -> v45: DOI detection — dois column on attachments
    if (fromVersion < 45) {
      await this.migrateToVersion45();
    }

    // Migration v45 -> v46: Add activity_sync_watermark and pending_item_sync tables
    if (fromVersion < 46) {
      await this.migrateToVersion46();
    }

    // Migration v46 -> v47: Add item_id to attachments table for note/task-scoped queries
    if (fromVersion < 47) {
      await this.migrateToVersion47();
    }

    // Migration v47 -> v48: Add peer_pending_updates table for MPC-received CRDT updates
    if (fromVersion < 48) {
      await this.migrateToVersion48();
    }

    // Migration v48 -> v49: Add trusted_peers table for MPC peer trust
    if (fromVersion < 49) {
      await this.migrateToVersion49();
    }

    // Migration v49 -> v50: Backfill note_links for heading-anchored links
    if (fromVersion < 50) {
      await this.migrateToVersion50();
    }

    // Migration v50 -> v51: Add attachments_fts for the Attachments Browser
    if (fromVersion < 51) {
      await this.migrateToVersion51();
    }

    // Migration v51 -> v52: Encrypted storage directories
    if (fromVersion < 52) {
      await this.migrateToVersion52();
    }

    // Migration v52 -> v53: Per-column card sort (GH #54)
    if (fromVersion < 53) {
      await this.migrateToVersion53();
    }

    // Migration v53 -> v54: Rich comment content (GH #53)
    if (fromVersion < 54) {
      await this.migrateToVersion54();
    }

    // Migration v54 -> v55: Pending SD deletions tracking table
    if (fromVersion < 55) {
      await this.migrateToVersion55();
    }

    // Migration v55 -> v56: Local notification rules table
    if (fromVersion < 56) {
      await this.migrateToVersion56();
    }

    // Migration v56 -> v57: Add broken column to notification_rules
    if (fromVersion < 57) {
      await this.migrateToVersion57();
    }

    // Migration v57 -> v58: Add chat channel tables (gh#131)
    if (fromVersion < 58) {
      await this.migrateToVersion58();
    }

    // Migration v58 -> v59: Allow 'chat-channel' in pending_item_sync.item_type (gh#131)
    if (fromVersion < 59) {
      await this.migrateToVersion59();
    }

    // Migration v59 -> v60: Embedded-link delivery gating for chat messages (gh#131)
    if (fromVersion < 60) {
      await this.migrateToVersion60();
    }

    // Migration v60 -> v61: Local-only per-device unread read-state for chat channels (gh#131)
    if (fromVersion < 61) {
      await this.migrateToVersion61();
    }

    // Migration v61 -> v62: Add chat_channels.description (gh#131)
    if (fromVersion < 62) {
      await this.migrateToVersion62();
    }

    // Migration v62 -> v63: Local-only per-device unread read-state for chat threads (gh#131)
    if (fromVersion < 63) {
      await this.migrateToVersion63();
    }

    // Migration v63 -> v64: Composite index for chat message keyset pagination (gh#131)
    if (fromVersion < 64) {
      await this.migrateToVersion64();
    }
  }

  /**
   * Migration to version 7:
   * - Add instance_id column to profile_presence_cache table
   * - Add index on (instance_id, sd_id) for efficient lookups
   */
  private async migrateToVersion7(): Promise<void> {
    console.log('[Database] Migrating to v7: Adding instance_id to profile_presence_cache');

    // Check if the column already exists (idempotent migration)
    const tableInfo = await this.adapter.all<{ name: string }>(
      "PRAGMA table_info('profile_presence_cache')"
    );
    const hasInstanceId = tableInfo.some((col) => col.name === 'instance_id');

    if (!hasInstanceId) {
      // Add the instance_id column
      await this.adapter.exec('ALTER TABLE profile_presence_cache ADD COLUMN instance_id TEXT');
      console.log('[Database] Added instance_id column to profile_presence_cache');
    }

    // Create the index if it doesn't exist (CREATE INDEX IF NOT EXISTS is safe)
    await this.adapter.exec(
      'CREATE INDEX IF NOT EXISTS idx_profile_presence_cache_instance_id ON profile_presence_cache(instance_id, sd_id)'
    );
    console.log('[Database] Created/verified idx_profile_presence_cache_instance_id index');

    // Record the migration
    await this.recordVersion(7, 'Added instance_id column and index to profile_presence_cache');
    console.log('[Database] Migration to v7 complete');
  }

  /**
   * Migration to version 8:
   * - Add images table for image metadata caching
   */
  private async migrateToVersion8(): Promise<void> {
    console.log('[Database] Migrating to v8: Adding images table');

    // Create the images table (CREATE TABLE IF NOT EXISTS is safe)
    await this.adapter.exec(SCHEMA_SQL.images);
    console.log('[Database] Created/verified images table');

    // Record the migration
    await this.recordVersion(8, 'Added images table for image metadata');
    console.log('[Database] Migration to v8 complete');
  }

  /**
   * Migration to version 9:
   * - Add comment_threads, comment_replies, comment_reactions tables for note comments
   */
  private async migrateToVersion9(): Promise<void> {
    console.log('[Database] Migrating to v9: Adding comment tables');

    // Create the comment tables (CREATE TABLE IF NOT EXISTS is safe)
    await this.adapter.exec(SCHEMA_SQL.commentThreads);
    console.log('[Database] Created/verified comment_threads table');

    await this.adapter.exec(SCHEMA_SQL.commentReplies);
    console.log('[Database] Created/verified comment_replies table');

    await this.adapter.exec(SCHEMA_SQL.commentReactions);
    console.log('[Database] Created/verified comment_reactions table');

    // Record the migration
    await this.recordVersion(9, 'Added comment tables for note comments');
    console.log('[Database] Migration to v9 complete');
  }

  /**
   * Migration to version 10:
   * - No-op migration, just records version bump
   * - The actual fix is in TipTapEditor.tsx (using newlines between blocks)
   * - Snippets will be regenerated when notes are edited
   */
  private async migrateToVersion10(): Promise<void> {
    console.log('[Database] Migrating to v10: Schema version bump for snippet fix');

    // Record the migration - the actual fix is in code, not database
    // Snippets are regenerated when notes are edited
    await this.recordVersion(10, 'Schema version bump for snippet extraction fix');
    console.log('[Database] Migration to v10 complete');
  }

  /**
   * Migration to version 11:
   * - Add favicon_cache, thumbnail_cache, oembed_fetch_cache tables for oEmbed link unfurling
   */
  private async migrateToVersion11(): Promise<void> {
    console.log('[Database] Migrating to v11: Adding oEmbed tables');

    // Create the oEmbed cache tables (CREATE TABLE IF NOT EXISTS is safe)
    await this.adapter.exec(SCHEMA_SQL.faviconCache);
    console.log('[Database] Created/verified favicon_cache table');

    await this.adapter.exec(SCHEMA_SQL.thumbnailCache);
    console.log('[Database] Created/verified thumbnail_cache table');

    await this.adapter.exec(SCHEMA_SQL.oembedFetchCache);
    console.log('[Database] Created/verified oembed_fetch_cache table');

    // Record the migration
    await this.recordVersion(
      11,
      'Added oEmbed tables (favicon_cache, thumbnail_cache, oembed_fetch_cache)'
    );
    console.log('[Database] Migration to v11 complete');
  }

  /**
   * Migration to version 12:
   * - Add projects, project_states, project_types, tasks, task_relationships tables
   * - Add tasks_fts virtual table for full-text search
   * - Add project_sync_state table for CRDT sync
   */
  private async migrateToVersion12(): Promise<void> {
    console.log('[Database] Migrating to v12: Adding task tracking tables');

    // Create the task tracking tables (CREATE TABLE IF NOT EXISTS is safe)
    await this.adapter.exec(SCHEMA_SQL.projects);
    console.log('[Database] Created/verified projects table');

    await this.adapter.exec(SCHEMA_SQL.projectStates);
    console.log('[Database] Created/verified project_states table');

    await this.adapter.exec(SCHEMA_SQL.projectTypes);
    console.log('[Database] Created/verified project_types table');

    await this.adapter.exec(SCHEMA_SQL.tasks);
    console.log('[Database] Created/verified tasks table');

    await this.adapter.exec(SCHEMA_SQL.taskRelationships);
    console.log('[Database] Created/verified task_relationships table');

    await this.adapter.exec(SCHEMA_SQL.tasksFts);
    console.log('[Database] Created/verified tasks_fts table');

    await this.adapter.exec(SCHEMA_SQL.projectSyncState);
    console.log('[Database] Created/verified project_sync_state table');

    // Record the migration
    await this.recordVersion(
      12,
      'Added task tracking tables (projects, tasks, project_states, project_types, task_relationships, tasks_fts, project_sync_state)'
    );
    console.log('[Database] Migration to v12 complete');
  }

  /**
   * Migration to version 13:
   * - Add kanban_boards and kanban_columns tables for Kanban board caching
   */
  private async migrateToVersion13(): Promise<void> {
    console.log('[Database] Migrating to v13: Adding Kanban board tables');

    // Create the Kanban tables (CREATE TABLE IF NOT EXISTS is safe)
    await this.adapter.exec(SCHEMA_SQL.kanbanBoards);
    console.log('[Database] Created/verified kanban_boards table');

    await this.adapter.exec(SCHEMA_SQL.kanbanColumns);
    console.log('[Database] Created/verified kanban_columns table');

    // Record the migration
    await this.recordVersion(
      13,
      'Added kanban_boards and kanban_columns tables for Kanban board caching'
    );
    console.log('[Database] Migration to v13 complete');
  }

  /**
   * Migration to version 14:
   * - Add position column to tasks table for Kanban column ordering
   */
  private async migrateToVersion14(): Promise<void> {
    console.log('[Database] Migrating to v14: Adding position column to tasks');

    // Check if the column already exists (idempotent migration)
    const tableInfo = await this.adapter.all<{ name: string }>("PRAGMA table_info('tasks')");
    const hasPosition = tableInfo.some((col) => col.name === 'position');

    if (!hasPosition) {
      // Add the position column
      await this.adapter.exec('ALTER TABLE tasks ADD COLUMN position REAL');
      console.log('[Database] Added position column to tasks');
    }

    // Create the index if it doesn't exist
    await this.adapter.exec('CREATE INDEX IF NOT EXISTS idx_tasks_position ON tasks(position)');
    console.log('[Database] Created/verified idx_tasks_position index');

    // Record the migration
    await this.recordVersion(14, 'Added position column to tasks for Kanban ordering');
    console.log('[Database] Migration to v14 complete');
  }

  /**
   * Migration to version 15:
   * - Add task_board_positions table for per-board task positioning
   */
  private async migrateToVersion15(): Promise<void> {
    console.log('[Database] Migrating to v15: Adding task_board_positions table');

    // Create the task_board_positions table
    await this.adapter.exec(SCHEMA_SQL.taskBoardPositions);
    console.log('[Database] Created task_board_positions table');

    // Record the migration
    await this.recordVersion(15, 'Added task_board_positions table for custom board positioning');
    console.log('[Database] Migration to v15 complete');
  }

  /**
   * Migration to version 16:
   * - Add projects_sync_state table (singleton per SD) for generalized config entity storage
   * - This table stores all projects in one CRDT document per SD
   * - The old project_sync_state table remains for now but will be deprecated
   */
  private async migrateToVersion16(): Promise<void> {
    console.log('[Database] Migrating to v16: Adding projects_sync_state table');

    // Create the projects_sync_state table
    await this.adapter.exec(SCHEMA_SQL.projectsSyncState);
    console.log('[Database] Created projects_sync_state table');

    // Record the migration
    await this.recordVersion(
      16,
      'Added projects_sync_state table (singleton per SD) for generalized config entity storage'
    );
    console.log('[Database] Migration to v16 complete');
  }

  private async migrateToVersion17(): Promise<void> {
    console.log('[Database] Migrating to v17: Adding task_sync_state table');

    // Create the task_sync_state table
    await this.adapter.exec(SCHEMA_SQL.taskSyncState);
    console.log('[Database] Created task_sync_state table');

    // Record the migration
    await this.recordVersion(
      17,
      'Added task_sync_state table for CRDT sync state tracking of tasks'
    );
    console.log('[Database] Migration to v17 complete');
  }

  /**
   * Migration to version 18:
   * - Remove FTS triggers (notes and tasks)
   * - Clear FTS tables to force re-indexing with resolved links
   * - Application will now manage FTS updates with resolved [[uuid]] -> [[title]] links
   */
  private async migrateToVersion18(): Promise<void> {
    console.log(
      '[Database] Migrating to v18: Removing FTS triggers for application-controlled FTS'
    );

    // Drop note FTS triggers
    await this.adapter.exec('DROP TRIGGER IF EXISTS notes_ai');
    await this.adapter.exec('DROP TRIGGER IF EXISTS notes_au');
    await this.adapter.exec('DROP TRIGGER IF EXISTS notes_ad');
    console.log('[Database] Dropped note FTS triggers');

    // Drop task FTS triggers
    await this.adapter.exec('DROP TRIGGER IF EXISTS tasks_ai');
    await this.adapter.exec('DROP TRIGGER IF EXISTS tasks_au');
    await this.adapter.exec('DROP TRIGGER IF EXISTS tasks_ad');
    console.log('[Database] Dropped task FTS triggers');

    // Clear FTS tables - they will be repopulated with resolved links
    // when notes/tasks are discovered on next startup
    await this.adapter.exec('DELETE FROM notes_fts');
    await this.adapter.exec('DELETE FROM tasks_fts');
    console.log('[Database] Cleared FTS tables for re-indexing with resolved links');

    // Record the migration
    await this.recordVersion(
      18,
      'Removed FTS triggers and cleared FTS tables for application-controlled updates with resolved links'
    );
    console.log('[Database] Migration to v18 complete');
    console.log(
      '[Database] FTS tables will be repopulated with resolved links as notes are discovered'
    );
  }

  /**
   * Migration to version 19:
   * - Add emoji preference columns to users table
   *   - emoji_recently_used: JSON array of recently used emoji shortcodes
   *   - emoji_skin_tone_preference: Integer 0-5 (0=neutral, 1-5=skin tones)
   *   - emoji_animations_disabled: Boolean flag to disable animated emojis
   */
  private async migrateToVersion19(): Promise<void> {
    console.log('[Database] Migrating to v19: Adding emoji preference columns to users table');

    // Check if columns already exist (idempotent migration)
    const tableInfo = await this.adapter.all<{ name: string }>("PRAGMA table_info('users')");
    const columnNames = tableInfo.map((col) => col.name);

    // Add emoji_recently_used column if it doesn't exist
    if (!columnNames.includes('emoji_recently_used')) {
      await this.adapter.exec('ALTER TABLE users ADD COLUMN emoji_recently_used TEXT');
      console.log('[Database] Added emoji_recently_used column to users');
    }

    // Add emoji_skin_tone_preference column if it doesn't exist
    if (!columnNames.includes('emoji_skin_tone_preference')) {
      await this.adapter.exec(
        'ALTER TABLE users ADD COLUMN emoji_skin_tone_preference INTEGER DEFAULT 0'
      );
      console.log(
        '[Database] Added emoji_skin_tone_preference column to users (default 0=neutral)'
      );
    }

    // Add emoji_animations_disabled column if it doesn't exist
    if (!columnNames.includes('emoji_animations_disabled')) {
      await this.adapter.exec(
        'ALTER TABLE users ADD COLUMN emoji_animations_disabled INTEGER DEFAULT 0'
      );
      console.log('[Database] Added emoji_animations_disabled column to users (default 0=enabled)');
    }

    // Record the migration
    await this.recordVersion(
      19,
      'Added emoji preference columns to users table (emoji_recently_used, emoji_skin_tone_preference, emoji_animations_disabled)'
    );
    console.log('[Database] Migration to v19 complete');
  }

  /**
   * Migration to version 20:
   * - Add list_position column to tasks table for list view ordering
   * - Create index on (project_id, list_position) for efficient queries
   * - Initialize list_position to match position for existing tasks
   */
  private async migrateToVersion20(): Promise<void> {
    console.log('[Database] Migrating to v20: Adding list_position column to tasks table');

    // Check if column already exists (idempotent migration)
    const tableInfo = await this.adapter.all<{ name: string }>("PRAGMA table_info('tasks')");
    const columnNames = tableInfo.map((col) => col.name);

    // Add list_position column if it doesn't exist
    if (!columnNames.includes('list_position')) {
      await this.adapter.exec('ALTER TABLE tasks ADD COLUMN list_position REAL');
      console.log('[Database] Added list_position column to tasks');

      // Initialize list_position to match existing position values
      // This preserves existing ordering as a starting point
      await this.adapter.exec(
        'UPDATE tasks SET list_position = position WHERE list_position IS NULL'
      );
      console.log('[Database] Initialized list_position values from position');

      // Create index for efficient list view queries
      await this.adapter.exec(
        'CREATE INDEX IF NOT EXISTS idx_tasks_list_position ON tasks(project_id, list_position)'
      );
      console.log('[Database] Created index on (project_id, list_position)');
    }

    // Record the migration
    await this.recordVersion(
      20,
      'Added list_position column to tasks table for list view ordering with index'
    );
    console.log('[Database] Migration to v20 complete');
  }

  /**
   * Migration to version 21:
   * - Convert position and list_position columns from REAL to TEXT for fractional indexing
   * - Assign fractional indexes to existing tasks based on creation timestamp order
   * - This enables proper collaborative reordering using the fractional-indexing library
   */
  private async migrateToVersion21(): Promise<void> {
    console.log(
      '[Database] Migrating to v21: Converting position columns to TEXT for fractional indexing'
    );

    // Import fractional-indexing for generating keys
    const { generateNKeysBetween } = await import('fractional-indexing');

    // Get all projects
    const projects = await this.adapter.all<{ id: string }>('SELECT id FROM projects');
    console.log(`[Database] Found ${projects.length} projects to migrate`);

    for (const project of projects) {
      // Get tasks for this project, ordered by creation timestamp
      const tasks = await this.adapter.all<{
        note_id: string;
        position: number | null;
        list_position: number | null;
        created: number;
      }>(
        `SELECT note_id, position, list_position, created
         FROM tasks
         WHERE project_id = ?
         ORDER BY created ASC`,
        [project.id]
      );

      if (tasks.length === 0) continue;

      console.log(`[Database] Migrating ${tasks.length} tasks in project ${project.id}`);

      // Generate fractional indexes for all tasks
      const fractionalKeys = generateNKeysBetween(null, null, tasks.length);

      // Update each task with its fractional index
      for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i];
        const key = fractionalKeys[i];

        if (!task || !key) continue;

        await this.adapter.exec(
          `UPDATE tasks
           SET position = ?, list_position = ?
           WHERE note_id = ?`,
          [key, key, task.note_id]
        );
      }

      console.log(`[Database] Assigned fractional indexes to ${tasks.length} tasks`);
    }

    // Record the migration
    await this.recordVersion(
      21,
      'Converted position and list_position columns to TEXT and assigned fractional indexes based on creation order'
    );
    console.log('[Database] Migration to v21 complete');
  }

  /**
   * Migration to version 22:
   * - Create attachments table with support for images, PDFs, and videos
   * - Migrate existing image records from images table to attachments table
   * - Add type column, deleted_at column, and type-specific fields
   * - Handle both legacy ordinal IDs and base32 IDs
   * - Keep images table for backward compatibility during transition
   */
  private async migrateToVersion22(): Promise<void> {
    console.log(
      '[Database] Migrating to v22: Creating attachments table and migrating images data'
    );

    // Create the attachments table
    await this.adapter.exec(SCHEMA_SQL.attachments);
    console.log('[Database] Created attachments table');

    // Check if images table exists and has data
    const imageCount = await this.adapter.get<{ count: number }>(
      `SELECT COUNT(*) as count FROM sqlite_master WHERE type='table' AND name='images'`
    );

    if (imageCount && imageCount.count > 0) {
      // Get all existing images
      const images = await this.adapter.all<{
        id: string;
        sd_id: string;
        filename: string;
        mime_type: string;
        width: number | null;
        height: number | null;
        size: number;
        created: number;
      }>('SELECT * FROM images');

      console.log(`[Database] Found ${images.length} images to migrate`);

      // Migrate each image to attachments table
      for (const image of images) {
        await this.adapter.exec(
          `INSERT OR IGNORE INTO attachments (
            id, sd_id, filename, mime_type, type, size, created, deleted_at,
            width, height,
            page_count, pdf_title, pdf_author,
            duration, codec
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            image.id,
            image.sd_id,
            image.filename,
            image.mime_type,
            'image', // type
            image.size,
            image.created,
            null, // deleted_at
            image.width,
            image.height,
            null, // page_count
            null, // pdf_title
            null, // pdf_author
            null, // duration
            null, // codec
          ]
        );
      }

      console.log(`[Database] Migrated ${images.length} images to attachments table`);
    } else {
      console.log('[Database] No images table found or no images to migrate');
    }

    // Record the migration
    await this.recordVersion(
      22,
      'Created attachments table and migrated images data with support for PDFs and videos'
    );
    console.log('[Database] Migration to v22 complete');
  }

  /**
   * Migration to version 23:
   * - Add description column to projects table
   */
  private async migrateToVersion23(): Promise<void> {
    console.log('[Database] Migrating to v23: Adding description column to projects');

    try {
      await this.adapter.exec('ALTER TABLE projects ADD COLUMN description TEXT');
    } catch {
      // Column may already exist if database was created with v23+ schema
    }

    await this.recordVersion(23, 'Added description column to projects table');
    console.log('[Database] Migration to v23 complete');
  }

  /**
   * Migration to version 24:
   * - Add purged column to projects table for permanent project deletion
   */
  private async migrateToVersion24(): Promise<void> {
    console.log('[Database] Migrating to v24: Adding purged column to projects');

    try {
      await this.adapter.exec('ALTER TABLE projects ADD COLUMN purged INTEGER NOT NULL DEFAULT 0');
    } catch {
      // Column may already exist if database was created with v24+ schema
    }

    await this.recordVersion(24, 'Added purged column to projects table');
    console.log('[Database] Migration to v24 complete');
  }

  /**
   * Migration to version 25:
   * - Add note_task_links table for tracking task references in notes
   */
  private async migrateToVersion25(): Promise<void> {
    console.log('[Database] Migrating to v25: Adding note_task_links table');

    await this.adapter.exec(SCHEMA_SQL.noteTaskLinks);

    await this.recordVersion(25, 'Added note_task_links table for task reference tracking');
    console.log('[Database] Migration to v25 complete');
  }

  /**
   * Migration to version 26:
   * - Add smart_folders table
   * - Add smart_folder_sync_state table
   * - Add smart_folder_item_positions table
   * - Add list_position column to notes table
   */
  private async migrateToVersion26(): Promise<void> {
    console.log('[Database] Migrating to v26: Adding smart folder tables and notes list_position');

    await this.adapter.exec(SCHEMA_SQL.smartFolders);
    await this.adapter.exec(SCHEMA_SQL.smartFolderSyncState);
    await this.adapter.exec(SCHEMA_SQL.smartFolderItemPositions);

    await this.addColumnIfNotExists('notes', 'list_position', 'TEXT');

    await this.recordVersion(26, 'Added smart folder tables and notes list_position');
    console.log('[Database] Migration to v26 complete');
  }

  /**
   * Migration to version 27:
   * - Add folder_list_position column to notes table for unified folder manual sort
   * - Add folder_list_position column to tasks table for unified folder manual sort
   */
  private async migrateToVersion27(): Promise<void> {
    console.log('[Database] Migrating to v27: Adding folder_list_position to notes and tasks');

    await this.addColumnIfNotExists('notes', 'folder_list_position', 'TEXT');
    await this.addColumnIfNotExists('tasks', 'folder_list_position', 'TEXT');

    await this.recordVersion(27, 'Added folder_list_position to notes and tasks');
    console.log('[Database] Migration to v27 complete');
  }

  private async migrateToVersion28(): Promise<void> {
    console.log(
      '[Database] Migrating to v28: Backfilling note_tags for tasks with hashtag content'
    );

    // Find all tasks whose content_text contains hashtags but have no note_tags entries.
    // This fixes data inconsistency caused by upsertTaskFromSync not calling syncNoteIndexes.
    const tasks = await this.adapter.all<{ id: string; content_text: string }>(
      `SELECT n.id, n.content_text
       FROM notes n
       INNER JOIN tasks t ON t.note_id = n.id
       WHERE n.content_text IS NOT NULL AND n.content_text != ''
         AND n.deleted = 0`
    );

    let reindexed = 0;
    for (const task of tasks) {
      const tagNames = extractTags(task.content_text);
      if (tagNames.length === 0) continue;

      for (const tagName of tagNames) {
        // Get or create the tag
        let tag = await this.adapter.get<{ id: string }>('SELECT id FROM tags WHERE name = ?', [
          tagName,
        ]);
        if (!tag) {
          const id = generateBase32Id();
          await this.adapter.exec('INSERT INTO tags (id, name) VALUES (?, ?)', [id, tagName]);
          tag = { id };
        }

        // Insert note_tag if missing (ignore conflict for idempotency)
        await this.adapter.exec('INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)', [
          task.id,
          tag.id,
        ]);
      }
      reindexed++;
    }

    await this.recordVersion(28, 'Backfilled note_tags for tasks with hashtag content');
    console.log(`[Database] Migration to v28 complete — reindexed tags for ${reindexed} task(s)`);
  }

  private async migrateToVersion29(): Promise<void> {
    console.log('[Database] Migrating to v29: Removing stale tag IDs from smart folder filters');

    const smartFolders = await this.adapter.all<{ id: string; filter_json: string }>(
      `SELECT id, filter_json FROM smart_folders WHERE filter_json IS NOT NULL`
    );

    let updated = 0;
    for (const sf of smartFolders) {
      let filter: Record<string, unknown>;
      try {
        filter = JSON.parse(sf.filter_json) as Record<string, unknown>;
      } catch {
        continue;
      }

      const tagFilter = filter['tagFilter'] as
        { includeTagIds: string[] | null; excludeTagIds: string[] | null } | null | undefined;
      if (!tagFilter) continue;

      const cleanIds = async (ids: string[] | null): Promise<string[] | null> => {
        if (!ids || ids.length === 0) return ids;
        const valid: string[] = [];
        for (const id of ids) {
          const row = await this.adapter.get<{ id: string }>('SELECT id FROM tags WHERE id = ?', [
            id,
          ]);
          if (row) valid.push(id);
        }
        return valid.length > 0 ? valid : null;
      };

      const newInclude = await cleanIds(tagFilter.includeTagIds ?? null);
      const newExclude = await cleanIds(tagFilter.excludeTagIds ?? null);

      if (
        JSON.stringify(newInclude) === JSON.stringify(tagFilter.includeTagIds) &&
        JSON.stringify(newExclude) === JSON.stringify(tagFilter.excludeTagIds)
      ) {
        continue;
      }

      const newTagFilter =
        newInclude === null && newExclude === null
          ? null
          : { includeTagIds: newInclude, excludeTagIds: newExclude };

      const newFilter = { ...filter, tagFilter: newTagFilter };
      await this.adapter.exec('UPDATE smart_folders SET filter_json = ? WHERE id = ?', [
        JSON.stringify(newFilter),
        sf.id,
      ]);
      updated++;
    }

    await this.recordVersion(29, 'Removed stale tag IDs from smart folder filters');
    console.log(
      `[Database] Migration to v29 complete — updated ${updated} smart folder(s) with stale tag references`
    );
  }

  /**
   * Migration to version 30:
   * - Remove color column from tasks table
   */
  private async migrateToVersion30(): Promise<void> {
    console.log('[Database] Migrating to v30: Removing color column from tasks');

    const columns = await this.adapter.all<{ name: string }>(`PRAGMA table_info('tasks')`);
    const hasColor = columns.some((c) => c.name === 'color');

    if (hasColor) {
      await this.adapter.exec('ALTER TABLE tasks DROP COLUMN color');
      console.log('[Database] Dropped color column from tasks');
    }

    await this.recordVersion(30, 'Removed color column from tasks table');
    console.log('[Database] Migration to v30 complete');
  }

  /**
   * Migration to version 31:
   * - Add cli_authorizations table (replaces shared cli-authorizations.json file)
   * - Each profile stores its own CLI auth entries in the database
   */
  private async migrateToVersion31(): Promise<void> {
    console.log('[Database] Migrating to v31: Adding cli_authorizations table');

    await this.adapter.exec(SCHEMA_SQL.cliAuthorizations);
    console.log('[Database] Created cli_authorizations table');

    await this.recordVersion(31, 'Added cli_authorizations table for per-profile CLI auth');
    console.log('[Database] Migration to v31 complete');
  }

  /**
   * Migration to version 32:
   * - Add sort_order column to projects table for user-defined ordering
   * - Add sort_order column to smart_folders table for user-defined ordering
   */
  private async migrateToVersion32(): Promise<void> {
    console.log('[Database] Migrating to v32: Adding sort_order to projects and smart_folders');

    await this.addColumnIfNotExists('projects', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');
    await this.addColumnIfNotExists('smart_folders', 'sort_order', 'INTEGER NOT NULL DEFAULT 0');

    await this.recordVersion(
      32,
      'Added sort_order column to projects and smart_folders for user-defined ordering'
    );
    console.log('[Database] Migration to v32 complete');
  }

  /**
   * Migration to version 33:
   * - Add headings_json column to notes table for heading autocomplete from DB
   *   (data-flow ADR compliance: UI reads from DB, not CRDT)
   */
  private async migrateToVersion33(): Promise<void> {
    console.log('[Database] Migrating to v33: Adding headings_json column to notes');

    await this.addColumnIfNotExists('notes', 'headings_json', 'TEXT');

    await this.recordVersion(
      33,
      'Added headings_json column to notes for data-flow ADR compliance'
    );
    console.log('[Database] Migration to v33 complete');
  }

  /**
   * Migration to version 34:
   * - Add field_visibility JSON column to projects table
   *   Stores per-project task field visibility config synced from CRDT.
   */
  private async migrateToVersion34(): Promise<void> {
    console.log('[Database] Migrating to v34: Adding field_visibility column to projects');

    await this.addColumnIfNotExists('projects', 'field_visibility', 'TEXT');

    await this.recordVersion(
      34,
      'Added field_visibility column to projects for configurable task fields'
    );
    console.log('[Database] Migration to v34 complete');
  }

  /**
   * Migration v34 -> v35:
   * - Add assignee_id TEXT column to tasks table
   */
  private async migrateToVersion35(): Promise<void> {
    console.log('[Database] Migrating to v35: Adding assignee_id column to tasks');

    await this.addColumnIfNotExists('tasks', 'assignee_id', 'TEXT');

    await this.recordVersion(35, 'Added assignee_id column to tasks');
    console.log('[Database] Migration to v35 complete');
  }

  /**
   * Migration v35 -> v36:
   * - Add note_folder_links table for tracking folder references in notes
   */
  private async migrateToVersion36(): Promise<void> {
    console.log('[Database] Migrating to v36: Adding note_folder_links table');

    await this.adapter.exec(SCHEMA_SQL.noteFolderLinks);

    await this.recordVersion(36, 'Added note_folder_links table for folder reference tracking');
    console.log('[Database] Migration to v36 complete');
  }

  private async migrateToVersion37(): Promise<void> {
    console.log('[Database] Migrating to v37: Adding note_section_embeddings table');

    await this.adapter.exec(SCHEMA_SQL.noteSectionEmbeddings);

    await this.recordVersion(
      37,
      'Added note_section_embeddings table for semantic search vector storage'
    );
    console.log('[Database] Migration to v37 complete');
  }

  private async migrateToVersion38(): Promise<void> {
    console.log('[Database] Migrating to v38: Adding references and reference_sync_state tables');

    await this.adapter.exec(SCHEMA_SQL.referenceSyncState);
    await this.adapter.exec(SCHEMA_SQL.references);

    await this.recordVersion(38, 'Added references table for bibliographic reference records');
    console.log('[Database] Migration to v38 complete');
  }

  private async migrateToVersion39(): Promise<void> {
    console.log('[Database] Migrating to v39: Adding bibtex_path column to storage_dirs');

    await this.addColumnIfNotExists('storage_dirs', 'bibtex_path', 'TEXT');

    await this.recordVersion(39, 'Added bibtex_path column to storage_dirs');
    console.log('[Database] Migration to v39 complete');
  }

  private async migrateToVersion40(): Promise<void> {
    console.log('[Database] Migrating to v40: Adding citation_style column to storage_dirs');

    await this.addColumnIfNotExists('storage_dirs', 'citation_style', 'TEXT');

    await this.recordVersion(40, 'Added citation_style column to storage_dirs');
    console.log('[Database] Migration to v40 complete');
  }

  private async migrateToVersion41(): Promise<void> {
    console.log('[Database] Migrating to v41: Adding pomodoro_sessions table');

    await this.adapter.exec(SCHEMA_SQL.pomodoroSessions);

    await this.recordVersion(41, 'Added pomodoro_sessions table for Pomodoro timer history');
    console.log('[Database] Migration to v41 complete');
  }

  private async migrateToVersion42(): Promise<void> {
    console.log('[Database] Migrating to v42: Adding type_ids_json column to tasks table');

    await this.addColumnIfNotExists('tasks', 'type_ids_json', 'TEXT');

    await this.recordVersion(42, 'Added type_ids_json column to tasks for multi-type support');
    console.log('[Database] Migration to v42 complete');
  }

  /**
   * Migration v42 -> v43:
   * - Add event_log table for the Activity Log feature (persistent per-device
   *   record of mutations and debounced open events).
   */
  private async migrateToVersion43(): Promise<void> {
    console.log('[Database] Migrating to v43: Adding event_log table');

    await this.adapter.exec(SCHEMA_SQL.eventLog);

    await this.recordVersion(43, 'Added event_log table for the Activity Log feature');
    console.log('[Database] Migration to v43 complete');
  }

  private async migrateToVersion44(): Promise<void> {
    console.log('[Database] Migrating to v44: PDF OCR support');

    // 1. Add extracted_text to attachments (nullable — null means OCR not yet run)
    await this.addColumnIfNotExists('attachments', 'extracted_text', 'TEXT');

    // 2. Add attachment_text to notes (empty string default — aggregated OCR text for FTS)
    await this.addColumnIfNotExists('notes', 'attachment_text', "TEXT NOT NULL DEFAULT ''");

    // 3. Drop existing FTS5 triggers and virtual table (cannot ALTER VIRTUAL TABLE)
    //    Split into individual statements since exec() in the adapter may not support semicolon-separated DDL
    await this.adapter.exec('DROP TRIGGER IF EXISTS notes_au');
    await this.adapter.exec('DROP TRIGGER IF EXISTS notes_ad');
    await this.adapter.exec('DROP TRIGGER IF EXISTS notes_ai');
    await this.adapter.exec('DROP TABLE IF EXISTS notes_fts');

    // 4. Recreate notes_fts with attachment_text column + updated triggers
    await this.adapter.exec(SCHEMA_SQL.notesFts);

    // 5. Repopulate FTS from the notes table using explicit column mapping
    //    (Cannot use the built-in 'rebuild' command because FTS column 'note_id'
    //     does not match the notes table column 'id' by name.)
    await this.adapter.exec(`
      INSERT INTO notes_fts(rowid, note_id, title, content, attachment_text)
      SELECT rowid, id, title, content_text, attachment_text FROM notes
    `);

    await this.recordVersion(
      44,
      'Added PDF OCR: extracted_text on attachments, attachment_text on notes, FTS rebuilt'
    );
    console.log('[Database] Migration to v44 complete');
  }

  /**
   * Migration to version 45:
   * - Add dois column to attachments table (nullable JSON array of DOI strings)
   */
  private async migrateToVersion45(): Promise<void> {
    console.log('[Database] Migrating to v45: DOI detection support');
    await this.addColumnIfNotExists('attachments', 'dois', 'TEXT');
    await this.recordVersion(45, 'Added dois column to attachments for DOI detection');
    console.log('[Database] Migration to v45 complete');
  }

  /**
   * Migration v45 -> v46:
   * - Add activity_sync_watermark table (per-file read cursor, durable across restarts)
   * - Add pending_item_sync table (items seen in activity logs but not yet caught up on disk)
   *
   * Together these replace the in-memory `lastSeenLineCount` / `highestPendingSequence` Maps
   * in ActivitySync, eliminating the full activity-log re-read that costs ~30s on startup.
   */
  private async migrateToVersion46(): Promise<void> {
    console.log('[Database] Migrating to v46: Adding activity sync watermark tables');

    await this.adapter.exec(SCHEMA_SQL.activitySyncWatermark);
    console.log('[Database] Created/verified activity_sync_watermark table');

    await this.adapter.exec(SCHEMA_SQL.pendingItemSync);
    console.log('[Database] Created/verified pending_item_sync table');

    await this.recordVersion(46, 'Added activity_sync_watermark and pending_item_sync tables');
    console.log('[Database] Migration to v46 complete');
  }

  /**
   * Migration v46 -> v47:
   * - Add item_id column to attachments table (note or task ID the attachment belongs to)
   * - Backfill by scanning filesystem: {sdPath}/notes|tasks/.../attachments/{attachmentId}.*
   */
  private async migrateToVersion47(): Promise<void> {
    console.log('[Database] Migrating to v47: Adding item_id to attachments');

    await this.addColumnIfNotExists('attachments', 'item_id', 'TEXT');

    // Backfill: scan each SD's filesystem to discover which item owns each attachment
    const storageDirs = await this.adapter.all<{ id: string; path: string }>(
      'SELECT id, path FROM storage_dirs'
    );

    let backfillCount = 0;
    for (const sd of storageDirs) {
      for (const itemType of ['notes', 'tasks'] as const) {
        const itemTypeDir = join(sd.path, itemType);
        let shard1Entries: string[];
        try {
          shard1Entries = await fs.readdir(itemTypeDir);
        } catch {
          continue;
        }

        for (const shard1 of shard1Entries) {
          const shard1Dir = join(itemTypeDir, shard1);
          let shard2Entries: string[];
          try {
            shard2Entries = await fs.readdir(shard1Dir);
          } catch {
            continue;
          }

          for (const shard2 of shard2Entries) {
            const shard2Dir = join(shard1Dir, shard2);
            let itemEntries: string[];
            try {
              itemEntries = await fs.readdir(shard2Dir);
            } catch {
              continue;
            }

            for (const itemId of itemEntries) {
              const attachmentsDir = join(shard2Dir, itemId, 'attachments');
              let attachmentFiles: string[];
              try {
                attachmentFiles = await fs.readdir(attachmentsDir);
              } catch {
                continue;
              }

              const attachmentIds = attachmentFiles
                .filter((f) => !f.startsWith('.'))
                .map((f) => basename(f, extname(f)));

              if (attachmentIds.length === 0) continue;

              const placeholders = attachmentIds.map(() => '?').join(',');
              await this.adapter.exec(
                `UPDATE attachments SET item_id = ? WHERE id IN (${placeholders}) AND item_id IS NULL`,
                [itemId, ...attachmentIds]
              );
              backfillCount += attachmentIds.length;
            }
          }
        }
      }
    }

    console.log(`[Database] Backfilled item_id for ${backfillCount} attachments`);
    await this.recordVersion(47, 'Added item_id to attachments for note/task-scoped queries');
    console.log('[Database] Migration to v47 complete');
  }

  /**
   * Migration v47 -> v48:
   * - Add peer_pending_updates table for MPC-received CRDT updates (holding area)
   */
  private async migrateToVersion48(): Promise<void> {
    console.log('[Database] Migrating to v48: Adding peer_pending_updates table');

    await this.adapter.exec(SCHEMA_SQL.peerPendingUpdates);
    console.log('[Database] Created/verified peer_pending_updates table');

    await this.recordVersion(48, 'Added peer_pending_updates table for MPC-received CRDT updates');
    console.log('[Database] Migration to v48 complete');
  }

  /**
   * Migration v48 -> v49:
   * - Add trusted_peers table for MPC peer-to-peer sync trust
   */
  private async migrateToVersion49(): Promise<void> {
    console.log('[Database] Migrating to v49: Adding trusted_peers table');

    await this.adapter.exec(SCHEMA_SQL.trustedPeers);
    console.log('[Database] Created trusted_peers table');

    await this.recordVersion(49, 'Added trusted_peers table for MPC peer sync trust');
    console.log('[Database] Migration to v49 complete');
  }

  /**
   * Migration v49 -> v50:
   * - Backfill note_links for notes that contain [[id#heading|title]] links,
   *   which were previously ignored by extractLinks() and therefore never indexed.
   */
  private async migrateToVersion50(): Promise<void> {
    console.log('[Database] Migrating to v50: Backfilling note_links for heading-anchored links');

    // Heuristic: only process notes whose content contains '#h_' (heading link prefix)
    const notes = await this.adapter.all<{ id: string; content_text: string }>(
      `SELECT id, content_text FROM notes WHERE deleted = 0 AND content_text LIKE '%#h_%'`
    );

    let backfilled = 0;
    for (const note of notes) {
      const targetIds = extractLinks(note.content_text);
      for (const targetId of targetIds) {
        // INSERT OR IGNORE is idempotent and skips if the FK target doesn't exist
        await this.adapter.exec(
          'INSERT OR IGNORE INTO note_links (source_note_id, target_note_id) VALUES (?, ?)',
          [note.id, targetId]
        );
        backfilled++;
      }
    }

    await this.recordVersion(50, 'Backfilled note_links for heading-anchored inter-note links');
    console.log(
      `[Database] Migration to v50 complete — processed ${notes.length} note(s), inserted up to ${backfilled} link(s)`
    );
  }

  /**
   * Migration v53 -> v54:
   * - content_json (nullable) on comment_threads and comment_replies. Legacy rows stay NULL
   *   and keep rendering from `content`. Cache only: repopulated from the CRDT on sync.
   */
  private async migrateToVersion54(): Promise<void> {
    console.log('[Database] Migrating to v54: Adding content_json to comment tables');

    await this.addColumnIfNotExists('comment_threads', 'content_json', 'TEXT');
    await this.addColumnIfNotExists('comment_replies', 'content_json', 'TEXT');

    await this.recordVersion(54, 'Add content_json to comment_threads and comment_replies');
  }

  /**
   * Migration v54 -> v55:
   * - Add pending_sd_deletions table to track old SD copies left behind after
   *   an encrypt/decrypt conversion, pending backup-and-delete.
   */
  private async migrateToVersion55(): Promise<void> {
    console.log('[Database] Migrating to v55: Adding pending_sd_deletions table');

    await this.adapter.exec(SCHEMA_SQL.pendingSdDeletions);
    console.log('[Database] Created pending_sd_deletions table');

    await this.recordVersion(55, 'Added pending_sd_deletions table for post-conversion SD cleanup');
    console.log('[Database] Migration to v55 complete');
  }

  /**
   * Migration v55 -> v56:
   * - Add notification_rules table, a local-only (never synced) per-profile
   *   store of event-notification rules keyed by project.
   */
  private async migrateToVersion56(): Promise<void> {
    console.log('[Database] Migrating to v56: Adding notification_rules table');

    await this.adapter.exec(SCHEMA_SQL.notificationRules);
    console.log('[Database] Created notification_rules table');

    await this.recordVersion(56, 'Added notification_rules table for local event notifications');
    console.log('[Database] Migration to v56 complete');
  }

  /**
   * Migration v56 -> v57:
   * - Add a `broken` column to notification_rules, set when a rule's from/to filter
   *   references a state/type id that no longer exists in the project's board config.
   */
  private async migrateToVersion57(): Promise<void> {
    console.log('[Database] Migrating to v57: Adding broken column to notification_rules');

    await this.addColumnIfNotExists('notification_rules', 'broken', 'INTEGER NOT NULL DEFAULT 0');

    await this.recordVersion(57, 'Added broken column to notification_rules');
    console.log('[Database] Migration to v57 complete');
  }

  /**
   * Migration v51 -> v52:
   * - storage_dirs.encrypted (default 0) and storage_dirs.key_id for encrypted SDs
   */
  private async migrateToVersion52(): Promise<void> {
    console.log('[Database] Migrating to v52: Adding storage_dirs encryption columns');

    await this.addColumnIfNotExists('storage_dirs', 'encrypted', 'INTEGER NOT NULL DEFAULT 0');
    await this.addColumnIfNotExists('storage_dirs', 'key_id', 'TEXT');

    await this.recordVersion(52, 'Add storage_dirs.encrypted and key_id');
  }

  /**
   * Migration v52 -> v53:
   * - kanban_columns.sort_json (nullable) caches the column's card sort from the project CRDT
   */
  private async migrateToVersion53(): Promise<void> {
    console.log('[Database] Migrating to v53: Adding kanban_columns.sort_json');

    await this.addColumnIfNotExists('kanban_columns', 'sort_json', 'TEXT');

    await this.recordVersion(53, 'Add kanban_columns.sort_json');
  }

  /**
   * Migration v50 -> v51:
   * - Create attachments_fts (FTS5) + sync triggers (also created by createTables)
   * - Rebuild the index from the attachments table. Idempotent: clears first.
   */
  private async migrateToVersion51(): Promise<void> {
    console.log('[Database] Migrating to v51: Creating attachments_fts and backfilling');

    await this.adapter.exec(SCHEMA_SQL.attachmentsFts);
    await this.adapter.exec('DELETE FROM attachments_fts');
    await this.adapter.exec(
      `INSERT INTO attachments_fts(rowid, attachment_id, filename, pdf_title, pdf_author, extracted_text)
       SELECT rowid, id, filename, COALESCE(pdf_title, ''), COALESCE(pdf_author, ''), COALESCE(extracted_text, '')
       FROM attachments`
    );

    await this.recordVersion(51, 'Added attachments_fts for attachment browsing/search');
  }

  /**
   * Migration v57 -> v58:
   * - Create chat_channel_sync_state, chat_channels, chat_messages,
   *   chat_message_replies and chat_message_reactions tables (gh#131 chat channels)
   */
  private async migrateToVersion58(): Promise<void> {
    console.log('[Database] Migrating to v58: Adding chat channel tables');

    await this.adapter.exec(SCHEMA_SQL.chatChannelSyncState);
    await this.adapter.exec(SCHEMA_SQL.chatChannels);
    await this.adapter.exec(SCHEMA_SQL.chatMessages);
    await this.adapter.exec(SCHEMA_SQL.chatMessageReplies);
    await this.adapter.exec(SCHEMA_SQL.chatMessageReactions);

    await this.recordVersion(58, 'Added chat channel tables (gh#131)');
  }

  /**
   * Migration v58 -> v59:
   * - Widen pending_item_sync.item_type's CHECK constraint to allow 'chat-channel'
   *   (gh#131). ActivitySync tracks in-flight chat-channel catchup the same way it
   *   tracks notes/tasks/etc, but the CHECK constraint was never updated when chat
   *   channels were added, so every such insert failed with a CHECK constraint
   *   error. SQLite can't alter a CHECK constraint in place, so the table is
   *   rebuilt: rename, recreate with the new CHECK, copy rows, drop the old one.
   */
  private async migrateToVersion59(): Promise<void> {
    console.log(
      "[Database] Migrating to v59: Allowing 'chat-channel' in pending_item_sync.item_type"
    );

    await this.adapter.exec('ALTER TABLE pending_item_sync RENAME TO pending_item_sync_old');
    await this.adapter.exec(SCHEMA_SQL.pendingItemSync);
    await this.adapter.exec(`
      INSERT INTO pending_item_sync
        (sd_id, item_id, item_type, source_instance_id, expected_sequence,
         expected_profile_seq, first_seen_ts, last_attempt_ts, attempt_count)
      SELECT sd_id, item_id, item_type, source_instance_id, expected_sequence,
             expected_profile_seq, first_seen_ts, last_attempt_ts, attempt_count
      FROM pending_item_sync_old
    `);
    await this.adapter.exec('DROP TABLE pending_item_sync_old');

    await this.recordVersion(59, "Allowed 'chat-channel' in pending_item_sync.item_type (gh#131)");
    console.log('[Database] Migration to v59 complete');
  }

  /**
   * Migration v59 -> v60:
   * - Add chat_messages.embedded_links (JSON array of EmbeddedLink, stamped at
   *   send time) for delivery gating.
   * - Add the local-only chat_message_delivery_cache table (gh#131 Phase 3).
   */
  private async migrateToVersion60(): Promise<void> {
    console.log('[Database] Migrating to v60: Adding chat message delivery gating');

    await this.addColumnIfNotExists('chat_messages', 'embedded_links', 'TEXT');
    await this.adapter.exec(SCHEMA_SQL.chatMessageDeliveryCache);

    await this.recordVersion(60, 'Added chat message delivery gating (gh#131)');
  }

  /**
   * Migration v60 -> v61:
   * - Add the local-only chat_channel_read_state table: per-device unread
   *   tracking for chat channels (gh#131). Deliberately not synced.
   */
  private async migrateToVersion61(): Promise<void> {
    console.log('[Database] Migrating to v61: Adding chat channel read state');

    await this.adapter.exec(SCHEMA_SQL.chatChannelReadState);

    await this.recordVersion(61, 'Added chat channel read state (gh#131)');
  }

  /**
   * Migration v61 -> v62:
   * - Add chat_channels.description, for user-settable channel descriptions
   *   (gh#131).
   */
  private async migrateToVersion62(): Promise<void> {
    console.log('[Database] Migrating to v62: Adding chat_channels.description');

    await this.addColumnIfNotExists('chat_channels', 'description', 'TEXT');

    await this.recordVersion(62, 'Added chat_channels.description (gh#131)');
  }

  /**
   * Migration v62 -> v63:
   * - Add the local-only chat_thread_read_state table: per-device unread
   *   tracking for chat threads (gh#131 Threads nav item). Deliberately not
   *   synced, mirroring chat_channel_read_state.
   */
  private async migrateToVersion63(): Promise<void> {
    console.log('[Database] Migrating to v63: Adding chat thread read state');

    await this.adapter.exec(SCHEMA_SQL.chatThreadReadState);

    await this.recordVersion(63, 'Added chat thread read state (gh#131)');
  }

  /**
   * Migration v63 -> v64:
   * - Add a composite index on chat_messages(channel_id, created, id), so
   *   the keyset-pagination query in getMessagesForChannel (gh#131 code
   *   review Finding #8) can be satisfied by an index scan instead of a
   *   full table scan + sort.
   */
  private async migrateToVersion64(): Promise<void> {
    console.log('[Database] Migrating to v64: Adding chat_messages keyset pagination index');

    await this.adapter.exec(
      'CREATE INDEX IF NOT EXISTS idx_chat_messages_channel_created_id ON chat_messages(channel_id, created, id)'
    );

    await this.recordVersion(64, 'Added chat_messages keyset pagination index (gh#131)');
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  /**
   * Safely add a column to a table if it doesn't already exist.
   * Uses PRAGMA table_info to check rather than swallowing all ALTER TABLE errors.
   */
  private async addColumnIfNotExists(table: string, column: string, type: string): Promise<void> {
    const columns = await this.adapter.all<{ name: string }>(`PRAGMA table_info(${table})`);
    const exists = columns.some((c) => c.name === column);
    if (!exists) {
      await this.adapter.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
      console.log(`[Database] Added column ${table}.${column}`);
    }
  }
}

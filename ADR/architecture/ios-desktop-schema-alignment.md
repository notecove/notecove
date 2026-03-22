---
status: active
date: 2026-02-28
tags: [architecture, schema, ios, desktop, database, migration]
---

# iOS/Desktop Schema Alignment

## Overview

NoteCove maintains two SQLite database schemas: one for desktop (Electron/better-sqlite3) and one for iOS (Swift/GRDB). Both serve as write-through caches of CRDT data. This ADR documents the alignment strategy, naming conventions, and migration approach used to keep them consistent.

## Context

The desktop schema evolved to v26 while iOS remained at v14. Over time, naming divergences accumulated:

| Aspect              | Desktop (v26)              | iOS (pre-alignment, v14) |
| ------------------- | -------------------------- | ------------------------ |
| Kanban board table  | `kanban_boards`            | `project_boards`         |
| Kanban column table | `kanban_columns`           | `project_board_columns`  |
| Task primary key    | `note_id`                  | `id`                     |
| State/type ordering | `sort_order`               | `order`                  |
| Project uniqueness  | UNIQUE(sd_id, slug_prefix) | No constraint            |
| Missing tables      | —                          | 11 tables absent         |

These divergences created maintenance burden and sync confusion. The schemas are caches (CRDT is the source of truth), so alignment is safe — a full cache rebuild from CRDT recovers any data.

## Decision

### Desktop naming wins

Desktop has more users and a more mature schema. All naming conflicts are resolved in favor of desktop conventions. iOS migrates to match.

### No shared schema generation (for now)

We considered three approaches to keep schemas in sync:

1. **Generate Swift migration code from TypeScript schema** — High complexity, limited benefit (migrations are write-once)
2. **Shared SQL files consumed by both platforms** — Platform-specific SQL dialects (GRDB vs better-sqlite3) make this impractical
3. **TypeScript schema → JSON → Swift consumer** — Over-engineered for current needs

**Chosen approach:** Manual alignment with documentation. The schemas change infrequently (a few migrations per quarter), and the alignment audit is a one-time cost per migration. If migration frequency increases significantly, revisit option 3.

### iOS-specific columns are acceptable

iOS keeps performance-optimized columns not present on desktop:

- `slug_short`, `slug_full` — Pre-computed task slugs (avoids runtime computation on mobile)
- `child_count`, `blocker_count`, `discovered_from_count` — Denormalized relationship counts

These are cache optimizations specific to mobile's performance constraints. Desktop computes these values at query time via JOINs.

### Migration safety

SQLite migrations use table reconstruction (CREATE new → INSERT SELECT → DROP old → RENAME) rather than ALTER TABLE for column renames and constraint changes. This is necessary because SQLite's ALTER TABLE support is limited (no DROP COLUMN before 3.35, no RENAME COLUMN before 3.25, no constraint changes).

Foreign keys are disabled during reconstruction (`PRAGMA foreign_keys = OFF`) and re-enabled after. Self-referencing foreign keys (e.g., `parent_task_id REFERENCES tasks(note_id)`) are omitted from the reconstructed table because SQLite's ALTER TABLE RENAME does not update FK target table names in the schema.

## Implementation

### Migration v15: Missing tables

Creates 11 tables that exist on desktop but were absent from iOS:

| Table                         | Purpose                          |
| ----------------------------- | -------------------------------- |
| `note_links`                  | Note-to-note link tracking       |
| `checkboxes`                  | Checkbox state cache             |
| `users`                       | User identity for comments       |
| `note_moves`                  | Cross-SD move state machine      |
| `sequence_state`              | Activity log consumption offsets |
| `comment_reactions`           | Emoji reactions on comments      |
| `task_sync_state`             | Task-level sync tracking         |
| `tasks_fts`                   | Full-text search for tasks       |
| `attachments`                 | Attachment metadata cache        |
| `smart_folder_item_positions` | Manual ordering in smart folders |

Also adds `list_position TEXT` column to `notes` table.

### Migration v16: Kanban table renames

- `project_boards` → `kanban_boards`
- `project_board_columns` → `kanban_columns`

Uses table reconstruction. Updates FK references in `task_board_positions`.

### Migration v17: Sort order column renames

- `project_states.order` → `project_states.sort_order`
- `project_types.order` → `project_types.sort_order`

Uses table reconstruction (SQLite cannot rename columns in older versions).

### Migration v18: Tasks table reconstruction

- Primary key `id` → `note_id`
- Adds columns: `position TEXT`, `list_position TEXT`, `created INTEGER`, `modified INTEGER`
- Populates `created`/`modified` from the `notes` table via LEFT JOIN
- Creates `note_task_links` table (depends on `tasks(note_id)` PK)

### Migration v19: Projects uniqueness constraint

Adds `UNIQUE(sd_id, slug_prefix)` to `projects` table via reconstruction.

**Bug note:** The original v19 reconstruction omitted `sort_order` from the new table definition because `sort_order` was added by v21 (which runs after v19 for new installations). For users upgrading through v19 retroactively (i.e., v21 already applied), the reconstruction would silently drop `sort_order`. This was fixed: v19 now checks whether `sort_order` exists in the source table and conditionally copies it. v23 adds a defensive repair migration.

### Migration v20: Remove task color column

Removes the `color` column from the `tasks` table via reconstruction. This column was deprecated in favor of project-level theming.

### Migration v21: Add sort_order columns

Adds `sort_order INTEGER NOT NULL DEFAULT 0` to:

- `projects` table
- `smart_folders` table

### Migration v22: Add assignee_id to tasks

Adds `assignee_id TEXT` (nullable) to the `tasks` table to support task assignment.

### Migration v23: Repair missing sort_order (defensive)

Checks whether `projects.sort_order` exists; if not, adds it via `ALTER TABLE`. This is a no-op for databases where v19 and v21 ran in forward order, but repairs databases where the original v19 reconstruction bug (see above) dropped `sort_order`. Idempotent.

### Swift model property renames

| Model                    | Property change        | DB column    |
| ------------------------ | ---------------------- | ------------ |
| `StateConfig`            | `order` → `sortOrder`  | `sort_order` |
| `TypeConfig`             | `order` → `sortOrder`  | `sort_order` |
| `KanbanColumnConfig`     | `order` → `sortOrder`  | `sort_order` |
| `TaskRecord` (CodingKey) | `id` maps to `note_id` | `note_id`    |

Bridge function signatures (e.g., `addProjectState(... order:)`) retain the `order:` external parameter label because they pass to JavaScript which uses `"order"` as the dictionary key.

## Rollback Strategy

Since the database is a cache of CRDT data, rollback is straightforward:

1. **Delete the database file** — The app recreates it on next launch
2. **Full sync rebuilds all data** — CRDT files are the source of truth; the database is repopulated from them

If a migration fails mid-way, SQLite's transaction semantics ensure the database remains in its pre-migration state (each migration runs in an implicit transaction via GRDB's `DatabaseMigrator`).

For users who downgrade the app to a version with older schema:

- GRDB will refuse to open a database with a newer schema version than expected
- The app should detect this and offer to reset the cache (delete + rebuild)
- No CRDT data is lost in this scenario

## Schema Version Map

| iOS Version | Desktop Equivalent | What Changed                                       |
| ----------- | ------------------ | -------------------------------------------------- |
| v1-v14      | v1-v14 (partial)   | Original iOS schema                                |
| v15         | —                  | Missing tables + notes.list_position               |
| v16         | —                  | Kanban table renames                               |
| v17         | —                  | sort_order column renames                          |
| v18         | —                  | Tasks PK id→note_id, timestamps                    |
| v19         | —                  | Projects UNIQUE constraint                         |
| v20         | —                  | Remove `tasks.color` column                        |
| v21         | —                  | Add `sort_order` to projects + smart_folders       |
| v22         | —                  | Add `tasks.assignee_id`                            |
| v23         | —                  | Repair missing `projects.sort_order` (v19 bug fix) |

Note: iOS migrations v15-v23 bring iOS into alignment with desktop naming conventions and add missing features. They do not correspond 1:1 with specific desktop migration versions — instead they represent the cumulative delta between iOS v14 and desktop v26.

## Future Work

- If migration frequency increases, consider a shared schema definition (JSON or SQL) consumed by both platforms
- iOS still lacks some desktop tables (e.g., `tag_colors`) — add as needed when features require them
- Consider automated schema drift detection in CI (compare table/column lists between platforms)

## References

- Desktop schema: `packages/shared/src/database/schema.ts`
- iOS schema: `packages/ios/NoteCove/Database/Schema.swift`
- iOS migrations: `packages/ios/NoteCove/Database/DatabaseManager+Migrations.swift`
- Desktop migrations: `packages/shared/src/database/schema.ts` (inline in `MIGRATIONS` array)
- Data flow ADR: [data-flow.md](./data-flow.md)

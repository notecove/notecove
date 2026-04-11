---
status: active
date: 2026-04-10
tags: [cli, temporal, analytics, sql, notes, tasks, llm, daily-skill]
---

# Temporal Insight Engine (TIE) — Phase 1+2: SQL Temporal Analytics

This document describes the design and implementation of the Temporal Insight Engine's first two phases: surfacing recently-active ("hot") and long-idle ("cold") notes and tasks via SQL queries on the existing `modified` timestamp column.

## Overview

The Temporal Insight Engine adds CLI commands that answer two questions:

- **Hot:** What have I been working on recently?
- **Cold:** What have I not touched in a while?

These commands are designed primarily for **LLM consumption** — the output is markdown, structured for easy ingestion by an AI agent (e.g., the daily skill). They sit entirely on the read side: no CRDT mutations, no new schema, no sync paths.

```
┌──────────────────┐   HTTP over Unix socket    ┌──────────────────────────────┐
│                  │  GET /cli/notes/recent      │                              │
│  notecove CLI    │  GET /cli/tasks/recent  ──> │  Desktop CLI server          │
│  (note recent,   │  GET /cli/recent            │  (cli-server.ts)             │
│   task recent,   │                             │                              │
│   recent)        │ <── { notes, tasks }        │  NoteRepository.getRecentNotes()
│                  │                             │  NoteRepository.getColdNotes()
└──────────────────┘                             │  TaskRepository.getRecentTasks()
                                                 │  TaskRepository.getColdTasks()
                                                 │                              │
                                                 │  SQLite: notes.modified      │
                                                 └──────────────────────────────┘
```

## Commands

### `notecove note recent`

Surfaces recently-modified or long-idle **notes** (excludes task-notes).

```
notecove note recent [options]

Options:
  --hot              Show recently modified notes (default if no mode flag)
  --cold             Show long-idle notes
  --hot-days <n>     Hot threshold in days (default: 7)
  --cold-days <n>    Cold threshold in days (default: 30)
  --limit <n>        Max results per mode (default: 20)
  --json             Output raw JSON
```

**Default behaviour (no flags):** hot mode, last 7 days.

**Both flags (`--hot --cold`):** runs both queries and outputs two sections.

### `notecove task recent`

Same interface, operates on tasks instead of notes.

### `notecove recent` (unified)

Combines notes and tasks in a single call. Uses `GET /cli/recent` which issues both repository queries in parallel via `Promise.all`. Output contains `notes` and `tasks` sections.

## Architecture

### Stack

```
CLI command (packages/cli/src/commands/[note|task/]recent.ts)
  │  calls
  ▼
APIClient.recentNotes() / recentTasks() / recent()
  │  HTTP GET over Unix socket
  ▼
Desktop cli-server.ts  GET /cli/notes/recent
                       GET /cli/tasks/recent
                       GET /cli/recent
  │  calls
  ▼
NoteRepository.getRecentNotes() / getColdNotes()
TaskRepository.getRecentTasks() / getColdTasks()
  │  SQL query
  ▼
SQLite  notes.modified  (millisecond epoch integer)
```

### Repository Layer

Both `NoteRepository` and `TaskRepository` gained two methods each:

**`getRecentNotes({ days, limit, now })`**

```sql
SELECT notes.* FROM notes
LEFT JOIN tasks ON tasks.note_id = notes.id
WHERE notes.deleted = 0
  AND tasks.note_id IS NULL          -- exclude task-notes
  AND notes.modified >= ?            -- cutoff = now - days * ms_per_day
ORDER BY notes.modified DESC
LIMIT ?
```

**`getColdNotes({ coldDays, limit, now })`**

Same join and deleted filter, but `modified < cutoff` and `ORDER BY modified ASC` — oldest-idle first.

**`getRecentTasks({ days, limit, now })`** / **`getColdTasks({ coldDays, limit, now })`**

Uses `buildTaskQuery(whereClause)` — the existing helper that produces the full denormalized `TaskCache` row (including state name/color, child counts, blocker counts, slug, etc.) — with `WHERE n.deleted = 0 AND n.modified >= ?` / `< ?`.

The `now` parameter is injectable in all four methods for deterministic testing.

### Desktop Endpoints

Three new read-only `GET` endpoints in `cli-server.ts`:

| Endpoint                | Repository calls                                           | Auth                                           |
| ----------------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| `GET /cli/notes/recent` | `getNoteRepository().getRecentNotes()` or `getColdNotes()` | `hasNotesAccess` + `isNoteAuthorized` per note |
| `GET /cli/tasks/recent` | `getTaskRepository().getRecentTasks()` or `getColdTasks()` | `isTaskAuthorized` per task                    |
| `GET /cli/recent`       | both, via `Promise.all`                                    | both checks applied                            |

Query parameters: `days` (int), `limit` (int), `cold` (`"true"`), `cold_days` (int).

These endpoints are **read-only** and therefore exempt from the CLI mutating endpoint registry (see `ADR/testing/cli-endpoint-sync-coverage.md`).

### APIClient

Three new methods on `APIClient` in `packages/cli/src/client/api-client.ts`:

```typescript
recentNotes(options?: { days?, limit?, cold?, coldDays? }): Promise<{ notes: unknown[] }>
recentTasks(options?: { days?, limit?, cold?, coldDays? }): Promise<{ tasks: unknown[] }>
recent(options?: { days?, limit?, cold?, coldDays? }): Promise<{ notes: unknown[]; tasks: unknown[] }>
```

Each builds a `URLSearchParams` query string: `days`, `limit`, `cold=true`, `cold_days`.

### CLI Commands

All three commands follow the same structure: hot/cold mode flags → call appropriate API method(s) → format output.

**Default mode (no flags):** hot, last 7 days. This is the common case — "what have I been working on?"

**Output format (default — markdown):**

```markdown
## Recently Modified Notes (last 7 days)

- **Note Title** (modified: 4/8/2026)
  > Preview text here if available...
  > ID: note-id-1234
```

Empty sections are suppressed. If both modes are used and both return nothing, prints `No results.`

**`--json` output:** raw array (single mode) or `{ hot: [...], cold: [...] }` (dual mode).

## Activity Proxy: `modified` Timestamp

Phase 1+2 uses the `modified` column in the `notes` table as the sole activity proxy. This column is written by the sync layer whenever a note's CRDT document is updated.

**What `modified` captures:**

- Title edits
- Content edits
- Tag changes
- Any CRDT update that flows through `upsertNote`

**What `modified` does NOT capture:**

- Edit frequency or edit count (only the timestamp of the most recent edit)
- CRDT-level sequence numbers or vector clock state

**Deferred (Phase 3+):** A true edit-frequency index built from CRDT sequence numbers to distinguish "touched once last Tuesday" from "edited 40 times last Tuesday". This is out of scope for Phase 1+2.

## Integration with Daily Skill

Step 5.5 of the daily skill (`~/daily/.claude/commands/daily.md`) runs:

```bash
notecove recent --hot --hot-days 7 --limit 20
notecove recent --cold --cold-days 30 --limit 20
```

The output feeds the Daily Brief construction: hot tasks show momentum; cold tasks are candidates for surface-and-decide. The full output is not written verbatim into the daily note — it informs the LLM's selection of items for **Today's 10** and the coaching observation.

On Saturdays (weekly review mode), wider windows are used: `--hot-days 14 --limit 30` and `--cold-days 60 --limit 20`.

## Design Decisions

### Why `modified` instead of a dedicated analytics table?

The `modified` column already exists, is maintained by the sync layer, and requires no schema changes. A dedicated analytics table would require new write paths, CRDT coordination, and migration — significant cost for a first pass. Phase 1+2 is intentionally lightweight.

### Why separate note/task endpoints AND a unified endpoint?

The separate endpoints (`/cli/notes/recent`, `/cli/tasks/recent`) let callers fetch only what they need. The unified `/cli/recent` is a convenience for the common case (daily skill, LLM context window) where both are needed — it runs both queries in parallel so the latency is the same as a single query.

### Why three CLI commands (`note recent`, `task recent`, `recent`)?

Consistent with the existing CLI structure: `notecove note <verb>` and `notecove task <verb>` are the entry points for type-specific operations. The top-level `notecove recent` is the unified shorthand.

### Why markdown output by default, not JSON?

These commands are designed for LLM consumption. Markdown is directly usable in prompts without parsing. `--json` is available for scripting.

### Why `--hot`/`--cold` flags instead of a positional argument?

Both modes can be active simultaneously (`--hot --cold` shows two sections). A positional argument cannot represent this; flags can.

## Files Changed

| File                                                                        | Change                                       |
| --------------------------------------------------------------------------- | -------------------------------------------- |
| `packages/desktop/src/main/database/note-repository.ts`                     | Added `getRecentNotes`, `getColdNotes`       |
| `packages/desktop/src/main/database/__tests__/note-repository.test.ts`      | Tests for both methods                       |
| `packages/desktop/src/main/database/task-repository.ts`                     | Added `getRecentTasks`, `getColdTasks`       |
| `packages/desktop/src/main/database/__tests__/task-repository.test.ts`      | Tests for both methods                       |
| `packages/desktop/src/main/cli-server/cli-server.ts`                        | Added 3 GET endpoints                        |
| `packages/desktop/src/main/cli-server/__tests__/temporal-endpoints.test.ts` | Tests for all 3 endpoints                    |
| `packages/cli/src/client/api-client.ts`                                     | Added `recentNotes`, `recentTasks`, `recent` |
| `packages/cli/src/client/__tests__/api-client.test.ts`                      | Tests for all 3 methods                      |
| `packages/cli/src/commands/note/recent.ts`                                  | `notecove note recent` command               |
| `packages/cli/src/commands/note/__tests__/recent.test.ts`                   | Command tests                                |
| `packages/cli/src/commands/task/recent.ts`                                  | `notecove task recent` command               |
| `packages/cli/src/commands/task/__tests__/recent.test.ts`                   | Command tests                                |
| `packages/cli/src/commands/recent.ts`                                       | Unified `notecove recent` command            |
| `packages/cli/src/commands/__tests__/recent.test.ts`                        | Command tests                                |
| `packages/cli/src/commands/note/index.ts`                                   | Registered `note recent`                     |
| `packages/cli/src/commands/task/index.ts`                                   | Registered `task recent`                     |
| `packages/cli/src/index.ts`                                                 | Registered `recent`                          |
| `~/daily/.claude/commands/daily.md`                                         | Added Step 5.5                               |

## Future Work

- **TIE Phase 3+:** CRDT edit-frequency index — parse sequence numbers to count edits per time window. Distinguishes "barely touched" from "heavily edited". Requires a new write path and potentially a new table.
- **Search integration:** surface hot/cold context alongside search results.
- **Smart folder integration:** a "Recently Active" smart folder driven by the same temporal queries.

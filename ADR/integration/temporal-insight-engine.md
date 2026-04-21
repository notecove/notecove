---
status: active
date: 2026-04-21
tags: [cli, temporal, analytics, sql, notes, tasks, llm, daily-skill, momentum, event-log]
---

# Temporal Insight Engine (TIE) — Phases 1–4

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

---

# TIE Phase 3+4: Momentum Scoring & Context Snapshot

## Overview

Phase 3+4 adds momentum scoring (edit frequency + recency weighting) and co-activity topology discovery ("wings") to the TIE. The result is exposed via `notecove context snapshot`.

**Design deviation from Phase 1+2 future-work note:** Phase 1+2 anticipated CRDT sequence number parsing for edit frequency. Phase 3+4 instead uses the **event log** (`event_log` table via `EventLogRepository`) — simpler, already capturing the right events, no CRDT binary parsing required.

## Momentum Scoring

Each event in the log contributes `weight × timeBucket` to an item's momentum score.

**Event weights:**

| Event type                                           | Weight      |
| ---------------------------------------------------- | ----------- |
| `note.modified`, `task.modified`                     | 3           |
| `note.created`, `task.created`, `task.state_changed` | 2           |
| `note.opened`, `task.opened`                         | 1           |
| All others                                           | 0 (ignored) |

**Time buckets (age of event at query time):**

| Age          | Multiplier |
| ------------ | ---------- |
| < 24 hours   | ×3         |
| 24h – 7 days | ×2         |
| > 7 days     | ×1         |

Scores are computed on-the-fly by `TimelineBuilder.computeScores(events, now)` — not stored in the database. This keeps the implementation read-only.

## Wing Detection

A "wing" is a cluster of notes/tasks that tend to be worked on together — inferred from co-activity patterns, not user declaration.

**Algorithm (`WingDetector.detect`):**

1. For each item, compute its set of active calendar days (`YYYY-MM-DD` strings) from the event log
2. For every pair of items, compute Jaccard similarity on their active-day sets
3. Build an adjacency graph: add an edge if Jaccard ≥ 0.3
4. Find connected components via BFS → each component is a wing

A single item with no overlapping peers is a wing of size 1 (omitted from the wings display in the CLI but included in the response).

## `GET /cli/context/snapshot` Endpoint

```
GET /cli/context/snapshot?hot_days=7&cold_days=30&limit=20
Authorization: Bearer <token>
```

**Processing:**

1. Query event log for the hot window: `EventLogRepository.query({ since: now - hotDays * ms })`
2. Compute momentum scores: `MomentumTimelineBuilder.computeScores(events, now)`
3. Batch-fetch note/task metadata for scored items (via `getNotes`/`getTasks`)
4. Apply per-item auth filtering (`isNoteAuthorized`/`isTaskAuthorized`)
5. Fetch cold items via `getColdNotes`/`getColdTasks` (existing Phase 1+2 methods)
6. Detect wings from the same event set
7. Return structured JSON

**Response schema:**

```json
{
  "generatedAt": "ISO-8601",
  "window": { "hotDays": 7, "coldDays": 30 },
  "hot": [
    {
      "id": "...",
      "title": "...",
      "type": "note|task",
      "modified": 1745000000000,
      "momentumScore": 15,
      "editCount": 4,
      "openCount": 2,
      "preview": "...",
      "slug": "PROJ-42", // tasks only
      "stateName": "Doing", // tasks only
      "stateColor": "#3B82F6" // tasks only
    }
  ],
  "cold": [
    {
      "id": "...",
      "title": "...",
      "type": "note|task",
      "modified": 1740000000000,
      "daysSinceActivity": 51,
      "preview": "...",
      "slug": "...",
      "stateName": "...",
      "stateColor": "..." // tasks only
    }
  ],
  "wings": [{ "itemIds": ["..."], "items": [{ "itemId": "...", "itemType": "note|task" }] }]
}
```

This endpoint is **read-only** → exempt from the CLI mutating endpoint registry.

**Import note:** `cli-server.ts` already imports `TimelineBuilder` from `@notecove/shared/history` (for document revision history). The momentum builder is aliased `MomentumTimelineBuilder` to avoid the naming collision.

## `notecove context snapshot` Command

```
notecove context snapshot [options]

Options:
  --hot-days <n>   Hot window in days (default: 7)
  --cold-days <n>  Cold window in days (default: 30)
  --limit <n>      Max hot items (default: 20)
  --json           Output raw JSON instead of human-readable text
```

Default text output shows three sections (suppressed if empty): **Hot Items**, **Cold Items**, **Co-activity Clusters (Wings)**.

## Files Added/Modified (Phase 3+4)

| File                                                                               | Change                                  |
| ---------------------------------------------------------------------------------- | --------------------------------------- |
| `packages/desktop/src/main/temporal/timeline-builder.ts`                           | NEW — `TimelineBuilder.computeScores()` |
| `packages/desktop/src/main/temporal/__tests__/timeline-builder.test.ts`            | NEW — 20 tests                          |
| `packages/desktop/src/main/temporal/wing-detector.ts`                              | NEW — `WingDetector.detect()`           |
| `packages/desktop/src/main/temporal/__tests__/wing-detector.test.ts`               | NEW — 10 tests                          |
| `packages/desktop/src/main/cli-server/cli-server.ts`                               | Added `GET /cli/context/snapshot` route |
| `packages/desktop/src/main/cli-server/__tests__/context-snapshot-endpoint.test.ts` | NEW — 11 tests                          |
| `packages/cli/src/client/api-client.ts`                                            | Added `contextSnapshot()` method        |
| `packages/cli/src/client/__tests__/api-client.test.ts`                             | 4 new tests                             |
| `packages/cli/src/commands/context/snapshot.ts`                                    | NEW — snapshot command                  |
| `packages/cli/src/commands/context/index.ts`                                       | NEW — context subcommand group          |
| `packages/cli/src/commands/context/__tests__/snapshot.test.ts`                     | NEW — 10 tests                          |
| `packages/cli/src/index.ts`                                                        | Registered `contextCommand`             |

## Future Work

- **Search integration:** surface hot/cold context alongside search results.
- **Smart folder integration:** a "Recently Active" smart folder driven by the same temporal queries.
- **Semantic wing clustering:** cluster wings by topic/theme using embedding similarity (deferred).

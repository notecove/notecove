---
status: active
date: 2026-04-17
tags: [activity-log, event-log, event-bus, sqlite, desktop, cli, ipc, retention]
---

# Activity Log (Persistent Event Log)

This document describes the NoteCove Activity Log feature: a per-device SQLite-backed persistent store of mutation events, exposed via a desktop UI modal and a `notecove activity` CLI surface.

## Naming Disambiguation

**IMPORTANT**: The name "activity log" is overloaded in NoteCove:

| Name                                | Location                                                     | Purpose                                                                                          |
| ----------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| **Activity Log** (this doc)         | `packages/desktop/src/main/database/event-log-repository.ts` | Per-device persistent event log, user-facing, local-only                                         |
| `activity-logger.ts` (sync)         | `packages/shared/src/storage/activity-logger.ts`             | Cross-instance sync coordination; writes `.activity` entries to the Storage Directory filesystem |
| `activity-log-consumption.md` (ADR) | `ADR/storage/activity-log-consumption.md`                    | Describes the sync-coordination activity log (NOT this feature)                                  |

**Do not confuse these.** The Activity Log feature described here is entirely separate from the sync-layer activity log. The sync-layer `activity-logger.ts` manages `.activity` entries for CRDT coordination between devices. This feature manages an `event_log` SQLite table for user-visible history.

Internal code uses the prefix `EventLog` / `event_log` to avoid collision.

## Overview

The Activity Log captures every mutation event emitted on the `EventBus` (plus debounced `opened` events) into a local SQLite table. It is:

- **Per-device** — not synced; each device has its own log
- **Local-only** — never written to the Storage Directory or propagated via the sync layer
- **Configurable retention** — user-controlled via Settings > Advanced; default 90 days
- **Queryable** — via the Tools > Activity Log modal (desktop) and `notecove activity` CLI commands

## Architecture

```
┌────────────────────────────────────────────────────────────────────────┐
│  Notecove Desktop (main process)                                       │
│                                                                        │
│  ┌─────────────┐    emit()    ┌──────────────┐                         │
│  │ IPC handlers│ ──────────> │   EventBus   │ ──on('*')──> EventLogSink│
│  │ (mutations) │             └──────────────┘                    │     │
│  └─────────────┘                                                  ▼     │
│  ┌─────────────┐    opened    ┌──────────────────┐          event_log  │
│  │  Note/Task  │ ──────────> │OpenedEventDebouncer│──────>   SQLite    │
│  │  UI / CLI   │             └──────────────────┘          (local DB) │
│  └─────────────┘                                                        │
│                                                                        │
│  ┌─────────────────────┐  IPC   ┌──────────────────────────────────┐  │
│  │  ActivityLogModal   │ <────> │ activity-log-handlers.ts          │  │
│  │  (renderer)         │       │ activityLog:query / :getStats     │  │
│  └─────────────────────┘       └──────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
         │
         │ Unix socket (CLI)
         ▼
┌──────────────────────────────────────────────────────┐
│  GET /cli/activity-log/search                        │
│  GET /cli/activity-log/stats                         │
│  POST /cli/activity-log/purge                        │
│  ──────────────────────────────────────────────────  │
│  notecove activity search [options]                  │
│  notecove activity tail [--type <pattern>]           │
│  notecove activity stats                             │
│  notecove activity purge --before <duration>         │
└──────────────────────────────────────────────────────┘
```

## Key Components

### EventLogRepository

**File**: `packages/desktop/src/main/database/event-log-repository.ts`

SQLite-backed repository for the `event_log` table. Schema introduced at `SCHEMA_VERSION 43`.

```sql
CREATE TABLE event_log (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL,
  source     TEXT NOT NULL,  -- 'local' | 'sync'
  item_type  TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  item_slug  TEXT,
  payload    TEXT,           -- JSON
  timestamp  TEXT NOT NULL,  -- ISO 8601
  created_at INTEGER NOT NULL  -- epoch ms, for retention queries
);
```

Key methods:

- `insert(event)` — persists a single event
- `query(filter)` — filtered query supporting `type`, `typePattern` (glob), `itemType`, `itemId`, `source`, `since`/`until` (epoch ms), `limit`, `offset`
- `purge(beforeMs)` — delete events older than a timestamp (retention enforcement)
- `getStats()` — returns `{ totalCount, byType, oldestTimestampMs, newestTimestampMs }`

### EventLogSink

**File**: `packages/desktop/src/main/events/event-log-sink.ts`

Subscribes to `EventBus` with `bus.on('*', ...)` and persists events whose type is in the `PERSISTED_EVENT_TYPES` allowlist. Records both `source: 'local'` and `source: 'sync'` events.

Important properties:

- **Allowlist-based**: only types in `PERSISTED_EVENT_TYPES` are persisted; unknown event types are silently dropped
- **Error isolation**: a failed insert does not propagate — the sink catches and logs errors
- **No deduplication**: duplicate events (same `id`) are silently ignored via `INSERT OR IGNORE`

### OpenedEventDebouncer

**File**: `packages/desktop/src/main/events/opened-event-debouncer.ts`

Debounces `note.opened` and `task.opened` events: repeated opens of the same item within 5 minutes emit only one event. Different items are tracked independently. The 5-minute window is a **sliding window** that resets on each suppressed open.

### Retention System

**File**: `packages/desktop/src/main/database/event-log-retention.ts`

Retention is stored in the app-state DB under `AppStateKey.ActivityLogRetentionDays`. Values:

- `null` / absent — default (90 days)
- `'off'` — retention disabled (events accumulate indefinitely)
- `'infinite'` — synonym for `'off'`
- number string — days to retain

**Important**: when retention is `'off'`, the sink still writes events. The purger skips the purge pass, so events are never deleted. This is by design — `'off'` means "never purge", not "never record".

**EventLogPurger** (`event-log-purger.ts`):

- Runs immediately on startup, then every 24 hours
- Calls `repository.purge(cutoffMs)` where `cutoffMs = now - retentionDays * 86400000`
- Skips the pass when retention is `'off'` or `'infinite'`
- Errors are swallowed (purge failure is non-fatal)

### IPC Handlers

**File**: `packages/desktop/src/main/ipc/handlers/activity-log-handlers.ts`

Registers:

- `activityLog:query` — calls `EventLogRepository.query(filter)`
- `activityLog:getStats` — calls `EventLogRepository.getStats()`

Registered via `HandlerRegistry` at startup; unregistered on destroy.

### UI Modal

**File**: `packages/desktop/src/renderer/src/components/ActivityLogModal/ActivityLogModal.tsx`

Opened via menu IPC event `menu:viewActivityLog`. Implements the **HistoryView pattern**: a fixed-position `<Box>` overlay (not MUI Dialog) so that Playwright can reliably find `data-testid="activity-log-modal"` in the DOM.

Key `data-testid` attributes:

- `activity-log-modal` — root overlay
- `activity-log-close-btn` — close button
- `activity-log-stats` — stats summary section
- `activity-log-type-filter` — text input for type pattern filter
- `activity-log-search-btn` — search/apply button
- `activity-log-empty` — empty state message
- `activity-log-event-row` — each event row
- `activity-log-event-type` — event type cell within a row

**Escape key** is handled via `document.addEventListener('keydown', ...)` in a `useEffect`, NOT via React's `onKeyDown` prop — because the overlay has no focused element by default and keyboard events dispatched to `page.keyboard.press('Escape')` in Playwright tests would not reach React's synthetic event system.

### CLI Surface

**Endpoints** (in `packages/desktop/src/main/cli-server.ts`):

- `GET /cli/activity-log/search` — query with filter params
- `GET /cli/activity-log/stats` — summary statistics
- `POST /cli/activity-log/purge` — manual purge (requires `beforeMs` in body)

**Commands** (in `packages/cli/src/commands/activity.ts`):

- `notecove activity search [--type <pattern>] [--since <duration>] [--until <duration>] [--item-type <type>] [--item-id <id>] [--source local|sync] [--limit N]`
- `notecove activity tail [--type <pattern>]` — live SSE stream reusing the existing `/cli/events` endpoint
- `notecove activity stats`
- `notecove activity purge --before <duration>` — duration supports `Nd`/`Nh`/`Nm`/`Ns`/raw-ms

## Menu IPC Flow

The menu item "Tools > Advanced > Activity Log..." sends `menu:viewActivityLog` via `BrowserWindow.webContents.send()`. The preload layer exposes `window.electronAPI.menu.onViewActivityLog(callback)` which registers an `ipcRenderer.on('menu:viewActivityLog', ...)` listener. `useMenuHandlers` in the renderer calls this to set `activityLogOpen = true`.

**Headless/test mode note**: In `E2E_HEADLESS=1` mode, `BrowserWindow.isVisible()` returns `false` for all windows because `newWindow.show()` is never called. Any `sendMenuEvent` helper in e2e tests MUST check `!win.webContents.isDestroyed()` rather than `win.isVisible()`.

## What Is NOT Logged

- Events NOT in the `PERSISTED_EVENT_TYPES` allowlist
- Internal system events (e.g., DB health checks, scheduler ticks)
- The log is NOT written to the Storage Directory and is NOT synced

## Relationship to Other Systems

| System                                                             | Relationship                                                                                               |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| `EventBus` (`integration/event-system.md`)                         | This feature adds a persistent sink; the EventBus itself is unchanged                                      |
| Temporal Insight Engine (`integration/temporal-insight-engine.md`) | Sibling feature; TIE queries `modified` timestamps in SQLite; Activity Log captures discrete event history |
| Sync-layer activity log (`storage/sync-coordination.md`)           | Completely different system; do not confuse the two                                                        |
| SSE endpoint (`integration/event-system.md`)                       | `notecove activity tail` reuses the existing `/cli/events` SSE stream with a type filter                   |
| Event naming (`integration/event-naming-convention.md`)            | All new event types follow dot-syntax: `note.opened`, `task.opened`                                        |

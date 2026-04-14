---
status: active
date: 2026-04-10
tags: [events, sse, event-bus, ring-buffer, mcp, cli, integration]
---

# Event System Architecture

This document describes the NoteCove event system: the in-process `EventBus`, the SSE streaming endpoint, ring-buffer replay, and CLI/MCP access patterns.

## Overview

The event system provides a way for external tools (CLI, MCP clients, scripts) to observe mutations happening in the desktop app in real-time. It uses **Server-Sent Events (SSE)** over the existing CLI Unix socket transport.

```
┌────────────────────────────────────────────────────────────────────────┐
│  Notecove Desktop (main process)                                       │
│                                                                        │
│  ┌─────────────┐    emit()    ┌──────────────┐  ring buffer  ┌──────┐  │
│  │ CLI Server  │ ──────────> │   EventBus   │ ──────────>  │ 500  │  │
│  │ (mutations) │             │              │               │events│  │
│  └─────────────┘             └──────┬───────┘               └──────┘  │
│  ┌─────────────┐    emit()          │ on('*', handler)                 │
│  │  SD Watcher │ ──────────>        │                                  │
│  │  (sync cb)  │             ┌──────▼────────────┐                     │
│  └─────────────┘             │  SSE Subscribers  │ ── HTTP/SSE ──>     │
└────────────────────────────────────────────────────────────────────────┘
                                                            │
                                               ┌────────────▼──────────┐
                                               │  notecove CLI / MCP   │
                                               │  external tools       │
                                               └───────────────────────┘
```

## EventBus

**File**: `packages/desktop/src/main/events/event-bus.ts`

The `EventBus` is the single in-process event broker in the desktop main process.

### Key Properties

- **Typed subscriptions**: `bus.on('task.created', handler)` — exact match
- **Domain wildcards**: `bus.on('task.*', handler)` — matches `task.created`, `task.modified`, etc.
- **Global wildcard**: `bus.on('*', handler)` — matches everything
- **Subscriber isolation**: one subscriber throwing does NOT affect others
- **Ring buffer**: last 500 events buffered in memory for replay on reconnect
- **Monotonic sequence numbers**: each event gets a `seq` number assigned at emit time

### Ring Buffer

The ring buffer stores the last N events (default 500) in memory. When the buffer fills, the oldest events are evicted. The `seq` number assigned to each event is monotonically increasing across the process lifetime.

Use `bus.getEventsSince(afterSeq)` to retrieve events with `seq > afterSeq`.

### Event Envelope

```typescript
interface NotecoveEvent {
  id: string; // UUID — idempotency key (set by emitter)
  seq?: number; // Monotonic sequence number (assigned by EventBus at emit time)
  type: string; // Dot-syntax type, e.g. "task.created"
  timestamp: string; // ISO 8601
  source: 'local' | 'sync'; // Origin: CLI/UI mutation vs sync-arrived mutation
  item: { type: string; id: string }; // Primary entity affected
  payload: Record<string, unknown>; // Event-specific data
}
```

## Event Types

| Type                          | Source     | Description                                    |
| ----------------------------- | ---------- | ---------------------------------------------- |
| `task.created`                | local      | Task created via CLI or UI                     |
| `task.modified`               | local/sync | Task metadata or content changed               |
| `task.deleted`                | local/sync | Task soft-deleted                              |
| `note.created`                | local      | Note created                                   |
| `note.modified`               | local      | Note metadata or content changed               |
| `note.deleted`                | local/sync | Note soft-deleted                              |
| `folder.updated`              | local      | Folder created, renamed, moved, or deleted     |
| `project.created`             | local      | Project created                                |
| `project.modified`            | local      | Project modified                               |
| `project.deleted`             | local      | Project deleted                                |
| `smart_folder.updated`        | local      | Smart folder created, modified, or deleted     |
| `smart_folder.item_matched`   | local      | Item now matches a smart folder filter         |
| `smart_folder.item_unmatched` | local      | Item no longer matches a smart folder filter   |
| `sync.completed`              | local      | Activity sync quiet period elapsed for an SD   |
| `storage_dir.updated`         | local      | Storage directory added, renamed, or deleted   |
| `comment.thread_added`        | local      | Comment thread added to task or note           |
| `comment.reply_added`         | local      | Reply added to a comment thread                |
| `comment.thread_updated`      | local      | Comment thread resolved/reopened               |
| `attachment.ocr_completed`    | local      | PDF text extraction finished for an attachment |

## SSE Endpoint

**Route**: `GET /cli/events`
**Auth**: Requires `events:subscribe` scope in the Bearer token

### Query Parameters

| Parameter | Values                   | Default   | Description                                                                              |
| --------- | ------------------------ | --------- | ---------------------------------------------------------------------------------------- |
| `types`   | comma-separated patterns | (all)     | Filter by event type. Supports exact match, domain wildcard (`task.*`), and global (`*`) |
| `detail`  | `minimal`, `full`        | `minimal` | With `full`, includes current DB state snapshot in the event payload                     |

### Request Headers

| Header          | Description                                                                      |
| --------------- | -------------------------------------------------------------------------------- |
| `Last-Event-ID` | If present, replays buffered events with `seq > value` before entering live mode |

### SSE Frame Format

```
id: <seq>
data: <JSON event envelope>

```

The SSE `id:` field uses the monotonic sequence number (not the event UUID). This allows clients to reconnect with `Last-Event-ID: <last-seq>` to receive missed events.

### Replay on Reconnect

When a client reconnects after a brief disconnection:

1. Client sends `Last-Event-ID: <last-seq-seen>` in the reconnect request header
2. Server replays all buffered events with `seq > last-seq-seen` immediately
3. Server then enters live mode and delivers events as they arrive
4. Replay respects the `?types=` filter

The ring buffer holds 500 events, so reconnects within the window of the last 500 events are lossless. Reconnects beyond that window will miss some events — clients should use `GET /cli/events/recent?since=0` to catch up before reconnecting.

## REST Endpoint (Polling)

**Route**: `GET /cli/events/recent`
**Auth**: Requires `events:subscribe` scope

A non-streaming REST endpoint for polling use cases. Returns buffered events from the ring buffer. Suitable for MCP tools and scripts that cannot maintain long-lived connections.

### Query Parameters

| Parameter | Type    | Default | Description                                        |
| --------- | ------- | ------- | -------------------------------------------------- |
| `since`   | integer | 0       | Return only events with `seq > since`              |
| `limit`   | integer | 100     | Max number of events to return (takes most recent) |
| `types`   | string  | (all)   | Comma-separated event type filter patterns         |

### Response

```json
{
  "events": [
    { "id": "...", "seq": 42, "type": "task.created", ... },
    ...
  ]
}
```

## CLI Access

### Live Stream

```bash
# Subscribe to all events
notecove events

# Filter by type
notecove events --types "task.*,note.created"

# Full detail (includes DB snapshot per event)
notecove events --detail full

# Resume from last known position
notecove events --last-event-id 42

# Raw JSON output
notecove events --json
```

### Polling (Recent Events)

```bash
# Get all buffered events
notecove events recent --json

# Poll for new events since cursor
notecove events recent --since 42 --json

# Filter by type
notecove events recent --types "task.*" --json

# Limit results
notecove events recent --limit 20 --json
```

## MCP Access

MCP tools cannot maintain long-lived connections (they use `spawnSync`). Use the polling endpoint:

```json
["events", "recent", "--json"]
["events", "recent", "--since", "42", "--json"]
["events", "recent", "--types", "task.*", "--json"]
```

Typical MCP polling pattern:

1. Call `["events", "recent", "--json"]` — record highest `seq` value
2. Process returned events
3. On next poll: `["events", "recent", "--since", "<last-seq>", "--json"]`

## Source Attribution

Events carry a `source` field to distinguish locally-initiated changes from sync-arrived changes:

- `source: 'local'` — mutation was initiated by this instance (CLI command, UI action)
- `source: 'sync'` — mutation arrived via activity-log sync from another instance

This lets subscribers react differently to local vs. remote changes (e.g., skip UI update for local mutations that already updated the UI optimistically).

## Attachment OCR Events

`attachment.ocr_completed` is emitted by the `OcrQueue` in the main process after each PDF attachment finishes text extraction. It fires whether extraction succeeded or failed.

**Payload** (`AttachmentOcrCompletedPayload`):

```typescript
{
  noteId: string;       // The note that owns the attachment
  sdId: string;         // Storage directory the attachment lives in
  attachmentId: string; // The PDF attachment's ID
  success: boolean;     // true if text was extracted (even if empty)
  error?: string;       // Error message when success is false
  dois?: string[];      // DOIs found in the extracted text (only when success and DOIs present)
}
```

**`item`** in the event envelope: `{ type: 'note', id: noteId }`.

**Typical uses**:

- Trigger UI badge/notification when OCR completes for a note the user is viewing
- Consume `dois` to offer one-click reference creation for newly discovered DOIs
- Drive a progress indicator during startup backfill

## Smart Folder Membership Events

When a task or note is created, modified, or deleted, the server automatically evaluates smart folder membership delta and emits:

- `smart_folder.item_matched` — item now satisfies a smart folder's filter
- `smart_folder.item_unmatched` — item no longer satisfies a smart folder's filter

These events are emitted in addition to the primary mutation event (`task.created` etc.).

## When to Read This ADR

Read this document when:

- Adding new event types or emitters
- Modifying the SSE or polling endpoints
- Working on CLI event commands (`notecove events`)
- Building MCP tools that observe NoteCove state
- Troubleshooting event delivery or replay

## Related Documents

- `integration/cli-ipc-architecture.md` — CLI↔Desktop transport and auth
- `integration/ipc-protocol.md` — IPC protocol for Electron main↔renderer

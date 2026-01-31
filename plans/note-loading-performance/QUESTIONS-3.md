# Questions - Round 3: Startup Sync Architecture

## Finding

The iOS app calls `fullSync()` on every launch — which iterates over every note on disk, loads CRDT files, extracts metadata, and upserts to DB — even when the DB is already populated from a previous session. This is unnecessary because:

1. Activity log watermarks are persisted to SQLite and restored on cold start
2. `ActivitySync.syncFromOtherInstances()` already processes only new entries since the last watermark
3. The `ActivityMonitor` polling + `BackgroundSyncService.syncFromActivity()` path handles incremental sync correctly

## Proposed Startup Behavior

### Cold start with empty DB (first SD attachment)

→ `fullSync()` — enumerate all notes, load CRDT, extract metadata, populate DB. Show `SyncProgressView`.

### Warm start with populated DB (normal app launch)

→ **Incremental sync only:**

1. Show notes list from DB cache immediately
2. Initialize CRDT bridge (needed for activity processing)
3. Process activity logs since last watermark (only changed notes)
4. Start `ActivityMonitor` polling for ongoing changes
5. Let polling group handle files still arriving from cloud

### Explicit full re-sync (user-triggered or after DB reset)

→ `fullSync()` as above

## ADR Updates Needed

The ADRs should document:

1. **Startup sync strategy** — distinction between cold/warm start behavior
2. **When fullSync is appropriate** — first SD attachment, DB reset, explicit user request
3. **Warm start contract** — DB cache is trusted, only activity log deltas are processed
4. **Activity log as the source of truth for incremental sync** — watermarks enable resumption from exactly where the last session left off

## Question

Should the ADR update be a separate step in the plan (done before implementation), or should I draft it as part of the implementation step?

Separate step in the plan

Also: are there edge cases where a warm start should fall back to fullSync? For example:

- App was updated to a new version (schema migration might invalidate cached data)
- SD directory structure changed externally (notes added/removed outside NoteCove)
- DB exists but is very stale (app hasn't been opened in weeks — activity logs may have been compacted)

For the stale case: activity log compaction keeps the last 10,000 entries. If watermarks point past the compaction boundary, we'd process from the new start. But if entirely new notes were created by another instance and the activity entries were compacted away, we'd miss them. This might warrant an occasional "reconciliation" pass (e.g., once a day, or on first launch after >24h) that checks for notes on disk not in the DB.

If we detect that we're not current enough with respect to the activity log where we may have missed things (I'd want to see what you come up with, as observing across a activity compaction boundary isn't a priori the trigger -- I have thoughts here), I think a reconciliation phase makes sense. But even stale, we should be able to come up quickly, but maybe it makes sense to have a little popup notifying the user that "wow, you're way behind, your view may be stale", and then in the background, not blocking the view, we bring things up to date in a more brute-force manner.

I would like something to just do a full resync triggered by the user. In desktop, there is a menu item tools>advanced>reindex notes that I had intended for this, but I don't know what it actually does, but this is what I intended it for. I'd want something similar (maybe in the settings pane) for ios.

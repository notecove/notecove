---
created: 1768151842810
folder: /notecove/Product
modified: 1769165636755
pinned: true
---

# Storage Implementation Tenets

# Storage Use Cases

1. Per Profile Identification - e.g. what os, @ handles
2. Collaborative Configuration (small data) - e.g. task board configurations, folders
3. Collaborative Unbounded Storage (large cardinality) -- e.g. tasks, notes
4. Immutable Blobs -- e.g. attachments: images, pdfs, video

# Goals

- Fast loading, update in real-ish time -- only limited by filesystem sync speed.
- Never lose anything. At worst, it may be misplaced, but should be recoverable if no files have been deleted.
- Be easy to quickly diagnose a bunch of stuff just with finder & files-app. or similar tooling on mobile platforms.
- Make reasonable effort to make initial connections to an SD from an instance fast.
- Minimize the number of files that need to be watched. File watching across file systems and operating systems can be incomplete, especially with large numbers of files. If we have to poll files, we want to be very strategic about it and keep that set small for those we need to poll frequently.

# Restrictions/Assumptions

- Require no centralized coordination past the filesystem for normal usage.
- Do not assume case sensitivity in the filesystem.
- Do not assume the capability of paths longer than 256 chars
- Do not assume any file sync order. Specifically, either the activity or the files related to that activity may sync in either order.
- Do not assume that full records will sync, so files may appear truncated.
- We do assume that files will eventually sync over without corruption.

# Implementation Details

1. <u>**_All_**</u> files are single writer.
2. Don't duplicate data -- if the profile_id is in the filename, don't need it in the file. **Exception:** the dropped-activity sidecar files (`{profileId}.{instanceId}.dropped.jsonl`, see `format-design.md`) deliberately repeat `profileId`/`instanceId` inside each JSON record despite them already being in the filename (gh#92). These are diagnostic records meant to be read individually by the admin CLI health check, often after being copied, grepped, or pasted out of context (e.g. into a bug report); a record that's self-describing without its filename is worth the few duplicated bytes, since these are rare/exceptional records, not a high-volume structure where duplication would meaningfully bloat storage.
3. Use CRDTs for data unless there's a compelling reason to otherwise. For example profile files need not be CRDT because they are rarely edited, unlikely to be changed by the user in quick succession across devices, and do not build a shared structure across profiles like notes or folders.
4. With the goal to minimize the number of files that need to be watched, with exception of the profiles directory, all changes can be communicated via the activity log.
5. If you read activity for an item type you don't know about, do not fail, just skip it.
6. For multiple item storage, the path for the directory for that item is `{SD}/{item_type}/{first_char_of_id}/{second_char_of_id}/{id}/`. Multiple item types are: **notes**, **tasks**, **chat channels**. These use two-level sharding because they can grow to large numbers.
7. For single item storage, the path is `{SD}/{type}`. Single item types are: **folders**, **projects**. These don't need sharding because there's only one of each per SD (though they contain multiple items internally via CRDT).
8. The UI should only read from the database, never the raw files, except perhaps during initial attach of an sd, except potentially for debug/expert-mode things that show under the Tools>Advanced menu -- but you need to ask the user before doing so.
9. The sync infrastructure should update the database and send appropriate signals to the UI to be able to update in real time based on the change.
10. The sync infrastructure should make NO assumptions about _when_ updates will show up. While we want updates to apply changes quickly, at no point should we permanently give up. We have code that implements polling groups, a two layer process to monitor for changes we know should come eventually, as well as in the event that me somehow miss something. At worst it will show up late.
11. NEVER dot prefix files in the sd. There's no need to hide anything.
12. For ids, use the compressed length 26 form of ids that are Crockford base32 that you find everywhere. We may tolerate existing ids in other formats, but anything new MUST be the shorter version. `./packages/shared/src/utils/uuid-encoding.ts` is what you should use.
13. Don't add any extraneous prefixes or suffixes to the profile id or instance id such as `ios`or `android` or whatever. We have profile JSON files in `{SD}/profiles` where we can figure out what kind of platform it is.

## Profile Storage (Two Distinct Concepts)

There are two different "profile" storage locations with different purposes:

1. **SD Profile Announcements** (`{SD}/profiles/{profile_id}.json`): These are "presence indicators" written to the Storage Directory. When a profile/instance attaches to an SD, it writes a JSON file announcing its presence. This allows other instances to discover who else is using this SD. Contains: profile_id, instance_id, platform, app version, last updated timestamp.

2. **App-Local Profile Configuration** (platform-specific app data directory): This is where the application stores its own profile configuration, including the SQLite database. This is NOT synced across devices. Location varies by platform:
   - macOS: `~/Library/Application Support/NoteCove/profiles/{profile_id}/`
   - iOS: App container data directory
   - Windows: `%APPDATA%\NoteCove\profiles\{profile_id}\`
   - Linux: `~/.config/NoteCove/profiles/{profile_id}/`

These serve different purposes: SD announcements enable cross-instance discovery, while app-local config stores device-specific state.

## Attachments

1. Attachments to an item are stored in the `attachments` subdirectory of the item's directory (`{SD}/{item_type}/{first_char_of_id}/{second_char_of_id}/{id}/)`
2. To be explicit, the lifetime of an attachment is equivalent to the lifetime of the item it is attached to.
3. Attachment IDs MUST be 26-character Crockford base32 (same as other IDs). Ordinals (0, 1, 2...) are NOT safe because multiple instances may add attachments concurrently. Accept existing ordinal-based attachments for backward compatibility, but new attachments MUST use base32 IDs.
4. The metadata about the attachment will be stored in a file named `{attachment_id}.meta.json`, and in it is contained a JSON object with the following structure:

```json
"filename": "original filename.jpg",
"mimeType": "image/jpeg",
"size": 3192947,
"created": 1769127677163
```

## CRDT Scheme

1. CRDT log sequence numbers are per profile, per type, per item.
2. CRDT file names are `{profile_id}.{instance_id}.{timestamp}.crdtlog` in the `logs` subdirectory. For multiple item types (notes, tasks): `{SD}/{item_type}/{first_char_of_id}/{second_char_of_id}/{id}/logs/`. For single item types (folders, projects): `{SD}/{type}/logs/` (e.g., `{SD}/folders/logs/`, `{SD}/projects/logs/`). Files have both instance and profile ids. It's very much reasonable to have more than one profile in use by an instance (installation), especially on desktop. In a backup/restore or moving things across devices, it's reasonable the profile was duplicated on that other device.
3. Append to the latest existing CRDT log file for the profile/instance, unless it has hit the rollover max size. Even in cases where we have an activity log, we don't want to have an unnecessarily large number of files.
4. The CRDT data is authoritative over anything in the DB in cases where we have both. There should be a way under the tools menu to cause a hard resync from CRDT files for any kind of entity.
5. For any structure that results from CRDTs, cache the snapshot in the database and keep track of the vector clock for the cached version, so you can figure out if anything needs to be played against it.
6. Add support to the storage inspector to be able to provide reasonable views of crdt logs.
7. Add a means to view the produced structure to the tools menu

### Encoding Updates (Delta vs Full State)

When writing a CRDT update to a log file, always produce a **minimal delta** — only the operations added by the current mutation:

```typescript
// CORRECT: capture state vector BEFORE mutation
const sv = Y.encodeStateVector(doc);
mutate(doc); // apply your changes
const update = Y.encodeStateAsUpdate(doc, sv); // only the new operations
```

**Exception — new document creation only**: When creating a brand-new empty document (nothing has been written before), it is acceptable to use `Y.encodeStateAsUpdate(doc)` without a state vector, because the full state IS the delta (there is no prior state to diff against):

```typescript
// OK at creation time only:
initializeDoc(doc); // sets up initial structure
const update = Y.encodeStateAsUpdate(doc); // full state = delta for empty doc
```

This exception applies **only at creation time**. For any subsequent mutation on an existing document, the pre-mutation state vector MUST be captured first. Writing a full-state dump to a log record mid-stream is a correctness issue: it inflates log file size and, if the state vector in a snapshot doesn't account for it, can cause unnecessary re-application of all operations.

### Snapshots

1. Write snapshot files from time to time for things that have crdtlogs, so if a new profile connects to the sd, it won't have to replay the entirety of history for first load. Snapshot files should contain the yjs structure as well as the vector clock. The vector clock should be stored in the same format as in deletion tombstones, described elsewhere in this doc. The entirety of the file content should be compressed using zst.
2. If a new node is joining the sd, use the snapshot file with the most recent timestamp and play changes forward from there.
3. Snapshots should be written to the `{path_to_thing}/snapshots/` directory. Examples:
   - Folders: `{SD}/folders/snapshots/`
   - Projects: `{SD}/projects/snapshots/`
   - Virtual Folders (smart folders): `{SD}/virtual-folders/snapshots/`
   - Tasks: `{SD}/tasks/{first}/{second}/{task_id}/snapshots/`
   - Notes: `{SD}/notes/{first}/{second}/{note_id}/snapshots/`
4. Snapshots should be named similarly to activity logs and crdt logs as
5. `{path_to_thing}/snapshots/{profile_id}.{instance_id}.{timestamp}.snapshot.zst` (zstd-compressed). Readers must also accept the legacy uncompressed extension `.snapshot` for backward compatibility with files written before compression was introduced.
6. Snapshot files should be written not infrequently. But also should not have too many. We want things like document history to be reasonably fast but with the notion that document history needs tend to decay in time, so we'd want more recent snapshots and fewer older snapshots.
7. No instance ever writes to another profile/instance's file (no append, rewrite or truncate). Deleting a whole file that another instance wrote is permitted in exactly three cases:
   1. **Snapshot cleanup** — in the interest of recency, keeping more recent snapshots and fewer older ones (deterministic algorithm, below).
   2. **Hard delete** of an item directory (see the deletion section).
   3. **Key-slot removal** — an explicit user action removing `keys/{slotId}.slot` from an encrypted SD (see `security/encryption-at-rest.md`). Only the named slotIds are deleted, the last passphrase slot is never deleted, the recovery slot is never deleted automatically, and a missing file counts as success.

### Snapshot Cleanup Algorithm (Exponential Decay)

Snapshots should be retained with exponential decay - more recent snapshots are kept at higher frequency, older ones are thinned out. Example retention policy:

- Most recent snapshot from each instance
- One snapshot every ~7 days for the past 4 weeks
- One snapshot per month for the past 12 months
- One snapshot per year beyond that

**Critical requirement:** Since this is an exception to the single-writer rule (any instance may delete any snapshot; see item 7 for the other whole-file-deletion cases), the cleanup algorithm MUST be **deterministic**. Given the same set of snapshot files, all instances must independently select the same files for deletion. This prevents race conditions where different instances delete different files.

Implementation approach:

1. Sort all snapshots by timestamp
2. Apply retention windows deterministically (e.g., for "one per week", keep the earliest snapshot in each week boundary)
3. Delete snapshots that don't fit any retention window
4. The algorithm should use consistent time boundaries (e.g., ISO week numbers, month starts) rather than relative offsets

### Object Creation and Mutation Invariant

**Every mutation to shared state MUST follow this sequence:**

1. **CRDT write** — The CRDT document is the source of truth. All creates, updates, soft-deletes, and restores must be written to the CRDT first.
2. **Activity log entry** — After the CRDT write, record an activity log entry so other instances discover the change via the fast path. This applies to **all** mutations including creation of new items. Skipping this forces other instances to rely on file watching or polling (slow, unreliable).
3. **SQL cache update** — Update the database cache last. The database is a read-only projection of CRDT state.

**This applies to all platforms** (desktop, iOS, CLI) and all entity types (notes, tasks, folders, projects, smart folders).

**Anti-pattern — SQL-only writes:** Writing to the database without a corresponding CRDT write means the change exists only on the local instance and will never sync. This is a data loss scenario if the local database is rebuilt from CRDT files.

**Anti-pattern — CRDT write without activity log:** The CRDT files will eventually be discovered via file watching or the 30-minute full repoll, but this can be very slow. Always write the activity log entry to enable fast cross-instance sync.

See also: `ADR/storage/object-creation-lifecycle.md` for the detailed creation sequence per entity type.

### Activity Logs

**Item type naming convention**: item type literal strings (used as the `{type}` field in activity log entries, deletion log entries, `pending_item_sync.item_type`, `ActivityItemType`/`ItemType` unions, and `SyncableEntityTypeEntry.type` in `entity-registry.ts`) are **kebab-case** — lowercase, hyphen-separated for multi-word types (`virtual-folder`, `media-note`, `media-task`, `media-channel`, `chat-channel`). Single-word types (`note`, `task`, `folder`, `project`, `reference`) have no separator to show. **Never camelCase** (`chatChannel` was a one-off mistake introduced with chat channels and corrected — see History). This is distinct from the `chatChannel:`-prefixed IPC channel names and `chatChannelRepo`-style variable/type identifiers elsewhere in the codebase, which intentionally stay camelCase per `ADR/integration/event-naming-convention.md` and ordinary TS naming — only the _item type literal value_ itself follows kebab-case.

1. For activity logs, they are stored in `{SD}/activity/{profile_id}.{instance_id}.{timestamp}.log`
2. The format of the activity log entries is `{type}|{type_id}|{seq_no}` where type is one of: `note`, `task`, `folder`, `project`, `virtual-folder`, `media-note`, `media-task`, `chat-channel`. In cases of a single shared data structure, such as `folder`, `project`, or `virtual-folder`, the `{type_id}` will be `0`. For multiple shared data structures such as `task`, `note`, or `chat-channel`, the `{type_id}` is the id of the item. The `{seq_no}` is the CRDT sequence number.

   **Media entries** (`media-note`, `media-task`) use a variant format: `{type}|{parent_item_id}|{attachment_id}` where the third field is the attachment ID (a string), not a sequence number. These entries signal that a media attachment was added to a note or task, and are used to trigger media sync — they are not replayed as CRDT operations.

3. You should append to the latest activity log for your profile and instance until it rolls over.
4. Activity logs should hold 100,000 entries. When you hit 100,000 entries, compact the file.
5. To compact the file, for each `{item_id}`, write a new file, that starts with retain the line with highest `sequence_no`, and follow the general algorithm below:

```python

# assumed variables: existing_activity_file, compacted_file, profile_id
items = {}
line_no = 0
for line in existing_activity_file:
    item_id, type_name, sequence_no = line.strip().split('|')
    items[(item_id, type_name)] = (line_no, sequence_no)
    line_no += 1

uniqued_items = items.items()
line_no_items = [(v, k) for (k, v) in uniqued_items]
line_no_items.sort()
trimmed = line_no_items[-10000:]

for t in trimmed:
    ((_line_no, seq_no), (item_id, type_name)) = t
    compacted_file.write("%s|%s|%s\n" %( item_id, type_name, seq_no))
```

Then, delete the prior activity file upon completion.

### Legacy Activity Log Formats (Backward Compatibility)

The activity log format has evolved over time. Three distinct formats exist in the wild and all readers **must** handle all three. This is **known variance** — not a bug.

| Era               | Format                        | Example                  |
| ----------------- | ----------------------------- | ------------------------ |
| Current           | `itemtype\|itemid\|sequence`  | `note\|abc123\|42`       |
| Phase 0 (legacy)  | `noteId\|profileId\|sequence` | `abc123\|profile456\|42` |
| Original (oldest) | `noteId\|profileId_sequence`  | `abc123\|profile456_42`  |

**Detection algorithm:** Check whether the first `|`-delimited field is a known item type keyword (`note`, `task`, `folder`, `project`, `virtual-folder`, `media-note`, `media-task`). If yes, the line is in the current format. If no, assume the first field is a note ID and apply legacy parsing.

- **Phase 0 format** (`noteId|profileId|sequence`): three `|`-delimited fields where the first is not a known type. Notes-only.
- **Original format** (`noteId|profileId_sequence`): two `|`-delimited fields where the second field combines profile ID and sequence number with a `_` delimiter. Notes-only. Use `lastIndexOf('_')` to split since profile IDs may themselves contain underscores.

**Rationale: **The thinking is if you went away for two weeks, and went ham editing on your iPad and came back, your desktop could go on for a long while before it all synched. There is a polling group concept to occasionally scan everything, but I want things to sync quickly. Compaction would let the last 10,000 things sync pretty quickly. I figure 10,000 is considerably more than I'd expect to happen in this sort of situation

---

# Deletion

- The first step in deletion is to move items to the "Recently Deleted" folder.
- Hard delete deletes the item altogether.
- Hard delete creates permanent tombstones versioned by vector clock. Causally-later operations can supersede tombstones, but this is by-design behavior, not a bug. Moving an item across SDs can cause items to be resurrected.
- The filename of the tombstone file is `{SD}/deleted/{profile_id}.{instance_id}.{timestamp}.log`.
- Like the activity log, append to the tombstone file until it reaches max size.
- The format of the deletion log is: `{type}|{type_id}|{timestamp}|{vector_clock_json}` where:
  - `{type}` is the item type (note, task, reference, chat-channel) — the non-singleton, individually-creatable entity types; singleton items (folder, project, virtual-folder) are not recorded here, see Deletion Log Format in `format-design.md`
  - `{type_id}` is the item ID
  - `{timestamp}` is Unix milliseconds when deletion occurred
  - `{vector_clock_json}` is the vector clock as a JSON object
- The vector clock in the tombstone file would be a list of entries of the form

```json
"seq": 1234, // CRDT sequence number
"filename": "abcd.1234.987867.crdtlog", // filename of crdt logs
"offset": 23423, // Offset into filename to how far into the file we've read up to
```

- If an item is resurrected, it will show in activity log and its vector clock will dominate the deleted one.
- Tombstones are implicitly superseded when notes exist with causally-later vector clocks. Compaction removes superseded tombstones.

# Snapshots

Snapshots right now are only in the database, but I do want to externalize them. When I have a good amount of notes or tasks with sizable aggregate history, firing up a new instance of the app with that sd can take an inordinate amount of time as it has to load _everything_ since the beginning of time. With snapshots, it can get to the current state without having to basically do all the math that other nodes have done. The snapshots may be a little stale, but they'll get synced up quickly enough. The other use case is for a document history feature where you can both diff a doc between any two points in time, or grab a copy of it at any point in time. I 'm also looking to be able to assign a tag to a vector clock to snapshot. Like git for docs.

# Action items

- When rolling CRDT logs, compress old ones if not already -- compress to new with zstd, then delete old.
- Snapshots at `{sd}/{item_type}/{first_of_id}/{second_of_id}/{id}/snapshots` Compressed with zstd containing vector clock
- include # of files in tools > note info

# More on deletion

## Vector clock comparison logic:

You'll need these operations:

python

```python
def vector_clock_dominates(vc1, vc2):
    """Returns True if vc1 causally dominates vc2"""
    # vc1 dominates if it's >= on all dimensions and > on at least one
    at_least_one_greater = False
    for key in set(vc1.keys()) | set(vc2.keys()):
        v1 = vc1.get(key, 0)
        v2 = vc2.get(key, 0)
        if v1 < v2:
            return False
        if v1 > v2:
            at_least_one_greater = True
    return at_least_one_greater

def vector_clocks_concurrent(vc1, vc2):
    """Returns True if neither dominates"""
    return not vector_clock_dominates(vc1, vc2) and not vector_clock_dominates(vc2, vc1)
```

The Corner case is this:

- Node A hard deletes and records tombstone
- Node B moves note to a folder
- Delete replicates, but somewhere so does append)
- < I guess what happens here depends on what file sync (dropbox, onedrive, etc.) does >

If the file still exists, all is fine at the end as vector clock > tombstone.

If file does not exist at the end, node B will have seen a vector clock > tombstone... Also node A will see the sequence number come in on the activity log. Then what?

## Scenario breakdown:

**Concurrent operations:**

- Node A: hard delete → tombstone at clock <code>{A:6}</code>
- Node B: folder move → note state at clock <code>{A:5, B:1}</code>
- These clocks are <bold>concurrent</bold> (neither dominates)

**Cloud sync outcomes depend on provider:**

If note directory survives:

```
✓ Both nodes see: tombstone `{A:6}` + note directory with clock `{A:5, B:1}`
```

- **Concurrent, need tie-breaker**

If note directory deleted by sync:

```
Node B's activity log has sequence number for its operation

But note directory is gone

Node B sees: tombstone `{A:6}` + no note directory + activity log entry
```

Node B's decision tree:

```
1. Activity log says: "note abc123 was modified"
2. Check note directory: doesn't exist
3. Check tombstone: exists with clock {A:6}
4. My last known clock: {A:5, B:1}
5. Compare: concurrent operations
6. Note directory missing → tombstone wins
7. Accept deletion, clean up local state
```

Node A's perspective:

```
1. I wrote tombstone at {A:6}
2. Activity log shows Node B operation came in
3. Check note directory: doesn't exist (because I deleted it)
4. Tombstone stands, Node B's operation was concurrent and lost
```

## Tie-breaker for concurrent operations:

**Principle: Deletes win when concurrent**

- Hard delete is explicit user intent
- Safer to lose a folder move than resurrect hard-deleted data
- This is a common CRDT pattern (deletion bias)

## Tenet addition:

**When tombstone and note operations are concurrent (neither vector clock dominates), deletion wins.** If note directory doesn't exist and tombstone exists, the note is considered deleted regardless of activity log entries.

Does this resolve your concern, or is there a case I'm missing?

What if somehow B manages to dominate? I assume the note directory vanishing is the decider -- basically whatever file sync ultimately does wins.

Exactly. **Physical file existence is ground truth**—the storage directory is source of truth, after all.

## Decision tree (refined):

```
1. Does note directory physically exist?

   YES → Check vector clocks:
     - Note clock > tombstone clock → note wins, delete tombstone
     - Tombstone clock > note clock → delete note directory
     - Concurrent → deletes win, delete note directory

   NO → Note doesn't exist:
     - Keep tombstone if present
     - Clean up any stale DB cache entries
     - Activity log entries become no-ops

```

The cloud sync provider has already made the physical decision. Your CRDT logic just needs to:

1. Reconcile logical state (vector clocks) with physical state (files)
2. When they conflict, physical state wins
3. Clean up inconsistencies

**Tenet refinement:**

**Storage directory is source of truth; vector clocks determine causality.** When note directory doesn't exist, the note is deleted regardless of vector clocks in activity logs or in-memory state. When note directory exists, vector clock comparison determines whether tombstones are stale."

This also handles the really messy case where file sync does something weird (partial sync, corruption, whatever)—you trust what's physically there and rebuild logical state from it.

# Storage Tenets Audit - Questions & Findings

**Status:** ✅ All questions answered (answers inline below each question)

---

## Summary

After auditing both iOS and desktop storage implementations against the Storage Implementation Tenets document, I found several categories of issues:

1. **Critical cross-platform incompatibilities** - iOS and desktop use different formats
2. **Deviations from the tenets** - Both platforms deviate in certain areas
3. **Unclear tenets** - Some tenets need clarification
4. **Missing implementations** - Features specified but not implemented

---

## Critical Cross-Platform Incompatibilities

### 1. CRDT Log Filename Separator

| Platform    | Format                                              |
| ----------- | --------------------------------------------------- |
| **Tenet**   | `{profile_id}.{instance_id}.{timestamp}.crdtlog`    |
| **Desktop** | `{profile_id}.{instance_id}.{timestamp}.crdtlog` ✅ |
| **iOS**     | `{profile_id}_{instance_id}_{timestamp}.crdtlog` ❌ |

**Impact:** iOS and desktop cannot read each other's CRDT logs without compatibility code.

**Question:** Should iOS be fixed to use dots, or should the tenet be updated to allow both? (Desktop already has backward compat for underscores)

## Yes, ios should be fixed

### 2. Activity Log Filename Format

| Platform    | Format                                                        |
| ----------- | ------------------------------------------------------------- |
| **Tenet**   | `{SD}/activity/{profile_id}.{instance_id}.{timestamp}.log`    |
| **Desktop** | `{SD}/activity/{profile_id}.{instance_id}.log` (no timestamp) |
| **iOS**     | `{SD}/activity/{profile_id}.{instance_id}.log` (no timestamp) |

**Both platforms deviate the same way** - neither includes timestamp in filename.

**Question:** Is the tenet wrong, or is this a bug in both implementations? The rationale for timestamps would be rollover/compaction, but without timestamps you get a single ever-growing file.

## this is a bug in both.

### 3. Instance ID Prefix

| Platform    | Format                                       |
| ----------- | -------------------------------------------- |
| **Tenet**   | No platform prefixes like "ios" or "android" |
| **Desktop** | Opaque ID (compliant) ✅                     |
| **iOS**     | `ios-{8hex}-{timestamp}` ❌                  |

**Question:** Should iOS instance IDs be changed to remove the "ios-" prefix? This affects all existing iOS installations.

## yes

## Deviations from Tenets

### 4. Snapshot Filename Format

| Platform    | Format                                            |
| ----------- | ------------------------------------------------- |
| **Tenet**   | `{profile_id}.{instance_id}.{timestamp}.snapshot` |
| **Desktop** | `{instance_id}_{timestamp}.snapshot`              |
| **iOS**     | Snapshots only in database, not on filesystem     |

**Questions:**

1. Should profile_id be added to snapshot filenames?
2. Should the separator be `.` or `_`?
3. Should iOS implement filesystem snapshots?

4. yes
5. `.`
6. yes

There should be a periodic cleanup so that there are filesystem snapshots at a frequency of some exponentialish decay -- so for example (not that we should use precisely this, but):

1. most recent for each instance maybe
2. one every 7 days-ish for 4 weeks,
3. once a month for 12 months
4. once a year.

Sorta like incremental backups.
Also we don't need these for every snapshot from every instance/profile. The cleanup process can delete
other snapshots so the rough pattern is this decay. One thing: since this would be an exception from the
single writer (deletes being a write), that the function that decides this must be deterministic that within a reasonable time frame, all nodes would select the same files for cleanup.

---

### 5. Deletion Log Location

| Platform    | Location                                                                            |
| ----------- | ----------------------------------------------------------------------------------- |
| **Tenet**   | `{SD}/deleted/{profile_id}.{instance_id}.{timestamp}.log`                           |
| **Desktop** | Uses `{SD}/activity/` directory (shared with activity logs)                         |
| **iOS**     | Uses `{SD}/deletion/` with format `{profileId}.{instanceId}.deletions` (JSON lines) |

**Questions:**

1. Should deletion logs be in `{SD}/deleted/` or `{SD}/activity/` or `{SD}/deletion/`?
2. Should the format be the pipe-delimited format with vector clocks or JSON lines?

3. `{SD}/deleted`
   pipe deleted with vector clocks is what I'm thinking, but what do you think?

---

### 6. Deletion Log Format

| Platform                 | Format                       |
| ------------------------ | ---------------------------- | --------------------------------------- | --------------- | ----------------------------------------- |
| **Tenet**                | `{type}                      | {type_id}                               | {vector_clock}` |
| **Desktop**              | `{type}                      | {type_id}                               | {timestamp}     | {vector_clock_json}` (includes timestamp) |
| **iOS (CRDTManager)**    | `{noteId}                    | {timestamp}` (NO vector clock, NO type) |
| **iOS (DeletionLogger)** | JSON lines with vector clock |

**Questions:**

1. Should the format include the extra timestamp field (before vector clock)?
   yes
2. iOS has TWO deletion systems - which is authoritative?
   should use the same scheme as desktop, the other one is spurious

---

### 7. Profiles Storage

| Platform    | Location                                                                |
| ----------- | ----------------------------------------------------------------------- |
| **Tenet**   | `{SD}/profiles`                                                         |
| **Desktop** | App data directory (`~/Library/Application Support/NoteCove/profiles/`) |
| **iOS**     | Writes presence indicators to `{SD}/profiles/{profileId}.json`          |

**Clarification needed:** The tenet says "We have profile JSON files in `{SD}/profiles`" but it seems like:

- The actual profile configuration lives in app data (not synced)
- Only "presence indicators" are written to `{SD}/profiles/`

Is this the intended design? Should the tenet clarify this distinction?

These are two different profiles and should be clarified in the tenets doc.
There's `{SD}/profiles` where profiles "announce" themselves to other instances/profies that attach to the sd, and then where the application itself stores it's separate profile data (like the sqlitedb).
These probably need better naming to disambiguate

---

## Unclear or Missing Tenet Details

### 8. Activity Log Compaction

The tenet describes compaction at 100,000 entries, but:

- Neither platform implements compaction
- The compaction algorithm in the tenet uses Python pseudocode

**Question:** Is compaction a requirement for initial implementation, or can it be deferred?

## Put it towards the end of the list of phases for this.

### 9. ID Format Enforcement

| Platform    | Behavior                                                              |
| ----------- | --------------------------------------------------------------------- |
| **Tenet**   | "Anything new MUST be the shorter version" (26-char Crockford base32) |
| **Desktop** | Accepts UUID (36), Base64url (22), AND Base32 (26)                    |
| **iOS**     | Mix of formats for different ID types                                 |

**Question:** Should new IDs be strictly enforced as 26-char Crockford base32, or is the current permissive approach acceptable for backward compatibility?

## new IDs should be strictly enforced as 26 char Crockford base32.

### 10. Attachment ID vs Ordinal

| Platform  | Attachment Naming                     |
| --------- | ------------------------------------- |
| **Tenet** | `{attachment_id}.meta.json`           |
| **Both**  | `{ordinal}.meta.json` (0, 1, 2, etc.) |

**Question:** The tenet says `{attachment_id}` but both platforms use ordinal numbers. Is ordinal acceptable, or should we use UUIDs?

## ordinals are not ok. Use crockford base32, but accept whatever is there.

### 11. Snapshots: File System vs Database

The tenet (lines 76-84) describes filesystem snapshots with zstd compression, but:

- Desktop stores snapshots on filesystem
- iOS stores snapshots only in database (line 815-861 of CRDTManager.swift)

**Question:** Should iOS implement filesystem snapshots, or is database-only acceptable?

## Interesting, I've never seen desktop create a snapshot file... at least recently. Yes iOS should implement filesystem snapshots.

### 12. zstd Compression

The tenet mentions:

- "Compress old [CRDT logs] if not already -- compress to new with zstd"
- "Snapshot files should be compressed using zst"

**Status:**

- Desktop: Uses zstd for `.yjson.zst` files, but not for `.crdtlog` or `.snapshot`
- iOS: No zstd compression implemented

**Question:** When should zstd compression be applied? Is this deferred functionality?

Is there code that still does yjson? We should delete that as it shouldn't/can't be used.

zstd compression should be used for snapshots, as mentioned earlier, as well as when a profile/instance rolls over to a new crdtlog -- the one we're rolling from should be compressed.

## This could complicate instances that are catching up as they might have to decompress the file to play things forward (the vector clock references the uncompressed name, as well as the offset in the uncompressed file).

## Tenet Document Improvements Needed

### A. Note in Line 53

> "**FUCK - the current attachment number is wrong**"

This should be resolved and removed from the document.

Yes. This is where I realized that ordinals aren't safe when the note might have attachments added from multiple instances in the same time window. As per before, they should use crockford base32 ids instead.

### B. Clarify Single vs Multiple Item Storage

Tenet 6 says: `{SD}/{item_type}/{first_char_of_id}/{second_char_of_id}/{id}/`
Tenet 7 says: `{SD}/{type}` for single item storage

**Question:** Which item types are "single" vs "multiple"?

- Notes: Multiple ✓
- Tasks: Multiple ✓
- Folders: Single (stored in `{SD}/folders/`)
- Projects: ? (Desktop doesn't shard, iOS does)

Projects are single. (like folders they're multiple, but the number should never be all that big, and the amount of data associated with a project or folder isn't all that big either).

### C. Clarify "logs" vs "updates" Subdirectories

The tenet mentions `logs` subdirectory for CRDT logs, but the actual implementation uses both:

- `logs/` - for `.crdtlog` files
- `updates/` - for `.yjson` files

Should the tenet document both?

No, updates/ should be removed. Should just be logs/.

### D. Missing Details About Projects

The tenet doesn't clearly specify:

- Are projects sharded like notes/tasks, or single like folders?
- Where do project CRDT logs go?

projects are to be single
crdt logs are to go in `{SD}/projects/logs`
--

## Summary of Questions for You

1. **CRDT log separator:** Fix iOS to use dots, or allow both?
2. **Activity log timestamp:** Remove from tenet, or add to implementations?
3. **Instance ID prefix:** Remove "ios-" from iOS, or update tenet to allow it?
4. **Snapshot filename:** Add profile_id and use dots?
5. **Deletion log location:** `deleted/`, `deletion/`, or `activity/`?
6. **Deletion log format:** Standardize on which format?
7. **Profiles location:** Clarify app-data vs SD distinction?
8. **Compaction:** Required now or deferred?
9. **ID format:** Strict 26-char base32 or permissive?
10. **Attachments:** UUID-based IDs or ordinals?
11. **Filesystem snapshots:** Required for iOS?
12. **zstd compression:** When to apply?
13. **Projects sharding:** Single or multiple?

iOS also seems to use the CRDT data in the UI not infrequently rather than reading from the database. Especailly at startup. Any startup sync should be in the backgroun.

There are some docs under website, and possibly elsewhere that describe how things work that should be brought into conformance.

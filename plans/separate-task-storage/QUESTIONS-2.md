# Questions Round 2 - Clarifications on Plan Updates

## 1. Directory Sharding for Notes/Tasks

You want: `{SD}/notes/{first_char}/{second_char}/{noteId}/logs/`

**Question 1a**: For existing notes in `{SD}/notes/{noteId}/`, should the migration:

- **Option A**: Move files to new sharded structure (`notes/a/b/abc123/`)
- **Option B**: Read from old location if new doesn't exist (dual-path support)
- **Option C**: Leave old notes in place, only new notes use sharded structure

A

**Question 1b**: Should the migration happen:

- **Option A**: Automatically on app startup (one-time migration)
- **Option B**: Via a separate migration tool/script
- **Option C**: Gradually (write to new location, keep reading old)

B

**Question 1c**: For tasks (which don't exist yet in production), can we start fresh with sharded structure since there's nothing to migrate?
Correct

## 2. Media Storage Structure

You want: `{SD}/media/notes/{first}/{second}/{noteId}/{ordinal}.{ext}`

**Question 2a**: For the original filename preservation, what format?

- **Option A**: `{ordinal}_{originalFilename}.{ext}` → `0_vacation-photo.jpg`
- **Option B**: Store metadata separately: `0.jpg` + `0.meta.json` containing `{"originalFilename": "vacation-photo.jpg"}`
- **Option C**: Use original filename as-is: `vacation-photo.jpg` (but what if two images have same name?)

Option B

**Question 2b**: What characters need sanitization in filenames?

- Remove: `/`, `\`, `:`, `*`, `?`, `"`, `<`, `>`, `|`
- Replace spaces with: `_` or `-` or keep as-is?
- Max length: 255 chars? Truncate if longer?

Actually, since we're doing option B, this is kinda moot

**Question 2c**: For media activity logging with the new structure:

- Current thinking: `media|{itemId}_{ordinal}|{sequenceno}`
- But with sharding, should it be: `media|notes_{noteId}_{ordinal}|{seq}` or `media|tasks_{taskId}_{ordinal}|{seq}`?
- Or keep itemtype separate: `media-note|{noteId}_{ordinal}|{seq}` and `media-task|{taskId}_{ordinal}|{seq}`?

Actually, for media, there's no natural {seq} because it's not CRDT. However, since we wen't with option B, the seq is the ordinal
so `media-note|{noteid}|{ordinal}` would seem to work.

**Question 2d**: Legacy media migration from `{SD}/media/{hash}.{ext}`:

- Do we need to map hash → (noteId, ordinal)?
- Or just support reading from old location indefinitely?
- Is there a way to determine which note a media file belongs to? (scan note content for references?)

unfortunately, I think we need to map. There should be data in the db for this, but if not, we'd have to scan all the notes first to find the attachments (i know, less than ideal), but the number of notes in any installation is <100, so not terrible and you can optimize for small data.

## 3. Deletion Log Format

You noted: "I _think_ that the timestamp is not actually needed if we have the vector clock"

**Question 3a**: The timestamp serves two purposes:

1. Human-readable audit trail (when was this deleted?)
2. Time-based cleanup (delete records older than N months)

If we remove timestamp:

- **Option A**: Remove entirely, use vector clock comparison only
- **Option B**: Keep timestamp for audit/cleanup, but don't use for sync logic
- **Option C**: Extract timestamp from vector clock entries (they may have timestamps)

B

**Preferred approach?**

**Question 3b**: Vector clock JSON format - should it be:

- **Option A**: `{"instance1":42,"instance2":17}` (compact)
- **Option B**: `{"instance1":{"sequence":42,"timestamp":1704067200000}}` (with timestamps)
- **Option C**: Array format: `[{"instance":"instance1","seq":42},...]`

A

## 4. Polling Group Scope Extension

You want polling groups to scan: tasks, folders, deletes, projects (in addition to notes)

**Question 4a**: Should polling groups use the same intervals for all item types, or different?

- Notes: Current exponential backoff + periodic scan
- Tasks: Same as notes?
- Folders/Projects (singletons): Less frequent (they change less often)?
- Deletes: Same as notes?

Ideally everythiing does things the same way. So activity log says there's seomthing to find and initial look doesn't find it, and then the polling groups take care of the rest.

**Question 4b**: For the periodic "safety net" scan:

- Current: Scans `{SD}/notes/` for missed note changes
- New: Also scan `{SD}/tasks/`, `{SD}/folders/logs/`, `{SD}/projects/logs/`, `{SD}/deleted/`?
- Same frequency for all, or different intervals?

Same frequency

## 5. Markdown Export with Images

You want markdown export to include images (currently doesn't).

**Question 5a**: For embedded images in exported markdown, what format?

- **Option A**: Inline base64 data URLs (portable single file, but large)
- **Option B**: Separate image files in subfolder (`{noteName}_files/image0.jpg`) with relative paths
- **Option C**: Both options (user choice)?

B

**Question 5b**: For the new media structure with original filenames:

- Should exported images use original filename when possible?
- If multiple images have same name, add numeric suffix?

yes

## 6. Migration Strategy Clarification

You changed from "no migration" to "need migration for notes and images (but not tasks/projects)"

**Question 6a**: Migration tool vs automatic?

- **Option A**: Automatic migration on startup (user sees progress indicator)
- **Option B**: CLI tool: `notecove migrate --profile {id}` (manual)
- **Option C**: In-app migration button in settings
- **Option D**: Combination (automatic for small datasets, manual for large)

B

**Question 6b**: Migration scope:

- Notes: Move from `{SD}/notes/{noteId}/` to `{SD}/notes/{a}/{b}/{noteId}/`
- Media: Move from `{SD}/media/{hash}.{ext}` to `{SD}/media/notes/{a}/{b}/{noteId}/{ordinal}.{ext}`
- What about cross-references? Need to scan all note content and update `image:{hash}` references to new format?

yeah, looks like a scan is needed

**Question 6c**: Rollback strategy?

- If migration fails partway through, should we:
  - Keep old files in place until migration fully succeeds?
  - Atomic transaction (all-or-nothing)?
  - Allow resuming failed migration?

Backup before running is what I plan to do, so you don't need to do anything

Suffice it to say, tests for the migration are most necessary

## 7. Image Reference Format in Content

Current: `<img src="image:{hash}">`
New: `<img src="image:{itemId}_{ordinal}">`?

**Question 7a**: With the new structure, should it be:

- **Option A**: `<img src="media:notes_{noteId}_{ordinal}">` (explicit item type)
- **Option B**: `<img src="media:{noteId}_{ordinal}">` (infer from context - current note)
- **Option C**: `<img src="media:{ordinal}">` (just ordinal, itemId is implicit from note context)

A

**Question 7b**: For tasks with media:

- Same format: `<img src="media:{taskId}_{ordinal}">`?
- Or different scheme handler?

`<img src="media:tasks_{noteId}_{ordinal}">`

## 8. Activity Log for Media Changes

**Question 8**: Since media is now per-item (note/task), should we:

- **Option A**: Use separate activity entry: `media-note|{noteId}_{ordinal}|{seq}` and `media-task|{taskId}_{ordinal}|{seq}`
- **Option B**: Piggyback on note/task activity: When note changes, assume media might have changed too (scan directory)
- **Option C**: Use note/task activity entry, but with a flag indicating media changed

A-ish
`media-note|{noteId}|{ordinal}` and `media-task|{taskId}|{ordinal}`

## Summary - Most Critical

1. **Q1a, Q1b**: Migration approach for existing notes (auto vs manual, move vs dual-path)
2. **Q2a, Q2b**: Original filename preservation format and sanitization rules
3. **Q2d**: Legacy media migration strategy (hash → noteId mapping)
4. **Q3a, Q3b**: Deletion log format (keep timestamp? vector clock JSON format?)
5. **Q6a, Q6b, Q6c**: Overall migration strategy and rollback approach
6. **Q7a**: Image reference format in note/task content
7. **Q8**: Activity log format for media changes

Also with the changes in image storage, cross-sd note moves need to ensure any images they have are copied. I don't think the current move does this...

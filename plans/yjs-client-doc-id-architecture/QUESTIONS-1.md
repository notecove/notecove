# Questions - Round 1

After analyzing the codebase, I have a thorough understanding of the current architecture. Before writing the architecture doc and identifying fixes, I need to clarify a few things.

## Current Understanding

### Key Concepts (as I understand them)

1. **Yjs clientID** - A random uint32 generated per Y.Doc instance. NOT derived from guid. A new clientID is generated each time you create a Y.Doc, even with the same guid.

2. **Yjs guid** - An optional string passed to `new Y.Doc({ guid: "..." })`. Used to identify the document (like a room name), but does NOT affect clientID generation.

3. **NoteCove instanceId** - A stable 22-char base32 ID generated once per app installation and persisted in the database. Used for:
   - Log file naming: `{profileId}.{instanceId}.log`
   - Vector clock tracking: `{ [instanceId]: { sequence, offset, file } }`
   - Activity logging for cross-instance sync

4. **NoteCove profileId** - Identifies the user's profile. Combined with instanceId for log file naming.

### Current Architecture (Desktop)

**Main Process:**

- Creates a Y.Doc with `guid: noteId` via `DocumentSnapshot.createEmpty(noteId)` or `DocumentSnapshot.fromStorage(state, vectorClock, noteId)`
- Writes updates to logs named `{profileId}.{instanceId}.log`
- Tracks which updates have been applied via vector clock keyed by instanceId

**Renderer Process:**

- Creates a Y.Doc with `guid: noteId` in TipTapEditor.tsx
- Sends updates to main via IPC (`applyUpdate`)
- Receives updates from main via IPC broadcast

### Potential Issues I've Identified

1. **clientID Mismatch Between Main and Renderer**
   - Main's Y.Doc has one random clientID (generated when `DocumentSnapshot.createEmpty/fromStorage` is called)
   - Renderer's Y.Doc has a DIFFERENT random clientID (generated in TipTapEditor when `new Y.Doc({ guid: noteId })` is called)
   - The guid matching does NOT make clientIDs match
   - This could cause issues when merging updates?

2. **TipTap Initialization Updates**
   - When TipTap's Collaboration extension initializes, it creates internal Y.js structures that generate updates
   - These updates contain the renderer's clientID
   - The code comment says: "TipTap's Collaboration extension creates internal Y.js structures during initialization that add renderer's client ID to the state vector. We must send these to main."
   - This seems to be a workaround for something unexpected

3. **Timestamp Updates on Note Load**
   - You mentioned timestamps are changing when notes are loaded
   - Looking at the code, `modified` timestamp is updated in `executeApplyUpdate()` (line 459): `state.noteDoc.updateMetadata({ modified: now })`
   - This happens for ANY update from the renderer, including TipTap initialization updates during load

## Questions

### Q1: Clarify the timestamp issue

When you say "timestamps changing when notes are loaded" - is this:

- (A) The note's `modified` timestamp in the database/UI updates even though the user didn't make any changes?
- (B) Something else?

If (A), I believe the root cause is that TipTap's Collaboration extension generates initialization updates during load, which flow through `applyUpdate()` and update the timestamp.

A is correct. I'm guessing that the initial editor load is basically sending "update doc to this" back to the main process

### Q2: Clarify "duplicating edits or whole doc entries in the crdtlogs"

Can you describe this symptom more specifically? Is it:

- (A) Seeing the same update written to the log multiple times?
- (B) Seeing updates written to multiple log files (different instanceIds)?
- (C) Seeing content duplicated within a note (text appearing twice)?
- (D) Something else?

I'm 90% sure it's A. We can simulate or you should write an E2E test to reproduce the problem so you can see what's going on. When I tried to fix this before, it took a bunch of times to fix it (probably incorrectly).

### Q3: What is the expected behavior?

When a user opens a note (without editing it), what SHOULD happen?

- Should ANY updates be written to the CRDT log?
- Should the modified timestamp change at all?

My understanding is: Opening a note should NOT write updates or change timestamps. But TipTap's Collaboration extension currently generates initialization updates.

Correct

### Q4: Scope of the architecture doc

Do you want this doc to cover:

- (A) Just the desktop app (main + renderer)?
- (B) Desktop + iOS (since iOS also uses Yjs)?
- (C) The full sync story (desktop, iOS, web client)?

C - we don't have to talk about the crdt persistence to disk (there's another session I'm working in to straighten that out). This should be up to the persistence boundary. So for the desktop app, mostly between renderer and main process and it's interaction with the storage interface. If that makes sense. It shouldn't cover anything about a filesystem.

### Q5: Cross-machine sync scenario

When multiple machines edit the same note, each machine has its own instanceId. Updates from different instanceIds are stored in separate log files. Is this working correctly, or is there an issue here too?

Yes. All files are single writer. But see previous comment aboout the boundary of the doc.

### Q6: clientID vs instanceId

I want to confirm my understanding: The Yjs clientID is essentially IGNORED in your architecture. You're using your own instanceId concept for:

- Identifying which process wrote an update
- Tracking sync state in the vector clock
- Naming log files

Is that correct? Or does the Yjs clientID play a role I'm missing?

## I have no idea. And specifically: should it play a role and it's not, and that's the source of the spurious updates?As I would assume there's some notion of not accidentally consuming one's own updates or something. This point is why I want the doc written and the investigation done.

Once you answer these, I can proceed to write the architecture doc and identify specific fixes needed.

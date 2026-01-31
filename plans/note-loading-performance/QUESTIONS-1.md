# Questions - Note Loading Performance (iOS)

## Relevant Design Documents

- `ADR/storage/format-design.md` — Storage format spec (snapshot binary format, log file format, directory structure)
- `ADR/storage/yjs-sync-architecture.md` — Yjs sync flows for desktop and iOS
- `ADR/storage/supplemental.md` — Platform-specific implementation details

## Analysis Summary

I've traced the full iOS note loading path and identified several bottlenecks. Here's what happens when you tap a note:

1. **50ms forced sleep** (`NoteEditorView.swift:491`) — waits for any pending auto-save from the previous note
2. **CRDTManager.loadNoteStateForEditor** (`CRDTManager.swift:703-827`) runs synchronously on `@MainActor`:
   - Tries DB cache → filesystem snapshot → creates fresh doc
   - Then applies ALL log files sequentially: for each file → read from disk → decompress (if .zst) → base64 encode → synchronous JS bridge call
   - Finally gets the document state via another JS bridge call

**Key difference from desktop:** Desktop uses native Yjs in Node.js (no bridge overhead). iOS must cross a JavaScriptCore bridge for every operation, with base64-encoded data marshaling for binary data.

**`isSnapshotComplete` inefficiency** (`SnapshotManager.swift:259-278`): To check if a snapshot is complete (a single status byte at offset 5 in the binary), it reads the ENTIRE file, base64 encodes it, sends it to JS bridge for full parsing. Then `readSnapshot` does the EXACT same thing again to actually use the data.

## Questions

### 1. Characterizing the slow notes

Is the slowness consistent for the same notes? i.e., note A is always slow but note B is always fast? Or is it more random/variable?

This would help determine if it's correlated with note size/history (many log files) vs. something timing-related (contention, polling, etc.).

It definitely seems to be note specific

### 2. Instrumentation approach

Before optimizing, I'd like to add timing instrumentation to the iOS loading path so we can see exactly where the time goes. This would be `NSLog` statements with timestamps at each stage:

- Pre-sleep / post-sleep
- DB cache lookup
- Snapshot loading (find + read + parse)
- Per-log-file application (count + total time)
- Final state retrieval

This would produce a single log output per note load like:

```
[NoteLoad] note abc123: sleep=50ms, cache=5ms, snapshot=120ms, logs=850ms (12 files), state=15ms, total=1040ms
```

Would you be willing to load a few slow notes with this instrumentation enabled to get real numbers? Or would you prefer I just go straight to optimization based on the code analysis?

yes, I'm willing

### 3. Optimization scope

I see several optimization opportunities of varying complexity:

**Quick wins (low risk):**

- Remove the double-read in `isSnapshotComplete` — check the completion byte natively in Swift instead of full JS parse
- Cache the snapshot data between `isSnapshotComplete` and `readSnapshot` so we don't read the same file twice

**Medium effort (moderate risk):**

- Create a batch JS bridge method `applyMultipleLogFiles` that accepts all log file data at once, eliminating per-file bridge call overhead
- Move file I/O (read + decompress + base64 encode) to a background thread, then apply on main thread

**Larger effort (higher risk):**

- Re-evaluate whether the 50ms sleep is still necessary, or if it can be replaced with a more targeted coordination mechanism

Should I pursue all of these, or start with the quick/medium wins and measure before going further?

I think pursue all of them. Esepcially sleeps, as they tend to be fragile.

### 4. Is this a new regression or has it always been like this?

Has note loading always felt slow on iOS, or is this something that's gotten worse over time? If it's gotten worse, it might correlate with log file accumulation (more files = more sequential bridge calls).

Probably been like this for a while. Performance hasn't been my top priority until very recently.

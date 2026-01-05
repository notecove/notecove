# iOS Typing Performance - Fix Pauses Breaking Scribble

## Problem

When typing on iPad (especially with Apple Pencil Scribble), periodic pauses/freezes occur in the editor. These pauses interrupt Scribble's handwriting recognition, causing it to fail or produce incorrect text.

Scribble is sensitive to timing - if the editor doesn't respond promptly to input events, the handwriting recognition breaks down.

## Symptoms

- Brief freezes while typing (user reported this affects Scribble usability)
- Pauses occur periodically, not constantly
- Desktop doesn't have this issue (same TipTap editor, different environment)

## Likely Causes to Investigate

1. **CRDT Sync Operations**
   - `syncAndGetUpdate()` is called on content changes
   - This involves Yjs operations which may be expensive
   - Check: Is sync happening synchronously on every keystroke?

2. **WKWebView↔Swift Communication**
   - Every editor change posts a message to Swift via `webkit.messageHandlers`
   - Message serialization/deserialization overhead
   - Check: How often are messages being posted? Can they be debounced?

3. **Database Writes**
   - Notes are saved to SQLite on edit
   - FTS5 index updates
   - Check: Are database writes happening synchronously on the main thread?

4. **BackgroundSyncService Activity**
   - May be reading/writing files during editing
   - iCloud file coordination overhead
   - Check: Is sync activity blocking UI?

5. **JavaScript GC Pauses**
   - JavaScriptCore garbage collection
   - Large CRDT documents may trigger GC
   - Check: Are GC pauses correlating with freezes?

## Files to Investigate

- `packages/shared/src/ios-editor.ts` - TipTap setup, content change handlers
- `packages/ios/NoteCove/Views/NoteEditorView.swift` - WebView message handling
- `packages/ios/NoteCove/Services/BackgroundSyncService.swift` - Sync operations
- `packages/ios/NoteCove/Database/DatabaseManager.swift` - Database operations
- `packages/shared/src/ios-bridge.ts` - CRDT operations called from editor

## Debugging Approach

1. **Add Performance Instrumentation**
   - Add timing logs to identify which operations take >16ms (frame budget)
   - Use `performance.now()` in JavaScript
   - Use `CFAbsoluteTimeGetCurrent()` or `os_signpost` in Swift

2. **Profile with Instruments**
   - Time Profiler to find CPU hotspots
   - System Trace to see thread blocking
   - Test on device, not simulator (different performance characteristics)

3. **Isolate the Cause**
   - Disable CRDT sync temporarily - does it help?
   - Disable database writes - does it help?
   - Disable WKWebView messages - does it help?

## Your Task

1. **Explore** the code paths triggered on each keystroke
2. **Identify** which operations are synchronous vs asynchronous
3. **Design** instrumentation to measure timing
4. **Propose** optimizations (debouncing, async operations, batching)
5. **Ask questions** about any ambiguities and write to QUESTIONS-1.md

Do NOT implement yet. Just explore, analyze, and ask questions.

# Phase 3: Push Updates to Open Editor

**Phase Progress:** `0%`

**Parent Plan:** [PLAN.md](./PLAN.md)

## Overview

When ActivitySync detects changes to a note that's currently open in the editor, push the Yjs update to the WKWebView so the user sees changes live.

---

## 3.1: Create NoteEditorBridge for Swift ↔ JS communication

**Status:** 🟥 To Do

### Implementation Details

Track the open editor and push updates to it:

```swift
// NoteEditorBridge.swift
import Foundation
import WebKit

@MainActor
class NoteEditorBridge: ObservableObject {
    static let shared = NoteEditorBridge()

    weak var currentWebView: WKWebView?
    private(set) var currentNoteId: String?

    private init() {}

    /// Called by NoteEditorView when editor becomes active
    func registerEditor(webView: WKWebView, noteId: String) {
        currentWebView = webView
        currentNoteId = noteId
        print("[NoteEditorBridge] Registered editor for note \(noteId)")
    }

    /// Called by NoteEditorView when editor closes
    func unregisterEditor() {
        print("[NoteEditorBridge] Unregistered editor for note \(currentNoteId ?? "nil")")
        currentWebView = nil
        currentNoteId = nil
    }

    /// Push a Yjs update to the open editor
    /// - Parameters:
    ///   - noteId: The note ID (must match current note)
    ///   - updateBase64: Base64-encoded Yjs state update
    func pushUpdate(noteId: String, updateBase64: String) {
        guard noteId == currentNoteId else {
            print("[NoteEditorBridge] Skipping update - note \(noteId) not currently open (current: \(currentNoteId ?? "nil"))")
            return
        }

        guard let webView = currentWebView else {
            print("[NoteEditorBridge] Skipping update - no webView registered")
            return
        }

        // Escape single quotes in the base64 string (shouldn't have any, but be safe)
        let escapedBase64 = updateBase64.replacingOccurrences(of: "'", with: "\\'")

        let js = "NoteCoveEditor.applyRemoteUpdate('\(noteId)', '\(escapedBase64)')"

        webView.evaluateJavaScript(js) { result, error in
            if let error = error {
                print("[NoteEditorBridge] Failed to push update: \(error)")
            } else {
                print("[NoteEditorBridge] Update pushed successfully, result: \(String(describing: result))")
            }
        }
    }
}
```

### Integration Points

1. **NoteEditorView.onAppear**: Register webView and noteId
2. **NoteEditorView.onDisappear**: Unregister
3. **BackgroundSyncService**: After reloading note, call pushUpdate

### Test Cases

- [ ] Register editor stores webView and noteId
- [ ] Unregister clears references
- [ ] pushUpdate calls evaluateJavaScript with correct JS
- [ ] pushUpdate is no-op when no editor registered
- [ ] pushUpdate is no-op when noteId doesn't match
- [ ] Special characters in base64 are escaped properly

---

## 3.2: Wire up notifications for live updates

**Status:** 🟥 To Do

### Implementation Details

After BackgroundSyncService reloads a note, push the update to the editor:

```swift
// In BackgroundSyncService.swift

/// Sync changed notes from other instances
func syncChangedNotes(_ noteIds: [String]) async {
    for noteId in noteIds {
        do {
            // Load CRDT and update database (existing logic)
            let info = try CRDTManager.shared.loadNoteInfo(noteId: noteId)

            // Update database with new metadata
            try? await DatabaseManager.shared.upsertNote(
                id: noteId,
                title: info.title,
                // ... other fields
            )

            // NEW: If this note is open in editor, push the Yjs state
            if let stateBase64 = CRDTManager.shared.getFullStateBase64(noteId: noteId) {
                await MainActor.run {
                    NoteEditorBridge.shared.pushUpdate(noteId: noteId, updateBase64: stateBase64)
                }
            }

            // Post notification for UI list refresh
            await MainActor.run {
                NotificationCenter.default.post(
                    name: .noteDidSyncFromOtherInstance,
                    object: nil,
                    userInfo: ["noteId": noteId]
                )
            }

            print("[BackgroundSyncService] Synced note \(noteId)")

        } catch {
            print("[BackgroundSyncService] Failed to sync note \(noteId): \(error)")
        }
    }
}
```

### Add CRDTManager.getFullStateBase64

```swift
// In CRDTManager.swift

/// Get the full Yjs state for a note as base64
/// Used to push updates to the editor
func getFullStateBase64(noteId: String) -> String? {
    guard let noteDoc = noteDocs[noteId] else {
        print("[CRDTManager] getFullStateBase64: note \(noteId) not loaded")
        return nil
    }

    let state = noteDoc.encodeStateAsUpdate()
    return state.base64EncodedString()
}
```

### Test Cases

- [ ] syncChangedNotes calls pushUpdate for each note
- [ ] Notification is posted after sync
- [ ] getFullStateBase64 returns valid base64
- [ ] Handles errors gracefully

---

## 3.3: Integrate with NoteEditorView

**Status:** 🟥 To Do

### Implementation Details

Register the WKWebView with NoteEditorBridge:

```swift
// In NoteEditorView.swift

struct NoteEditorView: View {
    let note: NoteRecord
    @State private var showSyncIndicator = false

    var body: some View {
        // ... existing view code ...
        TipTapWebView(/* ... */)
            .onAppear {
                // Register happens after webView is created
                // See TipTapWebView coordinator
            }
            .onDisappear {
                NoteEditorBridge.shared.unregisterEditor()
            }
            .onReceive(NotificationCenter.default.publisher(for: .noteDidSyncFromOtherInstance)) { notification in
                handleSyncNotification(notification)
            }
    }

    private func handleSyncNotification(_ notification: Notification) {
        guard let syncedNoteId = notification.userInfo?["noteId"] as? String,
              syncedNoteId == note.id else {
            return
        }

        // Show sync indicator briefly
        withAnimation {
            showSyncIndicator = true
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            withAnimation {
                showSyncIndicator = false
            }
        }
    }
}
```

### Update TipTapWebView Coordinator

```swift
// In TipTapWebView (inside NoteEditorView.swift)

class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    // ... existing code ...

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // ... existing code ...

        // Register with NoteEditorBridge when editor is ready
        if let noteId = parent.noteId {
            Task { @MainActor in
                NoteEditorBridge.shared.registerEditor(webView: webView, noteId: noteId)
            }
        }
    }
}
```

### Visual Sync Indicator (Optional)

```swift
// Add to NoteEditorView body
ZStack(alignment: .topTrailing) {
    // Main editor
    TipTapWebView(/* ... */)

    // Sync indicator
    if showSyncIndicator {
        HStack(spacing: 4) {
            Image(systemName: "arrow.triangle.2.circlepath")
                .font(.caption)
            Text("Synced")
                .font(.caption)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .background(Color.green.opacity(0.8))
        .foregroundColor(.white)
        .cornerRadius(4)
        .padding(8)
        .transition(.opacity)
    }
}
```

### Test Cases

- [ ] Editor registered on webView ready
- [ ] Editor unregistered on disappear
- [ ] Sync notification triggers indicator
- [ ] Indicator dismisses after 2 seconds
- [ ] Only responds to notifications for current note

---

## Files to Create/Modify

### New Files

- `packages/ios/NoteCove/Storage/NoteEditorBridge.swift`

### Modified Files

- `packages/ios/NoteCove/Storage/BackgroundSyncService.swift` - Add pushUpdate call
- `packages/ios/NoteCove/CRDT/CRDTManager.swift` - Add getFullStateBase64
- `packages/ios/NoteCove/Views/NoteEditorView.swift` - Register/unregister + sync indicator

---

## Data Flow Diagram

```
[ActivityMonitor detects changes]
         │
         ▼
[BackgroundSyncService.syncChangedNotes()]
         │
         ├─▶ CRDTManager.loadNoteInfo() - load from disk
         │
         ├─▶ DatabaseManager.upsertNote() - update metadata
         │
         ├─▶ CRDTManager.getFullStateBase64() - get Yjs state
         │         │
         │         ▼
         ├─▶ NoteEditorBridge.pushUpdate(noteId, stateBase64)
         │         │
         │         ▼ (if note is open)
         │   webView.evaluateJavaScript("NoteCoveEditor.applyRemoteUpdate(...)")
         │         │
         │         ▼
         │   [ios-editor.ts applies Y.applyUpdate()]
         │         │
         │         ▼
         │   [Collaboration extension updates editor content]
         │
         └─▶ Post .noteDidSyncFromOtherInstance notification
                   │
                   ▼
           [NoteEditorView shows sync indicator]
           [Note list refreshes]
```

---

## Edge Cases

### Editor Not Ready Yet

If pushUpdate is called before the editor has finished loading, the JS call will fail. This is handled by:

1. applyRemoteUpdate in ios-editor.ts returns false if not initialized
2. The update will be in the Yjs state anyway, so next load will have it

### Multiple Rapid Updates

If multiple updates arrive quickly:

1. Each pushUpdate call is independent
2. Yjs merges all updates correctly
3. Editor renders final merged state

### Note Closed During Sync

If user closes the note while sync is in progress:

1. unregisterEditor clears currentNoteId
2. Next pushUpdate check fails (noteId mismatch)
3. Update is ignored (note is closed anyway)

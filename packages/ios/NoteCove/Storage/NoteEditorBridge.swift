/**
 * Note Editor Bridge
 *
 * Tracks the currently open editor and pushes Yjs updates to it when
 * changes are detected from other instances.
 *
 * This enables live collaboration where edits from desktop or other iOS
 * devices appear in the editor in real-time.
 */

import Foundation
import WebKit

@MainActor
class NoteEditorBridge: ObservableObject {
    static let shared = NoteEditorBridge()

    /// The WKWebView that's currently displaying an editor
    weak var currentWebView: WKWebView?

    /// The ID of the note currently being edited
    private(set) var currentNoteId: String?

    private init() {}

    /// Called by NoteEditorView when editor becomes active
    /// - Parameters:
    ///   - webView: The WKWebView displaying the editor
    ///   - noteId: The ID of the note being edited
    func registerEditor(webView: WKWebView, noteId: String) {
        currentWebView = webView
        currentNoteId = noteId
        print("[NoteEditorBridge] Registered editor for note \(noteId)")

        // Update polling group priority — open note gets high priority
        if let sdId = StorageDirectoryManager.shared.activeDirectory?.id {
            BackgroundSyncService.shared.updateOpenNote(noteId: noteId, sdId: sdId)
        }
    }

    /// Called by NoteEditorView when editor closes
    func unregisterEditor() {
        print("[NoteEditorBridge] Unregistered editor for note \(currentNoteId ?? "nil")")

        // Clear open note priority before nilling out the state
        if let sdId = StorageDirectoryManager.shared.activeDirectory?.id {
            BackgroundSyncService.shared.updateOpenNote(noteId: nil, sdId: sdId)
        }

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

        webView.evaluateJavaScript(js) { _, error in
            if let error = error {
                print("[NoteEditorBridge] Failed to push update: \(error)")
            } else {
                print("[NoteEditorBridge] Update pushed successfully")
            }
        }
    }
}

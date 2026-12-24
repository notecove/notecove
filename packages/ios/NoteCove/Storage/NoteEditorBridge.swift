/**
 * Note Editor Bridge
 *
 * Tracks the currently open editor and pushes Yjs updates to it when
 * changes are detected from other instances.
 *
 * This enables live collaboration where edits from desktop or other iOS
 * devices appear in the editor in real-time.
 *
 * Also pushes task link state updates when tasks referenced in the open
 * note are modified (locally or via sync).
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

    /// The SD ID of the note currently being edited
    private(set) var currentSdId: String?

    /// Notification observers for task updates
    private var taskSyncObserver: NSObjectProtocol?
    private var taskUpdateObserver: NSObjectProtocol?

    private init() {
        setupTaskNotifications()
    }

    /// Called by NoteEditorView when editor becomes active
    /// - Parameters:
    ///   - webView: The WKWebView displaying the editor
    ///   - noteId: The ID of the note being edited
    ///   - sdId: The storage directory ID the note belongs to
    func registerEditor(webView: WKWebView, noteId: String, sdId: String) {
        currentWebView = webView
        currentNoteId = noteId
        currentSdId = sdId
        print("[NoteEditorBridge] Registered editor for note \(noteId) in SD \(sdId)")

        // Update polling group priority — open note gets high priority
        BackgroundSyncService.shared.updateOpenNote(noteId: noteId, sdId: sdId)
    }

    /// Called by NoteEditorView when editor closes
    func unregisterEditor() {
        print("[NoteEditorBridge] Unregistered editor for note \(currentNoteId ?? "nil")")

        // Clear open note priority before nilling out the state
        if let sdId = currentSdId {
            BackgroundSyncService.shared.updateOpenNote(noteId: nil, sdId: sdId)
        }

        currentWebView = nil
        currentNoteId = nil
        currentSdId = nil
    }

    // MARK: - Flush Coordination

    /// Continuation for flush-completion coordination.
    /// Set by awaitFlushCompletion(), resumed by didReceiveFlushComplete() or safety timeout.
    private var flushContinuation: CheckedContinuation<Void, Never>?

    /// Flush pending changes in the editor and wait for JS to confirm completion.
    /// Calls `NoteCoveEditor.flushPendingChanges()` in the WebView, then waits for the
    /// `flushComplete` message from JS. Uses a 200ms safety timeout in case the message
    /// is never delivered (e.g., JS error, WebView not ready).
    /// - Parameter webView: The WKWebView running the editor
    func flushPendingChanges(webView: WKWebView) async {
        webView.evaluateJavaScript("NoteCoveEditor.flushPendingChanges()") { _, _ in }
        await awaitFlushCompletion()
    }

    /// Wait for didReceiveFlushComplete() or a 200ms safety timeout.
    /// Separated from flushPendingChanges(webView:) for testability.
    func awaitFlushCompletion() async {
        await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
            self.flushContinuation = continuation

            // Safety timeout — if flushComplete never arrives, don't hang forever
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 200_000_000) // 200ms
                if let cont = self.flushContinuation {
                    self.flushContinuation = nil
                    cont.resume()
                    NSLog("[NoteEditorBridge] flush timed out after 200ms")
                }
            }
        }
    }

    /// Called by TipTapWebView.Coordinator when JS sends the `flushComplete` message.
    func didReceiveFlushComplete() {
        if let cont = flushContinuation {
            flushContinuation = nil
            cont.resume()
        }
    }

    // MARK: - Remote Updates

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

    // MARK: - Task Link Live Updates

    /// Called by NoteEditorView.onAppear when the editor was already ready before navigating away
    /// (e.g. returning from TaskDetailView). Re-registers the webView and clears the stale JS
    /// task link cache so chips re-fetch fresh state from the database.
    func reRegisterEditor(webView: WKWebView, noteId: String, sdId: String) {
        registerEditor(webView: webView, noteId: noteId, sdId: sdId)
        let js = "if (window.NoteCoveEditor) { NoteCoveEditor.clearTaskLinkCache(); NoteCoveEditor.refreshTaskLinkDecorations(); }"
        webView.evaluateJavaScript(js) { _, _ in }
    }

    /// Set up notification observers for task changes (remote sync + local edits)
    private func setupTaskNotifications() {
        // Remote task sync — another device changed a task
        taskSyncObserver = NotificationCenter.default.addObserver(
            forName: .taskDidSyncFromOtherInstance,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let taskId = notification.userInfo?["taskId"] as? String else { return }
            Task { @MainActor in
                self?.pushTaskLinkUpdate(taskId: taskId)
            }
        }

        // Local task update — user edited a task on this device
        taskUpdateObserver = NotificationCenter.default.addObserver(
            forName: .taskDidUpdate,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let taskId = notification.userInfo?["taskId"] as? String else { return }
            Task { @MainActor in
                self?.pushTaskLinkUpdate(taskId: taskId)
            }
        }
    }

    /// Push updated task link data to the open editor.
    /// Fetches fresh task + state data from DB and calls NoteCoveEditor.updateTaskLinkState().
    /// - Parameter taskId: The ID of the task that changed
    func pushTaskLinkUpdate(taskId: String) {
        guard currentWebView != nil else { return }
        guard let webView = currentWebView else { return }

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        do {
            guard let task = try dbManager.getTask(id: taskId) else {
                // Task was deleted — mark as broken
                let js = "NoteCoveEditor.markTaskLinkBroken('\(taskId)')"
                webView.evaluateJavaScript(js) { _, error in
                    if let error = error {
                        print("[NoteEditorBridge] Failed to mark task link broken: \(error)")
                    }
                }
                return
            }

            // Look up state info
            var stateName = "Unknown"
            var stateColor = "#888888"
            var isTerminal = false

            let states = try dbManager.getProjectStates(projectId: task.projectId)
            if let state = states.first(where: { $0.id == task.stateId }) {
                stateName = state.name
                stateColor = state.color
                isTerminal = state.isTerminal
            }

            // Build JSON for the JS call
            let result: [String: Any] = [
                "id": task.id,
                "title": task.title,
                "slug": task.slugShort,
                "stateColor": stateColor,
                "stateName": stateName,
                "isTerminal": isTerminal
            ]

            guard let jsonData = try? JSONSerialization.data(withJSONObject: result),
                  let jsonString = String(data: jsonData, encoding: .utf8) else {
                return
            }

            let escapedTaskId = taskId.replacingOccurrences(of: "'", with: "\\'")
            let js = "NoteCoveEditor.updateTaskLinkState('\(escapedTaskId)', \(jsonString))"

            webView.evaluateJavaScript(js) { _, error in
                if let error = error {
                    print("[NoteEditorBridge] Failed to push task link update: \(error)")
                }
            }
        } catch {
            print("[NoteEditorBridge] Error fetching task data for link update: \(error)")
        }
    }
}

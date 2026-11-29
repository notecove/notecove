import SwiftUI

/// Returns the threads to display given the current filter state.
/// Extracted as a pure function for testability (no SwiftUI dependency).
func filterCommentThreads(_ threads: [CommentThread], filteredId: String?, showAll: Bool) -> [CommentThread] {
    guard let filteredId, !showAll else { return threads }
    return threads.filter { $0.id == filteredId }
}

/// Removes a deleted thread's id from the set of thread IDs with unsaved reply
/// drafts, so a stale entry doesn't cause a false "unsaved draft" warning on
/// dismiss after the thread itself has been deleted (GH #79).
/// Extracted as a pure function for testability (no SwiftUI dependency).
func removingThreadFromUnsavedDraftIDs(_ threadId: String, in current: Set<String>) -> Set<String> {
    current.subtracting([threadId])
}

/// Outcome of a reply-submission attempt (GH #79): either the composer bridge returned no
/// content, the save succeeded, or the save failed. Used to decide whether the "has unsaved
/// draft" tracking must be restored afterward.
enum ReplySubmitOutcome {
    case missingContent
    case saved(replyId: String, contentJson: String)
    case saveFailed(Error)
}

/// Runs a reply submission via injected `getContentJson`/`save` operations and reports the
/// outcome. Extracted as a free function (no WKWebView/CRDT dependency) so the race-avoidance
/// sequencing around `submitReply()` — mark the draft cleared before awaiting content, restore
/// it if nothing was actually sent — is unit-testable (GH #79).
@MainActor
func performReplySubmit(
    getContentJson: () async -> String?,
    save: (String) async throws -> String
) async -> ReplySubmitOutcome {
    guard let contentJson = await getContentJson() else { return .missingContent }
    do {
        let replyId = try await save(contentJson)
        return .saved(replyId: replyId, contentJson: contentJson)
    } catch {
        return .saveFailed(error)
    }
}

/// Groups the callbacks a `CommentThreadRow` reports back to its parent
/// `CommentPanelView` (resolve/delete, go-to-anchor, reply-draft-changed),
/// keeping the row's own initializer to a manageable parameter count.
struct CommentThreadRowActions {
    var onResolveToggle: () -> Void
    var onDelete: () -> Void
    var onGoToAnchor: ((String) -> Void)? = nil
    /// Reports whether this thread's reply composer currently has unsaved text
    /// (GH #79), so the parent panel can warn before discarding it on dismiss.
    var onReplyDraftChanged: ((_ threadId: String, _ hasDraft: Bool) -> Void)? = nil
}

/// A panel view for displaying and managing comments on a note or task
struct CommentPanelView: View {
    let noteId: String
    let sdId: String
    let itemType: String  // "note" or "task" — determines load and save routing
    /// When set, the panel opens filtered to show only this thread's comment.
    /// User can tap "Show all comments" to clear the filter.
    var filteredThreadId: String? = nil
    /// Optional callback for "Go to anchor" — only provided when itemType == "note".
    /// Passes the thread ID so the editor can find the comment mark span by data-thread-id.
    var onGoToAnchor: ((String) -> Void)? = nil
    @Environment(\.dismiss) private var dismiss
    @State private var threads: [CommentThread] = []
    @State private var isLoading = true
    @State private var errorMessage: String?
    @State private var showAllOverride = false
    /// IDs of threads whose reply composer currently has unsaved text (GH #79).
    @State private var threadIDsWithUnsavedReplyDrafts: Set<String> = []
    @State private var showDiscardReplyDraftConfirmation = false

    private var displayedThreads: [CommentThread] {
        filterCommentThreads(threads, filteredId: filteredThreadId, showAll: showAllOverride)
    }

    private var hasUnsavedReplyDraft: Bool {
        !threadIDsWithUnsavedReplyDrafts.isEmpty
    }

    private var shouldWarnBeforeDismiss: Bool {
        hasUnsavedReplyDraft && CommentReplyDiscardPreference.isEnabled
    }

    /// Single entry point for every way the comment sheet can be dismissed
    /// (Done button, swipe-to-dismiss attempt): warns once if there's an
    /// unsaved reply draft and the preference is enabled, otherwise dismisses
    /// immediately (GH #79).
    private func attemptDismiss() {
        if shouldWarnBeforeDismiss {
            showDiscardReplyDraftConfirmation = true
        } else {
            dismiss()
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if isLoading {
                    ProgressView("Loading comments...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let error = errorMessage {
                    ContentUnavailableView {
                        Label("Error", systemImage: "exclamationmark.triangle")
                    } description: {
                        Text(error)
                    }
                } else if displayedThreads.isEmpty && threads.isEmpty {
                    ContentUnavailableView {
                        Label("No Comments", systemImage: "bubble.left.and.text.bubble.right")
                    } description: {
                        Text("Select text in the editor and tap the comment button to add a comment.")
                    }
                } else {
                    List(displayedThreads) { thread in
                        CommentThreadRow(
                            thread: thread,
                            noteId: noteId,
                            sdId: sdId,
                            itemType: itemType,
                            actions: CommentThreadRowActions(
                                onResolveToggle: { Task { await resolveThread(thread) } },
                                onDelete: { Task { await deleteThread(thread) } },
                                onGoToAnchor: onGoToAnchor,
                                onReplyDraftChanged: { threadId, hasDraft in
                                    if hasDraft {
                                        threadIDsWithUnsavedReplyDrafts.insert(threadId)
                                    } else {
                                        threadIDsWithUnsavedReplyDrafts.remove(threadId)
                                    }
                                }
                            )
                        )
                    }
                    .listStyle(.insetGrouped)
                }
            }
            .navigationTitle("Comments")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if filteredThreadId != nil && !showAllOverride {
                    ToolbarItem(placement: .principal) {
                        Button("Show all comments") {
                            showAllOverride = true
                        }
                        .font(.subheadline)
                    }
                }
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") {
                        attemptDismiss()
                    }
                }
            }
            .refreshable {
                await loadComments()
            }
        }
        .confirmationDialog(
            "Discard draft reply?",
            isPresented: $showDiscardReplyDraftConfirmation,
            titleVisibility: .visible
        ) {
            Button("Discard Draft", role: .destructive) {
                dismiss()
            }
            .accessibilityHint("Permanently discards the unsent reply text")
            // Not `role: .cancel`: when this dialog is presented as a popover
            // (which happens here due to the nested sheet presentation),
            // SwiftUI/UIKit omits any cancel-role button entirely, since a
            // popover can already be dismissed by tapping outside it — but
            // that silently drops this button from the UI altogether (GH #79).
            Button("Keep Editing") {}
                .accessibilityHint("Returns to the reply composer without discarding your draft")
        }
        // Static (never toggled) so SwiftUI's own render-pass sync of
        // isModalInPresentation stays true; a value that depends on
        // hasUnsavedReplyDraft has previously caused app hangs while the
        // WKWebView-hosted composer has focus.
        //
        // SwipeDismissInterceptor below also sets isModalInPresentation = true
        // directly on the underlying UIKit controller. Both are kept
        // deliberately: this modifier is what SwiftUI's own render pass
        // enforces synchronously, while the UIKit-side assignment is a safety
        // net that re-asserts the flag once the interceptor's delegate is
        // actually wired (done asynchronously — see its comment).
        .interactiveDismissDisabled(true)
        .background(
            SwipeDismissInterceptor(didAttemptToDismiss: attemptDismiss)
        )
        .task {
            await loadComments()
        }
    }

    /// Load comments from DB cache (ADR/architecture/data-flow.md)
    @MainActor
    private func loadComments() async {
        isLoading = true
        errorMessage = nil

        print("[CommentPanelView] Loading comments for \(itemType): \(noteId)")
        do {
            let dbManager = DatabaseManager.shared
            let records = try dbManager.getCommentThreads(noteId: noteId)
            threads = records.map { NoteDataBridge.recordToThread($0) }
            // Sort by created date, newest first
            threads.sort { $0.created > $1.created }
            print("[CommentPanelView] Loaded \(threads.count) comment threads from DB")
        } catch {
            print("[CommentPanelView] Error loading comments: \(error)")
            errorMessage = error.localizedDescription
        }

        isLoading = false
    }

    @MainActor
    private func resolveThread(_ thread: CommentThread) async {
        let updates = CommentThreadUpdate(
            resolved: !thread.resolved,
            resolvedBy: thread.resolved ? nil : ProfileID.shared.id,
            resolvedAt: thread.resolved ? nil : Date()
        )

        do {
            if itemType == "task" {
                try await TaskDataBridge.shared.updateCommentThread(
                    noteId: noteId,
                    threadId: thread.id,
                    updates: updates,
                    sdId: sdId,
                    itemType: itemType
                )
            } else {
                try await NoteDataBridge.shared.updateCommentThread(
                    noteId: noteId,
                    threadId: thread.id,
                    updates: updates,
                    sdId: sdId,
                    itemType: itemType
                )
            }

            // Write-through: construct updated record directly (no CRDT re-read)
            let now = Date()
            var updatedRecord = NoteDataBridge.threadToRecord(thread)
            updatedRecord.resolved = !thread.resolved
            updatedRecord.resolvedBy = thread.resolved ? nil : ProfileID.shared.id
            updatedRecord.resolvedAt = thread.resolved ? nil : Int64(now.timeIntervalSince1970 * 1000)
            updatedRecord.modified = Int64(now.timeIntervalSince1970 * 1000)
            try? DatabaseManager.shared.upsertCommentThread(updatedRecord)

            // Refresh the list from DB
            Task { await loadComments() }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    @MainActor
    private func deleteThread(_ thread: CommentThread) async {
        do {
            if itemType == "task" {
                try await TaskDataBridge.shared.deleteCommentThread(noteId: noteId, threadId: thread.id, sdId: sdId, itemType: itemType)
            } else {
                try await NoteDataBridge.shared.deleteCommentThread(noteId: noteId, threadId: thread.id, sdId: sdId, itemType: itemType)
            }

            // Write-through: remove from DB
            try? DatabaseManager.shared.deleteCommentRepliesForThread(threadId: thread.id)
            try? DatabaseManager.shared.deleteCommentThread(id: thread.id)

            // Remove from local list
            threads.removeAll { $0.id == thread.id }
            threadIDsWithUnsavedReplyDrafts = removingThreadFromUnsavedDraftIDs(thread.id, in: threadIDsWithUnsavedReplyDrafts)
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

/// A row displaying a single comment thread
struct CommentThreadRow: View {
    let thread: CommentThread
    let noteId: String
    let sdId: String
    let itemType: String  // "note" or "task" — determines save routing for replies
    let actions: CommentThreadRowActions

    @State private var replies: [CommentReply] = []
    @State private var showReplies = false
    @State private var showReplyInput = false
    @StateObject private var replyComposer = CommentComposerModel()
    @State private var isLoadingReplies = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            threadHeader
            originalTextQuote
            commentContentView
            actionsRow
            repliesSection
        }
        .padding(.vertical, 8)
        .onAppear {
            // Load replies on appear to show correct count
            loadReplies()
        }
        .onChange(of: replyComposer.isEmpty) { _, isEmpty in
            actions.onReplyDraftChanged?(thread.id, !isEmpty)
        }
    }

    private var threadHeader: some View {
        HStack {
            // Author info
            VStack(alignment: .leading, spacing: 2) {
                Text(thread.authorName)
                    .font(.subheadline)
                    .fontWeight(.semibold)
                Text(thread.authorHandle)
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
            }
            .fixedSize(horizontal: false, vertical: true)
            .layoutPriority(1)

            Spacer()

            // Resolved badge
            if thread.resolved {
                Label("Resolved", systemImage: "checkmark.circle.fill")
                    .font(.caption)
                    .foregroundStyle(.green)
            }

            // Timestamp
            Text(thread.created, style: .relative)
                .font(.caption)
                .foregroundStyle(.ncSecondary)
        }
    }

    @ViewBuilder
    private var originalTextQuote: some View {
        if !thread.originalText.isEmpty {
            HStack(alignment: .top, spacing: 8) {
                Rectangle()
                    .fill(Color.accentColor)
                    .frame(width: 3)

                Text(thread.originalText)
                    .font(.subheadline)
                    .foregroundStyle(.ncSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.vertical, 4)
        }
    }

    @ViewBuilder
    private var commentContentView: some View {
        if !thread.content.isEmpty || thread.contentJson != nil {
            RichCommentText(content: thread.content, contentJson: thread.contentJson)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var actionsRow: some View {
        HStack(spacing: 12) {
            Button {
                withAnimation {
                    showReplies.toggle()
                    if showReplies {
                        loadReplies()
                    }
                }
            } label: {
                Label(
                    replies.isEmpty ? "Reply" : "\(replies.count)",
                    systemImage: "bubble.left"
                )
                .font(.caption)
                .fixedSize()
                .frame(minWidth: 44, minHeight: 44, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .foregroundStyle(.ncSecondary)
            .accessibilityLabel(replies.isEmpty ? "Reply to comment" : "\(replies.count) \(replies.count == 1 ? "reply" : "replies"), double tap to \(showReplies ? "hide" : "show")")

            Button {
                actions.onResolveToggle()
            } label: {
                Image(systemName: thread.resolved ? "arrow.uturn.backward" : "checkmark.circle")
                    .font(.body)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.borderless)
            .foregroundStyle(thread.resolved ? .orange : .green)
            .accessibilityLabel(thread.resolved ? "Reopen comment" : "Resolve comment")
            .accessibilityHint(thread.resolved ? "Double tap to reopen this comment thread" : "Double tap to mark this comment thread as resolved")

            if let onGoToAnchor = actions.onGoToAnchor {
                Button {
                    onGoToAnchor(thread.id)
                } label: {
                    Image(systemName: "scope")
                        .font(.body)
                }
                .buttonStyle(.borderless)
                .foregroundStyle(.blue)
                .accessibilityLabel("Go to anchor")
                .accessibilityHint("Double tap to scroll the editor to where this comment is anchored")
            }

            Spacer()

            Menu {
                Button(role: .destructive) {
                    actions.onDelete()
                } label: {
                    Label("Delete Thread", systemImage: "trash")
                }
                .accessibilityLabel("Delete comment")
            } label: {
                Image(systemName: "ellipsis")
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .accessibilityLabel("Comment options")
            .accessibilityHint("Double tap to open options for this comment")
        }
    }

    @ViewBuilder
    private var repliesSection: some View {
        if showReplies {
            VStack(alignment: .leading, spacing: 8) {
                Divider()

                if isLoadingReplies {
                    ProgressView()
                        .frame(maxWidth: .infinity)
                } else {
                    ForEach(replies) { reply in
                        CommentReplyRow(reply: reply)
                    }

                    // Reply input
                    if showReplyInput {
                        HStack(alignment: .bottom) {
                            CommentComposerView(model: replyComposer, placeholder: "Write a reply...", ariaLabel: "Reply",
                                                imageContext: CommentImageContext(itemType: itemType, itemId: noteId, sdId: sdId))

                            Button {
                                submitReply()
                            } label: {
                                Image(systemName: "paperplane.fill")
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(Rectangle())
                            }
                            // Without an explicit style, a Button inside a List row can have its
                            // tap captured by the row's own selection gesture instead of firing
                            // the button's action — every other button in this file (actionsRow)
                            // already opts out of that with .borderless; this one was missing it,
                            // which is why XCUITest taps reported success but never invoked
                            // submitReply() (GH #79).
                            .buttonStyle(.borderless)
                            .disabled(replyComposer.isEmpty)
                            .accessibilityLabel("Send reply")
                        }
                    } else {
                        Button {
                            showReplyInput = true
                        } label: {
                            Label("Add Reply", systemImage: "plus")
                                .font(.caption)
                        }
                        .accessibilityLabel("Add reply")
                        .accessibilityHint("Double tap to open reply input field")
                    }
                }
            }
            .padding(.leading, 16)
        }
    }

    /// Load replies from DB cache (ADR/architecture/data-flow.md)
    private func loadReplies() {
        isLoadingReplies = true

        Task { @MainActor in
            do {
                let records = try DatabaseManager.shared.getCommentReplies(threadId: thread.id)
                replies = records.map { NoteDataBridge.recordToReply($0) }
                replies.sort { $0.created < $1.created }
            } catch {
                print("[CommentThreadRow] Failed to load replies: \(error)")
            }
            isLoadingReplies = false
        }
    }

    private func submitReply() {
        // Mark the draft as sent synchronously, the instant the user taps Send — not
        // after the async DB write resolves, and not even after `await
        // replyComposer.contentJson()` below (that await on the webview bridge can itself
        // take long enough to race a quick Done tap). Without this, a Done tap in that
        // window would still see replyComposer.isEmpty == false and wrongly show the
        // discard-draft warning even though the user already chose to send. Restored in
        // the catch block below if the send actually fails, since the draft is unsent then.
        actions.onReplyDraftChanged?(thread.id, false)
        Task { @MainActor in
            let outcome = await performReplySubmit(
                getContentJson: { await replyComposer.contentJson() },
                save: { contentJson in
                    let input = CommentReplyInput(
                        authorId: ProfileID.shared.id,
                        authorName: "You",
                        authorHandle: "@me",
                        content: "",
                        contentJson: contentJson
                    )
                    if itemType == "task" {
                        return try await TaskDataBridge.shared.addCommentReply(
                            noteId: noteId,
                            threadId: thread.id,
                            reply: input,
                            sdId: sdId,
                            itemType: itemType
                        )
                    } else {
                        return try await NoteDataBridge.shared.addCommentReply(
                            noteId: noteId,
                            threadId: thread.id,
                            reply: input,
                            sdId: sdId,
                            itemType: itemType
                        )
                    }
                }
            )

            switch outcome {
            case .missingContent:
                // Nothing was sent (e.g. a WKWebView bridge timeout) — restore the draft
                // tracking so Done still warns before discarding the still-unsent text.
                actions.onReplyDraftChanged?(thread.id, true)
            case .saved(let replyId, let contentJson):
                // Write-through: insert reply into DB
                let now = Date()
                let record = CommentReplyRecord(
                    id: replyId,
                    threadId: thread.id,
                    authorId: ProfileID.shared.id,
                    authorName: "You",
                    authorHandle: "@me",
                    content: "",
                    contentJson: contentJson,
                    created: Int64(now.timeIntervalSince1970 * 1000),
                    modified: Int64(now.timeIntervalSince1970 * 1000)
                )
                try? DatabaseManager.shared.upsertCommentReply(record)

                replyComposer.clear()
                showReplyInput = false
                loadReplies()
            case .saveFailed(let error):
                print("[CommentThreadRow] Failed to add reply: \(error)")
                actions.onReplyDraftChanged?(thread.id, true)
            }
        }
    }
}

/// A row displaying a single reply
struct CommentReplyRow: View {
    let reply: CommentReply

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(reply.authorName)
                    .font(.caption)
                    .fontWeight(.semibold)

                Text(reply.authorHandle)
                    .font(.caption2)
                    .foregroundStyle(.ncSecondary)

                Spacer()

                Text(reply.created, style: .relative)
                    .font(.caption2)
                    .fixedSize()
                    .foregroundStyle(.ncSecondary)
            }

            RichCommentText(content: reply.content, contentJson: reply.contentJson)
                .font(.subheadline)
        }
        .padding(.vertical, 4)
    }
}

#Preview {
    CommentPanelView(noteId: "test-note-id", sdId: "test-sd-id", itemType: "note")
}

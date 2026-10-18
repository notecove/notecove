import SwiftUI

/// Returns the threads to display given the current filter state.
/// Extracted as a pure function for testability (no SwiftUI dependency).
func filterCommentThreads(_ threads: [CommentThread], filteredId: String?, showAll: Bool) -> [CommentThread] {
    guard let filteredId, !showAll else { return threads }
    return threads.filter { $0.id == filteredId }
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

    private var displayedThreads: [CommentThread] {
        filterCommentThreads(threads, filteredId: filteredThreadId, showAll: showAllOverride)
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
                            onResolveToggle: { Task { await resolveThread(thread) } },
                            onDelete: { Task { await deleteThread(thread) } },
                            onGoToAnchor: onGoToAnchor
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
                        dismiss()
                    }
                }
            }
            .refreshable {
                await loadComments()
            }
        }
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
    let onResolveToggle: () -> Void
    let onDelete: () -> Void
    /// When provided (notes only), shows a "Go to anchor" button that calls back with the thread ID.
    var onGoToAnchor: ((String) -> Void)? = nil

    @State private var replies: [CommentReply] = []
    @State private var showReplies = false
    @State private var showReplyInput = false
    @StateObject private var replyComposer = CommentComposerModel()
    @State private var isLoadingReplies = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            // Thread header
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

            // Original text quote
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

            // Comment content
            if !thread.content.isEmpty || thread.contentJson != nil {
                RichCommentText(content: thread.content, contentJson: thread.contentJson)
                    .fixedSize(horizontal: false, vertical: true)
            }

            // Actions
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
                    onResolveToggle()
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

                if let onGoToAnchor {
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
                        onDelete()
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

            // Replies section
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
        .padding(.vertical, 8)
        .onAppear {
            // Load replies on appear to show correct count
            loadReplies()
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
        Task { @MainActor in
            guard let contentJson = await replyComposer.contentJson() else { return }
            let input = CommentReplyInput(
                authorId: ProfileID.shared.id,
                authorName: "You",
                authorHandle: "@me",
                content: "",
                contentJson: contentJson
            )
            do {
                let replyId: String
                if itemType == "task" {
                    replyId = try await TaskDataBridge.shared.addCommentReply(
                        noteId: noteId,
                        threadId: thread.id,
                        reply: input,
                        sdId: sdId,
                        itemType: itemType
                    )
                } else {
                    replyId = try await NoteDataBridge.shared.addCommentReply(
                        noteId: noteId,
                        threadId: thread.id,
                        reply: input,
                        sdId: sdId,
                        itemType: itemType
                    )
                }

                // Write-through: insert reply into DB
                let now = Date()
                let record = CommentReplyRecord(
                    id: replyId,
                    threadId: thread.id,
                    authorId: input.authorId,
                    authorName: input.authorName,
                    authorHandle: input.authorHandle,
                    content: input.content,
                    contentJson: input.contentJson,
                    created: Int64(now.timeIntervalSince1970 * 1000),
                    modified: Int64(now.timeIntervalSince1970 * 1000)
                )
                try? DatabaseManager.shared.upsertCommentReply(record)

                replyComposer.clear()
                showReplyInput = false
                loadReplies()
            } catch {
                print("[CommentThreadRow] Failed to add reply: \(error)")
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

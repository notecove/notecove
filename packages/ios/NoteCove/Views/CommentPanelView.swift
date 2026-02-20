import SwiftUI

/// A panel view for displaying and managing comments on a note or task
struct CommentPanelView: View {
    let noteId: String
    let sdId: String
    let itemType: String  // "note" or "task" — determines load and save routing
    @Environment(\.dismiss) private var dismiss
    @State private var threads: [CommentThread] = []
    @State private var isLoading = true
    @State private var errorMessage: String?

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
                } else if threads.isEmpty {
                    ContentUnavailableView {
                        Label("No Comments", systemImage: "bubble.left.and.text.bubble.right")
                    } description: {
                        Text("Select text in the editor and tap the comment button to add a comment.")
                    }
                } else {
                    List(threads) { thread in
                        CommentThreadRow(
                            thread: thread,
                            noteId: noteId,
                            itemType: itemType,
                            onResolveToggle: { resolveThread(thread) },
                            onDelete: { deleteThread(thread) }
                        )
                    }
                    .listStyle(.insetGrouped)
                }
            }
            .navigationTitle("Comments")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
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

    @MainActor
    private func loadComments() async {
        isLoading = true
        errorMessage = nil

        print("[CommentPanelView] Loading comments for \(itemType): \(noteId)")
        do {
            // Ensure the note/task is open in the bridge
            let crdtManager = CRDTManager.shared
            if !crdtManager.isNoteOpen(noteId: noteId) {
                print("[CommentPanelView] \(itemType) not open, loading it first")
                if itemType == "task" {
                    _ = try await crdtManager.loadTaskStateForEditor(taskId: noteId, sdId: sdId)
                } else {
                    _ = try await crdtManager.loadNoteStateForEditor(noteId: noteId, sdId: sdId)
                }
            }

            threads = try crdtManager.getCommentThreads(noteId: noteId)
            // Sort by created date, newest first
            threads.sort { $0.created > $1.created }
            print("[CommentPanelView] Loaded \(threads.count) comment threads")
        } catch {
            print("[CommentPanelView] Error loading comments: \(error)")
            errorMessage = error.localizedDescription
        }

        isLoading = false
    }

    @MainActor
    private func resolveThread(_ thread: CommentThread) {
        let updates = CommentThreadUpdate(
            resolved: !thread.resolved,
            resolvedBy: thread.resolved ? nil : ProfileID.shared.id,
            resolvedAt: thread.resolved ? nil : Date()
        )

        do {
            try CRDTManager.shared.updateCommentThread(
                noteId: noteId,
                threadId: thread.id,
                updates: updates,
                itemType: itemType
            )
            // Refresh the list
            _Concurrency.Task { await loadComments() }
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    @MainActor
    private func deleteThread(_ thread: CommentThread) {
        do {
            try CRDTManager.shared.deleteCommentThread(noteId: noteId, threadId: thread.id, itemType: itemType)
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
    let itemType: String  // "note" or "task" — determines save routing for replies
    let onResolveToggle: () -> Void
    let onDelete: () -> Void

    @State private var replies: [CommentReply] = []
    @State private var showReplies = false
    @State private var showReplyInput = false
    @State private var replyText = ""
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
                        .foregroundStyle(.secondary)
                }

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
                    .foregroundStyle(.secondary)
            }

            // Original text quote
            if !thread.originalText.isEmpty {
                HStack(spacing: 8) {
                    Rectangle()
                        .fill(Color.accentColor)
                        .frame(width: 3)

                    Text(thread.originalText)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                .padding(.vertical, 4)
            }

            // Comment content
            if !thread.content.isEmpty {
                Text(thread.content)
                    .font(.body)
            }

            // Actions
            HStack(spacing: 16) {
                Button {
                    withAnimation {
                        showReplies.toggle()
                        if showReplies {
                            loadReplies()
                        }
                    }
                } label: {
                    Label(
                        replies.isEmpty ? "Reply" : "\(replies.count) \(replies.count == 1 ? "Reply" : "Replies")",
                        systemImage: "bubble.left"
                    )
                    .font(.caption)
                }
                .buttonStyle(.bordered)
                .tint(.secondary)

                Button {
                    onResolveToggle()
                } label: {
                    Label(
                        thread.resolved ? "Reopen" : "Resolve",
                        systemImage: thread.resolved ? "arrow.uturn.backward" : "checkmark"
                    )
                    .font(.caption)
                }
                .buttonStyle(.bordered)
                .tint(thread.resolved ? .orange : .green)

                Spacer()

                Menu {
                    Button(role: .destructive) {
                        onDelete()
                    } label: {
                        Label("Delete Thread", systemImage: "trash")
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .foregroundStyle(.secondary)
                }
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
                            HStack {
                                TextField("Write a reply...", text: $replyText, axis: .vertical)
                                    .textFieldStyle(.roundedBorder)
                                    .lineLimit(1...4)

                                Button {
                                    submitReply()
                                } label: {
                                    Image(systemName: "paperplane.fill")
                                }
                                .disabled(replyText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                            }
                        } else {
                            Button {
                                showReplyInput = true
                            } label: {
                                Label("Add Reply", systemImage: "plus")
                                    .font(.caption)
                            }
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

    private func loadReplies() {
        isLoadingReplies = true

        _Concurrency.Task { @MainActor in
            do {
                replies = try CRDTManager.shared.getCommentReplies(noteId: noteId, threadId: thread.id)
                replies.sort { $0.created < $1.created }
            } catch {
                print("[CommentThreadRow] Failed to load replies: \(error)")
            }
            isLoadingReplies = false
        }
    }

    private func submitReply() {
        let content = replyText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !content.isEmpty else { return }

        let input = CommentReplyInput(
            authorId: ProfileID.shared.id,
            authorName: "You",
            authorHandle: "@me",
            content: content
        )

        _Concurrency.Task { @MainActor in
            do {
                _ = try CRDTManager.shared.addCommentReply(
                    noteId: noteId,
                    threadId: thread.id,
                    reply: input,
                    itemType: itemType
                )
                replyText = ""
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
                    .foregroundStyle(.secondary)

                Spacer()

                Text(reply.created, style: .relative)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }

            Text(reply.content)
                .font(.subheadline)
        }
        .padding(.vertical, 4)
    }
}

#Preview {
    CommentPanelView(noteId: "test-note-id", sdId: "test-sd-id", itemType: "note")
}

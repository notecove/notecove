import SwiftUI
import WebKit

/// Placeholder view for when note content is being loaded
struct PlaceholderEditorView: View {
    let note: Note

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(note.title)
                    .font(.largeTitle)
                    .fontWeight(.bold)

                Text(note.preview)
                    .font(.body)

                Divider()

                Text("Note content will be rendered here using TipTap WebView")
                    .font(.callout)
                    .foregroundStyle(.ncSecondary)
                    .italic()

                Spacer()
            }
            .padding()
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Formatting toolbar for the TipTap editor
struct EditorFormattingToolbar: View {
    let webView: WKWebView?
    var onInsertImage: (() -> Void)?
    var onInsertFile: (() -> Void)?
    var onOpenEmojiPicker: (() -> Void)?
    var onAddComment: (() -> Void)?
    var onOpenSearch: (() -> Void)?
    @State private var showingHeadingPicker = false
    @State private var showingListPicker = false

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                // Undo/Redo
                Group {
                    toolbarButton(icon: "arrow.uturn.backward", label: "Undo", hint: "Undo last change", action: { TipTapWebView.undo(in: webView) })
                    toolbarButton(icon: "arrow.uturn.forward", label: "Redo", hint: "Redo last change", action: { TipTapWebView.redo(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Text formatting
                Group {
                    toolbarButton(icon: "bold", label: "Bold", hint: "Toggle bold formatting", action: { TipTapWebView.toggleBold(in: webView) })
                    toolbarButton(icon: "italic", label: "Italic", hint: "Toggle italic formatting", action: { TipTapWebView.toggleItalic(in: webView) })
                    toolbarButton(icon: "underline", label: "Underline", hint: "Toggle underline formatting", action: { TipTapWebView.toggleUnderline(in: webView) })
                    toolbarButton(icon: "strikethrough", label: "Strikethrough", hint: "Toggle strikethrough formatting", action: { TipTapWebView.toggleStrike(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Headings
                Menu {
                    Button("Paragraph") { TipTapWebView.setParagraph(in: webView) }
                    Button("Heading 1") { TipTapWebView.setHeading(level: 1, in: webView) }
                    Button("Heading 2") { TipTapWebView.setHeading(level: 2, in: webView) }
                    Button("Heading 3") { TipTapWebView.setHeading(level: 3, in: webView) }
                } label: {
                    Image(systemName: "textformat.size")
                        .frame(width: 32, height: 32)
                }
                .accessibilityLabel("Heading Style")
                .accessibilityHint("Choose paragraph or heading level")

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Lists
                Group {
                    toolbarButton(icon: "list.bullet", label: "Bullet List", hint: "Toggle bullet list", action: { TipTapWebView.toggleBulletList(in: webView) })
                    toolbarButton(icon: "list.number", label: "Numbered List", hint: "Toggle numbered list", action: { TipTapWebView.toggleOrderedList(in: webView) })
                    toolbarButton(icon: "checklist", label: "Task List", hint: "Toggle task checklist", action: { TipTapWebView.toggleTaskList(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Block formatting
                Group {
                    toolbarButton(icon: "text.quote", label: "Blockquote", hint: "Toggle blockquote", action: { TipTapWebView.toggleBlockquote(in: webView) })
                    toolbarButton(icon: "chevron.left.forwardslash.chevron.right", label: "Code Block", hint: "Toggle code block", action: { TipTapWebView.toggleCodeBlock(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Table
                Menu {
                    Button("Insert Table") { TipTapWebView.insertTable(in: webView) }
                    Divider()
                    Button("Add Row Above") { TipTapWebView.addRowBefore(in: webView) }
                    Button("Add Row Below") { TipTapWebView.addRowAfter(in: webView) }
                    Button("Add Column Before") { TipTapWebView.addColumnBefore(in: webView) }
                    Button("Add Column After") { TipTapWebView.addColumnAfter(in: webView) }
                    Divider()
                    Button("Delete Row", role: .destructive) { TipTapWebView.deleteRow(in: webView) }
                    Button("Delete Column", role: .destructive) { TipTapWebView.deleteColumn(in: webView) }
                    Button("Delete Table", role: .destructive) { TipTapWebView.deleteTable(in: webView) }
                } label: {
                    Image(systemName: "tablecells")
                        .frame(width: 32, height: 32)
                }
                .accessibilityLabel("Table")
                .accessibilityHint("Insert or edit table")

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Image
                toolbarButton(icon: "photo", label: "Insert Image", hint: "Insert an image", action: { onInsertImage?() })

                // File attachment
                toolbarButton(icon: "paperclip", label: "Insert File", hint: "Attach a file", action: { onInsertFile?() })

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Emoji
                toolbarButton(icon: "face.smiling", label: "Emoji", hint: "Open emoji picker", action: { onOpenEmojiPicker?() })

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Comment
                toolbarButton(icon: "bubble.left", label: "Add Comment", hint: "Add a comment to selected text", action: { onAddComment?() })

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Find in note
                toolbarButton(icon: "magnifyingglass", label: "Find in Note", hint: "Find text in this note", action: { onOpenSearch?() })
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
        }
        .background(Color(.systemBackground))
        .overlay(
            Rectangle()
                .frame(height: 1)
                .foregroundColor(Color(.separator)),
            alignment: .bottom
        )
    }

    private func toolbarButton(icon: String, label: String, hint: String? = nil, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.body)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(.primary)
        .accessibilityLabel(label)
        .accessibilityHint(hint ?? "")
    }
}

/// Sheet for entering comment text
struct CommentInputSheet: View {
    let selectedText: String
    @Binding var commentText: String
    let onSubmit: () -> Void
    let onCancel: () -> Void

    @FocusState private var isTextFieldFocused: Bool

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                // Selected text quote
                if !selectedText.isEmpty {
                    HStack(spacing: 8) {
                        Rectangle()
                            .fill(Color.accentColor)
                            .frame(width: 3)

                        Text(selectedText)
                            .font(.subheadline)
                            .foregroundStyle(.ncSecondary)
                            .lineLimit(3)
                    }
                    .padding(.vertical, 8)
                }

                // Comment input
                TextField("Add your comment...", text: $commentText, axis: .vertical)
                    .textFieldStyle(.roundedBorder)
                    .lineLimit(3...8)
                    .focused($isTextFieldFocused)

                Spacer()
            }
            .padding()
            .navigationTitle("Add Comment")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        onCancel()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onSubmit()
                    }
                    .disabled(commentText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .onAppear {
                isTextFieldFocused = true
            }
        }
        .presentationDetents([.medium])
    }
}

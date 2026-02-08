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
                    .foregroundStyle(.secondary)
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
    var onOpenEmojiPicker: (() -> Void)?
    var onAddComment: (() -> Void)?
    @State private var showingHeadingPicker = false
    @State private var showingListPicker = false

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                // Undo/Redo
                Group {
                    toolbarButton(icon: "arrow.uturn.backward", action: { TipTapWebView.undo(in: webView) })
                    toolbarButton(icon: "arrow.uturn.forward", action: { TipTapWebView.redo(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Text formatting
                Group {
                    toolbarButton(icon: "bold", action: { TipTapWebView.toggleBold(in: webView) })
                    toolbarButton(icon: "italic", action: { TipTapWebView.toggleItalic(in: webView) })
                    toolbarButton(icon: "underline", action: { TipTapWebView.toggleUnderline(in: webView) })
                    toolbarButton(icon: "strikethrough", action: { TipTapWebView.toggleStrike(in: webView) })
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

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Lists
                Group {
                    toolbarButton(icon: "list.bullet", action: { TipTapWebView.toggleBulletList(in: webView) })
                    toolbarButton(icon: "list.number", action: { TipTapWebView.toggleOrderedList(in: webView) })
                    toolbarButton(icon: "checklist", action: { TipTapWebView.toggleTaskList(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Block formatting
                Group {
                    toolbarButton(icon: "text.quote", action: { TipTapWebView.toggleBlockquote(in: webView) })
                    toolbarButton(icon: "chevron.left.forwardslash.chevron.right", action: { TipTapWebView.toggleCodeBlock(in: webView) })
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

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Image
                toolbarButton(icon: "photo", action: { onInsertImage?() })

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Emoji
                toolbarButton(icon: "face.smiling", action: { onOpenEmojiPicker?() })

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Comment
                toolbarButton(icon: "bubble.left", action: { onAddComment?() })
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

    private func toolbarButton(icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .regular))
                .frame(width: 32, height: 32)
        }
        .buttonStyle(.plain)
        .foregroundStyle(.primary)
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
                            .foregroundStyle(.secondary)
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

import SwiftUI
import UIKit

/// Sheet that lists all non-deleted attachments for a note.
///
/// Uses MediaStorage.listMedia() which scans the filesystem for both the
/// co-located attachment path and the legacy media path, returning full
/// metadata for each attachment found.
struct NoteAttachmentsView: View {
    let noteId: String
    let sdId: String

    @Environment(\.dismiss) private var dismiss
    @State private var attachments: [MediaInfo] = []
    @State private var isLoading = true

    var body: some View {
        NavigationStack {
            Group {
                if isLoading {
                    ProgressView("Loading attachments…")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if attachments.isEmpty {
                    VStack(spacing: 16) {
                        Image(systemName: "paperclip")
                            .font(.system(size: 44))
                            .foregroundStyle(.ncTertiary)
                            .accessibilityHidden(true)
                        Text("No attachments")
                            .font(.body)
                            .foregroundStyle(.ncSecondary)
                        Text("Attachments added to this note will appear here.")
                            .font(.caption)
                            .foregroundStyle(.ncTertiary)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    List(attachments, id: \.attachmentId) { attachment in
                        AttachmentRow(attachment: attachment, noteId: noteId, sdId: sdId)
                    }
                    .listStyle(.insetGrouped)
                }
            }
            .navigationTitle("All Attachments")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        dismiss()
                    }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .task {
            await loadAttachments()
        }
    }

    private func loadAttachments() async {
        let results = MediaStorage.shared.listMedia(
            itemType: "note",
            itemId: noteId,
            sdId: sdId
        )
        attachments = results
        isLoading = false
    }
}

// MARK: - AttachmentRow

private struct AttachmentRow: View {
    let attachment: MediaInfo
    let noteId: String
    let sdId: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: typeIcon)
                .font(.title3)
                .foregroundStyle(iconColor)
                .frame(width: 32)
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                Text(attachment.metadata.filename)
                    .font(.body)
                    .lineLimit(2)
                Text(formattedSize)
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
            }

            Spacer()

            Button {
                shareAttachment()
            } label: {
                Image(systemName: "square.and.arrow.up")
                    .font(.body)
                    .foregroundStyle(Color.accentColor)
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Share \(attachment.metadata.filename)")
        }
        .padding(.vertical, 4)
    }

    private var typeIcon: String {
        let mime = attachment.mimeType
        if mime.hasPrefix("image/") { return "photo" }
        if mime == "application/pdf" { return "doc.richtext" }
        if mime.hasPrefix("video/") { return "video" }
        return "paperclip"
    }

    private var iconColor: Color {
        let mime = attachment.mimeType
        if mime.hasPrefix("image/") { return .blue }
        if mime == "application/pdf" { return .red }
        if mime.hasPrefix("video/") { return .purple }
        return .secondary
    }

    private var formattedSize: String {
        let bytes = attachment.size
        if bytes < 1024 { return "\(bytes) B" }
        if bytes < 1024 * 1024 { return String(format: "%.1f KB", Double(bytes) / 1024) }
        return String(format: "%.1f MB", Double(bytes) / (1024 * 1024))
    }

    private func shareAttachment() {
        guard let url = MediaStorage.shared.getMediaURL(
            itemType: "note",
            itemId: noteId,
            sdId: sdId,
            attachmentId: attachment.attachmentId
        ) else { return }
        // A decrypted copy: in an encrypted SD the stored file is ciphertext, so never share it directly
        guard let copy = try? DecryptedTempService.shared.copyForViewer(of: url, named: attachment.filename) else { return }
        let activity = UIActivityViewController(activityItems: [copy], applicationActivities: nil)

        // Find the key window's root view controller to present from
        if let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
           let root = scene.windows.first?.rootViewController {
            var presenter = root
            while let presented = presenter.presentedViewController {
                presenter = presented
            }
            presenter.present(activity, animated: true)
        }
    }
}

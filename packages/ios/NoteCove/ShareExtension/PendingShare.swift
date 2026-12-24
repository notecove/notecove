import Foundation

/// A pending share written by the share extension to the app group container.
/// The main app reads this on launch (or when `notecove://incoming-share` fires)
/// and creates the note.
struct PendingShare: Codable {
    /// Unique ID for this pending share (UUID string).
    let id: String

    /// Note title — page title for URL shares, first line of text for text shares.
    let title: String

    /// Body text of the shared item (may be nil for image-only shares).
    let text: String?

    /// URL of the shared item (may be nil for text/image-only shares).
    let urlString: String?

    /// Destination folder ID (nil = no folder / inbox).
    let folderId: String?

    /// Destination storage directory ID.
    let sdId: String

    /// Attachment IDs for staged images in `<AppGroup>/pending-share-images/<noteId>/`.
    let stagedImageIds: [String]
}

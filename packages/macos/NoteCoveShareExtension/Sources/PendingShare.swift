import Foundation

/// A pending share written by the share extension to the Application Support directory.
/// Identical structure to the iOS PendingShare — the Electron main process reads both.
struct PendingShare: Codable {
    let id: String
    let title: String
    let text: String?
    let urlString: String?
    let folderId: String?
    let sdId: String
    let stagedImageIds: [String]
}

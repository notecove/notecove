import Foundation
import UIKit

/// Writes a pending share to the app group container so the main app can process it.
///
/// File layout:
///   <AppGroup>/pending-shares/<shareId>.json       — PendingShare JSON
///   <AppGroup>/pending-share-images/<noteId>/      — staged image files
///     <attachmentId>.jpg
enum PendingShareWriter {

    static let appGroupIdentifier = "group.io.notecove.NoteCove"

    /// Writes the pending share JSON and stages any images to the app group.
    static func write(pendingShare: PendingShare, images: [UIImage]) throws {
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupIdentifier
        ) else {
            throw PendingShareError.appGroupUnavailable
        }
        try writeToDirectory(pendingShare: pendingShare, images: images, containerURL: container)
    }

    /// Testable overload — writes to an explicit container directory instead of the app group.
    static func writeToDirectory(pendingShare: PendingShare, images: [UIImage], containerURL: URL) throws {
        // Stage images first so the JSON can reference their IDs
        var imageIds: [String] = []
        if !images.isEmpty {
            let imagesDir = containerURL
                .appendingPathComponent("pending-share-images")
                .appendingPathComponent(pendingShare.id)
            try FileManager.default.createDirectory(at: imagesDir, withIntermediateDirectories: true)

            for (index, image) in images.enumerated() {
                let attachmentId = "img\(String(format: "%04d", index))"
                let imageURL = imagesDir.appendingPathComponent("\(attachmentId).jpg")
                guard let data = image.jpegData(compressionQuality: 0.85) else { continue }
                try data.write(to: imageURL)
                imageIds.append(attachmentId)
            }
        }

        // Build the final share with image IDs populated
        let finalShare = PendingShare(
            id: pendingShare.id,
            title: pendingShare.title,
            text: pendingShare.text,
            urlString: pendingShare.urlString,
            folderId: pendingShare.folderId,
            sdId: pendingShare.sdId,
            stagedImageIds: imageIds
        )

        // Write the JSON file
        let sharesDir = containerURL.appendingPathComponent("pending-shares")
        try FileManager.default.createDirectory(at: sharesDir, withIntermediateDirectories: true)
        let jsonURL = sharesDir.appendingPathComponent("\(pendingShare.id).json")
        let data = try JSONEncoder().encode(finalShare)
        try data.write(to: jsonURL)
    }
}

// MARK: - Errors

enum PendingShareError: Error {
    case appGroupUnavailable
}

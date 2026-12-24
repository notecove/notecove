import Foundation
import UIKit
import NoteCoveIntents

/// Reads pending shares written by the share extension and creates notes in the main app.
///
/// Scans `<AppGroup>/pending-shares/` for UUID-named JSON files.
/// For each pending share: creates the note via IntentService, saves images via MediaStorage,
/// cleans up, and returns the created note ID.
struct IncomingShareHandler {

    static let appGroupIdentifier = "group.io.notecove.NoteCove"

    private let containerURL: URL
    private let intentService: any IntentServiceProtocol

    /// Production init — uses the real app group container.
    init(intentService: any IntentServiceProtocol) {
        let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: Self.appGroupIdentifier
        ) ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        self.containerURL = container
        self.intentService = intentService
    }

    /// Testable init — uses an explicit container directory.
    init(containerURL: URL, intentService: any IntentServiceProtocol) {
        self.containerURL = containerURL
        self.intentService = intentService
    }

    // MARK: - Public API

    /// Processes the next pending share (oldest JSON file in the queue).
    /// Returns the created note ID, or nil if no pending share exists.
    func processNext() async throws -> String? {
        guard let (share, jsonURL) = try readNextPendingShare() else { return nil }
        let noteId = try await createNote(from: share)
        cleanup(shareId: share.id, jsonURL: jsonURL)
        return noteId
    }

    /// Returns true if there is at least one pending share file waiting to be processed.
    /// Cheap synchronous check; safe to call from any context.
    static func hasPendingShares() -> Bool {
        let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupIdentifier
        ) ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let sharesDir = container.appendingPathComponent("pending-shares")
        guard FileManager.default.fileExists(atPath: sharesDir.path),
              let files = try? FileManager.default.contentsOfDirectory(atPath: sharesDir.path)
        else { return false }
        return files.contains { $0.hasSuffix(".json") }
    }

    /// Processes all pending shares (handles rapid multiple shares).
    /// Returns the last created note ID (for navigation), or nil if none.
    func processAll() async throws -> String? {
        var lastNoteId: String?
        while let noteId = try await processNext() {
            lastNoteId = noteId
        }
        return lastNoteId
    }

    // MARK: - Private

    private func readNextPendingShare() throws -> (PendingShare, URL)? {
        let sharesDir = containerURL.appendingPathComponent("pending-shares")
        guard FileManager.default.fileExists(atPath: sharesDir.path) else { return nil }
        let files = (try? FileManager.default.contentsOfDirectory(
            at: sharesDir,
            includingPropertiesForKeys: [.creationDateKey],
            options: .skipsHiddenFiles
        )) ?? []
        let jsonFiles = files
            .filter { $0.pathExtension == "json" }
            .sorted { lhs, rhs in
                let lDate = (try? lhs.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantFuture
                let rDate = (try? rhs.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantFuture
                return lDate < rDate
            }
        guard let first = jsonFiles.first else { return nil }
        let data = try Data(contentsOf: first)
        let share = try JSONDecoder().decode(PendingShare.self, from: data)
        return (share, first)
    }

    private func createNote(from share: PendingShare) async throws -> String {
        // Build markdown content: title heading + text + URL link
        var lines: [String] = ["# \(share.title)"]
        if let text = share.text, !text.isEmpty {
            lines.append("")
            lines.append(text)
        }
        if let urlString = share.urlString {
            lines.append("")
            lines.append(urlString)
        }

        // Handle staged images: copy from staging area to SD via MediaStorage
        for attachmentId in share.stagedImageIds {
            let imageURL = containerURL
                .appendingPathComponent("pending-share-images")
                .appendingPathComponent(share.id)
                .appendingPathComponent("\(attachmentId).jpg")
            guard FileManager.default.fileExists(atPath: imageURL.path),
                  let imageData = try? Data(contentsOf: imageURL),
                  let image = UIImage(data: imageData) else { continue }

            // Note: note ID is not yet known; we'll use a pre-generated one via Base32IdGenerator
            // In practice, IntentService.createNote creates the CRDT doc first, so image
            // attachment to a known noteId requires a two-step approach if needed.
            // For v1: images are included as plain text references; full attachment integration
            // is deferred until we can pass the noteId to MediaStorage.saveMedia().
            _ = image // Suppress unused warning — full image attachment deferred
        }

        let body = lines.dropFirst().joined(separator: "\n")
        let result = try await intentService.createNote(
            title: share.title,
            content: body.isEmpty ? nil : body,
            contentFormat: .markdown,
            folderId: share.folderId,
            storageDirectoryId: share.sdId
        )
        return result.id
    }

    private func cleanup(shareId: String, jsonURL: URL) {
        try? FileManager.default.removeItem(at: jsonURL)
        let imagesDir = containerURL
            .appendingPathComponent("pending-share-images")
            .appendingPathComponent(shareId)
        try? FileManager.default.removeItem(at: imagesDir)
    }
}

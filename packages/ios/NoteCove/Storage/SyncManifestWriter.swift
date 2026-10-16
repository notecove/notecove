/**
 * SyncManifestWriter
 *
 * Generates a SyncDiagnosticManifest for a given Storage Directory by reading
 * all known entities from the iOS database and enumerating attachments on disk.
 * Writes the manifest to {sdURL}/diagnostics/ios.{timestamp}.manifest.json.
 */

import Foundation

@MainActor
final class SyncManifestWriter {
    private let dbManager: DatabaseManager
    private let sdURL: URL
    private let sdId: String

    init(dbManager: DatabaseManager, sdURL: URL, sdId: String) {
        self.dbManager = dbManager
        self.sdURL = sdURL
        self.sdId = sdId
    }

    /// Generate and write the manifest. Returns the URL of the written file.
    func write() async throws -> URL {
        let noteIds = try dbManager.getNoteIds(sdId: sdId)
        let tasks = try dbManager.getTasksBySd(sdId: sdId)
        let folders = try dbManager.fetchFolders(sdId: sdId)
        let projects = try dbManager.getProjects(sdId: sdId)
        let smartFolders = try dbManager.fetchSmartFolders(sdId: sdId)
        let attachments = enumerateAttachments()

        let generatedAt = Int(Date().timeIntervalSince1970 * 1000)

        let manifest: [String: Any] = [
            "version": 2,
            "platform": "ios",
            "generatedAt": generatedAt,
            "sdId": sdId,
            "notes": Array(noteIds).sorted(),
            "tasks": tasks.map { ["id": $0.id, "stateId": $0.stateId, "projectId": $0.projectId] },
            "folders": folders.map { $0.id },
            "projects": projects.map { $0.id },
            "virtualFolders": smartFolders.map { $0.id },
            "attachments": attachments
        ]

        let diagnosticsURL = sdURL.appendingPathComponent("diagnostics")
        try FileManager.default.createDirectory(
            at: diagnosticsURL, withIntermediateDirectories: true)

        let filename = "ios.\(generatedAt).manifest.json"
        let fileURL = diagnosticsURL.appendingPathComponent(filename)

        let data = try JSONSerialization.data(
            withJSONObject: manifest, options: [.prettyPrinted, .sortedKeys])
        try SDFileGateway.shared.writeFile(fileURL, data)

        return fileURL
    }

    /// Enumerate attachments from disk: {sdURL}/notes/{a}/{b}/{itemId}/attachments/
    /// Returns a dictionary mapping itemId → [attachmentId, ...]
    private func enumerateAttachments() -> [String: [String]] {
        var result: [String: [String]] = [:]
        let notesURL = sdURL.appendingPathComponent("notes")

        guard
            let shardA = try? FileManager.default.contentsOfDirectory(atPath: notesURL.path)
        else {
            return result
        }

        for a in shardA {
            let aURL = notesURL.appendingPathComponent(a)
            guard
                let shardB = try? FileManager.default.contentsOfDirectory(atPath: aURL.path)
            else { continue }

            for b in shardB {
                let bURL = aURL.appendingPathComponent(b)
                guard
                    let itemIds = try? FileManager.default.contentsOfDirectory(atPath: bURL.path)
                else { continue }

                for itemId in itemIds {
                    let attachmentsURL = bURL
                        .appendingPathComponent(itemId)
                        .appendingPathComponent("attachments")
                    guard
                        let files = try? FileManager.default.contentsOfDirectory(
                            atPath: attachmentsURL.path)
                    else { continue }

                    let attIds =
                        files
                        .filter { !$0.hasSuffix(".meta.json") }
                        .map {
                            URL(fileURLWithPath: $0).deletingPathExtension().lastPathComponent
                        }
                        .filter { !$0.isEmpty }

                    if !attIds.isEmpty {
                        result[itemId] = attIds
                    }
                }
            }
        }

        return result
    }
}

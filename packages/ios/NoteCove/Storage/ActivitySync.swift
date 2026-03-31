/**
 * Activity Sync
 *
 * Reads other instances' activity logs to detect which items have changed.
 * Uses the shared ios-bridge for watermark tracking and parsing.
 *
 * New format: itemType|itemId|sequenceNumber
 * Legacy format (ignored): noteId|profileId|sequenceNumber
 * Filename format: {profileId}.{instanceId}.log
 *
 * Item types: note, task, folder, project, media-note, media-task
 *
 * Threading: All JS bridge calls go through CRDTManager actor methods, which
 * execute on the CRDTActor queue. File I/O is safe on any thread.
 */

import Foundation

/// Activity entry with sync information
struct ActivityEntry {
    let itemType: String
    let itemId: String
    let profileId: String
    let sequence: Int
    let instanceId: String // Source instance from filename - for CRDT file matching
}

/// Reads activity logs from other instances to detect changed notes
/// Uses the shared JS bridge (via CRDTManager actor methods) for watermark tracking.
/// @MainActor isolation ensures the instance is only accessed from the main thread;
/// bridge calls are dispatched through CRDTManager (CRDTActor queue) via async/await.
@MainActor
class ActivitySync {
    private let ownInstanceId: String
    private let ownProfileId: String
    private let activityDir: URL

    init(activityDir: URL, ownInstanceId: String, ownProfileId: String) {
        self.activityDir = activityDir
        self.ownInstanceId = ownInstanceId
        self.ownProfileId = ownProfileId
        print("[ActivitySync] Initialized with activityDir=\(activityDir.path), ownInstanceId=\(ownInstanceId), ownProfileId=\(ownProfileId)")
    }

    /// Sync from other instances' activity logs.
    /// Returns array of activity entries for notes that need syncing.
    func syncFromOtherInstances() async -> [ActivityEntry] {
        var entries: [ActivityEntry] = []

        let fileManager = FileManager.default
        guard let files = try? fileManager.contentsOfDirectory(atPath: activityDir.path) else {
            return entries
        }

        for file in files {
            guard file.hasSuffix(".log") else { continue }

            let filePath = activityDir.appendingPathComponent(file)
            guard let content = try? String(contentsOf: filePath, encoding: .utf8) else {
                print("[ActivitySync] Failed to read \(file)")
                continue
            }

            guard CRDTManager.shared.isInitialized else {
                print("[ActivitySync] Bridge not available - CRDTManager not initialized")
                continue
            }

            // Bridge call runs on the CRDTActor queue; result is already parsed into ActivityEntry
            let fileEntries = await CRDTManager.shared.processActivityFile(
                filename: file,
                content: content,
                profileId: ownProfileId,
                instanceId: ownInstanceId
            )
            entries.append(contentsOf: fileEntries)

            if !fileEntries.isEmpty {
                print("[ActivitySync] Processed \(file): \(fileEntries.count) new entries")
            }
        }

        return entries
    }

    /// Reset watermark tracking (for testing or when switching SDs)
    func resetWatermarks() async {
        await CRDTManager.shared.resetActivityWatermarks()
        print("[ActivitySync] Watermarks reset")
    }

    /// Get the current watermark for a specific instance (for debugging)
    func getWatermark(for instanceId: String) async -> Int {
        return await CRDTManager.shared.getActivityWatermark(for: instanceId)
    }
}

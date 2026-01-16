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
 */

import Foundation
import JavaScriptCore

/// Activity entry with sync information
struct ActivityEntry {
    let itemType: String
    let itemId: String
    let profileId: String
    let sequence: Int
    let instanceId: String // Source instance from filename - for CRDT file matching
}

/// Reads activity logs from other instances to detect changed notes
/// Uses the shared JS bridge for watermark tracking
@MainActor
class ActivitySync {
    private let ownInstanceId: String
    private let ownProfileId: String
    private let activityDir: URL

    /// Get bridge dynamically - CRDTManager may not be initialized when ActivitySync is created
    private var bridge: JSValue? {
        return CRDTManager.shared.getBridge()
    }

    init(activityDir: URL, ownInstanceId: String, ownProfileId: String) {
        self.activityDir = activityDir
        self.ownInstanceId = ownInstanceId
        self.ownProfileId = ownProfileId
        print("[ActivitySync] Initialized with activityDir=\(activityDir.path), ownInstanceId=\(ownInstanceId), ownProfileId=\(ownProfileId)")
    }

    /// Sync from other instances' activity logs.
    /// Returns array of activity entries for notes that need syncing.
    func syncFromOtherInstances() -> [ActivityEntry] {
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

            // Use bridge to process the file (handles watermarks and parsing)
            guard let bridge = bridge else {
                print("[ActivitySync] Bridge not available - CRDTManager.isInitialized=\(CRDTManager.shared.isInitialized)")
                continue
            }

            guard let result = bridge.invokeMethod(
                "processActivityFile",
                withArguments: [file, content, ownProfileId, ownInstanceId]
            ) else {
                continue
            }

            // Convert JS array to Swift
            guard let jsArray = result.toArray() as? [[String: Any]] else {
                continue
            }

            for item in jsArray {
                guard let itemType = item["itemType"] as? String,
                      let itemId = item["itemId"] as? String,
                      let profileId = item["profileId"] as? String,
                      let instanceId = item["instanceId"] as? String else {
                    continue
                }
                let sequence = (item["sequence"] as? Int) ?? 0

                entries.append(ActivityEntry(
                    itemType: itemType,
                    itemId: itemId,
                    profileId: profileId,
                    sequence: sequence,
                    instanceId: instanceId
                ))
            }

            if !jsArray.isEmpty {
                print("[ActivitySync] Processed \(file): \(jsArray.count) new entries")
            }
        }

        return entries
    }

    /// Reset watermark tracking (for testing or when switching SDs)
    func resetWatermarks() {
        bridge?.invokeMethod("resetActivityWatermarks", withArguments: [])
        print("[ActivitySync] Watermarks reset")
    }

    /// Get the current watermark for a specific instance (for debugging)
    func getWatermark(for instanceId: String) -> Int {
        guard let result = bridge?.invokeMethod("getActivityWatermark", withArguments: [instanceId]),
              let watermark = result.toNumber()?.intValue else {
            return 0
        }
        return watermark
    }
}

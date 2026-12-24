import Foundation
import JavaScriptCore

/// Actor-isolated bridge methods for activity log processing.
///
/// ActivitySync calls these methods to ensure all JSContext access
/// happens on the CRDTActor queue (not the main thread).
extension CRDTManager {

    /// Process an activity log file through the JS bridge.
    ///
    /// Handles watermark tracking and parsing. Parses the JS result into
    /// ActivityEntry values inside the actor so only Sendable types cross
    /// the actor boundary.
    func processActivityFile(
        filename: String,
        content: String,
        profileId: String,
        instanceId: String
    ) -> [ActivityEntry] {
        guard let bridge = bridge else { return [] }
        guard let result = bridge.invokeMethod(
            "processActivityFile",
            withArguments: [filename, content, profileId, instanceId]
        ), !result.isNull, !result.isUndefined else {
            return []
        }
        let jsArray = result.toArray() as? [[String: Any]] ?? []
        return jsArray.compactMap { item in
            guard let itemType = item["itemType"] as? String,
                  let itemId = item["itemId"] as? String,
                  let entryProfileId = item["profileId"] as? String,
                  let entryInstanceId = item["instanceId"] as? String else {
                return nil
            }
            let sequence = (item["sequence"] as? Int) ?? 0
            return ActivityEntry(
                itemType: itemType,
                itemId: itemId,
                profileId: entryProfileId,
                sequence: sequence,
                instanceId: entryInstanceId
            )
        }
    }

    /// Reset all activity watermarks (e.g., when switching SDs or re-syncing).
    func resetActivityWatermarks() {
        bridge?.invokeMethod("resetActivityWatermarks", withArguments: [])
    }

    /// Get the current watermark for a specific instance.
    func getActivityWatermark(for instanceId: String) -> Int {
        guard let result = bridge?.invokeMethod("getActivityWatermark", withArguments: [instanceId]),
              let watermark = result.toNumber()?.intValue else {
            return 0
        }
        return watermark
    }
}

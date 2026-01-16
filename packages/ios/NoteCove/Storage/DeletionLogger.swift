/**
 * Deletion Logger
 *
 * Tracks item deletions with vector clocks for cross-instance synchronization.
 * Uses JSON format for extensibility and to handle complex vector clock data.
 *
 * Log format (one JSON object per line):
 * {
 *   "itemType": "note",
 *   "itemId": "abc123...",
 *   "timestamp": 1234567890,
 *   "vectorClock": {"instance-1": 5, "instance-2": 3}
 * }
 */

import Foundation

/// Deletion log entry structure
struct DeletionLogEntry: Codable {
    let itemType: String
    let itemId: String
    let timestamp: Int64
    let vectorClock: [String: Int]
}

@MainActor
class DeletionLogger {
    static let shared = DeletionLogger()

    private var profileId: String = ""
    private var instanceId: String = ""
    private var deletionDir: URL?

    private init() {}

    /// Configure the deletion logger with profile and instance IDs
    /// - Parameters:
    ///   - profileId: The profile ID (SD ID)
    ///   - instanceId: The instance ID for this device
    func configure(profileId: String, instanceId: String) {
        self.profileId = profileId
        self.instanceId = instanceId

        // Get the deletion directory from the active SD
        // IMPORTANT: Must match desktop path: <SD>/deletion/ (not .notecove/deletion/)
        if let activeDir = StorageDirectoryManager.shared.activeDirectory,
           let sdURL = activeDir.url {
            self.deletionDir = sdURL.appendingPathComponent("deletion")

            // Ensure directory exists
            try? FileManager.default.createDirectory(at: deletionDir!, withIntermediateDirectories: true)
        }

        print("[DeletionLogger] Configured with profileId=\(profileId), instanceId=\(instanceId)")
    }

    /// Record a deletion to the log file
    /// - Parameters:
    ///   - itemType: The type of item that was deleted (note, task, folder, project)
    ///   - itemId: The item ID that was deleted
    ///   - timestamp: The deletion timestamp (milliseconds since epoch)
    ///   - vectorClock: The vector clock at the time of deletion
    func recordDeletion(itemType: String, itemId: String, timestamp: Int64, vectorClock: [String: Int]) {
        guard !profileId.isEmpty, !instanceId.isEmpty else {
            print("[DeletionLogger] Not configured, skipping deletion recording")
            return
        }

        guard let deletionDir = deletionDir else {
            print("[DeletionLogger] Deletion directory not set")
            return
        }

        // Filename format: {profileId}.{instanceId}.deletions
        let filename = "\(profileId).\(instanceId).deletions"
        let fileURL = deletionDir.appendingPathComponent(filename)

        // Create deletion entry
        let entry = DeletionLogEntry(
            itemType: itemType,
            itemId: itemId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )

        do {
            // Encode to JSON
            let encoder = JSONEncoder()
            let jsonData = try encoder.encode(entry)
            guard var jsonString = String(data: jsonData, encoding: .utf8) else {
                print("[DeletionLogger] Failed to convert JSON to string")
                return
            }

            // Append newline
            jsonString += "\n"

            if FileManager.default.fileExists(atPath: fileURL.path) {
                // Append to existing file
                let handle = try FileHandle(forWritingTo: fileURL)
                handle.seekToEndOfFile()
                if let data = jsonString.data(using: .utf8) {
                    handle.write(data)
                }
                handle.closeFile()
            } else {
                // Create new file
                try jsonString.write(to: fileURL, atomically: true, encoding: .utf8)
            }

            print("[DeletionLogger] Recorded deletion: \(itemType)|\(itemId) at \(timestamp)")
        } catch {
            print("[DeletionLogger] Failed to record deletion: \(error)")
        }
    }

    /// Get the path to this instance's deletion log
    func getLogPath() -> URL? {
        guard let deletionDir = deletionDir else { return nil }
        let filename = "\(profileId).\(instanceId).deletions"
        return deletionDir.appendingPathComponent(filename)
    }

    /// Read all deletion entries from the log file
    /// - Returns: Array of deletion log entries
    func readDeletions() -> [DeletionLogEntry] {
        guard let deletionDir = deletionDir else {
            print("[DeletionLogger] Deletion directory not set")
            return []
        }

        let filename = "\(profileId).\(instanceId).deletions"
        let fileURL = deletionDir.appendingPathComponent(filename)

        guard FileManager.default.fileExists(atPath: fileURL.path) else {
            print("[DeletionLogger] No deletion log file found")
            return []
        }

        do {
            let content = try String(contentsOf: fileURL, encoding: .utf8)
            let lines = content.split(separator: "\n")
            var entries: [DeletionLogEntry] = []

            let decoder = JSONDecoder()
            for line in lines {
                guard let data = line.data(using: .utf8) else { continue }
                do {
                    let entry = try decoder.decode(DeletionLogEntry.self, from: data)
                    entries.append(entry)
                } catch {
                    print("[DeletionLogger] Failed to decode deletion entry: \(error)")
                }
            }

            return entries
        } catch {
            print("[DeletionLogger] Failed to read deletions: \(error)")
            return []
        }
    }

    /// Read deletion entries from all instances in the SD
    /// - Returns: Array of deletion log entries from all instances
    func readAllDeletions() -> [DeletionLogEntry] {
        guard let deletionDir = deletionDir else {
            print("[DeletionLogger] Deletion directory not set")
            return []
        }

        do {
            let files = try FileManager.default.contentsOfDirectory(at: deletionDir, includingPropertiesForKeys: nil)
            var allEntries: [DeletionLogEntry] = []

            for fileURL in files {
                // Only process .deletions files
                guard fileURL.pathExtension == "deletions" else { continue }

                let content = try String(contentsOf: fileURL, encoding: .utf8)
                let lines = content.split(separator: "\n")

                let decoder = JSONDecoder()
                for line in lines {
                    guard let data = line.data(using: .utf8) else { continue }
                    do {
                        let entry = try decoder.decode(DeletionLogEntry.self, from: data)
                        allEntries.append(entry)
                    } catch {
                        print("[DeletionLogger] Failed to decode deletion entry from \(fileURL.lastPathComponent): \(error)")
                    }
                }
            }

            return allEntries
        } catch {
            print("[DeletionLogger] Failed to read all deletions: \(error)")
            return []
        }
    }
}

/**
 * Deletion Logger
 *
 * Tracks item deletions with vector clocks for cross-instance synchronization.
 * Each instance maintains its own log file to avoid multi-writer conflicts.
 *
 * Log format (pipe-delimited, matching desktop format):
 * itemtype|itemid|timestamp|vectorclock
 * - itemtype: 'note', 'task', 'folder', 'project'
 * - itemid: UUID of the deleted item (or '0' for singletons)
 * - timestamp: Unix timestamp (ms) when deletion occurred
 * - vectorclock: JSON-serialized vector clock for resurrection detection
 *
 * Example: note|abc123-def456|1234567890|{"desktop-1":42,"ios-1":17}
 *
 * Directory: {SD}/deleted/ (matches desktop)
 * Filename: {profileId}.{instanceId}.log
 *
 * Legacy formats (readable for backward compatibility):
 * - JSONL format in {SD}/deletion/{id}.deletions (old iOS format)
 */

import Foundation

/// Deletion log entry structure
struct DeletionLogEntry: Codable {
    let itemType: String
    let itemId: String
    let timestamp: Int64
    let vectorClock: [String: VectorClockEntry]

    /// Parse a pipe-delimited deletion log line
    /// Format: itemtype|itemid|timestamp|vectorclock
    ///
    /// The vector clock JSON uses the nested format matching the desktop bridge:
    /// {"instanceId": {"sequence": N, "offset": M, "file": "..."}}
    static func fromPipeDelimited(_ line: String) -> DeletionLogEntry? {
        let parts = line.split(separator: "|", omittingEmptySubsequences: false)
        guard parts.count == 4 else { return nil }

        let itemType = String(parts[0])
        let itemId = String(parts[1])
        guard let timestamp = Int64(parts[2]) else { return nil }

        // Parse vector clock JSON: nested {instanceId: {sequence, offset, file}}
        let vcJson = String(parts[3])
        guard let vcData = vcJson.data(using: .utf8),
              let raw = try? JSONSerialization.jsonObject(with: vcData) as? [String: [String: Any]] else {
            return nil
        }

        var vectorClock: [String: VectorClockEntry] = [:]
        for (instanceId, entry) in raw {
            guard let sequence = entry["sequence"] as? Int,
                  let offset = entry["offset"] as? Int,
                  let file = entry["file"] as? String else { continue }
            vectorClock[instanceId] = VectorClockEntry(sequence: sequence, offset: offset, file: file)
        }

        return DeletionLogEntry(
            itemType: itemType,
            itemId: itemId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )
    }

    /// Serialize to pipe-delimited format
    func toPipeDelimited() -> String? {
        // Encode vector clock as nested JSON: {instanceId: {sequence, offset, file}}
        var rawClock: [String: [String: Any]] = [:]
        for (instanceId, entry) in vectorClock {
            rawClock[instanceId] = [
                "sequence": entry.sequence,
                "offset": entry.offset,
                "file": entry.file,
            ]
        }

        guard let vcData = try? JSONSerialization.data(withJSONObject: rawClock),
              let vcJson = String(data: vcData, encoding: .utf8) else {
            return nil
        }
        return "\(itemType)|\(itemId)|\(timestamp)|\(vcJson)"
    }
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
        // IMPORTANT: Must match desktop path: <SD>/deleted/ (not deletion/)
        if let activeDir = StorageDirectoryManager.shared.activeDirectory,
           let sdURL = activeDir.url {
            self.deletionDir = sdURL.appendingPathComponent("deleted")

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
    func recordDeletion(itemType: String, itemId: String, timestamp: Int64, vectorClock: [String: VectorClockEntry]) {
        guard !profileId.isEmpty, !instanceId.isEmpty else {
            print("[DeletionLogger] Not configured, skipping deletion recording")
            return
        }

        guard let deletionDir = deletionDir else {
            print("[DeletionLogger] Deletion directory not set")
            return
        }

        // Filename format: {profileId}.{instanceId}.log (matches desktop)
        let filename = "\(profileId).\(instanceId).log"
        let fileURL = deletionDir.appendingPathComponent(filename)

        // Create deletion entry and serialize to pipe-delimited format
        let entry = DeletionLogEntry(
            itemType: itemType,
            itemId: itemId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )

        guard let line = entry.toPipeDelimited() else {
            print("[DeletionLogger] Failed to serialize deletion entry")
            return
        }

        do {
            let lineWithNewline = line + "\n"

            if FileManager.default.fileExists(atPath: fileURL.path) {
                // Append to existing file
                let handle = try FileHandle(forWritingTo: fileURL)
                handle.seekToEndOfFile()
                if let data = lineWithNewline.data(using: .utf8) {
                    handle.write(data)
                }
                handle.closeFile()
            } else {
                // Create new file
                try lineWithNewline.write(to: fileURL, atomically: true, encoding: .utf8)
            }

            print("[DeletionLogger] Recorded deletion: \(itemType)|\(itemId) at \(timestamp)")
        } catch {
            print("[DeletionLogger] Failed to record deletion: \(error)")
        }
    }

    /// Get the path to this instance's deletion log
    func getLogPath() -> URL? {
        guard let deletionDir = deletionDir else { return nil }
        let filename = "\(profileId).\(instanceId).log"
        return deletionDir.appendingPathComponent(filename)
    }

    /// Read all deletion entries from the log file
    /// - Returns: Array of deletion log entries
    func readDeletions() -> [DeletionLogEntry] {
        guard let deletionDir = deletionDir else {
            print("[DeletionLogger] Deletion directory not set")
            return []
        }

        // Try new format first: {profileId}.{instanceId}.log in deleted/
        let newFilename = "\(profileId).\(instanceId).log"
        let newFileURL = deletionDir.appendingPathComponent(newFilename)

        var entries: [DeletionLogEntry] = []

        // Read from new location/format
        if FileManager.default.fileExists(atPath: newFileURL.path) {
            entries.append(contentsOf: readEntriesFromFile(newFileURL))
        }

        // Also check legacy location: deletion/*.deletions
        if let activeDir = StorageDirectoryManager.shared.activeDirectory,
           let sdURL = activeDir.url {
            let legacyDir = sdURL.appendingPathComponent("deletion")
            let legacyFilename = "\(profileId).\(instanceId).deletions"
            let legacyFileURL = legacyDir.appendingPathComponent(legacyFilename)

            if FileManager.default.fileExists(atPath: legacyFileURL.path) {
                entries.append(contentsOf: readEntriesFromFile(legacyFileURL))
            }
        }

        if entries.isEmpty {
            print("[DeletionLogger] No deletion log file found")
        }

        return entries
    }

    /// Read entries from a file, auto-detecting format (pipe-delimited or JSONL)
    private func readEntriesFromFile(_ fileURL: URL) -> [DeletionLogEntry] {
        do {
            let content = try String(contentsOf: fileURL, encoding: .utf8)
            let lines = content.split(separator: "\n")
            var entries: [DeletionLogEntry] = []

            for line in lines {
                let lineStr = String(line)

                // Try pipe-delimited format first (new format)
                if let entry = DeletionLogEntry.fromPipeDelimited(lineStr) {
                    entries.append(entry)
                    continue
                }

                // Fall back to JSONL format (legacy iOS format)
                if let data = lineStr.data(using: .utf8),
                   let entry = try? JSONDecoder().decode(DeletionLogEntry.self, from: data) {
                    entries.append(entry)
                }
            }

            return entries
        } catch {
            print("[DeletionLogger] Failed to read deletions from \(fileURL.lastPathComponent): \(error)")
            return []
        }
    }

    /// Read deletion entries from all instances in the SD
    /// Checks both new location (deleted/*.log) and legacy location (deletion/*.deletions)
    /// - Returns: Array of deletion log entries from all instances
    func readAllDeletions() -> [DeletionLogEntry] {
        var allEntries: [DeletionLogEntry] = []

        // Read from new location: deleted/*.log
        if let deletionDir = deletionDir {
            allEntries.append(contentsOf: readAllEntriesFromDirectory(deletionDir, extension: "log"))
        }

        // Also check legacy location: deletion/*.deletions
        if let activeDir = StorageDirectoryManager.shared.activeDirectory,
           let sdURL = activeDir.url {
            let legacyDir = sdURL.appendingPathComponent("deletion")
            allEntries.append(contentsOf: readAllEntriesFromDirectory(legacyDir, extension: "deletions"))
        }

        return allEntries
    }

    /// Read all entries from a directory with the specified file extension
    private func readAllEntriesFromDirectory(_ directory: URL, extension ext: String) -> [DeletionLogEntry] {
        Self.readAllEntriesFromDirectory(directory, extension: ext)
    }

    /// Read all entries from a directory with the specified file extension (static version)
    private static func readAllEntriesFromDirectory(_ directory: URL, extension ext: String) -> [DeletionLogEntry] {
        do {
            let files = try FileManager.default.contentsOfDirectory(at: directory, includingPropertiesForKeys: nil)
            var entries: [DeletionLogEntry] = []

            for fileURL in files {
                guard fileURL.pathExtension == ext else { continue }
                entries.append(contentsOf: readEntriesFromFile(fileURL))
            }

            return entries
        } catch {
            // Directory might not exist, that's fine
            return []
        }
    }

    /// Read entries from a file, auto-detecting format (static version)
    private static func readEntriesFromFile(_ fileURL: URL) -> [DeletionLogEntry] {
        do {
            let content = try String(contentsOf: fileURL, encoding: .utf8)
            let lines = content.split(separator: "\n")
            var entries: [DeletionLogEntry] = []

            for line in lines {
                let lineStr = String(line)

                // Try pipe-delimited format first (new format)
                if let entry = DeletionLogEntry.fromPipeDelimited(lineStr) {
                    entries.append(entry)
                    continue
                }

                // Fall back to JSONL format (legacy iOS format)
                if let data = lineStr.data(using: .utf8),
                   let entry = try? JSONDecoder().decode(DeletionLogEntry.self, from: data) {
                    entries.append(entry)
                }
            }

            return entries
        } catch {
            print("[DeletionLogger] Failed to read deletions from \(fileURL.lastPathComponent): \(error)")
            return []
        }
    }

    // MARK: - Static Methods (SD URL parameter)

    /// Read deletion entries from all instances in the specified SD directory
    /// Does not require the shared instance to be configured.
    /// Checks both new location (deleted/*.log) and legacy location (deletion/*.deletions)
    /// - Parameter sdURL: The storage directory URL
    /// - Returns: Array of deletion log entries from all instances
    static func readAllDeletions(sdURL: URL) -> [DeletionLogEntry] {
        var allEntries: [DeletionLogEntry] = []

        // Read from new location: deleted/*.log
        let deletedDir = sdURL.appendingPathComponent("deleted")
        allEntries.append(contentsOf: readAllEntriesFromDirectory(deletedDir, extension: "log"))

        // Also check legacy location: deletion/*.deletions
        let legacyDir = sdURL.appendingPathComponent("deletion")
        allEntries.append(contentsOf: readAllEntriesFromDirectory(legacyDir, extension: "deletions"))

        return allEntries
    }

    // MARK: - Testing Support

    /// Reset all state for testing purposes
    func resetForTesting() {
        profileId = ""
        instanceId = ""
        deletionDir = nil
    }

    /// Configure for testing with explicit directory
    /// - Parameters:
    ///   - profileId: The profile ID
    ///   - instanceId: The instance ID
    ///   - storageDir: The storage directory URL (uses deleted/ subdirectory)
    func configureForTesting(profileId: String, instanceId: String, storageDir: URL) {
        self.profileId = profileId
        self.instanceId = instanceId
        self.deletionDir = storageDir.appendingPathComponent("deleted")

        // Ensure directory exists
        try? FileManager.default.createDirectory(at: deletionDir!, withIntermediateDirectories: true)

        print("[DeletionLogger] Configured for testing with profileId=\(profileId), instanceId=\(instanceId), dir=\(deletionDir!.path)")
    }
}

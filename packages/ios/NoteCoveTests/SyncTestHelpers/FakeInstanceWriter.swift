import Foundation
@testable import NoteCove

/// Writes activity log entries and CRDT log files to an SD as if from a different instance.
///
/// This is "Option A" for multi-instance testing: simple file manipulation,
/// no JSContext needed. Tests the consumption/discovery side by injecting
/// files that look like they came from another device.
///
/// Usage:
///   let writer = FakeInstanceWriter(
///       sdDir: testSD.tempDir,
///       profileId: "remote-profile",
///       instanceId: "remote-instance"
///   )
///   try writer.writeActivityEntry(itemType: .note, itemId: noteId, sequence: 1)
///   try writer.writeFakeCRDTLog(noteId: noteId, data: someYjsUpdate)
struct FakeInstanceWriter {
    let sdDir: URL
    let profileId: String
    let instanceId: String
    let timestamp: Int

    /// The activity log file URL for this fake instance
    var activityLogURL: URL {
        sdDir.appendingPathComponent("activity")
            .appendingPathComponent("\(profileId).\(instanceId).\(timestamp).log")
    }

    init(
        sdDir: URL,
        profileId: String = "remote-profile",
        instanceId: String = "remote-instance",
        timestamp: Int? = nil
    ) {
        self.sdDir = sdDir
        self.profileId = profileId
        self.instanceId = instanceId
        self.timestamp = timestamp ?? Int(Date().timeIntervalSince1970 * 1000)
    }

    // MARK: - Activity Log

    /// Write an activity log entry in the standard pipe-delimited format.
    /// Format: `{itemType}|{itemId}|{sequence}\n`
    func writeActivityEntry(
        itemType: ActivityItemType,
        itemId: String,
        sequence: Int
    ) throws {
        let line = "\(itemType.rawValue)|\(itemId)|\(sequence)\n"
        try appendToActivityLog(line)
    }

    /// Write multiple activity entries at once.
    func writeActivityEntries(_ entries: [(itemType: ActivityItemType, itemId: String, sequence: Int)]) throws {
        var content = ""
        for entry in entries {
            content += "\(entry.itemType.rawValue)|\(entry.itemId)|\(entry.sequence)\n"
        }
        try appendToActivityLog(content)
    }

    // MARK: - CRDT Log Files

    /// Write a fake CRDT log file for a note.
    /// Creates the proper sharded directory structure: `notes/{id[0]}/{id[1]}/{id}/logs/`
    func writeFakeNoteCRDTLog(
        noteId: String,
        data: Data,
        logTimestamp: Int? = nil
    ) throws {
        let logsDir = shardedPath(type: "notes", id: noteId).appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        let ts = logTimestamp ?? timestamp
        let filename = "\(profileId).\(instanceId).\(ts).crdtlog"
        try data.write(to: logsDir.appendingPathComponent(filename))
    }

    /// Write a fake CRDT log file for a task.
    func writeFakeTaskCRDTLog(
        taskId: String,
        data: Data,
        logTimestamp: Int? = nil
    ) throws {
        let logsDir = shardedPath(type: "tasks", id: taskId).appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        let ts = logTimestamp ?? timestamp
        let filename = "\(profileId).\(instanceId).\(ts).crdtlog"
        try data.write(to: logsDir.appendingPathComponent(filename))
    }

    /// Write fake CRDT log data for a singleton type (folders, projects, virtual-folders).
    func writeFakeSingletonCRDTLog(
        type: String,
        data: Data,
        logTimestamp: Int? = nil
    ) throws {
        let logsDir = sdDir.appendingPathComponent(type).appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        let ts = logTimestamp ?? timestamp
        let filename = "\(profileId).\(instanceId).\(ts).crdtlog"
        try data.write(to: logsDir.appendingPathComponent(filename))
    }

    // MARK: - Deletion Log

    /// Write a deletion log entry.
    /// Format: `{type}|{id}|{timestamp}|{vectorClockJSON}\n`
    func writeDeletionEntry(
        itemType: String,
        itemId: String,
        deletionTimestamp: Int64,
        vectorClock: [String: [String: Any]]
    ) throws {
        let deletedDir = sdDir.appendingPathComponent("deleted")
        try FileManager.default.createDirectory(at: deletedDir, withIntermediateDirectories: true)

        let vcData = try JSONSerialization.data(withJSONObject: vectorClock)
        let vcJson = String(data: vcData, encoding: .utf8) ?? "{}"

        let line = "\(itemType)|\(itemId)|\(deletionTimestamp)|\(vcJson)\n"
        let logFile = deletedDir.appendingPathComponent("\(profileId).\(instanceId).\(timestamp).log")

        if FileManager.default.fileExists(atPath: logFile.path) {
            let handle = try FileHandle(forWritingTo: logFile)
            handle.seekToEndOfFile()
            handle.write(line.data(using: .utf8)!)
            handle.closeFile()
        } else {
            try line.write(to: logFile, atomically: true, encoding: .utf8)
        }
    }

    // MARK: - Media Files

    /// Write a fake media attachment with metadata.
    func writeFakeMediaAttachment(
        noteId: String,
        attachmentId: String,
        data: Data,
        metadata: [String: Any]
    ) throws {
        let mediaDir = shardedPath(type: "notes", id: noteId).appendingPathComponent("media")
        try FileManager.default.createDirectory(at: mediaDir, withIntermediateDirectories: true)

        // Write the media file
        try data.write(to: mediaDir.appendingPathComponent(attachmentId))

        // Write the .meta.json file
        let metaData = try JSONSerialization.data(withJSONObject: metadata, options: .prettyPrinted)
        try metaData.write(to: mediaDir.appendingPathComponent("\(attachmentId).meta.json"))
    }

    // MARK: - Helpers

    /// Compute the two-level single-character sharded path for a given type and ID.
    /// E.g., notes/{id[0].lowercased()}/{id[1].lowercased()}/{id}/
    private func shardedPath(type: String, id: String) -> URL {
        let chars = Array(id)
        guard chars.count >= 2 else {
            // Fallback: no sharding for very short IDs (shouldn't happen in practice)
            return sdDir.appendingPathComponent(type).appendingPathComponent(id)
        }
        let shard1 = String(chars[0]).lowercased()
        let shard2 = String(chars[1]).lowercased()
        return sdDir
            .appendingPathComponent(type)
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(id)
    }

    /// Append content to this instance's activity log file.
    private func appendToActivityLog(_ content: String) throws {
        let logFile = activityLogURL
        let activityDir = logFile.deletingLastPathComponent()
        try FileManager.default.createDirectory(at: activityDir, withIntermediateDirectories: true)

        if FileManager.default.fileExists(atPath: logFile.path) {
            let handle = try FileHandle(forWritingTo: logFile)
            handle.seekToEndOfFile()
            handle.write(content.data(using: .utf8)!)
            handle.closeFile()
        } else {
            try content.write(to: logFile, atomically: true, encoding: .utf8)
        }
    }
}

/**
 * Activity Sync
 *
 * Reads other instances' activity logs to detect which notes have changed.
 * This is the iOS equivalent of the desktop's activity-sync.ts.
 *
 * Log format: noteId|profileId|sequenceNumber
 * Filename format: {profileId}.{instanceId}.log
 */

import Foundation

/// Parsed activity filename components
struct ParsedActivityFilename {
    let filename: String
    let profileId: String?
    let instanceId: String
}

/// Reads activity logs from other instances to detect changed notes
class ActivitySync {
    private var lastSeenLineCount: [String: Int] = [:] // instanceId -> line count
    private let ownInstanceId: String
    private let ownProfileId: String
    private let activityDir: URL

    init(activityDir: URL, ownInstanceId: String, ownProfileId: String) {
        self.activityDir = activityDir
        self.ownInstanceId = ownInstanceId
        self.ownProfileId = ownProfileId
        print("[ActivitySync] Initialized with activityDir=\(activityDir.path), ownInstanceId=\(ownInstanceId), ownProfileId=\(ownProfileId)")
    }

    /// Parse activity log filename to extract profile and instance IDs.
    /// Supports three formats:
    /// - New: {profileId}.{instanceId}.log
    /// - Old: {profileId}_{instanceId}.log
    /// - Oldest: {instanceId}.log
    func parseActivityFilename(_ filename: String) -> ParsedActivityFilename? {
        guard filename.hasSuffix(".log") else { return nil }
        let baseName = String(filename.dropLast(4))

        // Helper to check valid ID length
        // Valid IDs are:
        // - 22 chars (compact UUID)
        // - 36 chars (full UUID)
        // - starts with "ios-" (iOS instance ID format)
        func isValidIdLength(_ s: String) -> Bool {
            return s.count == 22 || s.count == 36 || s.hasPrefix("ios-")
        }

        // Try new format: {profileId}.{instanceId}.log
        if let dotIndex = baseName.lastIndex(of: ".") {
            let firstPart = String(baseName[..<dotIndex])
            let secondPart = String(baseName[baseName.index(after: dotIndex)...])
            if isValidIdLength(firstPart) && isValidIdLength(secondPart) {
                return ParsedActivityFilename(
                    filename: filename,
                    profileId: firstPart,
                    instanceId: secondPart
                )
            }
        }

        // Try old format: {profileId}_{instanceId}.log
        if let underscoreIndex = baseName.lastIndex(of: "_") {
            let firstPart = String(baseName[..<underscoreIndex])
            let secondPart = String(baseName[baseName.index(after: underscoreIndex)...])
            if isValidIdLength(firstPart) && isValidIdLength(secondPart) {
                return ParsedActivityFilename(
                    filename: filename,
                    profileId: firstPart,
                    instanceId: secondPart
                )
            }
        }

        // Oldest format: {instanceId}.log
        return ParsedActivityFilename(
            filename: filename,
            profileId: nil,
            instanceId: baseName
        )
    }

    /// Sync from other instances' activity logs.
    /// Returns set of affected note IDs.
    func syncFromOtherInstances() -> Set<String> {
        var affectedNotes = Set<String>()

        let fileManager = FileManager.default
        guard let files = try? fileManager.contentsOfDirectory(atPath: activityDir.path) else {
            // Directory might not exist yet - that's okay
            return affectedNotes
        }

        for file in files {
            guard let parsed = parseActivityFilename(file) else { continue }

            // Skip our own log file - match by profileId (different instances of same user)
            // The profileId identifies the user, instanceId identifies the device
            if parsed.profileId == ownProfileId {
                continue
            }

            // Also skip if instanceId matches (shouldn't happen but be safe)
            if parsed.instanceId == ownInstanceId {
                continue
            }

            let otherInstanceId = parsed.instanceId
            let filePath = activityDir.appendingPathComponent(file)

            guard let content = try? String(contentsOf: filePath, encoding: .utf8) else {
                print("[ActivitySync] Failed to read \(file)")
                continue
            }

            // Split by newlines, handle incomplete last line
            var allLines = content.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
            let hasTrailingNewline = content.hasSuffix("\n")

            // If no trailing newline, the last line is incomplete (still being written)
            if !hasTrailingNewline && !allLines.isEmpty {
                allLines.removeLast()
            }
            let lines = allLines.filter { !$0.isEmpty }

            guard !lines.isEmpty else { continue }

            let lastSeenCount = lastSeenLineCount[otherInstanceId] ?? 0

            // Gap detection: file was compacted/truncated
            if lines.count < lastSeenCount && lastSeenCount > 0 {
                print("[ActivitySync] File compaction detected for \(otherInstanceId), resetting watermark")
                lastSeenLineCount[otherInstanceId] = lines.count
                continue
            }

            // Only log if there are new lines
            if lines.count > lastSeenCount {
                print("[ActivitySync] Reading \(file): \(lines.count) lines, lastSeenCount=\(lastSeenCount), newLines=\(lines.count - lastSeenCount)")
            }

            // Process only new lines
            let startIndex = min(lastSeenCount, lines.count)
            let newLines = Array(lines.suffix(from: startIndex))

            for line in newLines {
                let parts = line.split(separator: "|").map(String.init)
                // Line format: noteId|profileId|sequenceNumber
                guard parts.count >= 1, let noteId = parts.first, !noteId.isEmpty else {
                    continue
                }
                affectedNotes.insert(noteId)
            }

            // Update watermark
            if lines.count > lastSeenCount {
                lastSeenLineCount[otherInstanceId] = lines.count
            }
        }

        return affectedNotes
    }

    /// Reset watermark tracking (for testing or when switching SDs)
    func resetWatermarks() {
        lastSeenLineCount.removeAll()
        print("[ActivitySync] Watermarks reset")
    }

    /// Get the current watermark for a specific instance (for debugging)
    func getWatermark(for instanceId: String) -> Int {
        return lastSeenLineCount[instanceId] ?? 0
    }
}

/**
 * Activity Logger
 *
 * Tracks item editing activity for cross-instance synchronization.
 * Each instance maintains its own log file to avoid multi-writer conflicts.
 *
 * New format: itemType|itemId|sequenceNumber
 * - itemType: note, task, folder, project, media-note, media-task
 * - itemId: UUID of the item (or "0" for singleton items like folder/project)
 * - sequenceNumber: Monotonically increasing per-item sequence
 *
 * Legacy format (ignored): noteId|profileId|sequenceNumber
 */

import Foundation

/// Item types that can be logged
enum ActivityItemType: String {
    case note = "note"
    case task = "task"
    case folder = "folder"
    case project = "project"
    case mediaNote = "media-note"
    case mediaTask = "media-task"
    case virtualFolder = "virtual-folder"
}

@MainActor
class ActivityLogger {
    static let shared = ActivityLogger()

    private var profileId: String = ""
    private var instanceId: String = ""
    private var activityDir: URL?
    /// Timestamp for the current activity log file (nil if using legacy non-timestamped format)
    private var logTimestamp: Int?
    /// Cached log file URL
    private var logFileURL: URL?
    /// Torn log we rotated away from; its complete lines seed sequence numbers on the next load
    private var tornSeedURL: URL?

    /// Tracks the last sequence number used for each item
    /// Key: "itemType:itemId", Value: last sequence number
    private var sequenceNumbers: [String: Int] = [:]

    /// Number of lines currently in the activity log file
    private(set) var lineCount: Int = 0

    /// Whether compaction is currently in progress (prevents concurrent compaction)
    private var isCompacting: Bool = false

    /// Compaction threshold: compact when line count reaches this value
    static let compactionThreshold = 100_000

    /// For testing: override the compaction function (nil = use bridge).
    /// When set, compact() uses this closure instead of calling through CRDTManager.
    var compactFunctionOverride: ((String) -> (compacted: String, lineCount: Int)?)?

    private init() {}

    /// Configure the activity logger with profile and instance IDs
    /// - Parameters:
    ///   - profileId: The profile ID (SD ID)
    ///   - instanceId: The instance ID for this device
    ///
    /// Filename format: {profileId}.{instanceId}.{timestamp}.log
    /// For backward compatibility, also checks for non-timestamped format:
    /// {profileId}.{instanceId}.log
    func configure(profileId: String, instanceId: String) {
        self.profileId = profileId
        self.instanceId = instanceId

        // Get the activity directory from the active SD
        // IMPORTANT: Must match desktop path: <SD>/activity/ (not .notecove/activity/)
        if let activeDir = StorageDirectoryManager.shared.activeDirectory,
           let sdURL = activeDir.url {
            self.activityDir = sdURL.appendingPathComponent("activity")

            // Ensure directory exists
            try? FileManager.default.createDirectory(at: activityDir!, withIntermediateDirectories: true)

            // Find or create the log file
            findOrCreateLogFile()

            // Load existing sequence numbers from our activity log
            loadSequenceNumbers()
        }

        print("[ActivityLogger] Configured with profileId=\(profileId), instanceId=\(instanceId), timestamp=\(logTimestamp ?? 0), loaded \(sequenceNumbers.count) sequence numbers")
    }

    /// Configure the activity logger for testing with explicit paths
    func configureForTesting(profileId: String, instanceId: String, activityDir: URL) {
        self.profileId = profileId
        self.instanceId = instanceId
        self.activityDir = activityDir
        try? FileManager.default.createDirectory(at: activityDir, withIntermediateDirectories: true)
        findOrCreateLogFile()
        loadSequenceNumbers()
    }

    /// Find existing activity log file or create new one with timestamp
    private func findOrCreateLogFile() {
        guard let activityDir = activityDir else { return }

        let prefix = "\(profileId).\(instanceId)."

        do {
            let files = try FileManager.default.contentsOfDirectory(atPath: activityDir.path)

            // Find all activity log files for this profile/instance
            var matchingFiles: [(filename: String, timestamp: Int)] = []

            for file in files {
                guard file.hasSuffix(".log") else { continue }

                // Check for timestamped format: {profileId}.{instanceId}.{timestamp}.log
                if file.hasPrefix(prefix) {
                    let remainder = String(file.dropFirst(prefix.count).dropLast(4)) // Remove prefix and .log
                    if remainder.count == 13, let ts = Int(remainder) {
                        matchingFiles.append((file, ts))
                    }
                }

                // Check for non-timestamped format for backward compatibility
                let nonTimestamped = "\(profileId).\(instanceId).log"
                if file == nonTimestamped {
                    // Non-timestamped file exists - continue using it
                    self.logFileURL = activityDir.appendingPathComponent(file)
                    self.logTimestamp = nil
                    rotateIfTorn()
                    return
                }
            }

            if !matchingFiles.isEmpty {
                // Use the most recent timestamped file
                matchingFiles.sort { $0.timestamp > $1.timestamp }
                let mostRecent = matchingFiles[0]
                self.logFileURL = activityDir.appendingPathComponent(mostRecent.filename)
                self.logTimestamp = mostRecent.timestamp
                rotateIfTorn()
            } else {
                // Create new file with current timestamp
                let timestamp = Int(Date().timeIntervalSince1970 * 1000)
                self.logTimestamp = timestamp
                let filename = "\(profileId).\(instanceId).\(timestamp).log"
                self.logFileURL = activityDir.appendingPathComponent(filename)
            }
        } catch {
            // Directory might be empty or not exist, create new file with timestamp
            let timestamp = Int(Date().timeIntervalSince1970 * 1000)
            self.logTimestamp = timestamp
            let filename = "\(profileId).\(instanceId).\(timestamp).log"
            self.logFileURL = activityDir.appendingPathComponent(filename)
        }
    }

    /// If the current log's last line has no trailing newline (a crash mid-append), appending
    /// would join the next entry onto the partial line and readers would lose both. Start a new
    /// timestamped file instead and leave the torn one untouched. Its complete lines still seed
    /// the sequence numbers (see `tornSeedURL`).
    private func rotateIfTorn() {
        guard let fileURL = logFileURL,
              let data = try? Data(contentsOf: fileURL),
              let last = data.last, last != 0x0A,
              let activityDir = activityDir else { return }

        let now = Int(Date().timeIntervalSince1970 * 1000)
        let newTimestamp = max(now, (logTimestamp ?? 0) + 1)
        tornSeedURL = fileURL
        logTimestamp = newTimestamp
        logFileURL = activityDir.appendingPathComponent("\(profileId).\(instanceId).\(newTimestamp).log")
    }

    /// Record the highest sequence per item from activity log lines.
    /// Ignores legacy format lines (old format: noteId|profileId|sequenceNumber)
    private func ingestSequenceNumbers(from lines: [Substring]) {
        for line in lines {
            // New format: itemType|itemId|sequenceNumber
            let parts = line.split(separator: "|")
            guard parts.count >= 3,
                  let seq = Int(parts[2]) else { continue }

            let firstPart = String(parts[0])
            let itemId = String(parts[1])

            // Check if this is new format (first part is a valid item type)
            guard ActivityItemType(rawValue: firstPart) != nil else {
                // Legacy format - skip
                continue
            }

            let key = "\(firstPart):\(itemId)"

            // Track the highest sequence for each item
            if seq > (sequenceNumbers[key] ?? 0) {
                sequenceNumbers[key] = seq
            }
        }
    }

    /// Load sequence numbers from the existing activity log file
    /// This ensures sequences continue from where they left off after app restart
    /// Also initializes lineCount for auto-compaction threshold tracking
    private func loadSequenceNumbers() {
        // Complete lines of a torn predecessor still count; its partial last line does not.
        if let seedURL = tornSeedURL,
           let content = try? String(contentsOf: seedURL, encoding: .utf8),
           let lastNewline = content.lastIndex(of: "\n") {
            ingestSequenceNumbers(from: content[...lastNewline].split(separator: "\n"))
        }
        tornSeedURL = nil

        guard let fileURL = logFileURL else { return }

        guard FileManager.default.fileExists(atPath: fileURL.path) else {
            print("[ActivityLogger] No existing activity log to load")
            lineCount = 0
            return
        }

        do {
            let content = try String(contentsOf: fileURL, encoding: .utf8)
            let lines = content.split(separator: "\n")

            // Initialize lineCount from existing file
            lineCount = lines.count

            ingestSequenceNumbers(from: lines)

            print("[ActivityLogger] Loaded \(sequenceNumbers.count) sequence numbers, lineCount=\(lineCount) from activity log")
        } catch {
            print("[ActivityLogger] Failed to load activity log: \(error)")
            lineCount = 0
        }
    }

    /// Get the next sequence number for an item
    /// - Parameters:
    ///   - itemType: The type of item
    ///   - itemId: The item ID
    /// - Returns: The next sequence number to use
    func getNextSequenceNumber(itemType: ActivityItemType, itemId: String) -> Int {
        let key = "\(itemType.rawValue):\(itemId)"
        let current = sequenceNumbers[key] ?? 0
        let next = current + 1
        sequenceNumbers[key] = next
        return next
    }

    /// Record item activity to the log file
    /// - Parameters:
    ///   - itemType: The type of item that was modified
    ///   - itemId: The item ID that was modified
    ///   - sequenceNumber: The sequence number of this update
    ///
    /// Auto-compaction: When lineCount reaches compactionThreshold (100,000),
    /// compaction is triggered via the JS bridge.
    func recordActivity(itemType: ActivityItemType, itemId: String, sequenceNumber: Int) {
        guard !profileId.isEmpty, !instanceId.isEmpty else {
            print("[ActivityLogger] Not configured, skipping activity recording")
            return
        }

        guard let fileURL = logFileURL else {
            print("[ActivityLogger] Log file URL not set")
            return
        }

        // Line format: itemType|itemId|sequenceNumber
        let line = "\(itemType.rawValue)|\(itemId)|\(sequenceNumber)\n"

        do {
            if FileManager.default.fileExists(atPath: fileURL.path) {
                // Append to existing file
                let handle = try FileHandle(forWritingTo: fileURL)
                handle.seekToEndOfFile()
                if let data = line.data(using: .utf8) {
                    handle.write(data)
                }
                handle.closeFile()
            } else {
                // Create new file
                try line.write(to: fileURL, atomically: true, encoding: .utf8)
            }

            lineCount += 1
            print("[ActivityLogger] Recorded activity: \(itemType.rawValue)|\(itemId)|\(sequenceNumber) (lineCount=\(lineCount))")

            // Auto-compact when threshold reached
            if lineCount >= ActivityLogger.compactionThreshold && !isCompacting {
                compact()
            }
        } catch {
            print("[ActivityLogger] Failed to record activity: \(error)")
        }
    }

    /// Record media activity with attachment ID per ADR supplemental.md
    ///
    /// Format: media-note|{noteId}|{attachmentId} or media-task|{taskId}|{attachmentId}
    /// The third field is the attachment ID (string), not a sequence number.
    ///
    /// - Parameters:
    ///   - itemType: Must be .mediaNote or .mediaTask
    ///   - itemId: The note or task ID that owns the attachment
    ///   - attachmentId: The attachment ID (base32 string)
    func recordMediaActivity(itemType: ActivityItemType, itemId: String, attachmentId: String) {
        guard !profileId.isEmpty, !instanceId.isEmpty else {
            print("[ActivityLogger] Not configured, skipping media activity recording")
            return
        }

        guard let fileURL = logFileURL else {
            print("[ActivityLogger] Log file URL not set")
            return
        }

        // Line format: itemType|itemId|attachmentId
        let line = "\(itemType.rawValue)|\(itemId)|\(attachmentId)\n"

        do {
            if FileManager.default.fileExists(atPath: fileURL.path) {
                let handle = try FileHandle(forWritingTo: fileURL)
                handle.seekToEndOfFile()
                if let data = line.data(using: .utf8) {
                    handle.write(data)
                }
                handle.closeFile()
            } else {
                try line.write(to: fileURL, atomically: true, encoding: .utf8)
            }

            lineCount += 1
            print("[ActivityLogger] Recorded media activity: \(itemType.rawValue)|\(itemId)|\(attachmentId) (lineCount=\(lineCount))")

            if lineCount >= ActivityLogger.compactionThreshold && !isCompacting {
                compact()
            }
        } catch {
            print("[ActivityLogger] Failed to record media activity: \(error)")
        }
    }

    /// Record note activity (convenience method)
    /// - Parameters:
    ///   - noteId: The note ID that was modified
    ///   - sequenceNumber: The sequence number of this update
    func recordNoteActivity(noteId: String, sequenceNumber: Int) {
        recordActivity(itemType: .note, itemId: noteId, sequenceNumber: sequenceNumber)
    }

    /// Get the next sequence number for a note (convenience method)
    /// - Parameter noteId: The note ID
    /// - Returns: The next sequence number to use
    func getNextSequenceNumber(for noteId: String) -> Int {
        return getNextSequenceNumber(itemType: .note, itemId: noteId)
    }

    /// Record task activity (convenience method)
    /// - Parameters:
    ///   - taskId: The task ID that was modified
    ///   - sequenceNumber: The sequence number of this update
    func recordTaskActivity(taskId: String, sequenceNumber: Int) {
        recordActivity(itemType: .task, itemId: taskId, sequenceNumber: sequenceNumber)
    }

    /// Get the next sequence number for a task (convenience method)
    /// - Parameter taskId: The task ID
    /// - Returns: The next sequence number to use
    func getNextSequenceNumber(forTask taskId: String) -> Int {
        return getNextSequenceNumber(itemType: .task, itemId: taskId)
    }

    /// Record folder activity (convenience method)
    /// Folders are a singleton CRDT — itemId is always "0"
    /// - Parameter sequenceNumber: The sequence number of this update
    func recordFolderActivity(sequenceNumber: Int) {
        recordActivity(itemType: .folder, itemId: "0", sequenceNumber: sequenceNumber)
    }

    /// Get the next sequence number for a folder (convenience method)
    /// Folders are a singleton CRDT — itemId is always "0"
    /// - Returns: The next sequence number to use
    func getNextFolderSequenceNumber() -> Int {
        return getNextSequenceNumber(itemType: .folder, itemId: "0")
    }

    /// Get the path to this instance's activity log
    func getLogPath() -> URL? {
        return logFileURL
    }

    // MARK: - Compaction

    /// Compact the activity log using the shared JS bridge algorithm.
    ///
    /// This calls the bridge's `compactActivityLog(content, maxEntries)` function
    /// (or `compactFunctionOverride` in tests) which deduplicates entries by
    /// (itemType, itemId), preserves chronological order, and trims to maxEntries
    /// (default 10,000).
    ///
    /// Per ADR, compaction writes to a NEW file (new timestamp) then deletes the old
    /// file. This ensures file-system watchers on other devices detect the change.
    func compact() {
        guard let fileURL = logFileURL, let activityDir = activityDir else {
            print("[ActivityLogger] Cannot compact: no log file URL")
            return
        }

        guard !isCompacting else {
            print("[ActivityLogger] Compaction already in progress, skipping")
            return
        }

        isCompacting = true
        defer { isCompacting = false }

        do {
            let content = try String(contentsOf: fileURL, encoding: .utf8)

            // Resolve the compaction function: injected override (for tests) or bridge
            let compactResult: (compacted: String, lineCount: Int)?
            if let override = compactFunctionOverride {
                compactResult = override(content)
            } else {
                guard let bridge = CRDTManager.shared.getBridge() else {
                    print("[ActivityLogger] Cannot compact: bridge not available")
                    return
                }
                guard let result = bridge.invokeMethod("compactActivityLog", withArguments: [content]),
                      !result.isNull, !result.isUndefined,
                      let dict = result.toDictionary() as? [String: Any],
                      let compacted = dict["compacted"] as? String,
                      let newLineCount = dict["lineCount"] as? Int else {
                    print("[ActivityLogger] Compaction not needed or bridge returned null")
                    return
                }
                compactResult = (compacted: compacted, lineCount: newLineCount)
            }

            guard let (compacted, newLineCount) = compactResult else {
                print("[ActivityLogger] Compaction not needed")
                return
            }

            // Write to a NEW file (new timestamp), then delete the old file.
            // This ensures other instances' file-system watchers see a distinct new file
            // rather than the same file shrinking (which can confuse some watchers).
            // The new timestamp must be strictly greater than the old one to guarantee
            // a distinct filename even when compaction runs in the same millisecond.
            let rawTimestamp = Int(Date().timeIntervalSince1970 * 1000)
            let newTimestamp = (logTimestamp != nil && rawTimestamp <= logTimestamp!) ? logTimestamp! + 1 : rawTimestamp
            let newFilename = "\(profileId).\(instanceId).\(newTimestamp).log"
            let newFileURL = activityDir.appendingPathComponent(newFilename)

            try compacted.write(to: newFileURL, atomically: true, encoding: .utf8)
            try FileManager.default.removeItem(at: fileURL)

            logFileURL = newFileURL
            logTimestamp = newTimestamp
            lineCount = newLineCount

            print("[ActivityLogger] Compacted activity log: lineCount=\(lineCount), newFile=\(newFilename)")
        } catch {
            print("[ActivityLogger] Failed to compact: \(error)")
        }
    }

    // MARK: - Testing Support

    /// Reset all state for testing purposes
    /// This clears sequence numbers and reconfigures with the same profile/instance
    func resetForTesting() {
        sequenceNumbers = [:]
        logFileURL = nil
        logTimestamp = nil
        tornSeedURL = nil
        activityDir = nil
        profileId = ""
        instanceId = ""
        lineCount = 0
        isCompacting = false
        compactFunctionOverride = nil
    }

    /// Set line count directly for testing (avoids writing N lines to disk to simulate a large log)
    func setLineCountForTesting(_ count: Int) {
        lineCount = count
    }
}

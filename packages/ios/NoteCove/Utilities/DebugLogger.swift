import Foundation
import os.log

/**
 * Debug logging utility with log levels
 *
 * Usage:
 *   DebugLogger.log("Simple message")
 *   DebugLogger.debug("Debug details", category: .database)
 *   DebugLogger.info("Info message", category: .sync)
 *   DebugLogger.warning("Warning message", category: .crdt)
 *   DebugLogger.error("Error occurred", category: .storage)
 */
enum DebugLogger {
    /// Log categories for organizing debug output
    enum Category: String {
        case general = "General"
        case database = "Database"
        case crdt = "CRDT"
        case storage = "Storage"
        case sync = "Sync"
        case ui = "UI"
        case bridge = "Bridge"
        case network = "Network"

        var osLog: OSLog {
            OSLog(subsystem: "com.notecove.NoteCove", category: rawValue)
        }
    }

    /// Log a simple message (info level, general category)
    static func log(_ message: String) {
        info(message, category: .general)
    }

    /// Log debug-level message (only shown in debug builds)
    static func debug(_ message: String, category: Category = .general) {
        #if DEBUG
        os_log(.debug, log: category.osLog, "%{public}@", message)
        #endif
    }

    /// Log info-level message
    static func info(_ message: String, category: Category = .general) {
        os_log(.info, log: category.osLog, "%{public}@", message)
    }

    /// Log warning-level message
    static func warning(_ message: String, category: Category = .general) {
        os_log(.error, log: category.osLog, "⚠️ %{public}@", message)
    }

    /// Log error-level message
    static func error(_ message: String, category: Category = .general) {
        os_log(.fault, log: category.osLog, "❌ %{public}@", message)
    }

    /// Log with custom log level
    static func log(
        _ message: String,
        level: OSLogType,
        category: Category = .general
    ) {
        os_log(level, log: category.osLog, "%{public}@", message)
    }
}

// MARK: - Debug Helpers

extension DebugLogger {
    /// Log folder path building steps for debugging
    static func logFolderPathSteps(
        folderId: String,
        folders: [FolderInfo]
    ) {
        debug("Building folder path for: \(folderId)", category: .storage)

        guard let startFolder = folders.first(where: { $0.id == folderId }) else {
            debug("  ❌ Folder not found: \(folderId)", category: .storage)
            return
        }

        var path: [String] = [startFolder.name]
        var currentFolder = startFolder

        while let parentId = currentFolder.parentId {
            guard let parent = folders.first(where: { $0.id == parentId }) else {
                debug("  ⚠️ Parent folder not found: \(parentId)", category: .storage)
                break
            }

            path.insert(parent.name, at: 0)
            debug("  ↑ \(parent.name) (id: \(parent.id))", category: .storage)
            currentFolder = parent
        }

        let fullPath = path.joined(separator: " / ")
        debug("  ✓ Final path: \(fullPath)", category: .storage)
    }

    /// Log note state for debugging
    static func logNoteState(
        noteId: String,
        title: String?,
        folderId: String?,
        deleted: Bool,
        pinned: Bool,
        createdAt: Date,
        modifiedAt: Date
    ) {
        debug("Note State: \(noteId)", category: .database)
        debug("  Title: \(title ?? "nil")", category: .database)
        debug("  Folder: \(folderId ?? "root")", category: .database)
        debug("  Deleted: \(deleted ? "✓" : "✗")", category: .database)
        debug("  Pinned: \(pinned ? "✓" : "✗")", category: .database)
        debug("  Created: \(formatDate(createdAt))", category: .database)
        debug("  Modified: \(formatDate(modifiedAt))", category: .database)
    }

    /// Log tag extraction for debugging
    static func logTagExtraction(
        text: String,
        tags: [String]
    ) {
        debug("Tag Extraction", category: .general)
        debug("  Input length: \(text.count) chars", category: .general)
        debug("  Tags found: \(tags.count)", category: .general)
        for (index, tag) in tags.enumerated() {
            debug("    [\(index + 1)] #\(tag)", category: .general)
        }
    }

    /// Log CRDT operation
    static func logCRDTOperation(
        operation: String,
        noteId: String,
        updateSize: Int? = nil
    ) {
        var message = "CRDT: \(operation) - \(noteId)"
        if let size = updateSize {
            message += " (\(size) bytes)"
        }
        debug(message, category: .crdt)
    }

    /// Log sync operation
    static func logSyncOperation(
        operation: String,
        sdId: String,
        fileCount: Int? = nil
    ) {
        var message = "Sync: \(operation) - \(sdId)"
        if let count = fileCount {
            message += " (\(count) files)"
        }
        info(message, category: .sync)
    }

    // MARK: - Private Helpers

    private static func formatDate(_ date: Date) -> String {
        let formatter = DateFormatter()
        formatter.dateStyle = .short
        formatter.timeStyle = .medium
        return formatter.string(from: date)
    }
}

// swiftlint:disable file_length
import Foundation
import JavaScriptCore

/// Helper for timestamped logging during performance debugging
private let logDateFormatter: DateFormatter = {
    let formatter = DateFormatter()
    formatter.dateFormat = "HH:mm:ss.SSS"
    return formatter
}()

private func logTimestamp() -> String {
    return logDateFormatter.string(from: Date())
}

/// Errors that can occur during CRDT operations
enum CRDTError: Error, LocalizedError {
    case bridgeNotInitialized
    case javaScriptError(String)
    case fileNotFound(String)
    case invalidBase64
    case noteNotOpen(String)
    case folderTreeNotOpen(String)
    case corruptCRDTFile(String)
    case parseError(String)
    case filesDownloading(count: Int)

    var errorDescription: String? {
        switch self {
        case .bridgeNotInitialized:
            return "CRDT bridge is not initialized"
        case .javaScriptError(let message):
            return "JavaScript error: \(message)"
        case .fileNotFound(let path):
            return "File not found: \(path)"
        case .invalidBase64:
            return "Invalid base64 data"
        case .noteNotOpen(let noteId):
            return "Note \(noteId) is not open"
        case .folderTreeNotOpen(let sdId):
            return "Folder tree for SD \(sdId) is not open"
        case .corruptCRDTFile(let path):
            return "The note file is corrupt and cannot be read: \(path)"
        case .parseError(let message):
            return "Failed to parse note data: \(message)"
        case .filesDownloading(let count):
            return "Downloading \(count) file(s) from iCloud"
        }
    }

    /// User-friendly description without technical details
    var userFriendlyDescription: String {
        switch self {
        case .bridgeNotInitialized:
            return "NoteCove is still starting up. Please wait a moment."
        case .javaScriptError:
            return "There was a problem reading the note. Try again later."
        case .fileNotFound:
            return "This note could not be found."
        case .invalidBase64, .corruptCRDTFile, .parseError:
            return "This note appears to be damaged and cannot be opened."
        case .noteNotOpen:
            return "This note is not currently available."
        case .folderTreeNotOpen:
            return "The folder list is not available."
        case .filesDownloading(let count):
            return "Downloading \(count) file(s) from iCloud..."
        }
    }
}

/// Metadata extracted from a note
struct NoteMetadata {
    let title: String
    let preview: String
}

/// Folder data from CRDT
struct FolderInfo: Identifiable {
    let id: String
    let name: String
    let parentId: String?
    let sdId: String
    let order: Int
    let deleted: Bool
}

/// Note metadata from CRDT
struct NoteInfo: Identifiable {
    let id: String
    let title: String
    let preview: String
    let folderId: String?
    let createdAt: Date
    let modifiedAt: Date
    let deleted: Bool
    let pinned: Bool
}

/// Heading information for link autocomplete
struct HeadingInfo {
    let id: String
    let text: String
    let level: Int
}

// MARK: - Comment Types

/// Comment thread data from CRDT
struct CommentThread: Identifiable {
    let id: String
    let noteId: String
    let anchorStartBase64: String  // Yjs RelativePosition as base64
    let anchorEndBase64: String    // Yjs RelativePosition as base64
    let originalText: String
    let authorId: String
    let authorName: String
    let authorHandle: String
    let content: String
    let created: Date
    let modified: Date
    let resolved: Bool
    let resolvedBy: String?
    let resolvedAt: Date?
}

/// Input for creating a new comment thread
struct CommentThreadInput {
    let noteId: String
    let anchorStartBase64: String
    let anchorEndBase64: String
    let originalText: String
    let authorId: String
    let authorName: String
    let authorHandle: String
    let content: String
}

/// Updates for a comment thread
struct CommentThreadUpdate {
    var content: String?
    var resolved: Bool?
    var resolvedBy: String?
    var resolvedAt: Date?
}

/// Comment reply data from CRDT
struct CommentReply: Identifiable {
    let id: String
    let threadId: String
    let authorId: String
    let authorName: String
    let authorHandle: String
    let content: String
    let created: Date
    let modified: Date
}

/// Input for creating a new comment reply
struct CommentReplyInput {
    let authorId: String
    let authorName: String
    let authorHandle: String
    let content: String
}

/// Comment reaction data from CRDT
struct CommentReaction: Identifiable {
    let id: String
    let targetType: CommentReactionTargetType
    let targetId: String
    let emoji: String
    let authorId: String
    let authorName: String
    let created: Date
}

enum CommentReactionTargetType: String {
    case thread
    case reply
}

/// Input for creating a new comment reaction
struct CommentReactionInput {
    let targetType: CommentReactionTargetType
    let targetId: String
    let emoji: String
    let authorId: String
    let authorName: String
}

/// Manager for CRDT operations using JavaScriptCore
@MainActor
// swiftlint:disable:next type_body_length
final class CRDTManager: ObservableObject {
    static let shared = CRDTManager()

    internal var jsContext: JSContext?
    internal var bridge: JSValue?

    /// Counter for ensuring unique log filenames within the same millisecond
    private var logFileCounter: UInt32 = 0

    /// Default rotation size for log files (10MB)
    internal let defaultRotationSize = 10 * 1024 * 1024

    /// Log file header size (magic + version = 5 bytes)
    internal let logHeaderSize = 5

    /// Whether the bridge has been successfully initialized
    @Published private(set) var isInitialized = false

    /// The storage directory manager for file operations
    internal var storageManager: StorageDirectoryManager { StorageDirectoryManager.shared }

    private init() {}

    /// Get the bridge JSValue (for ActivitySync and other components that need direct bridge access)
    func getBridge() -> JSValue? {
        return bridge
    }

    // MARK: - Initialization

    /// Initialize the JavaScriptCore environment and load the bridge
    func initialize() throws {
        guard !isInitialized else { return }

        // Create JavaScript context
        guard let context = JSContext() else {
            throw CRDTError.bridgeNotInitialized
        }
        jsContext = context

        // Set up exception handler with detailed diagnostics
        context.exceptionHandler = { _, exception in
            if let exc = exception {
                let message = exc.objectForKeyedSubscript("message")?.toString() ?? exc.toString()
                let stack = exc.objectForKeyedSubscript("stack")?.toString() ?? "no stack"
                let line = exc.objectForKeyedSubscript("line")?.toString() ?? "?"
                let column = exc.objectForKeyedSubscript("column")?.toString() ?? "?"
                let sourceURL = exc.objectForKeyedSubscript("sourceURL")?.toString() ?? "?"
                print("[CRDTManager] JS Exception: \(message) at \(sourceURL):\(line):\(column)")
                print("[CRDTManager] JS Stack: \(stack)")
            }
        }

        // Set up console.log handler so we can see JS debug output
        let consoleLog: @convention(block) (String) -> Void = { message in
            print("[JS] \(message)")
        }
        context.setObject(consoleLog, forKeyedSubscript: "_swiftConsoleLog" as NSString)
        // Define all standard console methods so JS code (including lib0/Yjs internals)
        // can call console.warn, console.error, etc. without crashing.
        // Bug fix: previously only console.log was defined, causing TypeError when
        // applyMultipleLogFiles catch blocks called console.warn().
        context.evaluateScript("""
            console = (function() {
                var fmt = function(...args) {
                    return args.map(function(a) { return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' ');
                };
                return {
                    log: function(...args) { _swiftConsoleLog(fmt(...args)); },
                    warn: function(...args) { _swiftConsoleLog('[WARN] ' + fmt(...args)); },
                    error: function(...args) { _swiftConsoleLog('[ERROR] ' + fmt(...args)); },
                    info: function(...args) { _swiftConsoleLog('[INFO] ' + fmt(...args)); },
                    debug: function(...args) { _swiftConsoleLog('[DEBUG] ' + fmt(...args)); }
                };
            })();
        """)

        // Register Swift callbacks for file I/O
        registerFileIOCallbacks(in: context)

        // Load the bundled JavaScript
        try loadBridgeScript(in: context)

        // Get reference to NoteCoveBridge
        bridge = context.objectForKeyedSubscript("NoteCoveBridge")
        guard bridge != nil, !bridge!.isUndefined else {
            throw CRDTError.bridgeNotInitialized
        }

        isInitialized = true

        // Initialize activity watermarks from DB
        bridge?.invokeMethod("initActivityWatermarks", withArguments: [])

        print("[CRDTManager] Initialized successfully")
    }

    private func loadBridgeScript(in context: JSContext) throws {
        // Search all bundles for the resource
        // This handles both app bundle and test bundle scenarios
        var scriptContent: String?
        for bundle in Bundle.allBundles {
            if let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js"),
               let content = try? String(contentsOf: url, encoding: .utf8) {
                scriptContent = content
                break
            }
        }

        guard let script = scriptContent else {
            throw CRDTError.fileNotFound("ios-bridge-bundle.js")
        }

        context.evaluateScript(script)

        if let exception = context.exception {
            throw CRDTError.javaScriptError(exception.toString())
        }
    }

    // MARK: - Note Operations

    /// Load a note's CRDT state from storage directory
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID where the note is located
    /// - Returns: Base64-encoded CRDT state
    /// - Throws: CRDTError.filesDownloading if iCloud files need to be downloaded first
    func loadNoteState(noteId: String, sdId: String) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID
        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            let registeredIds = storageManager.registeredDirectories.map { $0.id }
            NSLog("[CRDTManager] loadNoteState ERROR: SD not found. Looking for: '%@', Registered: %@",
                  sdId, registeredIds.joined(separator: ", "))
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Read all update files for this note
        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        // Look for log files in the logs subdirectory
        let logsDir = notesDir.appendingPathComponent("logs")

        // Check if files need downloading from iCloud before accessing them
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            if pendingCount > 0 {
                // Start downloads and throw error to retry later
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                throw CRDTError.filesDownloading(count: pendingCount)
            }
        }

        // Create the note in JS
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Look for log files in the logs subdirectory
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: [.contentModificationDateKey, .ubiquitousItemDownloadingStatusKey]
            )

            // Sort by filename to apply in order (timestamp in filename)
            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            for file in sortedFiles {
                let filename = file.lastPathComponent
                // Only process .crdtlog and .crdtlog.zst files
                guard isCrdtLogFile(filename) else {
                    continue
                }

                // Double-check file is downloaded (shouldn't block now)
                guard iCloudFileHelper.isAvailableLocally(file) else {
                    print("[CRDTManager] Skipping not-downloaded file: \(filename)")
                    continue
                }

                let data = try readLogFileData(at: file)
                let base64 = data.base64EncodedString()

                bridge.invokeMethod("applyLogFile", withArguments: [noteId, base64])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Get the combined state
        guard let state = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateString = state.toString() else {
            throw CRDTError.noteNotOpen(noteId)
        }

        return stateString
    }

    /// Extract metadata (title, preview) from a note's CRDT state
    /// - Parameter stateBase64: Base64-encoded CRDT state
    /// - Returns: Extracted metadata
    func extractMetadata(from stateBase64: String) throws -> NoteMetadata {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let titleValue = bridge.invokeMethod("extractTitle", withArguments: [stateBase64]),
              let title = titleValue.toString() else {
            throw CRDTError.javaScriptError("Failed to extract title")
        }

        guard let contentValue = bridge.invokeMethod("extractContent", withArguments: [stateBase64]),
              let content = contentValue.toString() else {
            throw CRDTError.javaScriptError("Failed to extract content")
        }

        // Generate preview from content (first ~100 chars, excluding title)
        let preview = String(content.prefix(200)).trimmingCharacters(in: .whitespacesAndNewlines)

        return NoteMetadata(title: title, preview: preview)
    }

    /// Close a note and free its memory
    func closeNote(noteId: String) {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("closeNote", withArguments: [noteId])
    }

    /// Get the full document state for an already-open note.
    /// Used by syncNote to push updates to the editor without a second full load.
    /// - Parameter noteId: The note ID (must be open via loadNoteInfo with keepOpen: true)
    /// - Returns: Base64-encoded Yjs state, or nil if note not open
    func getDocumentStateForOpenNote(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let base64 = result.toString(), !base64.isEmpty, base64 != "undefined" else {
            return nil
        }
        return base64
    }

    /// Check if a note is currently open
    /// - Parameter noteId: The note ID
    /// - Returns: true if the note is open, false otherwise
    func isNoteOpen(noteId: String) -> Bool {
        guard isInitialized, let bridge = bridge else { return false }
        guard let result = bridge.invokeMethod("isNoteOpen", withArguments: [noteId]) else {
            return false
        }
        return result.toBool()
    }

    /// Get the vector clock for an open note
    /// - Parameter noteId: The note ID
    /// - Returns: Vector clock JSON string, or nil if note is not open
    func getVectorClock(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let clockJson = result.toString(),
              clockJson != "{}" else {
            return nil
        }
        return clockJson
    }

    /// Get the document state for an open note
    /// - Parameter noteId: The note ID
    /// - Returns: Base64-encoded document state, or nil if note is not open
    func getDocumentState(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else { return nil }
        guard let result = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = result.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            return nil
        }
        return stateBase64
    }

    /// Load a note and get its content as HTML for rendering
    /// - Parameter noteId: The note ID
    /// - Returns: HTML string of the note content
    func loadNoteContentAsHTML(noteId: String) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        // Create the note in JS
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Look for log files in the logs subdirectory
        let logsDir = notesDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )

            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            for file in sortedFiles {
                let filename = file.lastPathComponent
                guard isCrdtLogFile(filename) else {
                    continue
                }

                let data = try readLogFileData(at: file)
                let base64 = data.base64EncodedString()

                bridge.invokeMethod("applyLogFile", withArguments: [noteId, base64])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Extract content as HTML
        guard let result = bridge.invokeMethod("extractContentAsHTML", withArguments: [noteId]),
              let html = result.toString() else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to extract HTML content")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        // Close the note to free memory
        bridge.invokeMethod("closeNote", withArguments: [noteId])

        return html
    }

    /// Load a note and get its Yjs state as base64 for the TipTap editor
    /// Note: This keeps the note open for editing. Call closeNote() when done.
    /// Uses DB snapshot caching for faster loading - only applies new log files.
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID where the note is located
    /// - Returns: Base64-encoded Yjs state
    func loadNoteStateForEditor(noteId: String, sdId: String) async throws -> String {
        #if DEBUG
        let tTotal = CFAbsoluteTimeGetCurrent()
        #endif

        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID
        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            // Log detailed debug info to help diagnose registration issues
            let registeredIds = storageManager.registeredDirectories.map { $0.id }
            NSLog("[CRDTManager] ERROR: SD not found. Looking for: '%@', Registered: %@",
                  sdId, registeredIds.joined(separator: ", "))
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        // Try to load from DB cache first (bridge call — must be main thread)
        #if DEBUG
        let tCache = CFAbsoluteTimeGetCurrent()
        #endif
        var cachedVectorClock: String?
        var cachedBase64FromDB: String?  // For bypass: skip getDocumentState when 0 new records
        let dbManager = DatabaseManager.shared
        if dbManager.isInitialized,
           let cachedState = try? dbManager.fetchNoteSyncState(noteId: noteId, sdId: sdId) {
            let base64 = cachedState.documentState.base64EncodedString()
            let success = bridge.invokeMethod(
                "loadNoteFromCache",
                withArguments: [noteId, base64, cachedState.vectorClock]
            )

            if let successValue = success?.toBool(), successValue {
                cachedVectorClock = cachedState.vectorClock
                cachedBase64FromDB = base64
                print("[\(logTimestamp())] [CRDTManager] Loaded note \(noteId) from DB cache")
            }
        }
        #if DEBUG
        let cacheMs = (CFAbsoluteTimeGetCurrent() - tCache) * 1000
        #endif

        // If no DB cache, try filesystem snapshot (bridge calls — must be main thread)
        #if DEBUG
        let tSnapshot = CFAbsoluteTimeGetCurrent()
        #endif
        if cachedVectorClock == nil {
            if SnapshotManager.shared.loadNoteFromFilesystemSnapshot(noteId: noteId, sdURL: sdURL) {
                if let vectorClockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
                   let vcString = vectorClockResult.toString(),
                   !vcString.isEmpty,
                   vcString != "{}" {
                    cachedVectorClock = vcString
                    print("[\(logTimestamp())] [CRDTManager] Loaded note \(noteId) from filesystem snapshot")
                }
            }
        }
        #if DEBUG
        let snapshotMs = (CFAbsoluteTimeGetCurrent() - tSnapshot) * 1000
        #endif

        // If still no cache, create a fresh note (bridge call — must be main thread)
        if cachedVectorClock == nil {
            bridge.invokeMethod("createNote", withArguments: [noteId])
            print("[\(logTimestamp())] [CRDTManager] No cache for note \(noteId), loading from scratch")
        }

        // Read log files on a background thread (file I/O: enumerate, read, decompress, base64 encode)
        let logsDir = notesDir.appendingPathComponent("logs")
        #if DEBUG
        let tLogIO = CFAbsoluteTimeGetCurrent()
        #endif
        let preparedLogs = try await _Concurrency.Task.detached(priority: .userInitiated) {
            try prepareLogFilesForBridge(logsDir: logsDir)
        }.value
        #if DEBUG
        let logIOMs = (CFAbsoluteTimeGetCurrent() - tLogIO) * 1000
        #endif

        // Apply log files via bridge on main thread
        #if DEBUG
        let tBridge = CFAbsoluteTimeGetCurrent()
        #endif
        let jsCtx = jsContext  // capture for MainActor.run closure
        let (newRecordsApplied, filesProcessed, stateBase64) = try await MainActor.run {
            var newRecords = 0
            let fileCount = preparedLogs.count

            if !preparedLogs.isEmpty {
                let result = bridge.invokeMethod("applyMultipleLogFiles", withArguments: [noteId, preparedLogs, true])
                newRecords = Int(result?.toInt32() ?? 0)

                if let exception = jsCtx?.exception {
                    print("[CRDTManager] Error in batch log application for \(noteId): \(exception)")
                    jsCtx?.exception = nil
                }
            }

            if cachedVectorClock != nil {
                print("[\(logTimestamp())] [CRDTManager] Note \(noteId): \(newRecords) new records from \(fileCount) log files (batch, with tracking)")
            } else {
                print("[\(logTimestamp())] [CRDTManager] Note \(noteId): loaded \(newRecords) records from \(fileCount) log files (batch, no cache)")
            }

            // Bypass getDocumentState when DB cache is current (0 new records applied).
            // The Y.Doc state is identical to the cached state — re-encoding is a waste.
            if newRecords == 0, let cachedBase64 = cachedBase64FromDB {
                #if DEBUG
                NSLog("[NoteLoad] Bypassed getDocumentState for %@ — returning cached state (0 new records)", noteId)
                #endif
                return (newRecords, fileCount, cachedBase64)
            }

            // Get the document state as base64 (only when new records were applied or no DB cache)
            #if DEBUG
            let tGetState = CFAbsoluteTimeGetCurrent()
            #endif
            guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
                  let state = stateResult.toString() else {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.javaScriptError("Failed to get document state")
            }
            #if DEBUG
            NSLog("[NoteLoad] getDocumentState for %@ took %.1fms", noteId, (CFAbsoluteTimeGetCurrent() - tGetState) * 1000)
            #endif

            if let exception = jsCtx?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsCtx?.exception = nil
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.javaScriptError(message)
            }

            return (newRecords, fileCount, state)
        }
        #if DEBUG
        let bridgeMs = (CFAbsoluteTimeGetCurrent() - tBridge) * 1000
        let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
        NSLog("[NoteLoad] note %@: cache=%.1fms, snapshot=%.1fms, logIO=%.1fms, bridge=%.1fms (%d files, %d new), total=%.1fms",
              noteId, cacheMs, snapshotMs, logIOMs, bridgeMs, filesProcessed, newRecordsApplied, totalMs)
        #endif

        // Note: We don't close the note here - it stays open for editing
        return stateBase64
    }

    // prepareLogFilesForBridge is a file-private free function (below class) to avoid MainActor isolation

    /// Save a snapshot of the note's current state to the database
    /// This enables fast loading next time via loadNoteStateForEditor
    /// - Parameter noteId: The note ID
    func saveNoteSnapshot(noteId: String) {
        guard isInitialized, let bridge = bridge else { return }
        guard let activeDir = storageManager.activeDirectory else { return }

        let sdId = activeDir.id
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        // Get current document state
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] saveNoteSnapshot: note \(noteId) not open or no state")
            return
        }

        // Get current vector clock
        guard let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let vectorClock = clockResult.toString() else {
            print("[CRDTManager] saveNoteSnapshot: failed to get vector clock for \(noteId)")
            return
        }

        // Decode state to Data
        guard let stateData = Data(base64Encoded: stateBase64) else {
            print("[CRDTManager] saveNoteSnapshot: failed to decode state for \(noteId)")
            return
        }

        // Save to database
        let record = NoteSyncStateRecord(
            noteId: noteId,
            sdId: sdId,
            vectorClock: vectorClock,
            documentState: stateData,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        do {
            try dbManager.saveNoteSyncState(record)
            print("[CRDTManager] Saved snapshot for note \(noteId), state size: \(stateData.count) bytes")
        } catch {
            print("[CRDTManager] Failed to save snapshot for \(noteId): \(error)")
        }

        // Also save to filesystem for cross-device sync
        if let sdURL = activeDir.url {
            _ = SnapshotManager.shared.saveSnapshot(noteId: noteId, sdURL: sdURL)
        }
    }

    /// Save a snapshot AND update note metadata in one operation while note is still open
    /// This avoids the expensive reload that syncChangedNotes would require
    /// - Parameter noteId: The note ID
    /// - Parameter sdId: The storage directory ID
    func saveSnapshotAndUpdateMetadata(noteId: String, sdId: String) {
        guard isInitialized, let bridge = bridge else { return }

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        // Get current document state
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: note \(noteId) not open or no state")
            return
        }

        // Get current vector clock
        guard let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let vectorClock = clockResult.toString() else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to get vector clock for \(noteId)")
            return
        }

        // Extract metadata while note is still open
        guard let metaResult = bridge.invokeMethod("extractNoteMetadata", withArguments: [noteId]),
              let dict = metaResult.toDictionary() as? [String: Any],
              let title = dict["title"] as? String,
              let preview = dict["preview"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double,
              let deleted = dict["deleted"] as? Bool,
              let pinned = dict["pinned"] as? Bool else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to extract metadata for \(noteId)")
            return
        }

        let folderId = dict["folderId"] as? String

        // Decode state to Data
        guard let stateData = Data(base64Encoded: stateBase64) else {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to decode state for \(noteId)")
            return
        }

        // Save sync state (snapshot)
        let syncRecord = NoteSyncStateRecord(
            noteId: noteId,
            sdId: sdId,
            vectorClock: vectorClock,
            documentState: stateData,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        do {
            try dbManager.saveNoteSyncState(syncRecord)
        } catch {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to save sync state for \(noteId): \(error)")
        }

        // Update note metadata
        let noteRecord = NoteRecord(
            id: noteId,
            title: title,
            sdId: sdId,
            folderId: folderId,
            created: Int64(created),
            modified: Int64(modified),
            deleted: deleted,
            pinned: pinned,
            contentPreview: preview,
            contentText: preview
        )

        do {
            try dbManager.upsertNote(noteRecord)
            print("[CRDTManager] Saved snapshot and metadata for note \(noteId): '\(title)'")
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        } catch {
            print("[CRDTManager] saveSnapshotAndUpdateMetadata: failed to update note for \(noteId): \(error)")
        }
    }

    /// Save a CRDT update to disk as a new log file
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - updateBase64: The Yjs update as base64 string
    /// - Throws: CRDTError if save fails
    func saveNoteUpdate(noteId: String, updateBase64: String) throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Use sharded path: {SD}/notes/{first}/{second}/{noteId}/logs/
        let noteDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = noteDir.appendingPathComponent("logs")

        // Create logs directory if needed
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Get profile ID (unique per installation), instance ID, and timestamp
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Get sequence number FIRST - this must match what we write to activity log
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(for: noteId)

        // Try to find an existing appendable log file for this profile+instance
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            // Append to the existing file
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: sequenceNumber
            )
            print("[CRDTManager] Appended note update to \(appendableFile.lastPathComponent), seq=\(sequenceNumber)")
        } else {
            // Create a new log file
            try createNewLogFile(
                in: logsDir,
                profileId: profileId,
                instanceId: instanceId,
                timestamp: timestamp,
                updateBase64: updateBase64,
                sequence: sequenceNumber
            )
            print("[CRDTManager] Created new note log file, seq=\(sequenceNumber)")

            // Compress any finished log files from this profile+instance (rotation)
            compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)
        }

        // Record activity for sync - sequence MUST match what we wrote to CRDT log
        ActivityLogger.shared.recordNoteActivity(noteId: noteId, sequenceNumber: sequenceNumber)
    }

    /// Generate a unique compact ID (used for SDs, notes, folders, etc.)
    /// Uses the same format as desktop's generateCompactId()
    /// - Returns: A unique ID string
    func generateId() throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let idResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let newId = idResult.toString(), !newId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate ID")
        }

        return newId
    }

    /// Create a new empty note
    /// - Parameter folderId: Optional folder ID to place the note in
    /// - Returns: The new note ID
    func createNewNote(folderId: String? = nil) async throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Generate a new note ID
        guard let idResult = bridge.invokeMethod("generateNoteId", withArguments: []),
              let noteId = idResult.toString(), !noteId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate note ID")
        }

        // Create the note folder structure (all subdirectories upfront to avoid
        // iCloud sync conflicts when two machines create the same directory independently)
        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        let logsDir = notesDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: notesDir.appendingPathComponent("snapshots"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: notesDir.appendingPathComponent("attachments"), withIntermediateDirectories: true)

        // Create an empty note document in JS
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // If folderId is provided, set it in the note metadata
        if let folderId = folderId {
            // Call moveNoteToFolder to set the folderId in metadata
            // This modifies the document in-place via transaction
            let args: [Any] = [noteId, folderId]
            guard let result = bridge.invokeMethod("moveNoteToFolder", withArguments: args),
                  result.toString() != nil else {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.javaScriptError("Failed to set folderId on new note")
            }
            // Note: moveNoteToFolder already modified the doc in-place, no need to apply
        }

        // Get the current state (includes folderId if set)
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString() else {
            throw CRDTError.javaScriptError("Failed to get note state")
        }

        // Save the initial state as a log file
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Generate log filename: {profileId}.{instanceId}.{timestamp}.crdtlog
        guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
              let filename = filenameResult.toString() else {
            throw CRDTError.javaScriptError("Failed to generate log filename")
        }

        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [stateBase64, timestamp, 1]),
              let logDataBase64 = logDataResult.toString() else {
            throw CRDTError.javaScriptError("Failed to create log file")
        }

        guard let logData = Data(base64Encoded: logDataBase64) else {
            throw CRDTError.invalidBase64
        }

        let fileURL = logsDir.appendingPathComponent(filename)
        try logData.write(to: fileURL)

        // Record activity for sync (sequence 1 for new note)
        ActivityLogger.shared.recordNoteActivity(noteId: noteId, sequenceNumber: 1)

        // Close the note after creating
        bridge.invokeMethod("closeNote", withArguments: [noteId])

        // Sync the new note to the database immediately
        do {
            let noteInfo = try await loadNoteInfo(noteId: noteId)
            let record = NoteRecord(
                id: noteInfo.id,
                title: noteInfo.title,
                sdId: activeDir.id,
                folderId: folderId,  // Use the provided folderId parameter
                created: Int64(noteInfo.createdAt.timeIntervalSince1970 * 1000),
                modified: Int64(noteInfo.modifiedAt.timeIntervalSince1970 * 1000),
                deleted: noteInfo.deleted,
                pinned: noteInfo.pinned,
                contentPreview: noteInfo.preview,
                contentText: noteInfo.preview
            )
            try DatabaseManager.shared.upsertNote(record)
            print("[CRDTManager] Created new note and synced to database: \(noteId)")
        } catch {
            print("[CRDTManager] Warning: Created note \(noteId) but failed to sync to database: \(error)")
            // Don't throw - the note was created on disk successfully
        }

        return noteId
    }

    /// List all note IDs in the storage directory
    /// Handles both flat (legacy) and two-level sharded structure
    /// Sharded: {SD}/notes/{a}/{b}/{noteId}/
    /// Flat: {SD}/notes/{noteId}/
    /// - Returns: Array of note ID strings
    func listNoteIds() throws -> [String] {
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let notesDir = sdURL.appendingPathComponent("notes")
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            return []
        }

        var noteIds: [String] = []

        let contents = try FileManager.default.contentsOfDirectory(at: notesDir, includingPropertiesForKeys: [.isDirectoryKey])
        for url in contents {
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue else {
                continue
            }

            let name = url.lastPathComponent

            // Check if this is a sharded directory (single character) or a note directory
            if name.count == 1 {
                // This is a first-level shard directory - scan recursively
                let shardedNotes = try scanShardedNotes(firstLevelDir: url)
                noteIds.append(contentsOf: shardedNotes)
            } else {
                // This is a direct note directory (flat structure)
                noteIds.append(name)
            }
        }

        return noteIds
    }

    /// Scan two-level sharded notes directory structure
    /// {firstLevelDir}/{b}/{noteId}/
    private func scanShardedNotes(firstLevelDir: URL) throws -> [String] {
        var noteIds: [String] = []

        let secondLevelDirs = try FileManager.default.contentsOfDirectory(
            at: firstLevelDir,
            includingPropertiesForKeys: [.isDirectoryKey]
        )

        for secondLevelURL in secondLevelDirs {
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: secondLevelURL.path, isDirectory: &isDir),
                  isDir.boolValue,
                  secondLevelURL.lastPathComponent.count == 1 else {
                continue
            }

            // Read actual note directories
            let noteDirs = try FileManager.default.contentsOfDirectory(
                at: secondLevelURL,
                includingPropertiesForKeys: [.isDirectoryKey]
            )

            for noteURL in noteDirs {
                var isNoteDir: ObjCBool = false
                if FileManager.default.fileExists(atPath: noteURL.path, isDirectory: &isNoteDir), isNoteDir.boolValue {
                    noteIds.append(noteURL.lastPathComponent)
                }
            }
        }

        return noteIds
    }

    /// Get the path to a note's directory in a storage directory
    /// Uses sharded structure: {SD}/notes/{a}/{b}/{noteId}/
    func getNoteDirectory(noteId: String, sdURL: URL) -> URL {
        let notesDir = sdURL.appendingPathComponent("notes")

        // Use sharded path structure
        guard noteId.count >= 2 else {
            // Fallback for edge cases (very short IDs)
            return notesDir.appendingPathComponent(noteId)
        }

        let firstChar = String(noteId.prefix(1)).lowercased()
        let secondChar = String(noteId.dropFirst().prefix(1)).lowercased()
        return notesDir
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(noteId)
    }

    /// Get the path to a task's directory in a storage directory
    /// Uses sharded structure: {SD}/tasks/{a}/{b}/{taskId}/
    func getTaskDirectory(taskId: String, sdURL: URL) -> URL {
        let tasksDir = sdURL.appendingPathComponent("tasks")

        // Use sharded path structure
        guard taskId.count >= 2 else {
            // Fallback for edge cases (very short IDs)
            return tasksDir.appendingPathComponent(taskId)
        }

        let firstChar = String(taskId.prefix(1)).lowercased()
        let secondChar = String(taskId.dropFirst().prefix(1)).lowercased()
        return tasksDir
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(taskId)
    }

    /// Load a note and extract its metadata
    /// - Parameter noteId: The note ID
    /// - Returns: NoteInfo with title, preview, folder, dates, etc.
    func loadNoteInfo(noteId: String) async throws -> NoteInfo {
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }
        return try await loadNoteInfo(noteId: noteId, sdURL: sdURL, sdId: activeDir.id, saveSnapshot: false)
    }

    /// Load a note and extract its metadata with optional snapshot saving.
    /// File I/O runs on a background thread; bridge calls run on main thread.
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    ///   - sdId: The storage directory ID
    ///   - saveSnapshot: If true, saves a snapshot to the database before closing (skipped if note is open in editor)
    ///   - saveFilesystemSnapshot: If true, also saves a filesystem snapshot (default true). Set false during fullSync when snapshots already exist on disk.
    /// - Returns: NoteInfo with title, preview, folder, dates, etc.
    func loadNoteInfo(noteId: String, sdURL: URL, sdId: String, saveSnapshot: Bool, saveFilesystemSnapshot: Bool = true, keepOpen: Bool = false) async throws -> NoteInfo {
        NSLog("🔍 [CRDTManager] loadNoteInfo(%@): starting...", noteId)
        print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): starting...")
        guard isInitialized, let bridge = bridge else {
            NSLog("❌ [CRDTManager] loadNoteInfo(%@): bridge not initialized!", noteId)
            throw CRDTError.bridgeNotInitialized
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        // Cache-aware loading: DB cache → filesystem snapshot → fresh note
        // DB cache is fastest (saved by loadNoteStateForEditor with valid vector clock)
        var cachedVectorClock: String?

        // Try DB cache first
        let dbManager = DatabaseManager.shared
        if dbManager.isInitialized,
           let cachedState = try? dbManager.fetchNoteSyncState(noteId: noteId, sdId: sdId) {
            let base64 = cachedState.documentState.base64EncodedString()
            let success = bridge.invokeMethod(
                "loadNoteFromCache",
                withArguments: [noteId, base64, cachedState.vectorClock]
            )

            if let successValue = success?.toBool(), successValue {
                cachedVectorClock = cachedState.vectorClock
                print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): loaded from DB cache")
            }
        }

        // If no DB cache, try filesystem snapshot
        if cachedVectorClock == nil {
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): trying filesystem snapshot...")
            let snapshotLoaded = SnapshotManager.shared.loadNoteFromFilesystemSnapshot(noteId: noteId, sdURL: sdURL)
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): filesystem snapshot loaded=\(snapshotLoaded)")
            if snapshotLoaded {
                if let vectorClockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
                   let vcString = vectorClockResult.toString(),
                   !vcString.isEmpty,
                   vcString != "{}" {
                    cachedVectorClock = vcString
                    print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): loaded from filesystem snapshot")
                }
            }
        }

        // If still no cache, create fresh note
        if cachedVectorClock == nil {
            bridge.invokeMethod("createNote", withArguments: [noteId])
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): no cache, loading from scratch")
        }

        // Check iCloud downloads (main thread)
        let logsDir = notesDir.appendingPathComponent("logs")
        let logsDirExists = FileManager.default.fileExists(atPath: logsDir.path)
        print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): logsDir exists=\(logsDirExists), path=\(logsDir.path)")
        if logsDirExists {
            let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): pendingDownloads=\(pendingCount)")
            if pendingCount > 0 {
                iCloudFileHelper.startDownloadingDirectory(logsDir)
                bridge.invokeMethod("closeNote", withArguments: [noteId])
                throw CRDTError.filesDownloading(count: pendingCount)
            }
        }

        // Read log files on background thread (file I/O: enumerate, read, decompress, base64)
        let preparedLogs = try await _Concurrency.Task.detached(priority: .userInitiated) {
            try prepareLogFilesForBridge(logsDir: logsDir)
        }.value

        // Apply log files via bridge on main thread
        // Always use tracking so vector clock is populated even on first load from scratch.
        // Without tracking, snapshots saved afterwards have empty vector clocks,
        // causing subsequent loads to fall through to the slow from-scratch path.
        print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): preparedLogs count=\(preparedLogs.count)")
        if !preparedLogs.isEmpty {
            for log in preparedLogs {
                print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)):   log file: \(log["filename"] ?? "?") (\(log["base64Data"]?.count ?? 0) base64 chars)")
            }
            bridge.invokeMethod("applyMultipleLogFiles", withArguments: [noteId, preparedLogs, true])

            let jsCtx = jsContext
            if let exception = jsCtx?.exception {
                print("[CRDTManager] Error in batch log application for \(noteId): \(exception)")
                jsCtx?.exception = nil
            }
        }
        print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): note loaded, extracting metadata...")

        // Extract metadata using the bridge
        guard let result = bridge.invokeMethod("extractNoteMetadata", withArguments: [noteId]) else {
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): extractNoteMetadata returned nil!")
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): JS exception: \(message)")
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        // Debug: Print what we got from JS
        if let dict = result.toDictionary() {
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): metadata dict keys: \(dict.keys)")
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): title=\(dict["title"] ?? "nil"), preview=\(dict["preview"] ?? "nil")")
        } else {
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): result.toDictionary() returned nil!")
        }

        guard let dict = result.toDictionary() as? [String: Any],
              let id = dict["id"] as? String,
              let title = dict["title"] as? String,
              let preview = dict["preview"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double,
              let deleted = dict["deleted"] as? Bool,
              let pinned = dict["pinned"] as? Bool else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): Failed to extract required metadata fields")
            throw CRDTError.javaScriptError("Failed to extract note metadata")
        }

        let folderId = dict["folderId"] as? String
        print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): metadata extracted, title='\(title)'")

        // Save snapshot before closing if requested (and note is not open in editor)
        if saveSnapshot && NoteEditorBridge.shared.currentNoteId != noteId {
            print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): saving snapshot...")
            saveSnapshotForNote(noteId: noteId, sdId: sdId, bridge: bridge, skipFilesystemSnapshot: !saveFilesystemSnapshot)
        }

        // Close the note to free memory (unless caller wants to keep it open)
        if !keepOpen {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
        }
        print("[\(logTimestamp())] [CRDTManager] loadNoteInfo(\(noteId)): complete (keepOpen=\(keepOpen))")

        return NoteInfo(
            id: id,
            title: title,
            preview: preview,
            folderId: folderId,
            createdAt: Date(timeIntervalSince1970: created / 1000),
            modifiedAt: Date(timeIntervalSince1970: modified / 1000),
            deleted: deleted,
            pinned: pinned
        )
    }

    /// Save a snapshot for a note that is currently open in the bridge
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID
    ///   - bridge: The JS bridge with the note open
    ///   - skipFilesystemSnapshot: If true, only save to DB (skip the slower filesystem write)
    private func saveSnapshotForNote(noteId: String, sdId: String, bridge: JSValue, skipFilesystemSnapshot: Bool = false) {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[CRDTManager] saveSnapshotForNote: database not initialized")
            return
        }

        // Get current document state
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] saveSnapshotForNote: note \(noteId) not open or no state")
            return
        }

        // Get current vector clock
        guard let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
              let vectorClock = clockResult.toString() else {
            print("[CRDTManager] saveSnapshotForNote: failed to get vector clock for \(noteId)")
            return
        }

        // Decode state to Data
        guard let stateData = Data(base64Encoded: stateBase64) else {
            print("[CRDTManager] saveSnapshotForNote: failed to decode state for \(noteId)")
            return
        }

        // Save to database
        let record = NoteSyncStateRecord(
            noteId: noteId,
            sdId: sdId,
            vectorClock: vectorClock,
            documentState: stateData,
            updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )

        do {
            try dbManager.saveNoteSyncState(record)
            print("[CRDTManager] Saved snapshot for note \(noteId) during sync, state size: \(stateData.count) bytes")
        } catch {
            print("[CRDTManager] Failed to save snapshot for \(noteId) during sync: \(error)")
        }

        // Also save to filesystem for cross-device sync (skip during fullSync when snapshots already exist)
        if !skipFilesystemSnapshot {
            if let activeDir = storageManager.activeDirectory,
               let sdURL = activeDir.url {
                _ = SnapshotManager.shared.saveSnapshot(noteId: noteId, sdURL: sdURL)
            }
        }
    }

    /// Load all notes and return their metadata
    /// - Returns: Array of NoteInfo, excluding deleted notes
    func loadAllNotes() async throws -> [NoteInfo] {
        let noteIds = try listNoteIds()
        var notes: [NoteInfo] = []

        for noteId in noteIds {
            do {
                let noteInfo = try await loadNoteInfo(noteId: noteId)
                if !noteInfo.deleted {
                    notes.append(noteInfo)
                }
            } catch {
                print("[CRDTManager] Error loading note \(noteId): \(error)")
                // Continue with other notes
            }
        }

        // Sort by modified date descending (newest first)
        return notes.sorted { $0.modifiedAt > $1.modifiedAt }
    }

    /// Move a note to a different folder
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - folderId: The target folder ID (nil for "All Notes")
    func moveNoteToFolder(noteId: String, folderId: String?) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Load the note
        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        // Create the note in JS and load its state
        bridge.invokeMethod("createNote", withArguments: [noteId])

        let logsDir = notesDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )

            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            for file in sortedFiles {
                let filename = file.lastPathComponent
                guard isCrdtLogFile(filename) else { continue }

                let data = try readLogFileData(at: file)
                let base64 = data.base64EncodedString()
                bridge.invokeMethod("applyLogFile", withArguments: [noteId, base64])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Move the note to the folder (use NSNull for nil to convert to JS null)
        let folderIdArg: Any = folderId ?? NSNull()
        let args: [Any] = [noteId, folderIdArg]
        guard let result = bridge.invokeMethod("moveNoteToFolder", withArguments: args),
              let stateBase64 = result.toString(), !stateBase64.isEmpty else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to move note to folder")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Get sequence number FIRST - must match activity log sequence
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(for: noteId)

        guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
              let filename = filenameResult.toString() else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to generate log filename")
        }

        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [stateBase64, timestamp, sequenceNumber]),
              let logDataBase64 = logDataResult.toString() else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError("Failed to create log file")
        }

        guard let logData = Data(base64Encoded: logDataBase64) else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.invalidBase64
        }

        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        let fileURL = logsDir.appendingPathComponent(filename)
        try logData.write(to: fileURL)

        // Record activity with the same sequence
        ActivityLogger.shared.recordNoteActivity(noteId: noteId, sequenceNumber: sequenceNumber)

        // Close the note
        bridge.invokeMethod("closeNote", withArguments: [noteId])

        print("[CRDTManager] Moved note \(noteId) to folder: \(folderId ?? "All Notes")")
    }

    /// Toggle the pinned state of a note
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdId: The storage directory ID
    /// - Throws: CRDTError if the operation fails
    @MainActor
    func togglePinNote(noteId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Get current pinned state from database
        let dbManager = DatabaseManager.shared
        guard let note = try dbManager.fetchNote(id: noteId) else {
            throw CRDTError.fileNotFound("Note \(noteId) not found in database")
        }

        let newPinned = !note.pinned
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // Get SD URL
        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        let logsDir = notesDir.appendingPathComponent("logs")

        // Check if note is already open, otherwise load it
        let wasOpen = isNoteOpen(noteId: noteId)

        if !wasOpen {
            // Load the note from disk
            bridge.invokeMethod("createNote", withArguments: [noteId])

            if FileManager.default.fileExists(atPath: logsDir.path) {
                let files = try FileManager.default.contentsOfDirectory(
                    at: logsDir,
                    includingPropertiesForKeys: nil
                )

                let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

                for file in sortedFiles {
                    let filename = file.lastPathComponent
                    guard isCrdtLogFile(filename) else { continue }

                    let data = try readLogFileData(at: file)
                    let base64 = data.base64EncodedString()
                    bridge.invokeMethod("applyLogFile", withArguments: [noteId, base64])

                    if let exception = jsContext?.exception {
                        print("[CRDTManager] Error applying log file \(filename): \(exception)")
                        jsContext?.exception = nil
                    }
                }
            }
        }

        // Set the pinned state
        guard let result = bridge.invokeMethod("setPinned", withArguments: [noteId, newPinned]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw CRDTError.javaScriptError("Failed to set pinned state")
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw CRDTError.javaScriptError(message)
        }

        // Save the update to disk
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        // Get sequence number
        let sequenceNumber = ActivityLogger.shared.getNextSequenceNumber(for: noteId)

        guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
              let filename = filenameResult.toString() else {
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw CRDTError.javaScriptError("Failed to generate log filename")
        }

        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [updateBase64, timestamp, sequenceNumber]),
              let logDataBase64 = logDataResult.toString() else {
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw CRDTError.javaScriptError("Failed to create log file")
        }

        guard let logData = Data(base64Encoded: logDataBase64) else {
            if !wasOpen {
                bridge.invokeMethod("closeNote", withArguments: [noteId])
            }
            throw CRDTError.invalidBase64
        }

        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        let fileURL = logsDir.appendingPathComponent(filename)
        try logData.write(to: fileURL)

        // Record activity
        ActivityLogger.shared.recordNoteActivity(noteId: noteId, sequenceNumber: sequenceNumber)

        // Close the note if we opened it
        if !wasOpen {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
        }

        // Update database
        try dbManager.upsertNote(NoteRecord(
            id: note.id,
            title: note.title,
            sdId: note.sdId,
            folderId: note.folderId,
            created: note.created,
            modified: now,
            deleted: note.deleted,
            pinned: newPinned,
            contentPreview: note.contentPreview,
            contentText: note.contentText
        ))

        // Post notification for UI update
        NotificationCenter.default.post(name: .notesDidChange, object: nil)

        print("[CRDTManager] Toggled pin for note \(noteId): \(newPinned)")
    }

    /// Extract headings from a note for link autocomplete
    /// Note: Loads and closes the note if not already open
    /// - Parameter noteId: The note ID
    /// - Returns: Array of HeadingInfo objects
    func extractHeadings(noteId: String) throws -> [HeadingInfo] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)

        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            throw CRDTError.fileNotFound(notesDir.path)
        }

        // Create the note in JS
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Look for log files in the logs subdirectory
        let logsDir = notesDir.appendingPathComponent("logs")
        if FileManager.default.fileExists(atPath: logsDir.path) {
            let files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )

            let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }

            for file in sortedFiles {
                let filename = file.lastPathComponent
                guard isCrdtLogFile(filename) else {
                    continue
                }

                let data = try readLogFileData(at: file)
                let base64 = data.base64EncodedString()

                bridge.invokeMethod("applyLogFile", withArguments: [noteId, base64])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Extract headings using the bridge
        guard let result = bridge.invokeMethod("extractHeadings", withArguments: [noteId]) else {
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            bridge.invokeMethod("closeNote", withArguments: [noteId])
            throw CRDTError.javaScriptError(message)
        }

        var headings: [HeadingInfo] = []

        if result.isArray, let array = result.toArray() {
            for item in array {
                guard let dict = item as? [String: Any],
                      let id = dict["id"] as? String,
                      let text = dict["text"] as? String,
                      let level = dict["level"] as? Int else {
                    continue
                }

                headings.append(HeadingInfo(id: id, text: text, level: level))
            }
        }

        // Close the note to free memory
        bridge.invokeMethod("closeNote", withArguments: [noteId])

        return headings
    }

    // MARK: - State Export

    /// Get the full Yjs state for a note as base64
    /// Used to push updates to the editor when remote changes arrive.
    /// Note: The note must be loaded first via loadNoteInfo or loadNoteStateForEditor.
    /// - Parameter noteId: The note ID
    /// - Returns: Base64-encoded Yjs state, or nil if note not loaded
    func getFullStateBase64(noteId: String) -> String? {
        guard isInitialized, let bridge = bridge else {
            print("[CRDTManager] getFullStateBase64: not initialized")
            return nil
        }

        guard let result = bridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = result.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            print("[CRDTManager] getFullStateBase64: note \(noteId) not loaded or no state")
            return nil
        }

        return stateBase64
    }

    // MARK: - Memory Management

    /// Clear all cached documents
    func clearCache() {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("clearDocumentCache", withArguments: [])
    }

    /// Get the number of currently open documents
    var openDocumentCount: Int {
        guard isInitialized, let bridge = bridge else { return 0 }
        guard let count = bridge.invokeMethod("getOpenDocumentCount", withArguments: []),
              let intValue = count.toNumber()?.intValue else {
            return 0
        }
        return intValue
    }

}

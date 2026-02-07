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
    private let defaultRotationSize = 10 * 1024 * 1024

    /// Log file header size (magic + version = 5 bytes)
    private let logHeaderSize = 5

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

    // MARK: - File I/O Callbacks

    private func registerFileIOCallbacks(in context: JSContext) {
        // _swiftReadFile: Read file and return base64 content
        let readFile: @convention(block) (String) -> String? = { [weak self] path in
            guard let self = self else { return nil }
            guard let url = self.resolveSecurityScopedPath(path) else { return nil }

            do {
                let data = try Data(contentsOf: url)
                return data.base64EncodedString()
            } catch {
                print("[CRDTManager] Failed to read file: \(error)")
                return nil
            }
        }
        context.setObject(readFile, forKeyedSubscript: "_swiftReadFile" as NSString)

        // _swiftWriteFile: Write base64 content to file
        let writeFile: @convention(block) (String, String) -> Bool = { [weak self] path, base64Data in
            guard let self = self else { return false }
            guard let url = self.resolveSecurityScopedPath(path),
                  let data = Data(base64Encoded: base64Data) else { return false }

            do {
                try data.write(to: url, options: .atomic)
                return true
            } catch {
                print("[CRDTManager] Failed to write file: \(error)")
                return false
            }
        }
        context.setObject(writeFile, forKeyedSubscript: "_swiftWriteFile" as NSString)

        // _swiftDeleteFile: Delete a file
        let deleteFile: @convention(block) (String) -> Bool = { [weak self] path in
            guard let self = self else { return false }
            guard let url = self.resolveSecurityScopedPath(path) else { return false }

            do {
                try FileManager.default.removeItem(at: url)
                return true
            } catch {
                print("[CRDTManager] Failed to delete file: \(error)")
                return false
            }
        }
        context.setObject(deleteFile, forKeyedSubscript: "_swiftDeleteFile" as NSString)

        // _swiftListFiles: List files in directory
        let listFiles: @convention(block) (String, String?) -> [String] = { [weak self] directory, pattern in
            guard let self = self else { return [] }
            guard let url = self.resolveSecurityScopedPath(directory) else { return [] }

            do {
                var files = try FileManager.default.contentsOfDirectory(
                    at: url,
                    includingPropertiesForKeys: nil
                )

                // Filter by pattern if provided (simple glob matching)
                if let pattern = pattern {
                    let regex = self.globToRegex(pattern)
                    files = files.filter { file in
                        let filename = file.lastPathComponent
                        return filename.range(of: regex, options: .regularExpression) != nil
                    }
                }

                return files.map { $0.path }
            } catch {
                print("[CRDTManager] Failed to list files: \(error)")
                return []
            }
        }
        context.setObject(listFiles, forKeyedSubscript: "_swiftListFiles" as NSString)

        // _swiftFileExists: Check if file exists
        let fileExists: @convention(block) (String) -> Bool = { [weak self] path in
            guard let self = self else { return false }
            guard let url = self.resolveSecurityScopedPath(path) else { return false }
            return FileManager.default.fileExists(atPath: url.path)
        }
        context.setObject(fileExists, forKeyedSubscript: "_swiftFileExists" as NSString)

        // _swiftCreateDirectory: Create directory
        let createDirectory: @convention(block) (String) -> Bool = { [weak self] path in
            guard let self = self else { return false }
            guard let url = self.resolveSecurityScopedPath(path) else { return false }

            do {
                try FileManager.default.createDirectory(
                    at: url,
                    withIntermediateDirectories: true
                )
                return true
            } catch {
                print("[CRDTManager] Failed to create directory: \(error)")
                return false
            }
        }
        context.setObject(createDirectory, forKeyedSubscript: "_swiftCreateDirectory" as NSString)

        // _swiftSaveActivityWatermark: Save activity log watermark to DB
        let saveActivityWatermark: @convention(block) (String, Int) -> Bool = { [weak self] instanceId, lineCount in
            guard self != nil else { return false }
            guard let activeDir = StorageDirectoryManager.shared.activeDirectory else { return false }

            do {
                try DatabaseManager.shared.saveActivityWatermark(
                    sdId: activeDir.id,
                    instanceId: instanceId,
                    lineCount: Int64(lineCount)
                )
                return true
            } catch {
                print("[CRDTManager] Failed to save activity watermark: \(error)")
                return false
            }
        }
        context.setObject(saveActivityWatermark, forKeyedSubscript: "_swiftSaveActivityWatermark" as NSString)

        // _swiftLoadActivityWatermarks: Load all activity watermarks from DB as JSON
        let loadActivityWatermarks: @convention(block) () -> String = { [weak self] in
            guard self != nil else { return "[]" }
            guard let activeDir = StorageDirectoryManager.shared.activeDirectory else { return "[]" }

            do {
                let records = try DatabaseManager.shared.fetchActivityWatermarks(sdId: activeDir.id)
                let data = records.map { ["instanceId": $0.instanceId, "lineCount": $0.lastOffset] }
                let jsonData = try JSONSerialization.data(withJSONObject: data)
                return String(data: jsonData, encoding: .utf8) ?? "[]"
            } catch {
                print("[CRDTManager] Failed to load activity watermarks: \(error)")
                return "[]"
            }
        }
        context.setObject(loadActivityWatermarks, forKeyedSubscript: "_swiftLoadActivityWatermarks" as NSString)
    }

    /// Convert a simple glob pattern to regex
    private func globToRegex(_ pattern: String) -> String {
        var regex = "^"
        for char in pattern {
            switch char {
            case "*":
                regex += ".*"
            case "?":
                regex += "."
            case ".":
                regex += "\\."
            default:
                regex += String(char)
            }
        }
        regex += "$"
        return regex
    }

    /// Resolve a path to a URL with security scoped access
    private func resolveSecurityScopedPath(_ path: String) -> URL? {
        // If it's an absolute path within the storage directory, use that
        if let activeDir = storageManager.activeDirectory,
           let sdURL = activeDir.url {
            let sdPath = sdURL.path
            if path.hasPrefix(sdPath) {
                return URL(fileURLWithPath: path)
            }
            // If it's a relative path, resolve against the storage directory
            if !path.hasPrefix("/") {
                return sdURL.appendingPathComponent(path)
            }
        }
        // Otherwise just use the path as-is
        return URL(fileURLWithPath: path)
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

    // MARK: - Folder Tree Operations

    /// Load the folder tree CRDT from storage directory
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Base64-encoded CRDT state
    func loadFolderTreeState(sdId: String) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD by ID, not just use active directory
        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        let foldersDir = sdURL.appendingPathComponent("folders")

        // Create the folder tree in JS
        bridge.invokeMethod("createFolderTree", withArguments: [sdId])

        // Look for log files in the logs subdirectory
        let logsDir = foldersDir.appendingPathComponent("logs")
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

                bridge.invokeMethod("applyFolderTreeLogFile", withArguments: [sdId, base64])

                if let exception = jsContext?.exception {
                    print("[CRDTManager] Error applying folder log file \(filename): \(exception)")
                    jsContext?.exception = nil
                }
            }
        }

        // Get the state
        guard let state = bridge.invokeMethod("getFolderTreeState", withArguments: [sdId]),
              let stateString = state.toString() else {
            throw CRDTError.folderTreeNotOpen(sdId)
        }

        return stateString
    }

    /// Close a folder tree and free its memory
    func closeFolderTree(sdId: String) {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("closeFolderTree", withArguments: [sdId])
    }

    /// Extract folders from a loaded folder tree
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Array of FolderInfo objects (includes deleted folders)
    func extractFolders(sdId: String) throws -> [FolderInfo] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("extractFolders", withArguments: [sdId]) else {
            throw CRDTError.folderTreeNotOpen(sdId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            throw CRDTError.javaScriptError("extractFolders did not return an array")
        }

        var folders: [FolderInfo] = []
        for item in array {
            guard let dict = item as? [String: Any],
                  let id = dict["id"] as? String,
                  let name = dict["name"] as? String,
                  let sdId = dict["sdId"] as? String,
                  let order = dict["order"] as? Int,
                  let deleted = dict["deleted"] as? Bool else {
                continue
            }

            let parentId = dict["parentId"] as? String

            folders.append(FolderInfo(
                id: id,
                name: name,
                parentId: parentId,
                sdId: sdId,
                order: order,
                deleted: deleted
            ))
        }

        return folders
    }

    /// Get visible folders (non-deleted, sorted by order)
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Array of visible FolderInfo objects
    func getVisibleFolders(sdId: String) throws -> [FolderInfo] {
        let allFolders = try extractFolders(sdId: sdId)
        return allFolders.filter { !$0.deleted }
    }

    /// Get root folders (parentId is nil)
    /// - Parameter sdId: The storage directory ID
    /// - Returns: Array of root FolderInfo objects
    func getRootFolders(sdId: String) throws -> [FolderInfo] {
        return try getVisibleFolders(sdId: sdId).filter { $0.parentId == nil }
    }

    /// Get child folders of a parent
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - parentId: The parent folder ID
    /// - Returns: Array of child FolderInfo objects
    func getChildFolders(sdId: String, parentId: String) throws -> [FolderInfo] {
        return try getVisibleFolders(sdId: sdId).filter { $0.parentId == parentId }
    }

    // MARK: - Folder Manipulation

    /// Create a new folder
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - parentId: Optional parent folder ID (nil for root folder)
    ///   - name: The folder name
    /// - Returns: The new folder ID
    func createFolder(sdId: String, parentId: String?, name: String) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Call the bridge method (use NSNull for nil to convert to JS null)
        let parentIdArg: Any = parentId ?? NSNull()
        let args: [Any] = [sdId, parentIdArg, name]

        guard let result = bridge.invokeMethod("createFolder", withArguments: args),
              let dict = result.toDictionary() as? [String: Any],
              let folderId = dict["folderId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to create folder")
        }

        // Write the incremental update to a log file
        try writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)

        return folderId
    }

    /// Rename a folder
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    ///   - newName: The new name
    func renameFolder(sdId: String, folderId: String, newName: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        guard let result = bridge.invokeMethod("renameFolder", withArguments: [sdId, folderId, newName]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to rename folder")
        }

        // Write the incremental update to a log file
        try writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)
    }

    /// Delete a folder (soft delete) and migrate its notes to parent
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    /// - Returns: The parent folder ID (nil if root) for note migration
    func deleteFolder(sdId: String, folderId: String) throws -> String? {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        guard let result = bridge.invokeMethod("deleteFolder", withArguments: [sdId, folderId]),
              let dict = result.toDictionary() as? [String: Any],
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to delete folder")
        }

        let parentId = dict["parentId"] as? String

        // Write the incremental update to a log file
        try writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)

        return parentId
    }

    /// Move a folder to a new parent
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    ///   - newParentId: The new parent folder ID (nil for root)
    func moveFolder(sdId: String, folderId: String, newParentId: String?) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        // Use NSNull for nil to convert to JS null
        let newParentIdArg: Any = newParentId ?? NSNull()
        let args: [Any] = [sdId, folderId, newParentIdArg]

        guard let result = bridge.invokeMethod("moveFolder", withArguments: args),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to move folder")
        }

        // Write the incremental update to a log file
        try writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)
    }

    /// Reorder a folder among its siblings
    /// - Parameters:
    ///   - sdId: The storage directory ID
    ///   - folderId: The folder ID
    ///   - newIndex: The new position (0-based) among siblings
    func reorderFolder(sdId: String, folderId: String, newIndex: Int) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let activeDir = storageManager.activeDirectory,
              let sdURL = activeDir.url else {
            throw CRDTError.fileNotFound("No active storage directory")
        }

        guard let result = bridge.invokeMethod("reorderFolder", withArguments: [sdId, folderId, newIndex]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to reorder folder")
        }

        // Write the incremental update to a log file
        try writeFolderLogFile(sdURL: sdURL, updateBase64: updateBase64)
    }

    /// Write an incremental folder update to a log file
    /// If an appendable log file exists for this profile+instance, appends to it.
    /// Otherwise creates a new log file.
    private func writeFolderLogFile(sdURL: URL, updateBase64: String) throws {
        guard isInitialized, bridge != nil else {
            throw CRDTError.bridgeNotInitialized
        }

        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)

        let logsDir = sdURL.appendingPathComponent("folders").appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Try to find an existing appendable log file for this profile+instance
        // Folders use sequence=1 since they don't participate in activity sync
        if let appendableFile = try findAppendableLogFile(in: logsDir, profileId: profileId, instanceId: instanceId) {
            // Append to the existing file
            try appendToLogFile(
                at: appendableFile,
                updateBase64: updateBase64,
                timestamp: timestamp,
                sequence: 1
            )
        } else {
            // Create a new log file
            try createNewLogFile(
                in: logsDir,
                profileId: profileId,
                instanceId: instanceId,
                timestamp: timestamp,
                updateBase64: updateBase64,
                sequence: 1
            )

            // Compress any finished folder log files from this profile+instance (rotation)
            compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)
        }
    }

    /// Find the most recent appendable log file for the given profile and instance
    /// Returns nil if no appendable file exists
    internal func findAppendableLogFile(in logsDir: URL, profileId: String, instanceId: String) throws -> URL? {
        let fm = FileManager.default
        guard fm.fileExists(atPath: logsDir.path) else { return nil }

        let files = try fm.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: [.fileSizeKey])

        // Filter to files matching our profile+instance prefix
        let prefix = "\(profileId).\(instanceId)."
        let matchingFiles = files.filter { url in
            let filename = url.lastPathComponent
            return filename.hasPrefix(prefix) && filename.hasSuffix(".crdtlog")
        }

        guard !matchingFiles.isEmpty else { return nil }

        // Sort by filename descending (timestamp is in filename) to get most recent first
        let sortedFiles = matchingFiles.sorted { $0.lastPathComponent > $1.lastPathComponent }

        // Check the most recent file
        guard let mostRecent = sortedFiles.first else { return nil }

        // Validate the file is appendable
        if try isLogFileAppendable(mostRecent) {
            return mostRecent
        }

        return nil
    }

    /// Check if a log file is appendable:
    /// - Has valid header
    /// - Is not terminated (no 0x00 sentinel at end)
    /// - Is under the rotation size limit
    private func isLogFileAppendable(_ fileURL: URL) throws -> Bool {
        let fm = FileManager.default

        // Check file size
        let attributes = try fm.attributesOfItem(atPath: fileURL.path)
        guard let fileSize = attributes[.size] as? Int else { return false }

        // File must be larger than header (5 bytes) to have any content
        guard fileSize > logHeaderSize else { return false }

        // Check if file is under rotation limit
        guard fileSize < defaultRotationSize else { return false }

        // Read the file to check header and termination
        let data = try Data(contentsOf: fileURL)
        let bytes = [UInt8](data)

        // Check header (first 5 bytes)
        guard bytes.count >= logHeaderSize else { return false }

        // Check magic "NCLG"
        guard bytes[0] == 0x4E && bytes[1] == 0x43 && bytes[2] == 0x4C && bytes[3] == 0x47 else { return false }

        // Check version (must be 1)
        guard bytes[4] == 0x01 else { return false }

        // Parse through records to check for termination sentinel
        // Termination sentinel is a length=0 varint (single 0x00 byte) at the start of a record
        var offset = logHeaderSize
        while offset < bytes.count {
            // Check if this is a termination sentinel (length=0)
            if bytes[offset] == 0x00 {
                // Found termination sentinel - file is not appendable
                return false
            }

            // Decode varint length to skip this record
            let (length, bytesRead) = decodeVarint(bytes, offset: offset)
            if length == 0 {
                // Termination sentinel
                return false
            }

            // Skip over the record (varint bytes + payload)
            offset += bytesRead + length
        }

        // File is valid and not terminated
        return true
    }

    /// Decode a LEB128 varint from bytes
    /// Returns (value, bytesRead)
    private func decodeVarint(_ bytes: [UInt8], offset: Int) -> (Int, Int) {
        var value = 0
        var shift = 0
        var bytesRead = 0

        while offset + bytesRead < bytes.count {
            let byte = bytes[offset + bytesRead]
            bytesRead += 1

            // Add low 7 bits to value
            value += Int(byte & 0x7F) << shift
            shift += 7

            // If high bit not set, this is the last byte
            if (byte & 0x80) == 0 {
                break
            }
        }

        return (value, bytesRead)
    }

    // MARK: - Compressed Log File Helpers

    /// Check if a filename is a CRDT log file (compressed or uncompressed)
    private func isCrdtLogFile(_ filename: String) -> Bool {
        return filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst")
    }

    /// Read a log file, transparently decompressing .crdtlog.zst files
    private func readLogFileData(at url: URL) throws -> Data {
        let data = try Data(contentsOf: url)
        if url.lastPathComponent.hasSuffix(".crdtlog.zst") {
            return try ZstdCompression.decompress(data)
        }
        return data
    }

    /// Compress any finished (non-appendable) log files in a directory.
    /// Called after rotation (creating a new log file) to compress old ones.
    /// Errors are logged but do not propagate — the original file is preserved on failure.
    internal func compressFinishedLogFiles(in logsDir: URL, profileId: String, instanceId: String) {
        let fm = FileManager.default
        guard fm.fileExists(atPath: logsDir.path) else { return }

        guard let files = try? fm.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: [.fileSizeKey]) else {
            return
        }

        let prefix = "\(profileId).\(instanceId)."

        for file in files {
            let filename = file.lastPathComponent

            // Only compress uncompressed .crdtlog files owned by this profile+instance
            guard filename.hasSuffix(".crdtlog") && filename.hasPrefix(prefix) else { continue }

            // Skip if a compressed version already exists
            let compressedURL = URL(fileURLWithPath: file.path + ".zst")
            guard !fm.fileExists(atPath: compressedURL.path) else { continue }

            // Only compress files that are NOT appendable (terminated or full)
            guard (try? isLogFileAppendable(file)) == false else { continue }

            do {
                let data = try Data(contentsOf: file)
                let compressed = try ZstdCompression.compress(data)
                try compressed.write(to: compressedURL)
                try fm.removeItem(at: file)
                print("[CRDTManager] Compressed log file: \(filename) → \(filename).zst")
            } catch {
                // Remove partial compressed file if it was created
                try? fm.removeItem(at: compressedURL)
                print("[CRDTManager] Warning: failed to compress \(filename): \(error)")
            }
        }
    }

    /// Append an update record to an existing log file
    internal func appendToLogFile(at fileURL: URL, updateBase64: String, timestamp: Int, sequence: Int) throws {
        guard let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Create just the record (no header)
        guard let recordResult = bridge.invokeMethod("createLogRecordFromUpdate", withArguments: [updateBase64, timestamp, sequence]),
              let recordBase64 = recordResult.toString() else {
            throw CRDTError.javaScriptError("Failed to create log record")
        }

        guard let recordData = Data(base64Encoded: recordBase64) else {
            throw CRDTError.invalidBase64
        }

        // Open file for appending
        let fileHandle = try FileHandle(forWritingTo: fileURL)
        defer { try? fileHandle.close() }

        // Seek to end and append
        try fileHandle.seekToEnd()
        try fileHandle.write(contentsOf: recordData)
    }

    /// Create a new log file with header and initial record
    internal func createNewLogFile(in logsDir: URL, profileId: String, instanceId: String, timestamp: Int, updateBase64: String, sequence: Int) throws {
        guard let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
              let filename = filenameResult.toString() else {
            throw CRDTError.javaScriptError("Failed to generate folder log filename")
        }

        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [updateBase64, timestamp, sequence]),
              let logDataBase64 = logDataResult.toString() else {
            throw CRDTError.javaScriptError("Failed to create folder log file")
        }

        guard let logData = Data(base64Encoded: logDataBase64) else {
            throw CRDTError.invalidBase64
        }

        let fileURL = logsDir.appendingPathComponent(filename)
        try logData.write(to: fileURL)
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

    // MARK: - Comment Operations

    /// Generate a unique comment ID
    /// - Returns: A unique ID string for comments, threads, replies, or reactions
    func generateCommentId() throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let idResult = bridge.invokeMethod("generateCommentId", withArguments: []),
              let newId = idResult.toString(), !newId.isEmpty else {
            throw CRDTError.javaScriptError("Failed to generate comment ID")
        }

        return newId
    }

    /// Get all comment threads for a note
    /// - Parameter noteId: The note ID (note must be open)
    /// - Returns: Array of comment threads
    func getCommentThreads(noteId: String) throws -> [CommentThread] {
        guard isInitialized, let bridge = bridge else {
            print("[CRDTManager] getCommentThreads: bridge not initialized")
            throw CRDTError.bridgeNotInitialized
        }

        // First check if note is open
        if let isOpenResult = bridge.invokeMethod("isNoteOpen", withArguments: [noteId]),
           isOpenResult.toBool() == false {
            print("[CRDTManager] getCommentThreads: note \(noteId) is not open in bridge")
            throw CRDTError.noteNotOpen(noteId)
        }

        guard let result = bridge.invokeMethod("getCommentThreads", withArguments: [noteId]) else {
            print("[CRDTManager] getCommentThreads: invokeMethod returned nil for note \(noteId)")
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            print("[CRDTManager] getCommentThreads: JS exception: \(message)")
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            print("[CRDTManager] getCommentThreads: result is not array for note \(noteId), result: \(result)")
            return []
        }

        print("[CRDTManager] getCommentThreads: got \(array.count) raw threads for note \(noteId)")
        let threads = array.compactMap { parseCommentThread($0) }
        print("[CRDTManager] getCommentThreads: parsed \(threads.count) threads for note \(noteId)")
        return threads
    }

    /// Get all replies for a comment thread
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    /// - Returns: Array of comment replies
    func getCommentReplies(noteId: String, threadId: String) throws -> [CommentReply] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("getCommentReplies", withArguments: [noteId, threadId]) else {
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            return []
        }

        return array.compactMap { parseCommentReply($0) }
    }

    /// Get all reactions for a comment thread
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    /// - Returns: Array of comment reactions
    func getCommentReactions(noteId: String, threadId: String) throws -> [CommentReaction] {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("getCommentReactions", withArguments: [noteId, threadId]) else {
            throw CRDTError.noteNotOpen(noteId)
        }

        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "Unknown error"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        guard result.isArray, let array = result.toArray() else {
            return []
        }

        return array.compactMap { parseCommentReaction($0) }
    }

    /// Add a new comment thread to a note
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - thread: The thread input data
    /// - Returns: The new thread ID
    func addCommentThread(noteId: String, thread: CommentThreadInput) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let now = Date()
        let timestamp = Int(now.timeIntervalSince1970 * 1000)

        let threadDict: [String: Any] = [
            "noteId": thread.noteId,
            "anchorStartBase64": thread.anchorStartBase64,
            "anchorEndBase64": thread.anchorEndBase64,
            "originalText": thread.originalText,
            "authorId": thread.authorId,
            "authorName": thread.authorName,
            "authorHandle": thread.authorHandle,
            "content": thread.content,
            "created": timestamp,
            "modified": timestamp,
            "resolved": false
        ]

        guard let result = bridge.invokeMethod("addCommentThread", withArguments: [noteId, threadDict]),
              let dict = result.toDictionary() as? [String: Any],
              let threadId = dict["threadId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to add comment thread")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)

        return threadId
    }

    /// Update a comment thread
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    ///   - updates: The fields to update
    func updateCommentThread(noteId: String, threadId: String, updates: CommentThreadUpdate) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        var updatesDict: [String: Any] = [:]
        if let content = updates.content {
            updatesDict["content"] = content
        }
        if let resolved = updates.resolved {
            updatesDict["resolved"] = resolved
        }
        if let resolvedBy = updates.resolvedBy {
            updatesDict["resolvedBy"] = resolvedBy
        }
        if let resolvedAt = updates.resolvedAt {
            updatesDict["resolvedAt"] = Int(resolvedAt.timeIntervalSince1970 * 1000)
        }

        guard let result = bridge.invokeMethod("updateCommentThread", withArguments: [noteId, threadId, updatesDict]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to update comment thread")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)
    }

    /// Delete a comment thread
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    func deleteCommentThread(noteId: String, threadId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("deleteCommentThread", withArguments: [noteId, threadId]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to delete comment thread")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)
    }

    /// Add a reply to a comment thread
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    ///   - reply: The reply input data
    /// - Returns: The new reply ID
    func addCommentReply(noteId: String, threadId: String, reply: CommentReplyInput) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let now = Date()
        let timestamp = Int(now.timeIntervalSince1970 * 1000)

        let replyDict: [String: Any] = [
            "authorId": reply.authorId,
            "authorName": reply.authorName,
            "authorHandle": reply.authorHandle,
            "content": reply.content,
            "created": timestamp,
            "modified": timestamp
        ]

        guard let result = bridge.invokeMethod("addCommentReply", withArguments: [noteId, threadId, replyDict]),
              let dict = result.toDictionary() as? [String: Any],
              let replyId = dict["replyId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to add comment reply")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)

        return replyId
    }

    /// Update a comment reply
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    ///   - replyId: The reply ID
    ///   - content: The new content
    func updateCommentReply(noteId: String, threadId: String, replyId: String, content: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("updateCommentReply", withArguments: [noteId, threadId, replyId, content]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to update comment reply")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)
    }

    /// Delete a comment reply
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID
    ///   - replyId: The reply ID
    func deleteCommentReply(noteId: String, threadId: String, replyId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("deleteCommentReply", withArguments: [noteId, threadId, replyId]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to delete comment reply")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)
    }

    /// Add a reaction to a comment thread or reply
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - reaction: The reaction input data
    /// - Returns: The new reaction ID
    func addCommentReaction(noteId: String, reaction: CommentReactionInput) throws -> String {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let now = Date()
        let timestamp = Int(now.timeIntervalSince1970 * 1000)

        let reactionDict: [String: Any] = [
            "targetType": reaction.targetType.rawValue,
            "targetId": reaction.targetId,
            "emoji": reaction.emoji,
            "authorId": reaction.authorId,
            "authorName": reaction.authorName,
            "created": timestamp
        ]

        guard let result = bridge.invokeMethod("addCommentReaction", withArguments: [noteId, reactionDict]),
              let dict = result.toDictionary() as? [String: Any],
              let reactionId = dict["reactionId"] as? String,
              let updateBase64 = dict["updateBase64"] as? String else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to add comment reaction")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)

        return reactionId
    }

    /// Remove a reaction from a comment
    /// - Parameters:
    ///   - noteId: The note ID (note must be open)
    ///   - threadId: The thread ID containing the reaction
    ///   - reactionId: The reaction ID
    func removeCommentReaction(noteId: String, threadId: String, reactionId: String) throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        guard let result = bridge.invokeMethod("removeCommentReaction", withArguments: [noteId, threadId, reactionId]),
              let updateBase64 = result.toString(), !updateBase64.isEmpty else {
            if let exception = jsContext?.exception {
                let message = exception.toString() ?? "Unknown error"
                jsContext?.exception = nil
                throw CRDTError.javaScriptError(message)
            }
            throw CRDTError.javaScriptError("Failed to remove comment reaction")
        }

        // Persist the update
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)
    }

    // MARK: - Comment Parsing Helpers

    /// Parse a JavaScript object into a CommentThread
    private func parseCommentThread(_ item: Any) -> CommentThread? {
        guard let dict = item as? [String: Any],
              let id = dict["id"] as? String,
              let noteId = dict["noteId"] as? String,
              let anchorStartBase64 = dict["anchorStartBase64"] as? String,
              let anchorEndBase64 = dict["anchorEndBase64"] as? String,
              let originalText = dict["originalText"] as? String,
              let authorId = dict["authorId"] as? String,
              let authorName = dict["authorName"] as? String,
              let authorHandle = dict["authorHandle"] as? String,
              let content = dict["content"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double,
              let resolved = dict["resolved"] as? Bool else {
            // Log when parsing fails to help debug
            if let dict = item as? [String: Any] {
                print("[CRDTManager] parseCommentThread: failed to parse, keys: \(dict.keys)")
            } else {
                print("[CRDTManager] parseCommentThread: item is not a dictionary")
            }
            return nil
        }

        let resolvedBy = dict["resolvedBy"] as? String
        let resolvedAt: Date? = (dict["resolvedAt"] as? Double).map { Date(timeIntervalSince1970: $0 / 1000) }

        return CommentThread(
            id: id,
            noteId: noteId,
            anchorStartBase64: anchorStartBase64,
            anchorEndBase64: anchorEndBase64,
            originalText: originalText,
            authorId: authorId,
            authorName: authorName,
            authorHandle: authorHandle,
            content: content,
            created: Date(timeIntervalSince1970: created / 1000),
            modified: Date(timeIntervalSince1970: modified / 1000),
            resolved: resolved,
            resolvedBy: resolvedBy,
            resolvedAt: resolvedAt
        )
    }

    /// Parse a JavaScript object into a CommentReply
    private func parseCommentReply(_ item: Any) -> CommentReply? {
        guard let dict = item as? [String: Any],
              let id = dict["id"] as? String,
              let threadId = dict["threadId"] as? String,
              let authorId = dict["authorId"] as? String,
              let authorName = dict["authorName"] as? String,
              let authorHandle = dict["authorHandle"] as? String,
              let content = dict["content"] as? String,
              let created = dict["created"] as? Double,
              let modified = dict["modified"] as? Double else {
            return nil
        }

        return CommentReply(
            id: id,
            threadId: threadId,
            authorId: authorId,
            authorName: authorName,
            authorHandle: authorHandle,
            content: content,
            created: Date(timeIntervalSince1970: created / 1000),
            modified: Date(timeIntervalSince1970: modified / 1000)
        )
    }

    /// Parse a JavaScript object into a CommentReaction
    private func parseCommentReaction(_ item: Any) -> CommentReaction? {
        guard let dict = item as? [String: Any],
              let id = dict["id"] as? String,
              let targetTypeStr = dict["targetType"] as? String,
              let targetType = CommentReactionTargetType(rawValue: targetTypeStr),
              let targetId = dict["targetId"] as? String,
              let emoji = dict["emoji"] as? String,
              let authorId = dict["authorId"] as? String,
              let authorName = dict["authorName"] as? String,
              let created = dict["created"] as? Double else {
            return nil
        }

        return CommentReaction(
            id: id,
            targetType: targetType,
            targetId: targetId,
            emoji: emoji,
            authorId: authorId,
            authorName: authorName,
            created: Date(timeIntervalSince1970: created / 1000)
        )
    }

    // MARK: - Note Delete/Restore Operations

    /**
     * Soft delete a note by marking it as deleted in the CRDT.
     * The note remains in storage and can be restored later.
     *
     * - Parameters:
     *   - noteId: The ID of the note to delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func deleteNote(noteId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the note if not already loaded
        _ = try await loadNoteStateForEditor(noteId: noteId, sdId: sdId)

        // Mark as deleted in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteDeleted", withArguments: [noteId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteDeleted")
        }

        // Save the CRDT update to disk so it can sync
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)

        // Update database: set deleted = true, pinned = false
        let dbManager = DatabaseManager.shared

        // Fetch current note to preserve other fields
        guard let note = try? dbManager.fetchNote(id: noteId) else {
            throw CRDTError.fileNotFound("Note not found in database: \(noteId)")
        }

        // Update with deleted flag and unpinned
        var updatedNote = note
        updatedNote.deleted = true
        updatedNote.pinned = false
        updatedNote.modified = Int64(Date().timeIntervalSince1970 * 1000)

        try dbManager.upsertNote(updatedNote)

        print("[CRDTManager] Deleted note: \(noteId), saved update to disk")
    }

    /**
     * Restore a deleted note by clearing the deleted flag in the CRDT.
     *
     * - Parameters:
     *   - noteId: The ID of the note to restore
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func restoreNote(noteId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the note if not already loaded
        _ = try await loadNoteStateForEditor(noteId: noteId, sdId: sdId)

        // Mark as restored in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteRestored", withArguments: [noteId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteRestored")
        }

        // Save the CRDT update to disk so it can sync
        try saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)

        // Update database: set deleted = false
        let dbManager = DatabaseManager.shared

        // Fetch current note to preserve other fields
        guard let note = try? dbManager.fetchNote(id: noteId) else {
            throw CRDTError.fileNotFound("Note not found in database: \(noteId)")
        }

        // Update with restored flag
        var updatedNote = note
        updatedNote.deleted = false
        updatedNote.modified = Int64(Date().timeIntervalSince1970 * 1000)

        try dbManager.upsertNote(updatedNote)

        print("[CRDTManager] Restored note: \(noteId), saved update to disk")
    }

    // MARK: - Task Deletion Methods

    /**
     * Soft delete a task by marking it as deleted in the CRDT.
     * The task is moved to the Recently Deleted virtual folder.
     *
     * - Parameters:
     *   - taskId: The ID of the task to delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func deleteTask(taskId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the task if not already loaded
        _ = try await loadTaskStateForEditor(taskId: taskId, sdId: sdId)

        // Mark as deleted in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteDeleted", withArguments: [taskId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteDeleted")
        }

        // Save the CRDT update to disk so it can sync
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database: set deleted = true by updating the notes table directly
        let dbManager = DatabaseManager.shared
        try dbManager.deleteTask(id: taskId)

        print("[CRDTManager] Deleted task: \(taskId), saved update to disk")
    }

    /**
     * Restore a deleted task by clearing the deleted flag in the CRDT.
     *
     * - Parameters:
     *   - taskId: The ID of the task to restore
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func restoreTask(taskId: String, sdId: String) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Load the task if not already loaded
        _ = try await loadTaskStateForEditor(taskId: taskId, sdId: sdId)

        // Mark as restored in CRDT and get the update
        guard let updateBase64 = bridge.invokeMethod("markNoteRestored", withArguments: [taskId])?.toString() else {
            throw CRDTError.javaScriptError("Failed to get update from markNoteRestored")
        }

        // Save the CRDT update to disk so it can sync
        try saveTaskUpdate(taskId: taskId, updateBase64: updateBase64)

        // Update database: set deleted = false by updating the notes table directly
        let dbManager = DatabaseManager.shared
        try await dbManager.pool.write { db in
            try db.execute(sql: """
                UPDATE notes
                SET deleted = 0, modified = ?
                WHERE id = ?
            """, arguments: [Int64(Date().timeIntervalSince1970 * 1000), taskId])
        }

        print("[CRDTManager] Restored task: \(taskId), saved update to disk")
    }

    /**
     * Permanently delete a note from storage and database.
     * This operation cannot be undone.
     *
     * - Parameters:
     *   - noteId: The ID of the note to permanently delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func permanentlyDeleteNote(noteId: String, sdId: String) throws {
        guard isInitialized else {
            throw CRDTError.bridgeNotInitialized
        }

        // Look up the SD
        guard let sd = storageManager.getDirectory(id: sdId),
              let sdURL = sd.url else {
            throw CRDTError.fileNotFound("Storage directory not found: \(sdId)")
        }

        // Get vector clock BEFORE deleting (while note may still be loaded)
        var vectorClock: [String: Int] = [:]
        if let vcJson = getVectorClock(noteId: noteId),
           let vcData = vcJson.data(using: .utf8),
           let parsed = try? JSONDecoder().decode([String: Int].self, from: vcData) {
            vectorClock = parsed
        }

        // Determine item type (check if this is a task)
        let dbManager = DatabaseManager.shared
        let isTask = (try? dbManager.getTask(id: noteId)) != nil
        let itemType = isTask ? "task" : "note"

        // IMPORTANT: Record deletion BEFORE deleting files
        // This ensures other instances can discover the deletion via sync
        let timestamp = Int64(Date().timeIntervalSince1970 * 1000)
        DeletionLogger.shared.recordDeletion(
            itemType: itemType,
            itemId: noteId,
            timestamp: timestamp,
            vectorClock: vectorClock
        )

        // Delete directory from disk
        if isTask {
            // Tasks stored in {SD}/tasks/{first}/{second}/{taskId}/
            let taskDir = getShardedTaskDirectory(taskId: noteId, sdURL: sdURL)
            if FileManager.default.fileExists(atPath: taskDir.path) {
                try FileManager.default.removeItem(at: taskDir)
            }
        } else {
            // Notes stored in {SD}/notes/{first}/{second}/{noteId}/
            let notesDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
            if FileManager.default.fileExists(atPath: notesDir.path) {
                try FileManager.default.removeItem(at: notesDir)
            }
        }

        // Delete from database
        try dbManager.deleteNote(id: noteId)

        // Delete sync state
        try? dbManager.deleteNoteSyncState(noteId: noteId, sdId: sdId)

        // Close the note if it's open
        bridge?.invokeMethod("closeNote", withArguments: [noteId])

        print("[CRDTManager] Permanently deleted \(itemType): \(noteId)")
    }

    /**
     * Permanently delete a task from disk and database.
     * This delegates to permanentlyDeleteNote which handles both notes and tasks.
     *
     * - Parameters:
     *   - taskId: The ID of the task to permanently delete
     *   - sdId: The storage directory ID
     * - Throws: CRDTError if the operation fails
     */
    func permanentlyDeleteTask(taskId: String, sdId: String) throws {
        // Delegate to permanentlyDeleteNote which already handles tasks
        try permanentlyDeleteNote(noteId: taskId, sdId: sdId)
    }
}

// MARK: - File I/O helpers (outside class to avoid @MainActor isolation from ObservableObject)

/// Read and prepare log files for bridge consumption.
/// Safe to call from any thread — no bridge or actor-isolated state accessed.
private func prepareLogFilesForBridge(logsDir: URL) throws -> [[String: String]] {
    guard FileManager.default.fileExists(atPath: logsDir.path) else {
        return []
    }

    let files = try FileManager.default.contentsOfDirectory(
        at: logsDir,
        includingPropertiesForKeys: nil
    )

    let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }
    var result: [[String: String]] = []

    for file in sortedFiles {
        let filename = file.lastPathComponent
        guard filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst") else { continue }

        var data = try Data(contentsOf: file)
        if filename.hasSuffix(".crdtlog.zst") {
            data = try ZstdCompression.decompress(data)
        }
        let base64 = data.base64EncodedString()
        result.append(["base64Data": base64, "filename": filename])
    }

    return result
}

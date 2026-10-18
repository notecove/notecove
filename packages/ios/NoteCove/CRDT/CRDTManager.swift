@preconcurrency import Combine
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
    let headingsJson: String?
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
    /// Serialized ProseMirror doc for rich-text comments; nil for legacy plain-text comments
    var contentJson: String? = nil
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
    var contentJson: String? = nil
}

/// Updates for a comment thread
struct CommentThreadUpdate {
    var content: String?
    var contentJson: String?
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
    var contentJson: String? = nil
    let created: Date
    let modified: Date
}

/// Input for creating a new comment reply
struct CommentReplyInput {
    let authorId: String
    let authorName: String
    let authorHandle: String
    let content: String
    var contentJson: String? = nil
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

/// Manager for CRDT operations using JavaScriptCore.
///
/// Implemented as a Swift actor with a custom SerialExecutor (CRDTExecutor) that
/// binds all actor-isolated methods to a dedicated serial DispatchQueue. This ensures:
///   - JSContext and JSValue are never accessed concurrently (JSC is not thread-safe)
///   - Bridge call serialization is enforced at compile time via Swift 6.0 strict concurrency
///   - The main thread is never blocked by file I/O or bridge operations
///
/// SwiftUI observation: `isInitialized` uses `nonisolated(unsafe)` + manual
/// `objectWillChange.send()` dispatched to main, because `@Published` mutations
/// must fire on the main thread while the actor runs on the CRDT queue.
///
/// Concurrency model verified by TLA+ in packages/ios/formal/CRDTActorModel.tla.
actor CRDTManager: ObservableObject {

    // MARK: - Custom executor (binds actor to CRDT queue)

    nonisolated var unownedExecutor: UnownedSerialExecutor {
        CRDTExecutor.shared.asUnownedSerialExecutor()
    }

    // MARK: - ObservableObject conformance

    /// Publisher for SwiftUI observation. Mutations dispatched to main thread.
    nonisolated let objectWillChange = ObservableObjectPublisher()

    // MARK: - Bridge state

    internal var jsContext: JSContext?

    /// The JS bridge reference. Uses nonisolated(unsafe) to allow access from
    /// @MainActor components (ActivitySync, ActivityLogger) that call bridge methods.
    /// Callers must ensure they only use this on the CRDT queue or accept the risk.
    nonisolated(unsafe) internal var bridge: JSValue?

    // MARK: - Initialization state

    /// Whether the bridge has been successfully initialized.
    /// Uses nonisolated(unsafe) because:
    ///   1. The value is set from within the actor (CRDT queue) — safe write
    ///   2. SwiftUI reads it from the main thread via @EnvironmentObject — safe read
    ///      because after `objectWillChange.send()` fires on main, the value is stable
    ///   3. The only writer is the actor itself (single-writer invariant)
    nonisolated(unsafe) private(set) var isInitialized: Bool = false

    // MARK: - Internal state

    /// Counter for ensuring unique log filenames within the same millisecond
    private var logFileCounter: UInt32 = 0

    /// Default rotation size for log files (10MB)
    internal let defaultRotationSize = 10 * 1024 * 1024

    /// Log file header size (magic + version = 5 bytes)
    internal let logHeaderSize = 5

    /// Singleton instance. Methods must be called with `await` since CRDTManager
    /// runs on the CRDT queue (not the main thread).
    static let shared = CRDTManager()

    /// The storage directory manager for file operations.
    /// Uses nonisolated(unsafe) sharedForCRDT to avoid crossing @MainActor isolation.
    /// The reference is set during StorageDirectoryManager.init() and stable thereafter.
    internal var storageManager: StorageDirectoryManager {
        guard let sm = StorageDirectoryManager.sharedForCRDT else {
            fatalError("CRDTManager.storageManager: StorageDirectoryManager not initialized")
        }
        return sm
    }

    init() {}

    /// Resolve an SD ID to its filesystem URL by looking up the registered directories.
    /// Use this instead of `concurrentActiveDirectory` when writing to an item's SD.
    /// - Parameter sdId: The storage directory ID
    /// - Returns: The URL for the storage directory, or nil if not found
    func resolveSDURL(sdId: String) -> URL? {
        guard let url = storageManager.concurrentRegisteredDirectories.first(where: { $0.id == sdId })?.url,
              !SDKeyRegistry.shared.isLocked(url) else { return nil }
        return url
    }

    /// Get the bridge JSValue (for ActivitySync and other components that need direct bridge access)
    nonisolated func getBridge() -> JSValue? {
        return bridge
    }

    // MARK: - Initialization

    /// Initialize the JavaScriptCore environment and load the bridge
    func initialize() async throws {
        guard !isInitialized else { return }

        // Ensure ProfileID and InstanceID singletons are initialized on MainActor before
        // any write path needs ProfileID.sharedForCRDT / InstanceID.sharedForCRDT.
        // In production these are initialized during app startup, but in tests the app
        // delegate never runs, so we must force initialization here.
        await MainActor.run {
            _ = ProfileID.shared
            _ = InstanceID.shared
        }

        // Create JavaScript context
        guard let context = JSContext() else {
            throw CRDTError.bridgeNotInitialized
        }
        jsContext = context

        // Set up exception handler with detailed diagnostics.
        // IMPORTANT: when an exceptionHandler is registered, JSCore does NOT set context.exception
        // automatically — the handler is the sole notification. We re-set it here so that all
        // existing `jsContext?.exception` checks throughout the codebase continue to work.
        context.exceptionHandler = { ctx, exception in
            if let exc = exception {
                let message = exc.objectForKeyedSubscript("message")?.toString() ?? exc.toString()
                let stack = exc.objectForKeyedSubscript("stack")?.toString() ?? "no stack"
                let line = exc.objectForKeyedSubscript("line")?.toString() ?? "?"
                let column = exc.objectForKeyedSubscript("column")?.toString() ?? "?"
                let sourceURL = exc.objectForKeyedSubscript("sourceURL")?.toString() ?? "?"
                NSLog("[CRDTManager] JS Exception: %@ at %@:%@:%@", message ?? "nil", sourceURL ?? "?", line ?? "?", column ?? "?")
                NSLog("[CRDTManager] JS Stack: %@", stack ?? "no stack")
                // Re-set so callers can inspect via jsContext?.exception
                ctx?.exception = exc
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

        // Set isInitialized on the CRDT queue (we're already here as the actor),
        // then dispatch objectWillChange to main so SwiftUI views update correctly.
        isInitialized = true
        DispatchQueue.main.async { [weak self] in
            self?.objectWillChange.send()
        }

        print("[CRDTManager] Initialized successfully")
    }

    private func loadBridgeScript(in context: JSContext) throws {
        // Search all bundles for the resource
        // This handles both app bundle and test bundle scenarios
        var scriptContent: String?
        for bundle in Bundle.allBundles {
            if let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js"),
               let content = try? SDFileGateway.shared.readText(url) {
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

    // MARK: - Memory Management

    /// Clear all cached documents
    func clearCache() {
        guard isInitialized, let bridge = bridge else { return }
        bridge.invokeMethod("clearDocumentCache", withArguments: [])
    }

    /// Get the number of currently open documents
    nonisolated var openDocumentCount: Int {
        guard isInitialized, let bridge = bridge else { return 0 }
        guard let count = bridge.invokeMethod("getOpenDocumentCount", withArguments: []),
              let intValue = count.toNumber()?.intValue else {
            return 0
        }
        return intValue
    }
}

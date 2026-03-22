import XCTest
import JavaScriptCore
import Foundation
@testable import NoteCove

/// Simulates two independent CRDT instances sharing the same Storage Directory.
///
/// This is "Option B" for multi-instance testing: two real JSContext bridges
/// in one test process, enabling testing of both write and read paths.
///
/// - **Instance A** ("local"): Uses `CRDTManager.shared` + real loggers.
///   This is the instance whose sync behavior we're testing.
/// - **Instance B** ("remote"): Uses a standalone `JSContext` + `FakeInstanceWriter`.
///   This simulates a remote device writing to the same SD via iCloud.
///
/// Usage:
///   let sim = try DualBridgeSimulator.create(sd: testSD)
///   // Remote instance creates a note
///   let logData = try sim.remoteCreateNote(noteId: "abc123")
///   // Local instance discovers it via sync
///   // ... trigger syncFromActivity ...
@MainActor
struct DualBridgeSimulator {

    /// The shared test SD
    let sd: TestSD

    /// The remote instance's raw JSContext bridge
    let remoteContext: JSContext

    /// The remote bridge object (NoteCoveBridge)
    let remoteBridge: JSValue

    /// FakeInstanceWriter for the remote instance's activity log entries
    let remoteWriter: FakeInstanceWriter

    /// Remote instance identity
    let remoteProfileId: String
    let remoteInstanceId: String

    /// Create a DualBridgeSimulator with a pre-existing TestSD.
    ///
    /// The TestSD's CRDTManager and loggers serve as instance A.
    /// A new raw JSContext serves as instance B.
    static func create(
        sd: TestSD,
        remoteProfileId: String = "remote-profile",
        remoteInstanceId: String = "remote-instance"
    ) throws -> DualBridgeSimulator {
        // Load the JS bridge bundle
        guard let bundle = Bundle.allBundles.first(where: {
            $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil
        }) else {
            throw DualBridgeError.bridgeBundleNotFound
        }

        guard let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js") else {
            throw DualBridgeError.bridgeBundleNotFound
        }

        let script = try String(contentsOf: url, encoding: .utf8)

        // Create the remote JSContext
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            if let exc = exception {
                XCTFail("Remote bridge JS exception: \(exc)")
            }
        }
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"),
              !bridge.isUndefined else {
            throw DualBridgeError.bridgeNotFound
        }

        let writer = FakeInstanceWriter(
            sdDir: sd.tempDir,
            profileId: remoteProfileId,
            instanceId: remoteInstanceId
        )

        return DualBridgeSimulator(
            sd: sd,
            remoteContext: context,
            remoteBridge: bridge,
            remoteWriter: writer,
            remoteProfileId: remoteProfileId,
            remoteInstanceId: remoteInstanceId
        )
    }

    // MARK: - Remote Instance Operations

    /// Create a note on the remote instance and write CRDT log files + activity entry.
    ///
    /// - Parameters:
    ///   - noteId: The note ID to create
    ///   - content: Optional text content to set
    /// - Returns: The CRDT log file data (base64-encoded Yjs state)
    func remoteCreateNote(noteId: String, content: String? = nil) throws -> Data {
        // Create note in remote bridge
        remoteBridge.invokeMethod("createNote", withArguments: [noteId])

        // Note: content is set via CRDT updates, not a direct setContent method.
        // For testing purposes, the empty note state is sufficient to verify
        // cross-instance discovery. Content is optional.

        // Get the document state as base64
        guard let stateResult = remoteBridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty else {
            throw DualBridgeError.failedToGetState(noteId)
        }

        // Create a proper log file from the state
        let timestamp = Date().timeIntervalSince1970 * 1000
        guard let logResult = remoteBridge.invokeMethod(
            "createLogFileFromUpdate",
            withArguments: [stateBase64, timestamp, 1]
        ), let logBase64 = logResult.toString(), !logBase64.isEmpty else {
            throw DualBridgeError.failedToCreateLogFile(noteId)
        }

        guard let logData = Data(base64Encoded: logBase64) else {
            throw DualBridgeError.invalidBase64(noteId)
        }

        // Write CRDT log file to disk
        try remoteWriter.writeFakeNoteCRDTLog(noteId: noteId, data: logData)

        // Write activity entry
        try remoteWriter.writeActivityEntry(
            itemType: .note,
            itemId: noteId,
            sequence: 1
        )

        return logData
    }

    /// Create a folder tree on the remote instance and write CRDT log files + activity entry.
    func remoteCreateFolderTree() throws -> Data {
        remoteBridge.invokeMethod("createFolderTree", withArguments: [sd.sdId])

        // Get folder tree state
        guard let stateResult = remoteBridge.invokeMethod("getFolderTreeState", withArguments: [sd.sdId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty else {
            throw DualBridgeError.failedToGetState("folder-tree")
        }

        let timestamp = Date().timeIntervalSince1970 * 1000
        guard let logResult = remoteBridge.invokeMethod(
            "createLogFileFromUpdate",
            withArguments: [stateBase64, timestamp, 1]
        ), let logBase64 = logResult.toString(), !logBase64.isEmpty else {
            throw DualBridgeError.failedToCreateLogFile("folder-tree")
        }

        guard let logData = Data(base64Encoded: logBase64) else {
            throw DualBridgeError.invalidBase64("folder-tree")
        }

        // Write to folders/logs/
        try remoteWriter.writeFakeSingletonCRDTLog(type: "folders", data: logData)

        // Write activity entry
        try remoteWriter.writeActivityEntry(
            itemType: .folder,
            itemId: "0",
            sequence: 1
        )

        return logData
    }

    /// Write a raw activity entry for the remote instance without creating CRDT data.
    /// Useful for testing sync behavior with missing/partial files.
    func remoteWriteActivityEntry(
        itemType: ActivityItemType,
        itemId: String,
        sequence: Int
    ) throws {
        try remoteWriter.writeActivityEntry(
            itemType: itemType,
            itemId: itemId,
            sequence: sequence
        )
    }

    // MARK: - Verification Helpers

    /// Read all activity log entries from the shared SD's activity directory.
    func readAllActivityEntries() throws -> [ActivityLogAssertions.Entry] {
        try ActivityLogAssertions.readAllEntries(dir: sd.activityDir)
    }

    /// Get the remote instance's activity log file URL.
    var remoteActivityLogURL: URL {
        remoteWriter.activityLogURL
    }
}

// MARK: - Errors

enum DualBridgeError: Error, CustomStringConvertible {
    case bridgeBundleNotFound
    case bridgeNotFound
    case failedToGetState(String)
    case failedToCreateLogFile(String)
    case invalidBase64(String)

    var description: String {
        switch self {
        case .bridgeBundleNotFound:
            return "ios-bridge-bundle.js not found in any test bundle"
        case .bridgeNotFound:
            return "NoteCoveBridge not found in JSContext after loading script"
        case .failedToGetState(let id):
            return "Failed to get CRDT state for '\(id)'"
        case .failedToCreateLogFile(let id):
            return "Failed to create log file for '\(id)'"
        case .invalidBase64(let id):
            return "Invalid base64 data for '\(id)'"
        }
    }
}

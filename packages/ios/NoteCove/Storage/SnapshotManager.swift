/**
 * Snapshot Manager
 *
 * Manages filesystem snapshots for cross-device synchronization.
 * Each snapshot captures the full Y.js document state with vector clock
 * for efficient incremental loading.
 *
 * Directory: {SD}/{notes|tasks}/{n1}/{n2}/{itemId}/snapshots/
 * Filename: {profileId}.{instanceId}.{timestamp}.snapshot.zst
 *
 * Benefits:
 * - Enables sync across devices via iCloud/Google Drive
 * - Faster note loading (especially large notes)
 * - Recovery if database is reset
 */

import Foundation
import JavaScriptCore

/// Snapshot file metadata
struct SnapshotFileInfo {
    let filename: String
    let profileId: String?
    let instanceId: String
    let timestamp: Int
}

@MainActor
class SnapshotManager {
    static let shared = SnapshotManager()

    private var profileId: String = ""
    private var instanceId: String = ""

    /// Compression function — injectable for testing. Defaults to ZstdCompression.compress.
    var compress: (Data) throws -> Data = ZstdCompression.compress

    private init() {}

    /// Configure the snapshot manager with profile and instance IDs
    /// - Parameters:
    ///   - profileId: The profile ID (SD ID)
    ///   - instanceId: The instance ID for this device
    func configure(profileId: String, instanceId: String) {
        self.profileId = profileId
        self.instanceId = instanceId
        print("[SnapshotManager] Configured with profileId=\(profileId), instanceId=\(instanceId)")
    }

    // MARK: - Snapshot Writing

    /// Save a snapshot for a note or task to the filesystem
    /// - Parameters:
    ///   - noteId: The note/task ID (must be open in CRDTManager)
    ///   - sdURL: The storage directory URL
    ///   - itemType: "note" or "task" — determines snapshot directory path
    /// - Returns: URL of the written snapshot file, or nil on failure
    func saveSnapshot(noteId: String, sdURL: URL, itemType: String = "note") -> URL? {
        guard !profileId.isEmpty, !instanceId.isEmpty else {
            print("[SnapshotManager] Not configured, skipping snapshot save")
            return nil
        }

        // Get the JS bridge from CRDTManager
        guard let bridge = CRDTManager.shared.getBridge() else {
            print("[SnapshotManager] Bridge not initialized")
            return nil
        }

        // Call the JS bridge to create snapshot binary
        guard let result = bridge.invokeMethod("createSnapshotForFilesystem", withArguments: [noteId, profileId, instanceId]),
              !result.isNull,
              !result.isUndefined,
              let dict = result.toDictionary(),
              let filename = dict["filename"] as? String,
              let base64Data = dict["data"] as? String else {
            print("[SnapshotManager] Failed to create snapshot for note \(noteId)")
            return nil
        }

        // Decode base64 to data
        guard let data = Data(base64Encoded: base64Data) else {
            print("[SnapshotManager] Failed to decode snapshot data for note \(noteId)")
            return nil
        }

        // Get the snapshot directory
        let snapshotDir = getSnapshotDirectory(noteId: noteId, sdURL: sdURL, itemType: itemType)

        // Ensure directory exists
        do {
            try FileManager.default.createDirectory(at: snapshotDir, withIntermediateDirectories: true)
        } catch {
            print("[SnapshotManager] Failed to create snapshot directory: \(error)")
            return nil
        }

        // Compress and write the snapshot file
        let fileURL = snapshotDir.appendingPathComponent(filename)
        guard writeCompressedSnapshot(data: data, to: fileURL, noteId: noteId) else {
            return nil
        }

        print("[SnapshotManager] Saved snapshot: \(filename)")

        // Opportunistically clean up old snapshots after writing
        Task.detached(priority: .utility) { [weak self] in
            await self?.cleanupSnapshotsWithDecay(noteId: noteId, sdURL: sdURL, itemType: itemType)
        }

        return fileURL
    }

    // MARK: - Bridge-decoupled snapshot API

    /// Write a pre-extracted snapshot to disk. Safe to call from MainActor —
    /// no JSContext access required. Bridge data is passed as pre-computed values
    /// extracted on the CRDTActor queue by CRDTManager before spawning a MainActor Task.
    @discardableResult
    func writeSnapshotFile(noteId: String, filename: String, data: Data,
                           sdURL: URL, itemType: String = "note") -> URL? {
        let snapshotDir = getSnapshotDirectory(noteId: noteId, sdURL: sdURL, itemType: itemType)
        do {
            try FileManager.default.createDirectory(at: snapshotDir, withIntermediateDirectories: true)
        } catch {
            print("[SnapshotManager] Failed to create snapshot directory: \(error)")
            return nil
        }
        let fileURL = snapshotDir.appendingPathComponent(filename)
        guard writeCompressedSnapshot(data: data, to: fileURL, noteId: noteId) else { return nil }
        print("[SnapshotManager] Saved snapshot: \(filename)")
        Task.detached(priority: .utility) { [weak self] in
            await self?.cleanupSnapshotsWithDecay(noteId: noteId, sdURL: sdURL, itemType: itemType)
        }
        return fileURL
    }

    // MARK: - Snapshot Reading

    /// Find the best (most recent complete) snapshot for a note
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    /// - Returns: The best snapshot file info, or nil if none found
    func findBestSnapshot(noteId: String, sdURL: URL) -> SnapshotFileInfo? {
        let snapshotDir = getSnapshotDirectory(noteId: noteId, sdURL: sdURL)

        // List files in the directory
        guard let files = try? FileManager.default.contentsOfDirectory(atPath: snapshotDir.path) else {
            return nil
        }

        // Get the JS bridge to parse filenames
        guard let bridge = CRDTManager.shared.getBridge() else {
            print("[SnapshotManager] Bridge not initialized for listing")
            return nil
        }

        // Parse the filenames using the JS bridge
        guard let result = bridge.invokeMethod("listSnapshotFiles", withArguments: [files]),
              !result.isNull,
              !result.isUndefined,
              let parsed = result.toArray() as? [[String: Any]] else {
            return nil
        }

        // Find the first complete snapshot (they're sorted by timestamp descending)
        for item in parsed {
            guard let filename = item["filename"] as? String,
                  let instanceId = item["instanceId"] as? String,
                  let timestamp = item["timestamp"] as? Int else {
                continue
            }

            let profileId = item["profileId"] as? String

            // Check if the snapshot is complete
            let filePath = snapshotDir.appendingPathComponent(filename)
            if isSnapshotComplete(fileURL: filePath, bridge: bridge) {
                return SnapshotFileInfo(
                    filename: filename,
                    profileId: profileId,
                    instanceId: instanceId,
                    timestamp: timestamp
                )
            }
        }

        return nil
    }

    /// Read and parse a snapshot file
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - filename: The snapshot filename
    ///   - sdURL: The storage directory URL
    /// - Returns: Tuple of (vectorClockJson, documentStateBase64) or nil
    func readSnapshot(noteId: String, filename: String, sdURL: URL) -> (vectorClock: String, documentState: String)? {
        let snapshotDir = getSnapshotDirectory(noteId: noteId, sdURL: sdURL)
        let fileURL = snapshotDir.appendingPathComponent(filename)

        // Read the file (decompresses zstd if needed, handles legacy uncompressed)
        guard let data = readSnapshotData(from: fileURL) else {
            print("[SnapshotManager] Failed to read snapshot file: \(filename)")
            return nil
        }

        // Get the JS bridge to parse the snapshot
        guard let bridge = CRDTManager.shared.getBridge() else {
            print("[SnapshotManager] Bridge not initialized for reading")
            return nil
        }

        let base64Data = data.base64EncodedString()

        // Parse the snapshot using the JS bridge
        guard let result = bridge.invokeMethod("parseSnapshotFromFilesystem", withArguments: [base64Data]),
              !result.isNull,
              !result.isUndefined,
              let dict = result.toDictionary(),
              let vectorClock = dict["vectorClock"] as? String,
              let documentState = dict["documentState"] as? String,
              let complete = dict["complete"] as? Bool,
              complete else {
            print("[SnapshotManager] Failed to parse snapshot: \(filename)")
            return nil
        }

        return (vectorClock, documentState)
    }

    /// Find the best snapshot and return its parsed data in a single file read.
    /// Eliminates the double-read of findBestSnapshot() + readSnapshot():
    /// - .snapshot.zst files: always complete, skip status check entirely
    /// - .snapshot files: check status byte natively (byte 5), no JS bridge needed
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    /// - Returns: Tuple of (vectorClockJson, documentStateBase64) or nil
    func findAndReadBestSnapshot(noteId: String, sdURL: URL) -> (vectorClock: String, documentState: String)? {
        let snapshotDir = getSnapshotDirectory(noteId: noteId, sdURL: sdURL)

        guard let files = try? FileManager.default.contentsOfDirectory(atPath: snapshotDir.path) else {
            return nil
        }

        guard let bridge = CRDTManager.shared.getBridge() else {
            print("[SnapshotManager] Bridge not initialized for reading")
            return nil
        }

        // Parse filenames and sort by timestamp (descending) via JS bridge
        guard let result = bridge.invokeMethod("listSnapshotFiles", withArguments: [files]),
              !result.isNull,
              !result.isUndefined,
              let parsed = result.toArray() as? [[String: Any]] else {
            return nil
        }

        for item in parsed {
            guard let filename = item["filename"] as? String else { continue }
            let fileURL = snapshotDir.appendingPathComponent(filename)

            // Read file once (decompresses zstd if needed)
            guard let data = readSnapshotData(from: fileURL) else { continue }

            // For .snapshot.zst: always complete (both desktop and iOS set status=0x01 before writing)
            // For old .snapshot: check status byte natively (byte 5 == 0x01)
            if filename.hasSuffix(".snapshot") && !filename.hasSuffix(".snapshot.zst") {
                guard data.count >= 6, data[5] == 0x01 else { continue }
            }

            // Parse via JS bridge (only once, only for the winning file)
            let base64Data = data.base64EncodedString()
            guard let parseResult = bridge.invokeMethod("parseSnapshotFromFilesystem", withArguments: [base64Data]),
                  !parseResult.isNull,
                  !parseResult.isUndefined,
                  let dict = parseResult.toDictionary(),
                  let vectorClock = dict["vectorClock"] as? String,
                  let documentState = dict["documentState"] as? String,
                  let complete = dict["complete"] as? Bool,
                  complete else { continue }

            print("[SnapshotManager] Found best snapshot: \(filename)")
            return (vectorClock, documentState)
        }

        return nil
    }

    /// Load a note from a filesystem snapshot
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    /// - Returns: true if snapshot was loaded, false if no snapshot available
    func loadNoteFromFilesystemSnapshot(noteId: String, sdURL: URL) -> Bool {
        guard let (vectorClock, documentState) = findAndReadBestSnapshot(noteId: noteId, sdURL: sdURL) else {
            return false
        }

        guard let bridge = CRDTManager.shared.getBridge() else {
            return false
        }

        guard let result = bridge.invokeMethod("loadNoteFromCache", withArguments: [noteId, documentState, vectorClock]),
              result.toBool() else {
            print("[SnapshotManager] Failed to load note from filesystem snapshot")
            return false
        }

        print("[SnapshotManager] Loaded note \(noteId) from filesystem snapshot")
        return true
    }

    // MARK: - Helper Methods

    /// Compress `data` and write it atomically to `fileURL`.
    /// Returns `true` on success, `false` if compression or write fails.
    /// Internal for testing — callers should use `saveSnapshot`.
    internal func writeCompressedSnapshot(data: Data, to fileURL: URL, noteId: String) -> Bool {
        let dataToWrite: Data
        do {
            dataToWrite = try compress(data)
        } catch {
            print("[SnapshotManager] Compression failed for note \(noteId): \(error)")
            return false
        }
        do {
            try SDFileGateway.shared.writeFile(fileURL, dataToWrite)
            return true
        } catch {
            print("[SnapshotManager] Failed to write snapshot for note \(noteId): \(error)")
            return false
        }
    }

    /// Read snapshot data from disk, decompressing if zstd-compressed.
    /// Handles both compressed and legacy uncompressed .snapshot.zst files.
    private func readSnapshotData(from fileURL: URL) -> Data? {
        guard let rawData = try? SDFileGateway.shared.readFile(fileURL) else { return nil }
        if ZstdCompression.isZstdCompressed(rawData) {
            return try? ZstdCompression.decompress(rawData)
        }
        return rawData // Legacy uncompressed
    }

    /// Get the snapshot directory for a note or task using sharding
    /// Path: {SD}/{itemType}s/{n1}/{n2}/{itemId}/snapshots/
    private func getSnapshotDirectory(noteId: String, sdURL: URL, itemType: String = "note") -> URL {
        // Sharding: first char and second char of note ID
        let n1 = String(noteId.prefix(1)).lowercased()
        let n2 = String(noteId.dropFirst().prefix(1)).lowercased()
        let dirName = itemType == "task" ? "tasks" : "notes"

        return sdURL
            .appendingPathComponent(dirName)
            .appendingPathComponent(n1)
            .appendingPathComponent(n2)
            .appendingPathComponent(noteId)
            .appendingPathComponent("snapshots")
    }

    /// Check if a snapshot file is complete (has status byte = 0x01)
    private func isSnapshotComplete(fileURL: URL, bridge: JSValue) -> Bool {
        // Read the file (decompresses zstd if needed, handles legacy uncompressed)
        guard let data = readSnapshotData(from: fileURL) else {
            return false
        }

        let base64Data = data.base64EncodedString()

        // Parse and check complete flag
        guard let result = bridge.invokeMethod("parseSnapshotFromFilesystem", withArguments: [base64Data]),
              !result.isNull,
              !result.isUndefined,
              let dict = result.toDictionary(),
              let complete = dict["complete"] as? Bool else {
            return false
        }

        return complete
    }

    // MARK: - Cleanup with Exponential Decay (Phase 12)

    /// Clean up snapshots using exponential decay algorithm.
    /// Retention policy:
    /// - Most recent snapshot from each (profileId, instanceId) pair
    /// - One snapshot per week for past 4 weeks
    /// - One snapshot per month for past 12 months
    /// - One snapshot per year for older snapshots
    ///
    /// Algorithm is deterministic: all instances will independently select
    /// the same files for deletion, preventing race conditions.
    ///
    /// - Parameters:
    ///   - noteId: The note ID
    ///   - sdURL: The storage directory URL
    ///   - policy: Optional custom retention policy (weeklyForWeeks, monthlyForMonths)
    /// - Returns: Number of snapshots deleted
    @discardableResult
    func cleanupSnapshotsWithDecay(
        noteId: String,
        sdURL: URL,
        itemType: String = "note",
        policy: (weeklyForWeeks: Int, monthlyForMonths: Int)? = nil
    ) -> Int {
        let snapshotDir = getSnapshotDirectory(noteId: noteId, sdURL: sdURL, itemType: itemType)

        // List all snapshot files
        guard let files = try? FileManager.default.contentsOfDirectory(atPath: snapshotDir.path) else {
            return 0
        }

        // Filter to only snapshot files
        let snapshotFiles = files.filter { $0.hasSuffix(".snapshot") || $0.hasSuffix(".snapshot.zst") }

        guard !snapshotFiles.isEmpty else {
            return 0
        }

        // Get the JS bridge
        guard let bridge = CRDTManager.shared.getBridge() else {
            print("[SnapshotManager] Bridge not initialized for cleanup")
            return 0
        }

        // Get current timestamp
        let nowMs = Int(Date().timeIntervalSince1970 * 1000)

        // Build policy argument
        var args: [Any] = [snapshotFiles, nowMs]
        if let policy = policy {
            args.append(["weeklyForWeeks": policy.weeklyForWeeks, "monthlyForMonths": policy.monthlyForMonths])
        }

        // Call JS bridge to determine which files to keep
        guard let result = bridge.invokeMethod("selectSnapshotsForRetention", withArguments: args),
              !result.isNull,
              !result.isUndefined,
              let retainedFiles = result.toArray() as? [String] else {
            print("[SnapshotManager] Failed to determine retention for snapshots")
            return 0
        }

        let retainedSet = Set(retainedFiles)

        // Delete files not in the retained set
        var deletedCount = 0
        for filename in snapshotFiles {
            if !retainedSet.contains(filename) {
                let fileURL = snapshotDir.appendingPathComponent(filename)
                do {
                    try SDFileGateway.shared.deleteFile(fileURL)
                    print("[SnapshotManager] Deleted snapshot: \(filename)")
                    deletedCount += 1
                } catch {
                    print("[SnapshotManager] Failed to delete snapshot \(filename): \(error)")
                }
            }
        }

        if deletedCount > 0 {
            print("[SnapshotManager] Cleaned up \(deletedCount) snapshots for note \(noteId), retained \(retainedSet.count)")
        }

        return deletedCount
    }

    /// Legacy cleanup method - now uses exponential decay
    @available(*, deprecated, message: "Use cleanupSnapshotsWithDecay instead")
    func cleanupOldSnapshots(noteId: String, sdURL: URL, keepCount: Int = 3) {
        // Delegate to new decay-based cleanup
        _ = cleanupSnapshotsWithDecay(noteId: noteId, sdURL: sdURL)
    }
}

// Note: SnapshotManager uses CRDTManager.shared.getBridge() which is already
// implemented in CRDTManager.swift

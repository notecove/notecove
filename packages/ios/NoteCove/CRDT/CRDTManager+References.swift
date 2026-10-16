import Foundation
import JavaScriptCore

/**
 * Reference Support for CRDTManager
 *
 * References are per-item non-singleton CRDTs stored at:
 * {SD}/references/{a}/{b}/{referenceId}/logs/
 *
 * Wave 1: discover and acknowledge CRDT log files written by desktop or other
 * instances so ActivitySync sequence verification works correctly.
 * Full reference read/write UI is planned for a future wave.
 */

extension CRDTManager {

    // MARK: - Reference Path Helpers

    /// Get the sharded directory for a reference.
    /// Format: {SD}/references/{first}/{second}/{referenceId}/
    func getReferenceDirectory(referenceId: String, sdURL: URL) -> URL {
        guard referenceId.count >= 2 else {
            return sdURL.appendingPathComponent("references").appendingPathComponent(referenceId)
        }

        let shard1 = String(referenceId.prefix(1)).lowercased()
        let shard2 = String(referenceId.dropFirst().prefix(1)).lowercased()

        return sdURL
            .appendingPathComponent("references")
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(referenceId)
    }

    // MARK: - Reference Vector Clock

    /// Read the vector clock from a reference's CRDT log files.
    ///
    /// Loads all .crdtlog files for the reference (reusing the note JS bridge
    /// primitives since reference CRDTs use the same binary format), extracts
    /// the vector clock, then closes the doc to free memory.
    ///
    /// - Parameters:
    ///   - referenceId: The reference ID
    ///   - sdURL: The storage directory URL
    /// - Returns: JSON string of the vector clock, or nil if loading failed
    func getReferenceVectorClock(referenceId: String, sdURL: URL) async throws -> String? {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        let refDir = getReferenceDirectory(referenceId: referenceId, sdURL: sdURL)
        let logsDir = refDir.appendingPathComponent("logs")

        guard FileManager.default.fileExists(atPath: logsDir.path) else {
            return nil
        }

        let files: [URL]
        do {
            files = try FileManager.default.contentsOfDirectory(
                at: logsDir,
                includingPropertiesForKeys: nil
            )
        } catch {
            print("[CRDTManager+References] Failed to list logs for \(referenceId): \(error)")
            return nil
        }

        // Use the generic note-doc pipeline (bridge is entity-agnostic)
        bridge.invokeMethod("createNote", withArguments: [referenceId])

        let sortedFiles = files.sorted { $0.lastPathComponent < $1.lastPathComponent }
        for file in sortedFiles {
            let filename = file.lastPathComponent
            guard filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst") else {
                continue
            }

            var data: Data
            do {
                data = try SDFileGateway.shared.readFile(file)
                if filename.hasSuffix(".crdtlog.zst") {
                    data = try ZstdCompression.decompress(data)
                }
            } catch {
                print("[CRDTManager+References] Error reading log file \(filename): \(error)")
                continue
            }

            let base64 = data.base64EncodedString()
            let trackingFilename = filename.hasSuffix(".crdtlog.zst")
                ? String(filename.dropLast(4))
                : filename
            bridge.invokeMethod("applyLogFileWithTracking", withArguments: [referenceId, base64, trackingFilename])

            if let exception = jsContext?.exception {
                print("[CRDTManager+References] Error applying log file \(filename): \(exception)")
                jsContext?.exception = nil
            }
        }

        // Read vector clock before closing
        var vectorClockJson: String? = nil
        if let clockResult = bridge.invokeMethod("getVectorClock", withArguments: [referenceId]),
           let clockString = clockResult.toString(),
           !clockString.isEmpty,
           clockString != "{}" {
            vectorClockJson = clockString
        }

        bridge.invokeMethod("closeNote", withArguments: [referenceId])

        return vectorClockJson
    }
}

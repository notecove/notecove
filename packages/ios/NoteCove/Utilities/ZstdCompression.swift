import Foundation
import zstd

/// Utility for zstd compression/decompression of CRDT log files.
/// Uses the zstd.swift SPM package (wraps facebook/zstd C library).
enum ZstdCompression {

    /// Compress data using zstd.
    /// - Parameter data: Uncompressed data
    /// - Returns: Compressed data
    static func compress(_ data: Data) throws -> Data {
        return try ZStd.compress(data)
    }

    /// Decompress zstd-compressed data.
    /// - Parameter data: Compressed data
    /// - Returns: Decompressed data (may be empty for valid zero-content frames)
    static func decompress(_ data: Data) throws -> Data {
        do {
            return try ZStd.decompress(data)
        } catch {
            // ZStd.decompress throws ZStdOutOfMemoryError("Can't allocate memory in size: 0")
            // when the frame decompresses to 0 bytes (valid empty compressed log).
            // The `requiredSize` property is internal to the package so we match on the message.
            if error.localizedDescription == "Can't allocate memory in size: 0" {
                return Data()
            }
            throw error
        }
    }

    /// Check if data starts with the zstd magic number (0xFD2FB528).
    /// - Parameter data: Data to check
    /// - Returns: true if data appears to be zstd-compressed
    static func isZstdCompressed(_ data: Data) -> Bool {
        guard data.count >= 4 else { return false }
        return data[data.startIndex] == 0x28
            && data[data.startIndex + 1] == 0xB5
            && data[data.startIndex + 2] == 0x2F
            && data[data.startIndex + 3] == 0xFD
    }
}

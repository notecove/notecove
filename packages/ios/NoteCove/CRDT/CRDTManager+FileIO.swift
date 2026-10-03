import Foundation
import JavaScriptCore

// MARK: - File I/O Operations
extension CRDTManager {
    // MARK: - File I/O Callbacks

    /// Register Swift callbacks for JavaScript file I/O operations
    func registerFileIOCallbacks(in context: JSContext) {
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

    }

    // MARK: - Path Resolution

    /// Convert a simple glob pattern to regex
    nonisolated func globToRegex(_ pattern: String) -> String {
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
    nonisolated func resolveSecurityScopedPath(_ path: String) -> URL? {
        // If it's an absolute path within the storage directory, use that
        // Access StorageDirectoryManager.sharedForCRDT directly (nonisolated(unsafe) static)
        // to avoid crossing actor isolation boundary from this nonisolated method.
        if let activeDir = StorageDirectoryManager.sharedForCRDT?.concurrentActiveDirectory,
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

    // MARK: - Log File Operations

    /// Find an existing appendable log file for this profile+instance
    /// Returns nil if no appendable file exists
    func findAppendableLogFile(in logsDir: URL, profileId: String, instanceId: String) throws -> URL? {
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
    /// - Has no torn final record
    /// - Is under the rotation size limit
    nonisolated func isLogFileAppendable(_ fileURL: URL) throws -> Bool {
        let fm = FileManager.default

        // Check file size
        let attributes = try fm.attributesOfItem(atPath: fileURL.path)
        guard let fileSize = attributes[.size] as? Int else { return false }

        // File must be at least the header size (5 bytes) — header-only files
        // (crash artifacts from desktop) are valid and appendable at offset 5.
        guard fileSize >= logHeaderSize else { return false }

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

        // A torn final record (crash mid-append) overshoots the end of the file. Appending after
        // it would write at the real EOF while recorded offsets point at the start of the torn
        // record, so every later vector-clock offset would drift. Start a new file instead.
        guard offset == bytes.count else { return false }

        // File is valid and not terminated
        return true
    }

    /// Decode a LEB128 varint from bytes
    /// Returns (value, bytesRead)
    nonisolated func decodeVarint(_ bytes: [UInt8], offset: Int) -> (Int, Int) {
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
    func isCrdtLogFile(_ filename: String) -> Bool {
        return filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst")
    }

    /// Read a log file, transparently decompressing .crdtlog.zst files
    func readLogFileData(at url: URL) throws -> Data {
        let data = try Data(contentsOf: url)
        if url.lastPathComponent.hasSuffix(".crdtlog.zst") {
            return try ZstdCompression.decompress(data)
        }
        return data
    }

    /// Compress any finished (non-appendable) log files in a directory.
    /// Called after rotation (creating a new log file) to compress old ones.
    /// Errors are logged but do not propagate — the original file is preserved on failure.
    nonisolated func compressFinishedLogFiles(in logsDir: URL, profileId: String, instanceId: String) {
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

            // Delete 0-byte files instead of compressing them — they are corrupt (no NCLG header)
            // and compressing them produces a 9-byte zstd file that looks valid but contains
            // no CRDT data, breaking the append cycle for subsequent saves.
            let fileSize = (try? fm.attributesOfItem(atPath: file.path)[.size] as? Int) ?? -1
            if fileSize == 0 {
                try? fm.removeItem(at: file)
                print("[CRDTManager] Deleted 0-byte log file (corrupt): \(filename)")
                continue
            }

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
    func appendToLogFile(at fileURL: URL, updateBase64: String, timestamp: Int, sequence: Int) throws {
        guard let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Guard: JS bridge functions return "ERROR:..." strings on failure instead of throwing.
        // Reject such values here — the last line of defense before corrupt data reaches disk.
        if updateBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(updateBase64.dropFirst("ERROR:".count)))
        }

        // Create just the record (no header)
        guard let recordResult = bridge.invokeMethod("createLogRecordFromUpdate", withArguments: [updateBase64, timestamp, sequence]),
              let recordBase64 = recordResult.toString() else {
            throw CRDTError.javaScriptError("Failed to create log record")
        }

        if recordBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(recordBase64.dropFirst("ERROR:".count)))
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
    func createNewLogFile(in logsDir: URL, profileId: String, instanceId: String, timestamp: Int, updateBase64: String, sequence: Int) throws {
        guard let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Guard: JS bridge functions return "ERROR:..." strings on failure instead of throwing.
        // Reject such values here — the last line of defense before corrupt data reaches disk.
        if updateBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(updateBase64.dropFirst("ERROR:".count)))
        }

        guard let filenameResult = bridge.invokeMethod("generateLogFilename", withArguments: [profileId, instanceId, timestamp]),
              let filename = filenameResult.toString() else {
            throw CRDTError.javaScriptError("Failed to generate folder log filename")
        }

        if filename.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(filename.dropFirst("ERROR:".count)))
        }

        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [updateBase64, timestamp, sequence]),
              let logDataBase64 = logDataResult.toString() else {
            throw CRDTError.javaScriptError("Failed to create folder log file")
        }

        // Surface JS-side exceptions thrown inside createLogFileFromUpdate.
        // Without this, JavaScriptCore swallows the exception, the bridge call
        // returns "undefined", and we'd misreport the failure as invalidBase64.
        if let exception = bridge.context.exception {
            let message = exception.toString() ?? "Unknown JS error"
            bridge.context.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        if logDataBase64.hasPrefix("ERROR:") {
            throw CRDTError.javaScriptError(String(logDataBase64.dropFirst("ERROR:".count)))
        }

        guard let logData = Data(base64Encoded: logDataBase64) else {
            throw CRDTError.invalidBase64
        }

        let fileURL = logsDir.appendingPathComponent(filename)
        try logData.write(to: fileURL)
    }
}

// MARK: - File I/O helpers (free functions — called from Task.detached, outside actor isolation)

/// Prepare log files for the JavaScript bridge (returns array of {path, base64} objects)
func prepareLogFilesForBridge(logsDir: URL) throws -> [[String: String]] {
    let fm = FileManager.default
    guard fm.fileExists(atPath: logsDir.path) else { return [] }

    let files = try fm.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: nil)
        .filter { url in
            let filename = url.lastPathComponent
            return filename.hasSuffix(".crdtlog") || filename.hasSuffix(".crdtlog.zst")
        }
        .sorted { $0.lastPathComponent < $1.lastPathComponent }

    var result: [[String: String]] = []
    for file in files {
        var data = try Data(contentsOf: file)

        // Decompress .zst files
        if file.lastPathComponent.hasSuffix(".crdtlog.zst") {
            data = try ZstdCompression.decompress(data)
        }

        // Skip empty log files — they contribute nothing to document state and
        // the JS bridge cannot handle a zero-length buffer (allocates size: 0).
        guard !data.isEmpty else { continue }

        result.append([
            "path": file.path,
            "base64": data.base64EncodedString()
        ])
    }

    return result
}

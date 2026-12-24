import Foundation

/// Writes pending shares for the macOS share extension.
/// Uses ~/Library/Application Support/NoteCove/pending-shares/ (no app group needed
/// since the Electron app is non-sandboxed and can read arbitrary paths).
enum MacPendingShareWriter {

    static let appSupportName = "NoteCove"

    static func write(pendingShare: PendingShare) throws {
        let dir = try pendingSharesDirectory()
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let fileURL = dir.appendingPathComponent("\(pendingShare.id).json")
        let data = try JSONEncoder().encode(pendingShare)
        try data.write(to: fileURL)
    }

    /// Returns true if at least one pending share is waiting to be processed.
    static func hasPendingShares() -> Bool {
        guard let dir = try? pendingSharesDirectory(),
              FileManager.default.fileExists(atPath: dir.path),
              let files = try? FileManager.default.contentsOfDirectory(atPath: dir.path)
        else { return false }
        return files.contains { $0.hasSuffix(".json") }
    }

    static func pendingSharesDirectory() throws -> URL {
        let appSupport = try FileManager.default.url(
            for: .applicationSupportDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )
        return appSupport.appendingPathComponent(appSupportName).appendingPathComponent("pending-shares")
    }
}

/**
 * CloudDownloadWaiter
 *
 * Polls a directory for iCloud download completion, reporting progress via a callback.
 * Injected `getPendingCount` closure enables unit testing without real iCloud.
 */

import Foundation

struct CloudDownloadWaiter {
    private let getPendingCount: (URL) -> Int

    init(getPendingCount: @escaping (URL) -> Int = iCloudFileHelper.pendingDownloadCount(in:)) {
        self.getPendingCount = getPendingCount
    }

    /// Wait for all files in a directory to be downloaded from iCloud.
    /// - Parameters:
    ///   - directory: The directory to watch
    ///   - timeout: Maximum time to wait (default 60s)
    ///   - pollInterval: How often to check (default 0.5s)
    ///   - onCount: Called each poll with the current pending count (including 0 on success)
    /// - Returns: `true` if all files downloaded, `false` if timed out
    @MainActor
    func wait(
        directory: URL,
        timeout: TimeInterval = 60,
        pollInterval: TimeInterval = 0.5,
        onCount: (Int) -> Void
    ) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            let count = getPendingCount(directory)
            onCount(count)
            if count == 0 { return true }
            try? await Task.sleep(nanoseconds: UInt64(pollInterval * 1_000_000_000))
        }
        return false
    }
}

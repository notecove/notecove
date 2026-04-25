import Foundation
import Combine

/// Manages downloading and keeping iCloud files available locally for SDs
/// with keepDownloaded enabled. Enumerates all relevant subdirectories
/// (excluding media/) and triggers iCloud downloads.
@MainActor
final class KeepDownloadedService: ObservableObject {
    static let shared = KeepDownloadedService()

    /// Subdirectories to download (excludes media/)
    static let includedSubdirectories = ["notes", "folders", "tasks", "projects", "activity", "profiles"]

    /// Minimum seconds between automatic refreshAll() calls
    static let throttleInterval: TimeInterval = 30 * 60

    /// Current download progress
    @Published private(set) var totalFiles: Int = 0
    @Published private(set) var downloadedFiles: Int = 0
    @Published private(set) var isDownloading: Bool = false

    /// Time of the last successful refreshAll() run (nil if never run)
    var lastRefreshTime: Date?

    /// Injectable time source for testing
    var currentDate: () -> Date = { Date() }

    private init() {}

    // MARK: - Public API

    /// Download all files for a storage directory (except media/)
    func downloadAll(for sdURL: URL) async {
        isDownloading = true
        let files = KeepDownloadedService.enumerateAllFiles(in: sdURL)
        totalFiles = files.count
        downloadedFiles = 0

        for file in files {
            if iCloudFileHelper.isAvailableLocally(file) {
                downloadedFiles += 1
            } else {
                iCloudFileHelper.startDownloadIfNeeded(file)
                downloadedFiles += 1
            }
            // Yield to avoid blocking the main thread on large SDs
            await Task.yield()
        }
        isDownloading = false
    }

    /// Re-download evicted files for all SDs with keepDownloaded enabled.
    /// Throttled: skips if called within throttleInterval of the last run.
    func refreshAll() async {
        let now = currentDate()
        if let last = lastRefreshTime, now.timeIntervalSince(last) < Self.throttleInterval {
            return
        }
        await performRefresh(at: now)
    }

    /// Re-download evicted files immediately, bypassing the throttle.
    func forceRefreshAll() async {
        await performRefresh(at: currentDate())
    }

    private func performRefresh(at date: Date) async {
        lastRefreshTime = date
        let manager = StorageDirectoryManager.shared
        let keepDownloadedSDs = manager.registeredDirectories.filter { $0.keepDownloaded }

        for sd in keepDownloadedSDs {
            guard let url = sd.url else { continue }
            await downloadAll(for: url)
        }
    }

    // MARK: - Static Helpers (testable)

    /// Returns the downloadable subdirectory URLs for an SD
    static func downloadableSubdirectories(for sdURL: URL) -> [URL] {
        includedSubdirectories.compactMap { dirName in
            let url = sdURL.appendingPathComponent(dirName)
            var isDir: ObjCBool = false
            if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir), isDir.boolValue {
                return url
            }
            return nil
        }
    }

    /// Recursively enumerate all files in the downloadable subdirectories of an SD
    static func enumerateAllFiles(in sdURL: URL) -> [URL] {
        var allFiles: [URL] = []
        let subdirs = downloadableSubdirectories(for: sdURL)

        for subdir in subdirs {
            if let enumerator = FileManager.default.enumerator(
                at: subdir,
                includingPropertiesForKeys: [.isRegularFileKey],
                options: [.skipsHiddenFiles]
            ) {
                for case let fileURL as URL in enumerator {
                    var isDir: ObjCBool = false
                    if FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDir), !isDir.boolValue {
                        allFiles.append(fileURL)
                    }
                }
            }
        }

        return allFiles
    }
}

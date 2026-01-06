import Foundation
import Combine
import UIKit

/// Manages access to storage directories (SDs) for NoteCove
/// Handles security-scoped bookmarks, file access, and SD validation
@MainActor
final class StorageDirectoryManager: ObservableObject {
    /// Shared instance
    static let shared = StorageDirectoryManager()

    /// The currently active storage directory
    @Published private(set) var activeDirectory: StorageDirectoryInfo?

    /// Whether we currently have access to the storage directory
    @Published private(set) var hasAccess: Bool = false

    /// Error state if access failed
    @Published private(set) var accessError: StorageDirectoryError?

    /// Currently accessing security-scoped resource
    private var isAccessingSecurityScopedResource = false

    private init() {}

    // MARK: - Public API

    /// Set the active storage directory from a URL (e.g., from folder picker)
    /// - Parameter url: The URL from the document picker
    /// - Throws: StorageDirectoryError if validation fails
    func setActiveDirectory(from url: URL) async throws {
        NSLog("[StorageDirectoryManager] setActiveDirectory called with URL: %@", url.path)

        // Start accessing security-scoped resource
        guard url.startAccessingSecurityScopedResource() else {
            NSLog("[StorageDirectoryManager] startAccessingSecurityScopedResource FAILED")
            throw StorageDirectoryError.accessDenied
        }
        NSLog("[StorageDirectoryManager] startAccessingSecurityScopedResource succeeded")

        try await setActiveDirectoryAfterAccess(from: url)
    }

    /// Set the active storage directory after security access has already been granted
    /// - Parameter url: The URL from the document picker (must already have security access)
    /// - Throws: StorageDirectoryError if validation fails
    func setActiveDirectoryAfterAccess(from url: URL) async throws {

        // Keep access open - we'll maintain it for the duration of the session
        isAccessingSecurityScopedResource = true

        // Validate the directory (async to avoid blocking main thread)
        let info = try await validateStorageDirectoryAsync(at: url)

        // Create and save bookmark
        let bookmarkData = try createBookmark(for: url)
        saveBookmark(bookmarkData, for: info.id)

        // Set as active
        activeDirectory = info
        hasAccess = true
        accessError = nil

        // Save as active SD
        UserDefaults.standard.set(info.id, forKey: "activeStorageDirectoryId")

        // Configure activity logger with proper profile ID (not SD ID!)
        ActivityLogger.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)

        // Configure activity monitor to detect changes from other instances
        configureActivityMonitor(sdURL: url)

        // Write profile presence file to SD
        await writeProfilePresence(to: url, sdId: info.id)
    }

    /// Restore access to the previously active storage directory
    /// Call this on app launch
    func restoreAccess() {
        guard let activeId = UserDefaults.standard.string(forKey: "activeStorageDirectoryId"),
              let bookmarkData = loadBookmark(for: activeId) else {
            hasAccess = false
            return
        }

        do {
            var isStale = false
            let url = try URL(resolvingBookmarkData: bookmarkData,
                              options: [],
                              relativeTo: nil,
                              bookmarkDataIsStale: &isStale)

            if isStale {
                // Bookmark is stale - need user to re-select
                accessError = .bookmarkStale
                hasAccess = false
                return
            }

            // Start accessing the security-scoped resource
            guard url.startAccessingSecurityScopedResource() else {
                accessError = .accessDenied
                hasAccess = false
                return
            }
            isAccessingSecurityScopedResource = true

            // Validate and restore
            let info = try validateStorageDirectory(at: url)
            activeDirectory = info
            hasAccess = true
            accessError = nil

            // Configure activity logger with proper profile ID (not SD ID!)
            ActivityLogger.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)

            // Configure activity monitor to detect changes from other instances
            configureActivityMonitor(sdURL: url)

            // Write/update profile presence file to SD
            Task {
                await writeProfilePresence(to: url, sdId: info.id)
            }

        } catch let error as StorageDirectoryError {
            accessError = error
            hasAccess = false
        } catch {
            accessError = .unknown(error)
            hasAccess = false
        }
    }

    /// Stop accessing the security-scoped resource
    /// Call this when the app goes to background
    func releaseAccess() {
        if isAccessingSecurityScopedResource, let url = activeDirectory?.url {
            url.stopAccessingSecurityScopedResource()
            isAccessingSecurityScopedResource = false
        }
        hasAccess = false

        // Stop activity monitoring when releasing access
        ActivityMonitor.shared.stopPolling()
    }

    /// Configure ActivityMonitor to detect changes from other instances
    /// - Parameter sdURL: The storage directory URL
    private func configureActivityMonitor(sdURL: URL) {
        let activityDir = sdURL.appendingPathComponent("activity")
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id

        // Configure the monitor
        ActivityMonitor.shared.configure(
            activityDir: activityDir,
            ownInstanceId: instanceId,
            ownProfileId: profileId
        )

        // Set up callback to sync changed notes
        ActivityMonitor.shared.onNotesChanged = { noteIds in
            Task {
                await BackgroundSyncService.shared.syncChangedNotes(Array(noteIds), fromOtherInstance: true)
            }
        }

        // Start polling
        ActivityMonitor.shared.startPolling()

        print("[StorageDirectoryManager] ActivityMonitor configured for \(activityDir.path)")
    }

    /// Resume access after app returns to foreground
    func resumeAccess() {
        guard let info = activeDirectory else { return }

        if let url = info.url, url.startAccessingSecurityScopedResource() {
            isAccessingSecurityScopedResource = true
            hasAccess = true
            accessError = nil

            // Resume activity monitoring
            ActivityMonitor.shared.startPolling()
        } else {
            accessError = .accessDenied
            hasAccess = false
        }
    }

    /// Clear the active directory (for resetting/re-onboarding)
    func clearActiveDirectory() {
        releaseAccess()
        if let id = activeDirectory?.id {
            removeBookmark(for: id)
        }
        activeDirectory = nil
        UserDefaults.standard.removeObject(forKey: "activeStorageDirectoryId")
    }

    // MARK: - File Operations

    /// List all note IDs in the storage directory
    func listNoteIds() throws -> [String] {
        guard let url = activeDirectory?.url, hasAccess else {
            throw StorageDirectoryError.notAccessible
        }

        let notesDir = url.appendingPathComponent("notes")
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            return []
        }

        let contents = try FileManager.default.contentsOfDirectory(
            at: notesDir,
            includingPropertiesForKeys: [.isDirectoryKey],
            options: [.skipsHiddenFiles]
        )

        // Each note is a directory named with its ID
        return contents.compactMap { url in
            var isDirectory: ObjCBool = false
            if FileManager.default.fileExists(atPath: url.path, isDirectory: &isDirectory),
               isDirectory.boolValue {
                return url.lastPathComponent
            }
            return nil
        }
    }

    /// Get the path to a note's directory
    func noteDirectory(for noteId: String) -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return url.appendingPathComponent("notes").appendingPathComponent(noteId)
    }

    /// Get the path to the folders CRDT directory
    func foldersDirectory() -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return url.appendingPathComponent("folders")
    }

    /// Get the path to the media directory
    func mediaDirectory() -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return url.appendingPathComponent("media")
    }

    /// Get the path to the activity directory
    func activityDirectory() -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return url.appendingPathComponent("activity")
    }

    // MARK: - Private Helpers

    /// Write profile presence file to SD for cross-device identification
    /// Format matches desktop: {SD}/profiles/{profileId}.json
    private func writeProfilePresence(to sdURL: URL, sdId: String) async {
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id

        let profilesDir = sdURL.appendingPathComponent("profiles")
        let presenceFile = profilesDir.appendingPathComponent("\(profileId).json")

        // Create profiles directory if needed
        do {
            try FileManager.default.createDirectory(at: profilesDir, withIntermediateDirectories: true)
        } catch {
            NSLog("[StorageDirectoryManager] Failed to create profiles directory: %@", error.localizedDescription)
            return
        }

        // Get device info
        let hostname = ProcessInfo.processInfo.hostName
        let platform = "ios"
        let appVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "unknown"

        // Build presence data matching desktop format
        let presence: [String: Any] = [
            "profileId": profileId,
            "instanceId": instanceId,
            "profileName": "iOS",
            "user": "ios-user",
            "username": UIDevice.current.name,
            "hostname": hostname,
            "platform": platform,
            "appVersion": appVersion,
            "lastUpdated": Int(Date().timeIntervalSince1970 * 1000)
        ]

        do {
            let data = try JSONSerialization.data(withJSONObject: presence, options: [.prettyPrinted, .sortedKeys])
            try data.write(to: presenceFile)
            NSLog("[StorageDirectoryManager] Wrote profile presence: %@", presenceFile.path)
        } catch {
            NSLog("[StorageDirectoryManager] Failed to write profile presence: %@", error.localizedDescription)
        }
    }

    /// Async version of validateStorageDirectory that doesn't block the main thread
    private func validateStorageDirectoryAsync(at url: URL) async throws -> StorageDirectoryInfo {
        NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: checking URL %@", url.path)

        // Check SD_ID file - it might be an iCloud placeholder
        let sdIdURL = url.appendingPathComponent("SD_ID")
        NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: checking SD_ID at %@", sdIdURL.path)

        // First, list directory contents to see what files exist (including iCloud placeholders)
        var foundSdIdInListing = false
        do {
            let contents = try FileManager.default.contentsOfDirectory(
                at: url,
                includingPropertiesForKeys: [.isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey],
                options: []
            )
            let fileNames = contents.map { $0.lastPathComponent }
            NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: directory contents = %@", fileNames.joined(separator: ", "))

            foundSdIdInListing = fileNames.contains("SD_ID")
            NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID found in listing = %d", foundSdIdInListing ? 1 : 0)
        } catch {
            NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: failed to list directory: %@", error.localizedDescription)
        }

        // Check if file exists locally
        var fileExists = FileManager.default.fileExists(atPath: sdIdURL.path)
        NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: fileExists = %d", fileExists ? 1 : 0)

        // If file is in listing but not downloaded, trigger download
        if foundSdIdInListing && !fileExists {
            NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID is iCloud placeholder, triggering download")
            do {
                try FileManager.default.startDownloadingUbiquitousItem(at: sdIdURL)
            } catch {
                NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: startDownloadingUbiquitousItem failed: %@", error.localizedDescription)
            }

            // Wait for download asynchronously (up to 5 seconds)
            for i in 0..<50 {
                try await Task.sleep(nanoseconds: 100_000_000) // 100ms
                if FileManager.default.fileExists(atPath: sdIdURL.path) {
                    NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID downloaded after %d retries", i)
                    fileExists = true
                    break
                }
            }
        }

        // Final check
        guard fileExists else {
            if foundSdIdInListing {
                NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID exists in listing but not downloaded yet")
                throw StorageDirectoryError.notAccessible
            }
            NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID file NOT FOUND")
            throw StorageDirectoryError.notStorageDirectory
        }

        NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID file exists and accessible")

        // Read SD_ID
        let sdId = try String(contentsOf: sdIdURL, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
        NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID content = '%@'", sdId)
        guard !sdId.isEmpty else {
            NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID is EMPTY")
            throw StorageDirectoryError.invalidSdId
        }

        // Skip SD-TYPE reading for now - it's optional and reading can block on iCloud files
        // TODO: Add proper async file reading with NSFileCoordinator for iCloud files
        let sdType = "local"

        return StorageDirectoryInfo(
            id: sdId,
            type: sdType,
            url: url,
            name: url.lastPathComponent
        )
    }

    private func validateStorageDirectory(at url: URL) throws -> StorageDirectoryInfo {
        NSLog("[StorageDirectoryManager] validateStorageDirectory: checking URL %@", url.path)

        // Check SD_ID file - it might be an iCloud placeholder that fileExists doesn't see
        let sdIdURL = url.appendingPathComponent("SD_ID")
        NSLog("[StorageDirectoryManager] validateStorageDirectory: checking SD_ID at %@", sdIdURL.path)

        // First, list directory contents to see what files exist (including iCloud placeholders)
        var foundSdIdInListing = false
        do {
            let contents = try FileManager.default.contentsOfDirectory(
                at: url,
                includingPropertiesForKeys: [.isUbiquitousItemKey, .ubiquitousItemDownloadingStatusKey],
                options: []
            )
            let fileNames = contents.map { $0.lastPathComponent }
            NSLog("[StorageDirectoryManager] validateStorageDirectory: directory contents = %@", fileNames.joined(separator: ", "))

            // Check if SD_ID is in the listing (even if it's an iCloud placeholder)
            foundSdIdInListing = fileNames.contains("SD_ID")
            NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID found in listing = %d", foundSdIdInListing ? 1 : 0)
        } catch {
            NSLog("[StorageDirectoryManager] validateStorageDirectory: failed to list directory: %@", error.localizedDescription)
        }

        // Check iCloud download status
        let downloadStatus = iCloudFileHelper.downloadStatus(for: sdIdURL)
        NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID download status = %@", String(describing: downloadStatus))

        // Also check with fileExists
        let fileExists = FileManager.default.fileExists(atPath: sdIdURL.path)
        NSLog("[StorageDirectoryManager] validateStorageDirectory: fileExists = %d", fileExists ? 1 : 0)

        // If file is in listing but not downloaded, trigger download
        if foundSdIdInListing && !fileExists {
            NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID is iCloud placeholder, triggering download")
            do {
                try FileManager.default.startDownloadingUbiquitousItem(at: sdIdURL)
            } catch {
                NSLog("[StorageDirectoryManager] validateStorageDirectory: startDownloadingUbiquitousItem failed: %@", error.localizedDescription)
            }

            // Wait for download (SD_ID is tiny, should be fast)
            var retries = 0
            while retries < 30 { // 3 seconds max
                if FileManager.default.fileExists(atPath: sdIdURL.path) {
                    NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID downloaded after %d retries", retries)
                    break
                }
                Thread.sleep(forTimeInterval: 0.1)
                retries += 1
            }
        }

        // Final check
        guard FileManager.default.fileExists(atPath: sdIdURL.path) else {
            if foundSdIdInListing {
                NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID exists in listing but not downloaded yet - please wait for iCloud sync")
                // More descriptive error for iCloud sync in progress
                throw StorageDirectoryError.notAccessible
            }
            NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID file NOT FOUND")
            throw StorageDirectoryError.notStorageDirectory
        }

        NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID file exists and accessible")

        // Read SD_ID
        let sdId = try String(contentsOf: sdIdURL, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)
        NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID content = '%@'", sdId)
        guard !sdId.isEmpty else {
            NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID is EMPTY")
            throw StorageDirectoryError.invalidSdId
        }

        // Read SD-TYPE (optional, defaults to "local")
        var sdType = "local"
        let sdTypeURL = url.appendingPathComponent("SD-TYPE")

        // Check if SD-TYPE exists and trigger download if needed
        var sdTypeFileNames: [String] = []
        do {
            let contents = try FileManager.default.contentsOfDirectory(at: url, includingPropertiesForKeys: nil, options: [])
            sdTypeFileNames = contents.map { $0.lastPathComponent }
        } catch {}

        if sdTypeFileNames.contains("SD-TYPE") {
            if !FileManager.default.fileExists(atPath: sdTypeURL.path) {
                try? FileManager.default.startDownloadingUbiquitousItem(at: sdTypeURL)
                Thread.sleep(forTimeInterval: 0.5) // Brief wait
            }
            sdType = (try? String(contentsOf: sdTypeURL, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines)) ?? "local"
        }
        NSLog("[StorageDirectoryManager] validateStorageDirectory: SD-TYPE = '%@'", sdType)

        return StorageDirectoryInfo(
            id: sdId,
            type: sdType,
            url: url,
            name: url.lastPathComponent
        )
    }

    private func createBookmark(for url: URL) throws -> Data {
        do {
            return try url.bookmarkData(
                options: .minimalBookmark,
                includingResourceValuesForKeys: nil,
                relativeTo: nil
            )
        } catch {
            throw StorageDirectoryError.bookmarkCreationFailed(error)
        }
    }

    private func saveBookmark(_ data: Data, for sdId: String) {
        UserDefaults.standard.set(data, forKey: "sd_bookmark_\(sdId)")
    }

    private func loadBookmark(for sdId: String) -> Data? {
        UserDefaults.standard.data(forKey: "sd_bookmark_\(sdId)")
    }

    private func removeBookmark(for sdId: String) {
        UserDefaults.standard.removeObject(forKey: "sd_bookmark_\(sdId)")
    }

    // MARK: - Testing Helpers

    #if DEBUG
    /// Set a test directory for unit testing purposes
    func setTestDirectory(url: URL, id: String) {
        let info = StorageDirectoryInfo(id: id, type: "local", url: url, name: "Test SD")
        activeDirectory = info
        hasAccess = true
    }

    /// Clear the test directory
    func clearTestDirectory() {
        activeDirectory = nil
        hasAccess = false
    }
    #endif
}

// MARK: - Supporting Types

/// Information about a storage directory
struct StorageDirectoryInfo: Identifiable {
    let id: String      // SD_ID value
    let type: String    // SD-TYPE value (e.g., "local", "icloud")
    let url: URL?       // File URL (nil if access lost)
    let name: String    // Display name (folder name)
}

/// Errors that can occur when working with storage directories
enum StorageDirectoryError: LocalizedError {
    case notStorageDirectory
    case invalidSdId
    case accessDenied
    case notAccessible
    case bookmarkStale
    case bookmarkCreationFailed(Error)
    case iCloudNotConfigured
    case folderNotFound
    case unknown(Error)

    var errorDescription: String? {
        switch self {
        case .notStorageDirectory:
            return "This folder is not a NoteCove storage directory. Please select a folder that contains SD_ID."
        case .invalidSdId:
            return "The storage directory has an invalid or empty SD_ID."
        case .accessDenied:
            return "Cannot access this folder. Please grant permission and try again."
        case .notAccessible:
            return "Storage directory is not currently accessible."
        case .bookmarkStale:
            return "Access to the storage directory has expired. Please select it again."
        case .bookmarkCreationFailed(let error):
            return "Failed to save folder access: \(error.localizedDescription)"
        case .iCloudNotConfigured:
            return "iCloud Drive is not configured. Please enable iCloud Drive in Settings."
        case .folderNotFound:
            return "The selected folder no longer exists."
        case .unknown(let error):
            return "An unexpected error occurred: \(error.localizedDescription)"
        }
    }

    /// Recovery suggestion for user
    var recoverySuggestion: String? {
        switch self {
        case .notStorageDirectory:
            return "Select your NoteCove storage folder (contains SD_ID file)"
        case .accessDenied, .notAccessible:
            return "Tap 'Select Folder Again' to grant access"
        case .bookmarkStale:
            return "Tap 'Select Folder Again' to refresh access"
        case .iCloudNotConfigured:
            return "Go to Settings > Apple Account > iCloud > iCloud Drive"
        case .folderNotFound:
            return "The folder may have been moved or deleted"
        default:
            return nil
        }
    }
}

import Foundation
import Combine
import UIKit

/// Manages access to storage directories (SDs) for NoteCove
/// Handles security-scoped bookmarks, file access, and SD validation
/// Supports multiple registered SDs with one "active" (focused) SD
@MainActor
final class StorageDirectoryManager: ObservableObject {
    /// Shared instance
    static let shared = StorageDirectoryManager()

    /// nonisolated(unsafe) reference to the singleton for use from non-MainActor
    /// contexts (e.g., CRDTManager actor). Set in init() before any concurrent use.
    /// Thread-safety: written once during app init, read-only thereafter.
    nonisolated(unsafe) static var sharedForCRDT: StorageDirectoryManager? = nil

    // MARK: - Concurrent Read Support (for CRDT actor)

    /// Lock protecting the concurrent-safe snapshots below.
    private let snapshotLock = NSLock()

    /// Concurrent-safe snapshot of registeredDirectories.
    /// nonisolated(unsafe): written on main thread under snapshotLock,
    /// read from CRDT actor queue under same lock. StorageDirectoryInfo is a
    /// value type — copies are safe.
    nonisolated(unsafe) private var _registeredSnapshot: [StorageDirectoryInfo] = []

    /// Concurrent-safe snapshot of activeDirectory.
    /// Same thread-safety guarantees as _registeredSnapshot.
    nonisolated(unsafe) private var _activeSnapshot: StorageDirectoryInfo?

    // MARK: - Published Properties

    /// All registered storage directories
    @Published private(set) var registeredDirectories: [StorageDirectoryInfo] = [] {
        didSet {
            let v = registeredDirectories
            snapshotLock.withLock { _registeredSnapshot = v }
        }
    }

    /// The currently active (focused) storage directory
    /// This is used for note creation context and legacy compatibility
    @Published private(set) var activeDirectory: StorageDirectoryInfo? {
        didSet {
            let v = activeDirectory
            snapshotLock.withLock { _activeSnapshot = v }
        }
    }

    /// Whether we currently have access to at least one storage directory
    @Published private(set) var hasAccess: Bool = false

    /// Whether DB has storage directory records (set early, before access is restored).
    /// Used to show the notes list from DB cache while bookmark access is being restored.
    @Published private(set) var hasStorageDirectories: Bool = false

    /// Error state if access failed
    @Published private(set) var accessError: StorageDirectoryError?

    /// Registered SDs whose folder couldn't be reached on the last restore (moved, deleted, stale
    /// bookmark). The user is offered to remove them from this device (GH #42).
    @Published private(set) var unavailableDirectories: [UnavailableSD] = []

    /// Tracks which SDs are currently accessing security-scoped resources
    private var accessingSDs: Set<String> = []

    /// Timer for periodic profile presence refresh
    private var profilePresenceRefreshTimer: Timer?

    private init() {
        // Set up periodic profile presence refresh (every 5 minutes)
        startProfilePresenceRefresh()
        // Set nonisolated reference for CRDTManager actor access
        Self.sharedForCRDT = self
    }

    // MARK: - Public API

    /// Register a storage directory from a URL (e.g., from folder picker)
    /// Also sets it as the active (focused) directory
    /// - Parameter url: The URL from the document picker
    /// - Returns: The registered StorageDirectoryInfo
    /// - Throws: StorageDirectoryError if validation fails
    @discardableResult
    func registerDirectory(from url: URL) async throws -> StorageDirectoryInfo {
        NSLog("[StorageDirectoryManager] registerDirectory called with URL: %@", url.path)

        // Start accessing security-scoped resource
        guard url.startAccessingSecurityScopedResource() else {
            NSLog("[StorageDirectoryManager] startAccessingSecurityScopedResource FAILED")
            throw StorageDirectoryError.accessDenied
        }
        NSLog("[StorageDirectoryManager] startAccessingSecurityScopedResource succeeded")

        return try await registerDirectoryAfterAccess(from: url)
    }

    /// Register a storage directory after security access has already been granted
    /// - Parameters:
    ///   - url: The URL from the document picker (must already have security access)
    ///   - customName: Optional custom display name (defaults to folder name)
    /// - Returns: The registered StorageDirectoryInfo
    /// - Throws: StorageDirectoryError if validation fails
    @discardableResult
    func registerDirectoryAfterAccess(from url: URL, customName: String? = nil) async throws -> StorageDirectoryInfo {
        // Validate the directory (async to avoid blocking main thread)
        var info = try await StorageDirectoryManager._validateSDAsync(at: url)

        // Apply custom name if provided; set keepDownloaded for cloud SDs
        let displayName = customName?.isEmpty == false ? customName! : info.name
        let isCloud = info.type == "icloud"
        info = StorageDirectoryInfo(id: info.id, type: info.type, url: info.url, name: displayName, keepDownloaded: isCloud, encryption: info.encryption)

        // Check if already registered
        if let existingIndex = registeredDirectories.firstIndex(where: { $0.id == info.id }) {
            NSLog("[StorageDirectoryManager] SD already registered: %@", info.id)
            // Update the name if a custom name was provided
            if customName?.isEmpty == false {
                registeredDirectories[existingIndex] = info
                try? DatabaseManager.shared.upsertStorageDir(StorageDirRecord(
                    id: info.id,
                    name: displayName,
                    path: url.path,
                    uuid: nil,
                    created: Int64(Date().timeIntervalSince1970 * 1000),
                    isActive: true,
                    keepDownloaded: info.keepDownloaded
                ))
            }
            // Just set as active and return
            setFocusedDirectory(id: info.id)
            return info
        }

        // Track that we're accessing this SD
        accessingSDs.insert(info.id)

        // Create and save bookmark
        let bookmarkData = try createBookmark(for: url)
        saveBookmark(bookmarkData, for: info.id)

        // Add to registered list
        registeredDirectories.append(info)
        hasStorageDirectories = true

        // Save to database
        NSLog("[StorageDirectoryManager] Saving SD to database: %@ (%@)", info.id, displayName)
        let sdRecord = StorageDirRecord(
            id: info.id,
            name: displayName,
            path: url.path,
            uuid: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            isActive: true,
            keepDownloaded: info.keepDownloaded
        )
        do {
            try DatabaseManager.shared.upsertStorageDir(sdRecord)
        } catch {
            NSLog("[StorageDirectoryManager] Failed to save SD to database: %@", error.localizedDescription)
        }

        // Set as active
        setFocusedDirectory(id: info.id)

        // Configure activity logger with proper profile ID (not SD ID!)
        ActivityLogger.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)

        // Configure deletion logger for permanent deletion sync
        DeletionLogger.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)

        // Configure snapshot manager for filesystem snapshots
        SnapshotManager.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)

        // Configure activity monitor to detect changes from other instances
        configureActivityMonitor(sdURL: url, sdId: info.id)

        // Write profile presence file to SD
        await writeProfilePresence(to: url, sdId: info.id)

        // Project sync is handled by fullSync (which initializes the CRDT bridge first).
        // Attempting it here always fails because the bridge isn't initialized yet.

        // Read profile presence files from the newly registered SD
        NSLog("[StorageDirectoryManager] Reading profile presence files for new SD: %@", info.id)
        do {
            let reader = ProfilePresenceReader()
            let ownProfileId = ProfileID.shared.id
            _ = try reader.readAllPresenceFiles(sdPath: url, sdId: info.id, ownProfileId: ownProfileId)
        } catch {
            NSLog("[StorageDirectoryManager] Failed to read profile presence files: %@", error.localizedDescription)
            // Don't fail registration if reading presence files fails
        }

        NSLog("[StorageDirectoryManager] Registered new SD: %@ (%@)", info.id, displayName)

        // Trigger keep-downloaded for cloud SDs
        if info.keepDownloaded {
            NSLog("[StorageDirectoryManager] Triggering keep-downloaded for cloud SD: %@", info.id)
            Task {
                await KeepDownloadedService.shared.downloadAll(for: url)
            }
        }

        return info
    }

    /// Rename a storage directory
    /// - Parameters:
    ///   - id: The SD ID to rename
    ///   - newName: The new display name
    func renameDirectory(id: String, newName: String) {
        guard !newName.isEmpty else { return }

        // Update in registered list
        if let index = registeredDirectories.firstIndex(where: { $0.id == id }) {
            let old = registeredDirectories[index]
            registeredDirectories[index] = StorageDirectoryInfo(
                id: old.id,
                type: old.type,
                url: old.url,
                name: newName,
                keepDownloaded: old.keepDownloaded,
                encryption: old.encryption
            )

            // Update active directory if it's this one
            if activeDirectory?.id == id {
                activeDirectory = registeredDirectories[index]
            }
        }

        // Update in database
        if let existingRecord = try? DatabaseManager.shared.fetchStorageDir(id: id) {
            let updatedRecord = StorageDirRecord(
                id: existingRecord.id,
                name: newName,
                path: existingRecord.path,
                uuid: existingRecord.uuid,
                created: existingRecord.created,
                isActive: existingRecord.isActive,
                keepDownloaded: existingRecord.keepDownloaded
            )
            try? DatabaseManager.shared.upsertStorageDir(updatedRecord)
        }

        NSLog("[StorageDirectoryManager] Renamed SD %@ to: %@", id, newName)
    }

    /// Update the keepDownloaded preference for a storage directory
    /// - Parameters:
    ///   - id: The SD ID to update
    ///   - keepDownloaded: Whether to keep files downloaded locally
    func setKeepDownloaded(id: String, keepDownloaded: Bool) {
        // Update in-memory model
        if let index = registeredDirectories.firstIndex(where: { $0.id == id }) {
            registeredDirectories[index].keepDownloaded = keepDownloaded

            if activeDirectory?.id == id {
                activeDirectory = registeredDirectories[index]
            }
        }

        // Update in database
        if var record = try? DatabaseManager.shared.fetchStorageDir(id: id) {
            record.keepDownloaded = keepDownloaded
            try? DatabaseManager.shared.upsertStorageDir(record)
        }

        // If toggled on, trigger immediate download
        if keepDownloaded, let url = registeredDirectories.first(where: { $0.id == id })?.url {
            Task {
                await KeepDownloadedService.shared.downloadAll(for: url)
            }
        }

        NSLog("[StorageDirectoryManager] Set keepDownloaded=%@ for SD: %@", keepDownloaded ? "true" : "false", id)
    }

    /// Unregister a storage directory (removes bookmark and database record, keeps files)
    /// - Parameter id: The SD ID to unregister
    func unregisterDirectory(id: String) {
        NSLog("[StorageDirectoryManager] Unregistering SD: %@", id)

        // Stop accessing security-scoped resource
        if let info = registeredDirectories.first(where: { $0.id == id }),
           let url = info.url,
           accessingSDs.contains(id) {
            url.stopAccessingSecurityScopedResource()
            accessingSDs.remove(id)
        }

        // Forget any remembered key and stop treating the SD as encrypted (this also wipes
        // decrypted copies made for viewers)
        SDUnlockManager.shared.forget(sdId: id)
        if let url = registeredDirectories.first(where: { $0.id == id })?.url {
            SDKeyRegistry.shared.unregister(root: url)
        }

        // Remove from registered list
        registeredDirectories.removeAll { $0.id == id }

        // Remove bookmark
        removeBookmark(for: id)

        // Remove from database
        try? DatabaseManager.shared.deleteStorageDir(id: id)

        // If this was the active SD, pick a new one
        if activeDirectory?.id == id {
            activeDirectory = registeredDirectories.first
            if let newActive = activeDirectory {
                UserDefaults.standard.set(newActive.id, forKey: "activeStorageDirectoryId")
            } else {
                UserDefaults.standard.removeObject(forKey: "activeStorageDirectoryId")
            }
        }

        // Update hasAccess
        hasAccess = !registeredDirectories.isEmpty
    }

    /// The records that did not come back from a restore.
    nonisolated static func unavailableDirectories(records: [StorageDirRecord], restoredIds: Set<String>) -> [UnavailableSD] {
        records
            .filter { !restoredIds.contains($0.id) }
            .map { UnavailableSD(id: $0.id, name: $0.name, path: $0.path) }
    }

    /// Remove an unreachable SD from this device (its files are left alone).
    func removeUnavailable(id: String) {
        unregisterDirectory(id: id)
        unavailableDirectories.removeAll { $0.id == id }
    }

    func setUnavailableForTesting(_ list: [UnavailableSD]) {
        unavailableDirectories = list
    }

    /// Set the focused (active) storage directory
    /// - Parameter id: The SD ID to focus on
    func setFocusedDirectory(id: String) {
        guard let info = registeredDirectories.first(where: { $0.id == id }) else {
            NSLog("[StorageDirectoryManager] Cannot focus on unregistered SD: %@", id)
            return
        }

        activeDirectory = info
        hasAccess = true
        accessError = nil

        // Save as active SD
        UserDefaults.standard.set(info.id, forKey: "activeStorageDirectoryId")

        // Update database
        try? DatabaseManager.shared.setActiveStorageDir(id: id)

        NSLog("[StorageDirectoryManager] Focused on SD: %@ (%@)", info.id, info.name)
    }

    /// Get a storage directory by ID
    func getDirectory(id: String) -> StorageDirectoryInfo? {
        registeredDirectories.first { $0.id == id }
    }

    // MARK: - Nonisolated Readers (for CRDT actor queue)

    /// Get a storage directory by ID from non-MainActor contexts (e.g., CRDTManager actor).
    nonisolated func getConcurrentDirectory(id: String) -> StorageDirectoryInfo? {
        snapshotLock.withLock { _registeredSnapshot.first { $0.id == id } }
    }

    /// True when the SD is an encrypted one that is locked. Sync and scans skip such SDs.
    nonisolated func isLocked(sdId: String) -> Bool {
        guard let url = getConcurrentDirectory(id: sdId)?.url else { return false }
        return SDKeyRegistry.shared.isLocked(url)
    }

    /// The active directory, readable from non-MainActor contexts.
    nonisolated var concurrentActiveDirectory: StorageDirectoryInfo? {
        snapshotLock.withLock { _activeSnapshot }
    }

    /// All registered directories, readable from non-MainActor contexts.
    nonisolated var concurrentRegisteredDirectories: [StorageDirectoryInfo] {
        snapshotLock.withLock { _registeredSnapshot }
    }

    /// Current SD format version
    nonisolated static let currentSDVersion = 1

    /// SD_VERSION used by encrypted storage directories. They are accepted and registered as locked
    /// (see `SDEncryptionDetector`); reading or writing them goes through `SDFileGateway`.
    nonisolated static let encryptedSDVersion = 2

    /// Read and validate the SD_VERSION file at the given URL.
    /// - Returns: The version number (defaults to 1 if file is missing)
    /// - Throws: `StorageDirectoryError.incompatibleVersion` if version is too new or corrupt
    nonisolated static func readAndValidateVersion(at url: URL) throws -> Int {
        let versionURL = url.appendingPathComponent("SD_VERSION")

        guard FileManager.default.fileExists(atPath: versionURL.path) else {
            // Missing SD_VERSION — treat as version 1 (lenient for pre-versioning SDs)
            return currentSDVersion
        }

        let content = try SDFileGateway.shared.readText(versionURL)
            .trimmingCharacters(in: .whitespacesAndNewlines)

        guard let version = Int(content), version > 0 else {
            NSLog("[StorageDirectoryManager] SD_VERSION contains invalid content: '%@'", content)
            throw StorageDirectoryError.incompatibleVersion(version: 0)
        }

        if version > currentSDVersion && version != encryptedSDVersion {
            NSLog("[StorageDirectoryManager] SD_VERSION %d is newer than supported %d", version, currentSDVersion)
            throw StorageDirectoryError.incompatibleVersion(version: version)
        }

        return version
    }

    /// Create a new storage directory at the specified parent location
    /// - Parameters:
    ///   - parentURL: The parent directory URL (e.g., iCloud container or local Documents)
    ///   - name: The name for the new SD folder (default: "NoteCove")
    ///   - type: The storage type ("icloud" or "local")
    /// - Returns: The created and registered StorageDirectoryInfo
    @discardableResult
    func createStorageDirectory(at parentURL: URL, name: String = "NoteCove", type: String = "local") async throws -> StorageDirectoryInfo {
        NSLog("[StorageDirectoryManager] Creating new SD at: %@/%@", parentURL.path, name)

        // Start accessing security-scoped resource
        guard parentURL.startAccessingSecurityScopedResource() else {
            NSLog("[StorageDirectoryManager] startAccessingSecurityScopedResource FAILED for parent")
            throw StorageDirectoryError.accessDenied
        }
        defer {
            // Don't stop access - we'll continue using this for the new SD
        }

        // Create the SD folder
        let sdURL = parentURL.appendingPathComponent(name)

        // Check if it already exists
        if FileManager.default.fileExists(atPath: sdURL.path) {
            // Check if it's already a valid SD
            let sdIdURL = sdURL.appendingPathComponent("SD_ID")
            if FileManager.default.fileExists(atPath: sdIdURL.path) {
                NSLog("[StorageDirectoryManager] SD already exists at path, registering it")
                return try await registerDirectoryAfterAccess(from: sdURL)
            }
            // Directory exists but not an SD - we'll initialize it
        } else {
            try FileManager.default.createDirectory(at: sdURL, withIntermediateDirectories: true)
        }

        // Create required subdirectories
        let subdirs = ["notes", "folders", "activity", "media", "profiles"]
        for subdir in subdirs {
            let subdirURL = sdURL.appendingPathComponent(subdir)
            if !FileManager.default.fileExists(atPath: subdirURL.path) {
                try FileManager.default.createDirectory(at: subdirURL, withIntermediateDirectories: true)
            }
        }

        // Generate SD_ID
        let sdId = Self.generateSdId()

        // Write SD_ID file
        let sdIdURL = sdURL.appendingPathComponent("SD_ID")
        try SDFileGateway.shared.writeText(sdIdURL, sdId)

        // Write SD-TYPE file
        let sdTypeURL = sdURL.appendingPathComponent("SD-TYPE")
        try SDFileGateway.shared.writeText(sdTypeURL, type)

        // Write SD_VERSION file
        let sdVersionURL = sdURL.appendingPathComponent("SD_VERSION")
        try SDFileGateway.shared.writeText(sdVersionURL, "\(StorageDirectoryManager.currentSDVersion)\n")

        NSLog("[StorageDirectoryManager] Created SD with ID: %@", sdId)

        // Register the new SD
        return try await registerDirectoryAfterAccess(from: sdURL)
    }

    /// Create a new encrypted SD named `name` inside `parentURL`, register it (unlocked) and return it
    /// with the recovery key, which the caller must show to the user exactly once.
    /// Nothing but the allowlisted marker and key files is written in plaintext.
    func createEncryptedStorageDirectory(
        at parentURL: URL, name: String = "NoteCove", passphrase: String
    ) async throws -> (info: StorageDirectoryInfo, recoveryKey: String) {
        guard parentURL.startAccessingSecurityScopedResource() else {
            throw StorageDirectoryError.accessDenied
        }
        let sdURL = parentURL.appendingPathComponent(name)
        // Success keeps the access open (registration relies on it); every failure below releases it
        let created: SDCreatedStorage
        do {
            created = try await EncryptedSDSetup.shared.create(at: sdURL, passphrase: passphrase)
        } catch {
            parentURL.stopAccessingSecurityScopedResource()
            throw error
        }
        let info: StorageDirectoryInfo
        do {
            info = try await registerDirectoryAfterAccess(from: sdURL)
        } catch {
            // Don't leave a storage behind whose recovery key the user never saw
            EncryptedSDSetup.shared.discard(created)
            parentURL.stopAccessingSecurityScopedResource()
            throw error
        }
        NSLog("[StorageDirectoryManager] Created encrypted SD with ID: %@", created.sdId)
        return (info, created.recoveryKey)
    }

    /// Set the active storage directory from a URL (legacy method, calls registerDirectory)
    /// - Parameter url: The URL from the document picker
    /// - Throws: StorageDirectoryError if validation fails
    func setActiveDirectory(from url: URL) async throws {
        try await registerDirectory(from: url)
    }

    /// Set the active storage directory after security access has already been granted (legacy)
    /// - Parameter url: The URL from the document picker (must already have security access)
    /// - Throws: StorageDirectoryError if validation fails
    func setActiveDirectoryAfterAccess(from url: URL) async throws {
        try await registerDirectoryAfterAccess(from: url)
    }

    /// Restore access to all registered storage directories.
    /// Returns immediately — all blocking I/O (bookmark resolution, filesystem validation)
    /// runs off the main thread via an async task.
    /// Whether a launch with the given arguments should call `restoreAccess()` at all.
    /// Skipped in `--create-test-data` mode: the test SD is registered directly via
    /// `registerTestDirectory()`, which (unlike a real user-picked folder) never saves a
    /// security-scoped bookmark and isn't a validated NoteCove storage directory (no
    /// SD_ID file). Calling `restoreAccess()` would race with and clobber the freshly-registered
    /// test SD's state, incorrectly flagging it unavailable and blocking the UI with an
    /// "X can't be found" banner.
    nonisolated static func shouldRestoreAccessOnLaunch(arguments: [String] = CommandLine.arguments) -> Bool {
        !arguments.contains("--create-test-data")
    }

    func restoreAccess() {
        guard Self.shouldRestoreAccessOnLaunch() else {
            NSLog("[StorageDirectoryManager] Skipping restoreAccess() in --create-test-data mode")
            return
        }
        Task { await _performRestoreAccess() }
    }

    /// Performs the actual restore work. Called from a Task so the caller returns
    /// immediately. Bookmark resolution and SD validation run off the main actor via
    /// nonisolated static helpers; @Published updates happen back on the main actor.
    @MainActor
    func _performRestoreAccess() async {
        #if DEBUG
        let tTotal = CFAbsoluteTimeGetCurrent()
        #endif
        NSLog("[StorageDirectoryManager] restoreAccess called, DB initialized: %@", DatabaseManager.shared.isInitialized ? "YES" : "NO")

        // Load all registered SDs from database (fast synchronous read)
        guard let sdRecords = try? DatabaseManager.shared.fetchStorageDirs() else {
            NSLog("[StorageDirectoryManager] Failed to fetch storage directories from database")
            hasAccess = false
            return
        }

        NSLog("[StorageDirectoryManager] Found %d SD records in database", sdRecords.count)

        if sdRecords.isEmpty {
            NSLog("[StorageDirectoryManager] No storage directories registered")
            hasAccess = false
            hasStorageDirectories = false
            return
        }

        // Signal immediately that DB has SDs — allows notes list to render
        // from DB cache while bookmark resolution runs in the background
        hasStorageDirectories = true

        let activeId = UserDefaults.standard.string(forKey: "activeStorageDirectoryId")

        // Collect bookmark data synchronously (UserDefaults reads are fast)
        let bookmarkEntries: [SDBookmarkEntry] = sdRecords.compactMap { sdRecord in
            guard let data = loadBookmark(for: sdRecord.id) else {
                NSLog("[StorageDirectoryManager] No bookmark for SD: %@", sdRecord.id)
                return nil
            }
            return SDBookmarkEntry(id: sdRecord.id, name: sdRecord.name, data: data, keepDownloaded: sdRecord.keepDownloaded)
        }

        // Resolve bookmarks + validate SDs concurrently, each child task hops off the
        // main actor into the cooperative thread pool via the nonisolated static helper.
        let results: [SDRestoreResult] = await withTaskGroup(of: SDRestoreResult?.self) { group in
            for entry in bookmarkEntries {
                let entry = entry // capture for Sendable
                group.addTask {
                    await StorageDirectoryManager._resolveAndValidateSD(
                        sdId: entry.id,
                        sdName: entry.name,
                        bookmarkData: entry.data,
                        targetActiveId: activeId,
                        keepDownloaded: entry.keepDownloaded
                    )
                }
            }
            var collected: [SDRestoreResult] = []
            for await r in group {
                if let r { collected.append(r) }
            }
            return collected
        }

        // Back on main actor — update published state from collected results
        unavailableDirectories = Self.unavailableDirectories(
            records: sdRecords, restoredIds: Set(results.map { $0.info.id }))
        let restoredActive = results.contains { $0.isActive }
        for result in results {
            #if DEBUG
            NSLog("[Startup] Restored SD: %@ (%@)", result.info.id, result.info.name)
            #endif
            accessingSDs.insert(result.info.id)
            // Guard against duplicate entries if restoreAccess() was called concurrently
            // (e.g. ensureAccessForIntents() racing with the startup restore).
            guard !registeredDirectories.contains(where: { $0.id == result.info.id }) else {
                NSLog("[StorageDirectoryManager] Skipping duplicate SD in restoreAccess: %@", result.info.id)
                continue
            }
            registeredDirectories.append(result.info)

            if result.isActive {
                activeDirectory = result.info
                configureActivityMonitor(sdURL: result.url, sdId: result.info.id)
                let capturedURL = result.url
                let capturedID = result.info.id
                Task { @MainActor [weak self] in
                    await self?.writeProfilePresence(to: capturedURL, sdId: capturedID)
                }
            }
        }

        // If we restored some SDs but not the active one, pick the first
        let restoredAny = !results.isEmpty
        if restoredAny && !restoredActive {
            if let firstSD = registeredDirectories.first {
                activeDirectory = firstSD
                UserDefaults.standard.set(firstSD.id, forKey: "activeStorageDirectoryId")
                if let url = firstSD.url {
                    configureActivityMonitor(sdURL: url, sdId: firstSD.id)
                    let capturedURL = url
                    let capturedID = firstSD.id
                    Task { @MainActor [weak self] in
                        await self?.writeProfilePresence(to: capturedURL, sdId: capturedID)
                    }
                }
            }
        }

        hasAccess = restoredAny
        accessError = restoredAny ? nil : .bookmarkStale

        // Encrypted SDs come back locked; open the ones remembered without a password
        if restoredAny { Task { await SDLockPolicy.shared.unlockRemembered() } }

        // Configure activity logger, deletion logger, and snapshot manager if we have access
        if restoredAny {
            NotificationCenter.default.post(name: .storageAccessResumed, object: nil)
            ActivityLogger.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)
            DeletionLogger.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)
            SnapshotManager.shared.configure(profileId: ProfileID.shared.id, instanceId: InstanceID.shared.id)
        }

        #if DEBUG
        let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
        NSLog("[Startup] restoreAccess=%.1fms (%d SDs)", totalMs, sdRecords.count)
        #endif

        // Sync projects for restored SDs
        if restoredAny {
            let directories = registeredDirectories
            Task { @MainActor in
                for info in directories {
                    NSLog("[StorageDirectoryManager] Checking project sync for restored SD: %@", info.id)
                    do {
                        try await ProjectsSyncManager.shared.syncIfNeeded(sdId: info.id)
                    } catch {
                        NSLog("[StorageDirectoryManager] Project sync check failed for SD %@: %@", info.id, error.localizedDescription)
                    }
                    do {
                        try await SmartFoldersSyncManager.shared.syncIfNeeded(sdId: info.id)
                    } catch {
                        NSLog("[StorageDirectoryManager] Smart folder sync check failed for SD %@: %@", info.id, error.localizedDescription)
                    }
                }
            }
        }

        // Read profile presence files from all restored SDs
        if restoredAny {
            let directories = registeredDirectories
            let ownProfileId = ProfileID.shared.id
            Task { @MainActor in
                for info in directories {
                    guard let url = info.url else { continue }
                    NSLog("[StorageDirectoryManager] Reading profile presence files for SD: %@", info.id)
                    do {
                        let reader = ProfilePresenceReader()
                        _ = try reader.readAllPresenceFiles(sdPath: url, sdId: info.id, ownProfileId: ownProfileId)
                    } catch {
                        NSLog("[StorageDirectoryManager] Failed to read profile presence files for SD %@: %@", info.id, error.localizedDescription)
                    }
                }
            }
        }

        NSLog("[StorageDirectoryManager] Restored %d SDs, active: %@",
              registeredDirectories.count,
              activeDirectory?.id ?? "none")
    }

    /// Resolve a bookmark and validate the SD entirely off the main actor.
    /// nonisolated static: runs on the cooperative thread pool, never blocks the main thread.
    private nonisolated static func _resolveAndValidateSD(
        sdId: String,
        sdName: String,
        bookmarkData: Data,
        targetActiveId: String?,
        keepDownloaded: Bool = false
    ) async -> SDRestoreResult? {
        #if DEBUG
        let t = CFAbsoluteTimeGetCurrent()
        #endif
        do {
            var isStale = false
            let url = try URL(
                resolvingBookmarkData: bookmarkData,
                options: [],
                relativeTo: nil,
                bookmarkDataIsStale: &isStale
            )
            guard !isStale else {
                NSLog("[StorageDirectoryManager] Bookmark stale for SD: %@", sdId)
                return nil
            }
            guard url.startAccessingSecurityScopedResource() else {
                NSLog("[StorageDirectoryManager] Access denied for SD: %@", sdId)
                return nil
            }
            var info = try await _validateSDAsync(at: url)
            if !sdName.isEmpty && sdName != info.name {
                info = StorageDirectoryInfo(id: info.id, type: info.type, url: info.url, name: sdName, keepDownloaded: keepDownloaded, encryption: info.encryption)
            } else {
                info.keepDownloaded = keepDownloaded
            }
            #if DEBUG
            let ms = (CFAbsoluteTimeGetCurrent() - t) * 1000
            NSLog("[Startup] Resolved SD: %@ (%@) in %.1fms", info.id, info.name, ms)
            #endif
            return SDRestoreResult(info: info, url: url, isActive: info.id == targetActiveId)
        } catch {
            NSLog("[StorageDirectoryManager] Failed to resolve/validate SD %@: %@", sdId, error.localizedDescription)
            return nil
        }
    }

    /// Stop accessing security-scoped resources for all SDs
    /// Call this when the app goes to background
    func releaseAccess() {
        NSLog("[StorageDirectoryManager] Releasing access to %d SDs (backgrounding)", registeredDirectories.count)

        // Release access to all registered SDs
        for info in registeredDirectories {
            if let url = info.url, accessingSDs.contains(info.id) {
                url.stopAccessingSecurityScopedResource()
            }
        }
        accessingSDs.removeAll()

        // Set hasAccess = false so that onChange(of: hasAccess) fires false→true when resumeAccess()
        // restores access. The UI flash concern is moot: ContentView's accessErrorView requires
        // BOTH !hasAccess AND !hasStorageDirectories, and hasStorageDirectories stays true.
        hasAccess = false

        // Stop activity monitoring when releasing access
        ActivityMonitor.shared.stopPolling()
    }

    /// Configure ActivityMonitor to detect changes from other instances
    /// - Parameters:
    ///   - sdURL: The storage directory URL
    ///   - sdId: The storage directory ID
    private func configureActivityMonitor(sdURL: URL, sdId: String) {
        let activityDir = sdURL.appendingPathComponent("activity")
        let profileId = ProfileID.shared.id
        let instanceId = InstanceID.shared.id

        // Configure the monitor
        ActivityMonitor.shared.configure(
            activityDir: activityDir,
            ownInstanceId: instanceId,
            ownProfileId: profileId
        )

        // Set up callback to sync changed notes — capture sdId so sync doesn't depend on active SD
        let capturedSdId = sdId
        ActivityMonitor.shared.onActivityDetected = { entries in
            Task.detached {
                await BackgroundSyncService.shared.syncFromActivity(entries, sdId: capturedSdId)
            }
        }

        // Start polling
        ActivityMonitor.shared.startPolling()

        print("[StorageDirectoryManager] ActivityMonitor configured for SD \(sdId) at \(activityDir.path)")
    }

    /// Resume access after app returns to foreground
    func resumeAccess() {
        NSLog("[StorageDirectoryManager] Resuming access to %d SDs (foregrounding)", registeredDirectories.count)
        var resumedAny = false

        // Resume access to all registered SDs
        for info in registeredDirectories {
            if let url = info.url, url.startAccessingSecurityScopedResource() {
                accessingSDs.insert(info.id)
                resumedAny = true
            }
        }

        hasAccess = resumedAny
        accessError = resumedAny ? nil : .accessDenied
        NSLog("[StorageDirectoryManager] Resume result: hasAccess=%@", resumedAny ? "true" : "false")

        if resumedAny {
            NotificationCenter.default.post(name: .storageAccessResumed, object: nil)
        }

        // Resume activity monitoring for active SD
        if let activeSD = activeDirectory, let url = activeSD.url {
            configureActivityMonitor(sdURL: url, sdId: activeSD.id)
        }

        // Check for project updates when resuming
        if resumedAny {
            let directories = registeredDirectories
            Task { @MainActor in
                for info in directories {
                    do {
                        try await ProjectsSyncManager.shared.syncIfNeeded(sdId: info.id)
                    } catch {
                        NSLog("[StorageDirectoryManager] Project sync check failed on resume for SD %@: %@", info.id, error.localizedDescription)
                    }
                    do {
                        try await SmartFoldersSyncManager.shared.syncIfNeeded(sdId: info.id)
                    } catch {
                        NSLog("[StorageDirectoryManager] Smart folder sync check failed on resume for SD %@: %@", info.id, error.localizedDescription)
                    }
                }
            }
        }
    }

    /// Ensures security-scoped access is active for App Intents running in background.
    /// Two cases:
    ///   - App backgrounded (access released): re-establishes security scope without
    ///     the activity-monitoring / project-sync side-effects of the full resumeAccess().
    ///   - Fresh background launch (no directories yet): fires restoreAccess() as a
    ///     best-effort task so subsequent CRDT operations have a chance to succeed.
    /// Safe to call repeatedly — idempotent if access is already active.
    func ensureAccessForIntents() {
        if registeredDirectories.isEmpty {
            NSLog("[StorageDirectoryManager] ensureAccessForIntents: no directories — triggering restore")
            restoreAccess()
        } else if accessingSDs.isEmpty {
            NSLog("[StorageDirectoryManager] ensureAccessForIntents: access was released — resuming")
            for info in registeredDirectories {
                if let url = info.url, url.startAccessingSecurityScopedResource() {
                    accessingSDs.insert(info.id)
                }
            }
        } else {
            NSLog("[StorageDirectoryManager] ensureAccessForIntents: access already active (%d SDs)", accessingSDs.count)
        }
    }

    /// Clear all registered directories (for resetting/re-onboarding)
    func clearAllDirectories() {
        releaseAccess()

        // Remove all bookmarks
        for info in registeredDirectories {
            removeBookmark(for: info.id)
            try? DatabaseManager.shared.deleteStorageDir(id: info.id)
        }

        registeredDirectories.removeAll()
        activeDirectory = nil
        UserDefaults.standard.removeObject(forKey: "activeStorageDirectoryId")
    }

    /// Clear the active directory (legacy method, clears all for backward compatibility)
    func clearActiveDirectory() {
        clearAllDirectories()
    }

    // MARK: - File Operations

    /// List all note IDs in the active storage directory
    func listNoteIds() throws -> [String] {
        guard let sdId = activeDirectory?.id else {
            throw StorageDirectoryError.notAccessible
        }
        return try listNoteIds(forSD: sdId)
    }

    /// List all note IDs in a specific storage directory
    /// Handles both flat (legacy) and two-level sharded structure
    /// Sharded: {SD}/notes/{a}/{b}/{noteId}/
    /// Flat: {SD}/notes/{noteId}/
    func listNoteIds(forSD sdId: String) throws -> [String] {
        guard let info = getDirectory(id: sdId),
              let url = info.url,
              accessingSDs.contains(sdId) else {
            throw StorageDirectoryError.notAccessible
        }

        let notesDir = url.appendingPathComponent("notes")
        guard FileManager.default.fileExists(atPath: notesDir.path) else {
            return []
        }

        var noteIds: [String] = []

        let contents = try FileManager.default.contentsOfDirectory(
            at: notesDir,
            includingPropertiesForKeys: [.isDirectoryKey],
            options: [.skipsHiddenFiles]
        )

        for fileUrl in contents {
            var isDirectory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: fileUrl.path, isDirectory: &isDirectory),
                  isDirectory.boolValue else {
                continue
            }

            let name = fileUrl.lastPathComponent

            // Check if this is a sharded directory (single character) or a note directory
            if name.count == 1 {
                // This is a first-level shard directory - scan recursively
                let shardedNotes = try scanShardedNotes(firstLevelDir: fileUrl)
                noteIds.append(contentsOf: shardedNotes)
            } else {
                // This is a direct note directory (flat structure)
                noteIds.append(name)
            }
        }

        return noteIds
    }

    /// Scan two-level sharded notes directory structure
    /// {firstLevelDir}/{b}/{noteId}/
    private func scanShardedNotes(firstLevelDir: URL) throws -> [String] {
        var noteIds: [String] = []

        let secondLevelDirs = try FileManager.default.contentsOfDirectory(
            at: firstLevelDir,
            includingPropertiesForKeys: [.isDirectoryKey]
        )

        for secondLevelURL in secondLevelDirs {
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: secondLevelURL.path, isDirectory: &isDir),
                  isDir.boolValue,
                  secondLevelURL.lastPathComponent.count == 1 else {
                continue
            }

            // Read actual note directories
            let noteDirs = try FileManager.default.contentsOfDirectory(
                at: secondLevelURL,
                includingPropertiesForKeys: [.isDirectoryKey]
            )

            for noteURL in noteDirs {
                var isNoteDir: ObjCBool = false
                if FileManager.default.fileExists(atPath: noteURL.path, isDirectory: &isNoteDir), isNoteDir.boolValue {
                    noteIds.append(noteURL.lastPathComponent)
                }
            }
        }

        return noteIds
    }

    /// List all note IDs across all registered storage directories
    /// Handles both flat (legacy) and two-level sharded structure
    func listAllNoteIds() throws -> [(sdId: String, noteId: String)] {
        var result: [(sdId: String, noteId: String)] = []

        for info in registeredDirectories {
            guard let url = info.url, accessingSDs.contains(info.id) else { continue }

            // Get all note IDs for this SD (handles sharding internally)
            guard let noteIds = try? listNoteIds(forSD: info.id) else { continue }

            // Append with SD ID
            for noteId in noteIds {
                result.append((sdId: info.id, noteId: noteId))
            }
        }

        return result
    }

    /// Get the path to a note's directory in the active SD
    /// Handles both flat and sharded structure, checking which exists
    func noteDirectory(for noteId: String) -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return noteDirectory(for: noteId, inSD: activeDirectory!.id)
    }

    /// Get the path to a note's directory in a specific SD
    /// Handles both flat and sharded structure, checking which exists
    func noteDirectory(for noteId: String, inSD sdId: String) -> URL? {
        guard let info = getDirectory(id: sdId), let url = info.url else { return nil }

        let notesDir = url.appendingPathComponent("notes")

        // Try sharded path first (current structure)
        if noteId.count >= 2 {
            let firstChar = String(noteId.prefix(1))
            let secondChar = String(noteId.dropFirst().prefix(1))
            let shardedPath = notesDir
                .appendingPathComponent(firstChar)
                .appendingPathComponent(secondChar)
                .appendingPathComponent(noteId)

            if FileManager.default.fileExists(atPath: shardedPath.path) {
                return shardedPath
            }
        }

        // Fall back to flat structure (legacy)
        let flatPath = notesDir.appendingPathComponent(noteId)
        if FileManager.default.fileExists(atPath: flatPath.path) {
            return flatPath
        }

        // If neither exists, return sharded path (for new notes)
        if noteId.count >= 2 {
            let firstChar = String(noteId.prefix(1))
            let secondChar = String(noteId.dropFirst().prefix(1))
            return notesDir
                .appendingPathComponent(firstChar)
                .appendingPathComponent(secondChar)
                .appendingPathComponent(noteId)
        }

        // Fallback for edge cases
        return notesDir.appendingPathComponent(noteId)
    }

    /// Get the path to the folders CRDT directory for the active SD
    func foldersDirectory() -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return url.appendingPathComponent("folders")
    }

    /// Get the path to the folders CRDT directory for a specific SD
    func foldersDirectory(forSD sdId: String) -> URL? {
        guard let info = getDirectory(id: sdId), let url = info.url else { return nil }
        return url.appendingPathComponent("folders")
    }

    /// Get the path to the media directory for the active SD
    func mediaDirectory() -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return url.appendingPathComponent("media")
    }

    /// Get the path to the media directory for a specific SD
    func mediaDirectory(forSD sdId: String) -> URL? {
        guard let info = getDirectory(id: sdId), let url = info.url else { return nil }
        return url.appendingPathComponent("media")
    }

    /// Get the path to the activity directory for the active SD
    func activityDirectory() -> URL? {
        guard let url = activeDirectory?.url else { return nil }
        return url.appendingPathComponent("activity")
    }

    /// Get the path to the activity directory for a specific SD
    func activityDirectory(forSD sdId: String) -> URL? {
        guard let info = getDirectory(id: sdId), let url = info.url else { return nil }
        return url.appendingPathComponent("activity")
    }

    // MARK: - ID Generation

    /// Generate an SD_ID using Crockford Base32 format per Tenet 12.
    static func generateSdId() -> String {
        return Base32IdGenerator.generate()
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

        // Get user settings from database
        var username: String = UIDevice.current.name
        var userHandle: String? = nil
        do {
            if let savedUsername = try DatabaseManager.shared.getAppState(key: .username), !savedUsername.isEmpty {
                username = savedUsername
            }
            if let savedHandle = try DatabaseManager.shared.getAppState(key: .userHandle), !savedHandle.isEmpty {
                userHandle = savedHandle
            }
            NSLog("[StorageDirectoryManager] Loaded user settings for presence: username=\(username), handle=\(userHandle ?? "(none)")")
        } catch {
            NSLog("[StorageDirectoryManager] Failed to load user settings, using defaults: %@", error.localizedDescription)
        }

        // Build presence data matching desktop format
        var presence: [String: Any] = [
            "profileId": profileId,
            "instanceId": instanceId,
            "profileName": username, // Use actual username instead of "iOS"
            "user": userHandle ?? "ios-user", // Use handle if set, otherwise fallback
            "username": username,
            "hostname": hostname,
            "platform": platform,
            "appVersion": appVersion,
            "lastUpdated": Int(Date().timeIntervalSince1970 * 1000)
        ]

        do {
            let data = try JSONSerialization.data(withJSONObject: presence, options: [.prettyPrinted, .sortedKeys])
            try SDFileGateway.shared.writeFile(presenceFile, data)
            NSLog("[StorageDirectoryManager] Wrote profile presence: %@", presenceFile.path)
        } catch {
            NSLog("[StorageDirectoryManager] Failed to write profile presence: %@", error.localizedDescription)
        }
    }

    /// Async SD validation — no Thread.sleep, safe on any thread.
    /// nonisolated static so it can be called from background tasks without hopping to main actor.
    /// Internal (not private) so tests can exercise the whole validation path
    nonisolated static func _validateSDAsync(at url: URL) async throws -> StorageDirectoryInfo {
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
        let sdId = try SDFileGateway.shared.readText(sdIdURL).trimmingCharacters(in: .whitespacesAndNewlines)
        NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID content = '%@'", sdId)
        guard !sdId.isEmpty else {
            NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_ID is EMPTY")
            throw StorageDirectoryError.invalidSdId
        }

        // Validate SD_VERSION
        let sdVersion = try StorageDirectoryManager.readAndValidateVersion(at: url)
        NSLog("[StorageDirectoryManager] validateStorageDirectoryAsync: SD_VERSION = %d", sdVersion)

        // Skip SD-TYPE reading for now - it's optional and reading can block on iCloud files
        // TODO: Add proper async file reading with NSFileCoordinator for iCloud files
        let sdType = "local"

        // Classify before anything else touches the SD: an encrypted SD must be locked in the
        // registry so the gateway never treats it as plaintext.
        let encryption = SDEncryptionDetector.inspect(url)
        SDEncryptionDetector.apply(encryption, to: url)

        return StorageDirectoryInfo(
            id: sdId,
            type: sdType,
            url: url,
            name: url.lastPathComponent,
            encryption: encryption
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
        let sdId = try SDFileGateway.shared.readText(sdIdURL).trimmingCharacters(in: .whitespacesAndNewlines)
        NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID content = '%@'", sdId)
        guard !sdId.isEmpty else {
            NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_ID is EMPTY")
            throw StorageDirectoryError.invalidSdId
        }

        // Validate SD_VERSION
        let sdVersion = try StorageDirectoryManager.readAndValidateVersion(at: url)
        NSLog("[StorageDirectoryManager] validateStorageDirectory: SD_VERSION = %d", sdVersion)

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
            sdType = (try? SDFileGateway.shared.readText(sdTypeURL).trimmingCharacters(in: .whitespacesAndNewlines)) ?? "local"
        }
        NSLog("[StorageDirectoryManager] validateStorageDirectory: SD-TYPE = '%@'", sdType)

        // Classify before anything else touches the SD: an encrypted SD must be locked in the
        // registry so the gateway never treats it as plaintext.
        let encryption = SDEncryptionDetector.inspect(url)
        SDEncryptionDetector.apply(encryption, to: url)

        return StorageDirectoryInfo(
            id: sdId,
            type: sdType,
            url: url,
            name: url.lastPathComponent,
            encryption: encryption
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
        // Add to registered directories so getDirectory(id:) works
        registeredDirectories.removeAll { $0.id == id }
        registeredDirectories.append(info)
        activeDirectory = info
        hasAccess = true
        hasStorageDirectories = true
    }

    /// Clear the test directory
    func clearTestDirectory() {
        // Remove test directories (those with "test-sd" prefix or "Test SD" name)
        registeredDirectories.removeAll { $0.id.hasPrefix("test-sd") || $0.name == "Test SD" }
        activeDirectory = nil
        hasAccess = false
    }
    #endif

    // MARK: - Profile Presence Refresh

    /// Start periodic profile presence refresh timer (every 5 minutes)
    private func startProfilePresenceRefresh() {
        // Invalidate existing timer if any
        profilePresenceRefreshTimer?.invalidate()

        // Create timer that fires every 5 minutes
        profilePresenceRefreshTimer = Timer.scheduledTimer(withTimeInterval: 300, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.refreshProfilePresences()
            }
        }

        NSLog("[StorageDirectoryManager] Started profile presence refresh timer (every 5 minutes)")
    }

    /// Refresh profile presences from all registered SDs
    private func refreshProfilePresences() async {
        guard hasAccess else { return }

        let directories = registeredDirectories
        let ownProfileId = ProfileID.shared.id

        NSLog("[StorageDirectoryManager] Refreshing profile presences for %d SDs", directories.count)

        for info in directories {
            guard let url = info.url else { continue }

            do {
                let reader = ProfilePresenceReader()
                _ = try reader.readAllPresenceFiles(sdPath: url, sdId: info.id, ownProfileId: ownProfileId)
            } catch {
                NSLog("[StorageDirectoryManager] Failed to refresh profile presence for SD %@: %@", info.id, error.localizedDescription)
            }
        }
    }

    // MARK: - Test Helpers

    /// Register a test storage directory (for UI testing only)
    /// This bypasses normal validation and bookmark creation
    func registerTestDirectory(
        at url: URL, id: String, name: String,
        encryption: SDEncryptionInfo = SDEncryptionInfo(kind: .plain, isFrozen: false)
    ) {
        let info = StorageDirectoryInfo(id: id, type: "local", url: url, name: name, encryption: encryption)

        // Check if already registered
        if !registeredDirectories.contains(where: { $0.id == id }) {
            registeredDirectories.append(info)
            hasStorageDirectories = true

            // Also save to database
            try? DatabaseManager.shared.upsertStorageDir(StorageDirRecord(
                id: id,
                name: name,
                path: url.path,
                uuid: nil,
                created: Int64(Date().timeIntervalSince1970 * 1000),
                isActive: true,
                keepDownloaded: false
            ))

            NSLog("[StorageDirectoryManager] Registered test directory: \(name) (\(id))")
        }

        // Set as active/focused (this also sets hasAccess = true)
        setFocusedDirectory(id: id)
    }
}

// MARK: - Supporting Types

/// Information about a storage directory
struct StorageDirectoryInfo: Identifiable, Sendable {
    let id: String      // SD_ID value
    let type: String    // SD-TYPE value (e.g., "local", "icloud")
    let url: URL?       // File URL (nil if access lost)
    let name: String    // Display name (folder name)
    var keepDownloaded: Bool = false  // Whether to keep iCloud files downloaded locally
    /// Encrypted / frozen classification found when the SD was attached
    var encryption = SDEncryptionInfo(kind: .plain, isFrozen: false)
}

/// Bookmark data for restoring an SD from database
private struct SDBookmarkEntry: Sendable {
    let id: String
    let name: String
    let data: Data
    let keepDownloaded: Bool
}

/// Result of resolving and validating one SD in the background
private struct SDRestoreResult: Sendable {
    let info: StorageDirectoryInfo
    let url: URL
    let isActive: Bool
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
    case incompatibleVersion(version: Int)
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
        case .incompatibleVersion(let version):
            return "This storage directory uses format version \(version), which is not supported by this version of NoteCove."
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
        case .incompatibleVersion:
            return "Update NoteCove to the latest version to open this storage directory"
        default:
            return nil
        }
    }
}

/// A registered storage directory that couldn't be reached at startup.
struct UnavailableSD: Identifiable, Equatable {
    let id: String
    let name: String
    let path: String
}

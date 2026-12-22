import SwiftUI
import WidgetKit
import NoteCoveIntents

@main
struct NoteCoveApp: App {
    @StateObject private var appState = AppState()
    @StateObject private var storageManager = StorageDirectoryManager.shared
    @StateObject private var entitlementService = EntitlementService.shared
    // Not @StateObject — NoteCoveApp.body doesn't read any crdtManager properties,
    // so subscribing to objectWillChange here would cause needless root-level re-renders
    // (which cancel/restart .task modifiers on FolderTreeView, NoteListView, etc.).
    // Child views that actually need reactivity declare @EnvironmentObject themselves.
    private let crdtManager = CRDTManager.shared
    private let lifecycleHandler = AppLifecycleHandler()
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("appTheme") private var appTheme: AppTheme = .system

    init() {
        // Decrypted media copies from a previous run must not survive a relaunch
        SDFileGateway.shared.wipeExportedPlaintext()
        // Keychain items survive deleting the app; remembered SD keys from a previous install must not
        SDUnlockManager.shared.purgeStaleKeysIfFreshInstall()

        // Initialize database early (before onboarding can use it)
        Self.initializeDatabase()

        // Initialize sync monitor to set up lifecycle observers
        _ = SyncMonitor.shared

        // Eagerly initialize CRDTManager for returning users only.
        // JSContext/bridge-script loading is pure CPU work — running it during
        // onboarding (new users) competes with UI animations and makes T&C
        // acceptance and "Get Started" feel sluggish.
        // Returning users have already completed onboarding so this runs in
        // the background while the legal-acceptance screen or main UI loads,
        // eliminating the visible spinner after the legal gate clears.
        if UserDefaults.standard.bool(forKey: "hasCompletedOnboarding") {
            Task { try? await CRDTManager.shared.initialize() }
        }

        // Initialize entitlement service (loads and validates stored license JWT)
        Task { await EntitlementService.shared.initialize() }

        // Register IntentService so App Intents can call into the app
        IntentDependencies.service = IntentService.shared
    }

    /// Initialize the database if not already done
    static func initializeDatabase() {
        let dbManager = DatabaseManager.shared
        guard !dbManager.isInitialized else { return }

        let profileId = ProfileID.shared.id

        // Publish profile ID to shared app group defaults so the widget extension can find the DB
        UserDefaults(suiteName: appGroupIdentifier)?.set(profileId, forKey: "NoteCove.Widget.ActiveProfileID")

        // Canonical path: app group container (readable by widget) or AppSupport fallback
        let canonicalURL = databaseURL(profileId: profileId)

        // Legacy paths in order newest-first (each was the canonical path in a prior version)
        let legacyAppSupportURL = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("profiles/\(profileId)/notecove.db")
        let legacyDocumentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("notecove.db")

        // Create canonical directory
        do {
            try FileManager.default.createDirectory(
                at: canonicalURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
        } catch {
            NSLog("[NoteCoveApp] Failed to create database directory: %@", error.localizedDescription)
        }

        // One-time migrations: move DB from legacy locations to canonical (newest legacy first)
        if !FileManager.default.fileExists(atPath: canonicalURL.path) {
            if migrateDatabase(from: legacyAppSupportURL, to: canonicalURL) {
                NSLog("[NoteCoveApp] Migrated DB: Application Support → app group container")
            } else if migrateDatabase(from: legacyDocumentsURL, to: canonicalURL) {
                NSLog("[NoteCoveApp] Migrated DB: Documents → app group container")
            }
        }

        // Determine actual path to open (canonical preferred, then legacy fallbacks)
        let dbURL: URL
        if FileManager.default.fileExists(atPath: canonicalURL.path) {
            dbURL = canonicalURL
        } else if FileManager.default.fileExists(atPath: legacyAppSupportURL.path) {
            NSLog("[NoteCoveApp] Using legacy Application Support path as fallback")
            dbURL = legacyAppSupportURL
        } else if FileManager.default.fileExists(atPath: legacyDocumentsURL.path) {
            NSLog("[NoteCoveApp] Using legacy Documents path as fallback")
            dbURL = legacyDocumentsURL
        } else {
            // Fresh install
            dbURL = canonicalURL
        }

        do {
            try dbManager.setupDatabase(at: dbURL)
            NSLog("[NoteCoveApp] Database initialized at %@", dbURL.path)
            // Start reactive GRDB observation for FolderStore now that the DB is ready
            FolderStore.shared.setupObservation()
            Task.detached(priority: .background) {
                try? await EmbeddingIndexer.shared.indexMissingNotes()
            }
        } catch {
            NSLog("[NoteCoveApp] Failed to initialize database: %@", error.localizedDescription)
        }
    }

    /// The app group identifier shared between the main app and widget extensions.
    static let appGroupIdentifier = "group.io.notecove.NoteCove"

    /// Returns the canonical database URL for the given profile ID.
    /// Location: <AppGroup>/profiles/{profileId}/notecove.db
    /// Falls back to Application Support when the app group container is unavailable
    /// (test environments, simulators without provisioning).
    static func databaseURL(profileId: String) -> URL {
        let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupIdentifier
        ) ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return container.appendingPathComponent("profiles/\(profileId)/notecove.db")
    }

    /// Moves the database and its WAL/SHM sidecar files from `oldURL` to `newURL`.
    /// Returns true if the migration was performed, false if it was a no-op or not needed.
    /// Creates the destination directory if it does not exist.
    @discardableResult
    static func migrateDatabase(from oldURL: URL, to newURL: URL) -> Bool {
        let fm = FileManager.default

        // No-op: new path already exists
        guard !fm.fileExists(atPath: newURL.path) else { return false }
        // No-op: old path does not exist (fresh install or already migrated)
        guard fm.fileExists(atPath: oldURL.path) else { return false }

        // Ensure destination directory exists
        do {
            try fm.createDirectory(
                at: newURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
        } catch {
            NSLog("[NoteCoveApp] migrateDatabase: failed to create destination dir: %@",
                  error.localizedDescription)
            return false
        }

        // Move main DB file
        do {
            try fm.moveItem(at: oldURL, to: newURL)
        } catch {
            NSLog("[NoteCoveApp] migrateDatabase: failed to move DB: %@", error.localizedDescription)
            return false
        }

        // Move WAL and SHM sidecar files if present (ignore individual failures)
        for suffix in ["-wal", "-shm"] {
            let oldSidecar = URL(fileURLWithPath: oldURL.path + suffix)
            let newSidecar = URL(fileURLWithPath: newURL.path + suffix)
            if fm.fileExists(atPath: oldSidecar.path) {
                try? fm.moveItem(at: oldSidecar, to: newSidecar)
            }
        }

        return true
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
                .environmentObject(appState)
                .environmentObject(storageManager)
                .environmentObject(crdtManager)
                .environmentObject(entitlementService)
                .preferredColorScheme(appTheme.colorScheme)
                .onChange(of: scenePhase) { _, newPhase in
                    handleScenePhaseChange(newPhase)
                }
                .onOpenURL { url in
                    NSLog("[NoteCoveApp] onOpenURL: %@", url.absoluteString)
                    if let destination = DeepLinkHandler.parse(url) {
                        NSLog("[NoteCoveApp] onOpenURL: parsed destination, setting pendingDeepLink")
                        appState.pendingDeepLink = destination
                    } else {
                        NSLog("[NoteCoveApp] onOpenURL: unrecognized URL scheme/format")
                    }
                }
                .onAppear {
                    // Test hook: simulate widget cold-launch race by setting pendingDeepLink
                    // BEFORE restoreAccess() runs. SwiftUI batches the state change and
                    // processes it after onAppear completes, by which time restoreAccess()'s
                    // async Task has been queued but not finished — activeDirectory is still nil.
                    // This reproduces the exact race that causes the widget note-open bug.
                    if let arg = CommandLine.arguments.first(where: { $0.hasPrefix("--deep-link-url=") }),
                       let url = URL(string: String(arg.dropFirst("--deep-link-url=".count))),
                       let destination = DeepLinkHandler.parse(url) {
                        appState.pendingDeepLink = destination
                    }

                    // Restore storage directory access on launch
                    storageManager.restoreAccess()

                    // Wire up thread-safe SD URL cache for ImageSchemeHandler
                    ImageSchemeHandler.shared.setupSDURLCache()

                    // Create test data if requested (for UI testing)
                    if CommandLine.arguments.contains("--create-test-data") {
                        Task {
                            do {
                                try await TestDataSetup.createTestData()
                            } catch {
                                NSLog("[NoteCoveApp] Failed to create test data: \(error)")
                            }
                        }
                    }

                    // Seed the ticket-autolink fixture if requested (for TicketAutolinkUITests)
                    if CommandLine.arguments.contains("--seed-ticket-autolink-fixture") {
                        do {
                            try TestDataSetup.createTicketAutolinkFixture()
                        } catch {
                            NSLog("[NoteCoveApp] Failed to seed ticket-autolink fixture: \(error)")
                        }
                    }
                }
        }
    }

    private func handleScenePhaseChange(_ phase: ScenePhase) {
        switch phase {
        case .active:
            // Resume the database before restoring storage access
            lifecycleHandler.handleActive()
            storageManager.resumeAccess()
            // Lock encrypted SDs that were away too long, then reopen the ones that need no typing
            Task { await SDLockPolicy.shared.appWillEnterForeground() }
            // Re-download evicted files for keepDownloaded SDs
            Task {
                await KeepDownloadedService.shared.refreshAll()
            }
            // Reload widget timelines so they reflect current data
            WidgetCenter.shared.reloadTimelines(ofKind: "NoteCoveSmartFolderWidget")
            // Process any pending shares written by the share extension.
            // Only fires when files are actually waiting — avoids interfering with
            // other deep links set by onOpenURL on the same activation cycle.
            Task { @MainActor in
                guard appState.hasCompletedOnboarding,
                      IncomingShareHandler.hasPendingShares() else { return }
                appState.pendingDeepLink = .incomingShare
            }
        case .inactive:
            // Keep access during brief inactive periods
            break
        case .background:
            // Flush pending writes and suspend the database before releasing storage access.
            // Order matters: flush → suspend → releaseAccess.
            lifecycleHandler.handleBackground()
            SDLockPolicy.shared.appDidEnterBackground()
            storageManager.releaseAccess()
            // Reload widget timelines so changes made during this session are reflected
            WidgetCenter.shared.reloadTimelines(ofKind: "NoteCoveSmartFolderWidget")
        @unknown default:
            break
        }
    }
}

/// Global application state
@MainActor
class AppState: ObservableObject {
    /// Whether onboarding has been completed
    @Published var hasCompletedOnboarding: Bool = false

    /// Whether legal terms need to be accepted (separate from onboarding)
    @Published var needsLegalAcceptance: Bool = false

    /// Pending deep link destination to navigate to once the UI is ready.
    /// Set by the URL handler; consumed and cleared by ContentView.
    @Published var pendingDeepLink: DeepLinkDestination? = nil

    /// Pending widget-triggered new-note request. Persists until NoteListView
    /// is in the hierarchy AND storage is ready, surviving cold-launch delays.
    @Published var pendingNewNoteRequest: NewNoteRequest? = nil

    /// Instance ID for this device (for CRDT vector clocks)
    var instanceId: String {
        InstanceID.shared.id
    }

    /// Reset argument for testing
    private let shouldResetState: Bool
    private let shouldCreateTestData: Bool

    init() {
        // Check for test arguments (for UI testing)
        shouldResetState = CommandLine.arguments.contains("--reset-state")
        shouldCreateTestData = CommandLine.arguments.contains("--create-test-data")

        if shouldResetState {
            // Clear all state for testing
            InstanceID.shared.reset()
            UserDefaults.standard.removeObject(forKey: "hasCompletedOnboarding")
            UserDefaults.standard.removeObject(forKey: "activeStorageDirectoryId")
            UserDefaults.standard.removeObject(forKey: CommentReplyDiscardPreference.key)
            LegalAcceptanceManager.shared.resetAcceptance()

            // Reset the database pool BEFORE deleting the files.
            // NoteCoveApp.init() calls initializeDatabase() before AppState.init() runs,
            // leaving dbPool pointing to the freshly-created DB file. Deleting the file
            // without closing the pool causes SQLite to retain an open FD on a deleted
            // (unlinked) file: reads succeed but WAL writes fail with SQLITE_IOERR (10).
            // Calling reset() here releases the stale pool so a subsequent initializeDatabase()
            // call will create a fresh pool on the new file.
            DatabaseManager.shared.reset()

            // Delete database at new Application Support location (and sidecars)
            let profileId = ProfileID.shared.id
            let dbURL = NoteCoveApp.databaseURL(profileId: profileId)
            for suffix in ["", "-wal", "-shm"] {
                try? FileManager.default.removeItem(
                    at: URL(fileURLWithPath: dbURL.path + suffix)
                )
            }

            // Remove stale test SD directory so each run starts with a clean slate
            if CommandLine.arguments.contains("--test-onboarding-local-sd"),
               let documentsURL = FileManager.default.urls(
                   for: .documentDirectory, in: .userDomainMask
               ).first {
                let testSDURL = documentsURL.appendingPathComponent("NoteCove-UITestSD")
                try? FileManager.default.removeItem(at: testSDURL)
            }

            // Re-initialize the database now that the old file has been deleted.
            // NoteCoveApp.init() already called initializeDatabase() before AppState.init() ran,
            // but that pool (and its open FD) was just released by reset() above. We must
            // create a fresh pool on a fresh file before any DB access occurs.
            NoteCoveApp.initializeDatabase()
        }

        if shouldCreateTestData {
            // Set up test environment
            NSLog("[AppState] Setting up test environment")
            // Skip onboarding for tests
            self.hasCompletedOnboarding = true
            UserDefaults.standard.set(true, forKey: "hasCompletedOnboarding")
            // Accept legal terms for tests
            let currentVersion = LegalVersionManager.shared.getCurrentLegalVersion()
            LegalAcceptanceManager.shared.storeAcceptance(version: currentVersion)
            self.needsLegalAcceptance = false

            // Register test storage directory synchronously so ContentView has access
            AppState.registerTestStorageDirectorySync()
            return
        }

        // Check legal terms acceptance (independent of onboarding)
        let legalAccepted = LegalAcceptanceManager.shared.hasAcceptedCurrentVersion()
        logLegal("App startup legal check", [
            "legalAccepted": legalAccepted,
            "shouldResetState": shouldResetState
        ])

        if !legalAccepted && !shouldResetState {
            // Legal terms not accepted or version changed - show legal acceptance
            logLegal("Legal terms version mismatch - need acceptance")
            self.needsLegalAcceptance = true
            // Don't reset onboarding - user may have already completed it
            self.hasCompletedOnboarding = UserDefaults.standard.bool(forKey: "hasCompletedOnboarding")
        } else if !shouldResetState {
            // Legal terms accepted - check onboarding status
            self.needsLegalAcceptance = false
            self.hasCompletedOnboarding = UserDefaults.standard.bool(forKey: "hasCompletedOnboarding")
        }
    }

    /// Register test storage directory synchronously during init
    private static func registerTestStorageDirectorySync() {
        NSLog("[AppState] registerTestStorageDirectorySync called")

        #if targetEnvironment(simulator)
        // Use the app's Documents directory so the desktop E2E test can locate the
        // SD via `xcrun simctl get_app_container <udid> <bundle> data`.
        let documentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let testStorageURL = documentsURL.appendingPathComponent("notecove-test-storage")

        NSLog("[AppState] Creating test storage directories...")
        // Create directories synchronously
        try? FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: testStorageURL.appendingPathComponent("folders"), withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: testStorageURL.appendingPathComponent("tasks"), withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: testStorageURL.appendingPathComponent("projects"), withIntermediateDirectories: true)

        NSLog("[AppState] Created test storage directories at: \(testStorageURL.path)")

        // Remove all previously registered test SDs from the database so that
        // syncItemsForNonActiveSDs() does not iterate over accumulated stale entries.
        // Each test run registers a fresh SD; without cleanup the non-active-SD sync
        // grows linearly with the number of runs, making fullSync very slow.
        if let oldRecords = try? DatabaseManager.shared.fetchStorageDirs() {
            for record in oldRecords {
                try? DatabaseManager.shared.deleteStorageDir(id: record.id)
            }
            NSLog("[AppState] Removed \(oldRecords.count) stale test SD records from DB")
        }

        // `--encrypted-test-data`: TestDataSetup creates or attaches the encrypted SD itself (it needs async key derivation)
        if CommandLine.arguments.contains("--encrypted-test-data") { return }

        // Use a fixed well-known GUID for the test SD. This prevents accumulation
        // in the database and ensures the SD is always found at the same path.
        let guid = "00000000-TEST-0000-0000-000000000001"
        NSLog("[AppState] Registering test directory with ID: \(guid)")
        StorageDirectoryManager.shared.registerTestDirectory(
            at: testStorageURL,
            id: guid,
            name: "Test Storage"
        )

        NSLog("[AppState] Checking if active directory was set...")
        if let activeDir = StorageDirectoryManager.shared.activeDirectory {
            NSLog("[AppState] ✅ Active directory set: \(activeDir.name) (\(activeDir.id))")
        } else {
            NSLog("[AppState] ❌ Active directory is NIL!")
        }

        NSLog("[AppState] ✅ Registered test storage: \(guid)")
        #else
        NSLog("[AppState] Test storage registration only works on simulator")
        #endif
    }

    /// Mark onboarding as complete
    func completeOnboarding() {
        hasCompletedOnboarding = true
        UserDefaults.standard.set(true, forKey: "hasCompletedOnboarding")
        // Pre-warm CRDTManager now that onboarding is complete so it is ready
        // by the time startInitialSync() fires from ContentView.
        Task { try? await CRDTManager.shared.initialize() }
    }

    /// Mark legal terms as accepted
    func completeLegalAcceptance() {
        let currentVersion = LegalVersionManager.shared.getCurrentLegalVersion()
        LegalAcceptanceManager.shared.storeAcceptance(version: currentVersion)
        needsLegalAcceptance = false
        logLegal("Legal acceptance completed by user", ["version": currentVersion])
    }

    /// Reset onboarding state (for re-selecting folder)
    func resetOnboarding() {
        hasCompletedOnboarding = false
        UserDefaults.standard.set(false, forKey: "hasCompletedOnboarding")
        StorageDirectoryManager.shared.clearActiveDirectory()
    }
}

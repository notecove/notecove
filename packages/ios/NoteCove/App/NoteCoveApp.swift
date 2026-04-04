import SwiftUI

@main
struct NoteCoveApp: App {
    @StateObject private var appState = AppState()
    @StateObject private var storageManager = StorageDirectoryManager.shared
    // Not @StateObject — NoteCoveApp.body doesn't read any crdtManager properties,
    // so subscribing to objectWillChange here would cause needless root-level re-renders
    // (which cancel/restart .task modifiers on FolderTreeView, NoteListView, etc.).
    // Child views that actually need reactivity declare @EnvironmentObject themselves.
    private let crdtManager = CRDTManager.shared
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("appTheme") private var appTheme: AppTheme = .system

    init() {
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
    }

    /// Initialize the database if not already done
    private static func initializeDatabase() {
        let dbManager = DatabaseManager.shared
        guard !dbManager.isInitialized else { return }

        let profileId = ProfileID.shared.id
        let newURL = databaseURL(profileId: profileId)
        let oldURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("notecove.db")

        // Create the profiles/{id}/ directory before opening the database
        do {
            try FileManager.default.createDirectory(
                at: newURL.deletingLastPathComponent(),
                withIntermediateDirectories: true
            )
        } catch {
            NSLog("[NoteCoveApp] Failed to create database directory: %@", error.localizedDescription)
        }

        // One-time migration: move DB from Documents to Application Support if needed
        let migrated = migrateDatabase(from: oldURL, to: newURL)
        if migrated {
            NSLog("[NoteCoveApp] Migrated database from %@ to %@", oldURL.path, newURL.path)
        }

        // Open the database (fall back to old Documents path if migration failed and new path missing)
        let dbURL: URL
        if FileManager.default.fileExists(atPath: newURL.path) {
            dbURL = newURL
        } else if FileManager.default.fileExists(atPath: oldURL.path) {
            NSLog("[NoteCoveApp] Using legacy Documents database path as fallback")
            dbURL = oldURL
        } else {
            // Fresh install — use new path
            dbURL = newURL
        }

        do {
            try dbManager.setupDatabase(at: dbURL)
            NSLog("[NoteCoveApp] Database initialized at %@", dbURL.path)
        } catch {
            NSLog("[NoteCoveApp] Failed to initialize database: %@", error.localizedDescription)
        }
    }

    /// Returns the canonical database URL for the given profile ID.
    /// Location: Library/Application Support/profiles/{profileId}/notecove.db
    static func databaseURL(profileId: String) -> URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("profiles/\(profileId)/notecove.db")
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
                .preferredColorScheme(appTheme.colorScheme)
                .onChange(of: scenePhase) { _, newPhase in
                    handleScenePhaseChange(newPhase)
                }
                .onAppear {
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
                }
        }
    }

    private func handleScenePhaseChange(_ phase: ScenePhase) {
        switch phase {
        case .active:
            // Resume access when app becomes active
            storageManager.resumeAccess()
            // Re-download evicted files for keepDownloaded SDs
            Task {
                await KeepDownloadedService.shared.refreshAll()
            }
        case .inactive:
            // Keep access during brief inactive periods
            break
        case .background:
            // Release security-scoped resource access in background
            storageManager.releaseAccess()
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
            LegalAcceptanceManager.shared.resetAcceptance()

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

        // Register directory using test helper
        let guid = UUID().uuidString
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

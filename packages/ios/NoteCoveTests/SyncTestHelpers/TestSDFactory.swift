import XCTest
import Foundation
@testable import NoteCove

/// Factory for creating properly-structured temporary Storage Directories for testing.
///
/// Handles all boilerplate: temp dir, SD_ID, SD-TYPE, required subdirectories,
/// StorageDirectoryManager registration, ActivityLogger/DeletionLogger configuration,
/// CRDTManager initialization, and DatabaseManager setup.
///
/// Usage:
///   let sd = try TestSDFactory.create()
///   // ... run tests ...
///   sd.tearDown()
@MainActor
struct TestSDFactory {

    /// All SD subdirectories that may be needed by tests
    private static let standardSubdirs = [
        "notes",
        "tasks",
        "folders/logs",
        "projects/logs",
        "virtual-folders/logs",
        "activity",
        "deleted",
        "media",
    ]

    /// Create a fully-configured test SD with database, CRDT manager, and loggers.
    ///
    /// - Parameters:
    ///   - label: A short label for the temp directory name (helps identify in /tmp)
    ///   - profileId: Profile ID for activity/deletion loggers
    ///   - instanceId: Instance ID for activity/deletion loggers
    ///   - subdirs: Override the default subdirectories if you only need a subset
    ///   - setupDatabase: Whether to set up DatabaseManager (default: true)
    ///   - setupCRDT: Whether to initialize CRDTManager (default: true)
    ///   - setupLoggers: Whether to configure ActivityLogger and DeletionLogger (default: true)
    /// - Returns: A `TestSD` instance with all configured references
    static func create(
        label: String = "TestSD",
        profileId: String = "test-profile",
        instanceId: String = "test-instance",
        subdirs: [String]? = nil,
        setupDatabase: Bool = true,
        setupCRDT: Bool = true,
        setupLoggers: Bool = true
    ) async throws -> TestSD {
        let fm = FileManager.default

        // Create temp directory
        let tempDir = fm.temporaryDirectory
            .appendingPathComponent("\(label)-\(UUID().uuidString)")
        try fm.createDirectory(at: tempDir, withIntermediateDirectories: true)

        // Create SD_ID file (UUID v4 format per ADR)
        let sdId = "test-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(
            to: tempDir.appendingPathComponent("SD_ID"),
            atomically: true,
            encoding: .utf8
        )

        // Create SD-TYPE file
        try "local".write(
            to: tempDir.appendingPathComponent("SD-TYPE"),
            atomically: true,
            encoding: .utf8
        )

        // Create SD_VERSION file (per ADR, version 1)
        try "\(StorageDirectoryManager.currentSDVersion)\n".write(
            to: tempDir.appendingPathComponent("SD_VERSION"),
            atomically: true,
            encoding: .utf8
        )

        // Create subdirectories
        let dirsToCreate = subdirs ?? standardSubdirs
        for subdir in dirsToCreate {
            try fm.createDirectory(
                at: tempDir.appendingPathComponent(subdir),
                withIntermediateDirectories: true
            )
        }

        // Register with StorageDirectoryManager
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: sdId)

        // Set up database
        var databaseURL: URL?
        if setupDatabase {
            databaseURL = fm.temporaryDirectory
                .appendingPathComponent("\(label)-DB-\(UUID().uuidString).sqlite")
            try DatabaseManager.shared.setupDatabase(at: databaseURL!)
        }

        // Initialize CRDT manager
        var crdtManager: CRDTManager?
        if setupCRDT {
            crdtManager = CRDTManager.shared
            if !crdtManager!.isInitialized {
                try await crdtManager!.initialize()
            }
        }

        // Configure loggers
        if setupLoggers {
            let activityDir = tempDir.appendingPathComponent("activity")
            ActivityLogger.shared.resetForTesting()
            ActivityLogger.shared.configureForTesting(
                profileId: profileId,
                instanceId: instanceId,
                activityDir: activityDir
            )

            let deletedDir = tempDir.appendingPathComponent("deleted")
            DeletionLogger.shared.resetForTesting()
            DeletionLogger.shared.configureForTesting(
                profileId: profileId,
                instanceId: instanceId,
                storageDir: tempDir
            )

            // Configure SnapshotManager so snapshot save/load works in tests
            SnapshotManager.shared.configure(profileId: profileId, instanceId: instanceId)
        }

        return TestSD(
            tempDir: tempDir,
            sdId: sdId,
            profileId: profileId,
            instanceId: instanceId,
            databaseURL: databaseURL,
            crdtManager: crdtManager
        )
    }
}

/// Represents a fully-configured test Storage Directory.
/// Call `tearDown()` when done to clean up all resources.
@MainActor
struct TestSD {
    let tempDir: URL
    let sdId: String
    let profileId: String
    let instanceId: String
    let databaseURL: URL?
    let crdtManager: CRDTManager?

    /// Convenience: path to the activity directory
    var activityDir: URL { tempDir.appendingPathComponent("activity") }

    /// Convenience: path to the deleted directory
    var deletedDir: URL { tempDir.appendingPathComponent("deleted") }

    /// Convenience: path to the notes directory
    var notesDir: URL { tempDir.appendingPathComponent("notes") }

    /// Convenience: path to the tasks directory
    var tasksDir: URL { tempDir.appendingPathComponent("tasks") }

    /// Convenience: path to the folders/logs directory
    var foldersLogsDir: URL { tempDir.appendingPathComponent("folders").appendingPathComponent("logs") }

    /// Convenience: path to the projects/logs directory
    var projectsLogsDir: URL { tempDir.appendingPathComponent("projects").appendingPathComponent("logs") }

    /// Clean up all resources. Safe to call multiple times.
    func tearDown() async {
        // Clear CRDT cache (MUST do before removing files)
        await crdtManager?.clearCache()

        // Clear test directory from storage manager
        StorageDirectoryManager.shared.clearTestDirectory()

        // Reset loggers
        ActivityLogger.shared.resetForTesting()
        DeletionLogger.shared.resetForTesting()

        // Remove temp directory
        try? FileManager.default.removeItem(at: tempDir)

        // Note: We intentionally do NOT delete the SQLite file.
        // DatabaseManager.shared.dbPool stays open across tests,
        // and deleting the file while it's open causes I/O errors
        // in subsequent tests. The OS reclaims temp files.
    }
}

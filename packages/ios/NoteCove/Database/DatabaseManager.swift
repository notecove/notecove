import Foundation
import GRDB

/// Errors that can occur during database operations
enum DatabaseError: Error, LocalizedError {
    case notInitialized

    var errorDescription: String? {
        switch self {
        case .notInitialized:
            return "Database not initialized"
        }
    }
}

/// Database manager for NoteCove
/// Wraps GRDB database operations and provides typed access to records
///
/// Operations are split into extension files by entity:
/// - DatabaseManager+Migrations.swift — schema migrations
/// - DatabaseManager+Notes.swift — note CRUD, search, observation
/// - DatabaseManager+Tasks.swift — task CRUD, relationships, observation
/// - DatabaseManager+Folders.swift — folder CRUD, sync state
/// - DatabaseManager+Projects.swift — project CRUD, boards, sync state
/// - DatabaseManager+Sync.swift — SD ops, app state, profile presence, bulk ops
/// - DatabaseManager+SmartFolders.swift — smart folder queries
@MainActor
final class DatabaseManager: ObservableObject {
    /// Shared instance for the app
    static let shared = DatabaseManager()

    /// The database connection pool (internal for extension file access)
    private(set) var dbPool: DatabasePool?

    /// Database file URL
    private var databaseURL: URL?

    /// Direct access to the optional pool (for migrations before pool is guaranteed)
    var dbPoolForMigrations: DatabasePool? { dbPool }

    private init() {}

    // MARK: - Database Setup

    /// Initialize the database at the specified URL
    /// - Parameter url: URL for the database file
    func setupDatabase(at url: URL) throws {
        databaseURL = url

        // Configure the database
        var config = Configuration()
        // Prevents 0xdead10cc crashes: GRDB will interrupt pending writes when
        // Database.suspendNotification is posted during app backgrounding.
        config.observesSuspensionNotifications = true
        config.prepareDatabase { db in
            // Enable foreign keys
            try db.execute(sql: "PRAGMA foreign_keys = ON")
        }

        // Create the database pool
        dbPool = try DatabasePool(path: url.path, configuration: config)

        // Run migrations
        try runMigrations()
    }

    /// Get the database pool (throws if not initialized)
    var pool: DatabasePool {
        guard let dbPool else {
            fatalError("Database not initialized. Call setupDatabase(at:) first.")
        }
        return dbPool
    }

    /// Check if database is initialized
    var isInitialized: Bool {
        dbPool != nil
    }

    /// Close the database pool and reset state.
    /// Called by --reset-state tests so that after the DB file is deleted, the stale pool
    /// (which still holds an open FD on the deleted file) is released before re-initialization.
    func reset() {
        // Close before releasing — drains all reader threads so the file can be safely
        // deleted immediately after this call without triggering "vnode unlinked" errors.
        try? dbPool?.close()
        dbPool = nil
        databaseURL = nil
    }

    /// Resume the database pool for intent operations running while the app is backgrounded.
    /// GRDB suspends the pool on UIApplication.didEnterBackground to prevent 0xdead10cc crashes;
    /// posting the resume notification re-enables access for the duration of the intent call.
    func resumeForIntents() {
        NotificationCenter.default.post(name: Database.resumeNotification, object: nil)
    }

    /// Get the database file path
    var databasePath: String {
        databaseURL?.path ?? ""
    }
}

// MARK: - Database Stats

struct DatabaseStats {
    let noteCount: Int
    let folderCount: Int
    let sdCount: Int
}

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

    /// Nonisolated escape hatch for the shared instance, mirroring `ProfileID.sharedForCRDT` /
    /// `InstanceID.sharedForCRDT` / `StorageDirectoryManager.sharedForCRDT`. `DatabaseManager`
    /// itself stays `@MainActor` (its `dbPool`/`databaseURL` stored properties and the
    /// `setupDatabase(at:)`/`reset()` lifecycle methods are still main-actor-isolated), but the
    /// `nonisolated` CRUD methods in the `DatabaseManager+*` extension files need to reach the
    /// instance itself without a MainActor hop. Set synchronously in `init()`, so it is
    /// guaranteed non-nil by the time any App Intent's `perform()` can run (NoteCoveApp touches
    /// `DatabaseManager.shared` during its own `@main` App struct construction, before any
    /// intent can execute).
    nonisolated(unsafe) static var sharedForCRDT: DatabaseManager?

    /// The database connection pool (internal for extension file access)
    private(set) var dbPool: DatabasePool?

    /// Guards `_dbPoolSnapshot` so the `nonisolated` CRUD methods in the `DatabaseManager+*`
    /// extension files can read the pool without a MainActor hop. GRDB's `DatabasePool` is
    /// itself thread-safe for concurrent reads/writes once obtained; this lock only protects
    /// the *reference* against being read mid-swap by `setupDatabase(at:)`/`reset()` (both
    /// @MainActor, called only at app/test startup and teardown — never during steady-state
    /// CRUD access).
    private let dbPoolLock = NSLock()
    nonisolated(unsafe) private var _dbPoolSnapshot: DatabasePool?

    /// Database file URL
    private var databaseURL: URL?

    /// Direct access to the optional pool (for migrations before pool is guaranteed)
    var dbPoolForMigrations: DatabasePool? { dbPool }

    private init() {
        Self.sharedForCRDT = self
    }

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
        let newPool = try DatabasePool(path: url.path, configuration: config)
        dbPool = newPool
        dbPoolLock.lock()
        _dbPoolSnapshot = newPool
        dbPoolLock.unlock()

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

    /// Nonisolated equivalent of `pool`, for CRUD methods that no longer require a MainActor
    /// hop. See `_dbPoolSnapshot`'s doc comment for the thread-safety rationale.
    nonisolated var poolForCRUD: DatabasePool {
        dbPoolLock.lock()
        defer { dbPoolLock.unlock() }
        guard let pool = _dbPoolSnapshot else {
            fatalError("Database not initialized. Call setupDatabase(at:) first.")
        }
        return pool
    }

    /// Check if database is initialized
    var isInitialized: Bool {
        dbPool != nil
    }

    /// Nonisolated equivalent of `isInitialized`, for CRUD methods that no longer require a
    /// MainActor hop.
    nonisolated var isInitializedForCRUD: Bool {
        dbPoolLock.lock()
        defer { dbPoolLock.unlock() }
        return _dbPoolSnapshot != nil
    }

    /// Close the database pool and reset state.
    /// Called by --reset-state tests so that after the DB file is deleted, the stale pool
    /// (which still holds an open FD on the deleted file) is released before re-initialization.
    func reset() {
        // Close before releasing — drains all reader threads so the file can be safely
        // deleted immediately after this call without triggering "vnode unlinked" errors.
        try? dbPool?.close()
        dbPool = nil
        dbPoolLock.lock()
        _dbPoolSnapshot = nil
        dbPoolLock.unlock()
        databaseURL = nil
    }

    /// Resume the database pool for intent operations running while the app is backgrounded.
    /// GRDB suspends the pool on UIApplication.didEnterBackground to prevent 0xdead10cc crashes;
    /// posting the resume notification re-enables access for the duration of the intent call.
    nonisolated func resumeForIntents() {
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

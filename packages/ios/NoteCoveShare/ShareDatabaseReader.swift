import Foundation
import GRDB

/// Lightweight read-only database accessor for the share extension.
/// Follows the same pattern as WidgetDatabaseReader.
struct ShareDatabaseReader {

    static let appGroupIdentifier = "group.io.notecove.NoteCove"

    private let dbQueue: DatabaseQueue

    init() throws {
        guard let dbURL = Self.findDatabaseURL() else {
            throw ShareDatabaseError.databaseNotFound
        }
        guard FileManager.default.fileExists(atPath: dbURL.path) else {
            throw ShareDatabaseError.databaseNotFound
        }
        var config = Configuration()
        config.readonly = true
        dbQueue = try DatabaseQueue(path: dbURL.path, configuration: config)
    }

    /// For testing — open a database at an explicit URL.
    init(databaseURL: URL) throws {
        guard FileManager.default.fileExists(atPath: databaseURL.path) else {
            throw ShareDatabaseError.databaseNotFound
        }
        var config = Configuration()
        config.readonly = true
        dbQueue = try DatabaseQueue(path: databaseURL.path, configuration: config)
    }

    // MARK: - Queries

    func fetchStorageDirectories() throws -> [StorageDirRecord] {
        try dbQueue.read { db in
            try StorageDirRecord
                .filter(StorageDirRecord.Columns.id != "")
                .fetchAll(db)
        }
    }

    func fetchFolders(sdId: String) throws -> [FolderRecord] {
        try dbQueue.read { db in
            try FolderRecord
                .filter(FolderRecord.Columns.deleted == false)
                .filter(FolderRecord.Columns.sdId == sdId)
                .order(FolderRecord.Columns.order, FolderRecord.Columns.name)
                .fetchAll(db)
        }
    }

    // MARK: - Private

    private static func findDatabaseURL() -> URL? {
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupIdentifier
        ) else { return nil }

        if let profileId = UserDefaults(suiteName: appGroupIdentifier)?
            .string(forKey: "NoteCove.Widget.ActiveProfileID") {
            let url = container.appendingPathComponent("profiles/\(profileId)/notecove.db")
            if FileManager.default.fileExists(atPath: url.path) { return url }
        }

        // Fallback: scan profiles directory
        let profilesDir = container.appendingPathComponent("profiles")
        if let entries = try? FileManager.default.contentsOfDirectory(
            at: profilesDir, includingPropertiesForKeys: nil
        ) {
            for entry in entries {
                let candidate = entry.appendingPathComponent("notecove.db")
                if FileManager.default.fileExists(atPath: candidate.path) { return candidate }
            }
        }
        return nil
    }
}

// MARK: - Errors

enum ShareDatabaseError: Error {
    case databaseNotFound
}

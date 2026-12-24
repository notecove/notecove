import Foundation
import GRDB

/// Lightweight read-only database reader for the macOS share extension.
/// Finds the active profile's notecove.db from ~/Library/Application Support/NoteCove/.
struct MacShareDatabaseReader {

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

    init(databaseURL: URL) throws {
        guard FileManager.default.fileExists(atPath: databaseURL.path) else {
            throw ShareDatabaseError.databaseNotFound
        }
        var config = Configuration()
        config.readonly = true
        dbQueue = try DatabaseQueue(path: databaseURL.path, configuration: config)
    }

    struct FolderRow: Identifiable {
        let id: String
        let name: String
        let sdId: String
    }

    struct StorageDirRow: Identifiable {
        let id: String
        let name: String
    }

    func fetchFolders() throws -> [FolderRow] {
        try dbQueue.read { db in
            try Row.fetchAll(db, sql: """
                SELECT id, name, sd_id FROM folders
                WHERE deleted = 0
                ORDER BY "order", name
            """).map { FolderRow(id: $0["id"], name: $0["name"], sdId: $0["sd_id"]) }
        }
    }

    func fetchStorageDirs() throws -> [StorageDirRow] {
        try dbQueue.read { db in
            try Row.fetchAll(db, sql: "SELECT id, name FROM storage_dirs").map {
                StorageDirRow(id: $0["id"], name: $0["name"])
            }
        }
    }

    // MARK: - Path discovery

    private static func findDatabaseURL() -> URL? {
        guard let appSupport = try? FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask,
            appropriateFor: nil, create: false
        ) else { return nil }

        let notecoveDir = appSupport.appendingPathComponent("NoteCove")

        // Read profiles.json to find the default profile
        let profilesJSON = notecoveDir.appendingPathComponent("profiles.json")
        if let data = try? Data(contentsOf: profilesJSON),
           let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let defaultId = json["defaultProfileId"] as? String,
           !defaultId.isEmpty {
            let candidate = notecoveDir
                .appendingPathComponent("profiles")
                .appendingPathComponent(defaultId)
                .appendingPathComponent("notecove.db")
            if FileManager.default.fileExists(atPath: candidate.path) { return candidate }
        }

        // Fallback: first notecove.db found in any profile directory
        let profilesDir = notecoveDir.appendingPathComponent("profiles")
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

enum ShareDatabaseError: Error {
    case databaseNotFound
}
